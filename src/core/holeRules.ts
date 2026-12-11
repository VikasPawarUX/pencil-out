import { buildOcc, checkMove, groupOf, legalMoves, passages, type Move } from './moves';
import type { ArrowDef, PencilHole, Rubber } from './types';

/**
 * One-use holes (prototype rule, opt-in per level with `oneUseHoles`):
 * a hole patches over after one pencil has dropped through it. That makes
 * holes a shared resource, so for the first time a successful move can lose
 * the level. These helpers answer "can this board still be finished?" and
 * "which moves keep it finishable?" with an exact, memoised search over
 * (pencils left, holes still open). Boards are small, so this is fast.
 */

export interface HoleBoard {
  width: number;
  height: number;
  rubbers: readonly Rubber[];
  /** Holes work from either end (twoWayHoles). */
  twoWay?: boolean;
}

/** Holes a move would close: those its pencils drop through (by either end, if two-way). Taped pairs never use holes. */
export function holesUsedBy(b: HoleBoard, arrows: ReadonlyMap<number, ArrowDef>, holes: readonly PencilHole[], move: Move): PencilHole[] {
  const occ = buildOcc(b.width, b.height, arrows.values(), b.rubbers);
  const mc = checkMove(b.width, b.height, occ, arrows, move.id, move.end, passages(holes, b.twoWay));
  if (!mc) return [];
  const at = (c: { x: number; y: number }, d: { x: number; y: number }) => c.x === d.x && c.y === d.y;
  return holes.filter((h) => mc.members.some((m) => m.transit && (at(m.transit.entrance, h.entrance) || at(m.transit.entrance, h.exit))));
}

/** Search budget; past it we assume the board can be finished (never a false "stuck"). */
const MAX_STATES = 200_000;

export function canFinish(b: HoleBoard, arrows: ReadonlyMap<number, ArrowDef>, holes: readonly PencilHole[]): boolean {
  const memo = new Map<string, boolean>();
  let budget = MAX_STATES;
  const key = (a: ReadonlyMap<number, ArrowDef>, h: readonly PencilHole[]) =>
    [...a.keys()].sort((x, y) => x - y).join(',') + '/' + h.map((x) => `${x.entrance.x}.${x.entrance.y}`).join(',');
  const go = (a: ReadonlyMap<number, ArrowDef>, h: readonly PencilHole[]): boolean => {
    if (a.size === 0) return true;
    const k = key(a, h);
    const known = memo.get(k);
    if (known !== undefined) return known;
    if (--budget < 0) return true;
    let ok = false;
    const occ = buildOcc(b.width, b.height, a.values(), b.rubbers);
    for (const m of legalMoves(b.width, b.height, occ, a, passages(h, b.twoWay))) {
      const used = holesUsedBy(b, a, h, m);
      const next = new Map(a);
      for (const g of groupOf(a, a.get(m.id)!)) next.delete(g.id);
      if (go(next, used.length ? h.filter((x) => !used.includes(x)) : h)) { ok = true; break; }
    }
    memo.set(k, ok);
    return ok;
  };
  return go(arrows, holes);
}

/** Moves that are clear now and keep the board finishable. */
export function winningMoves(b: HoleBoard, arrows: ReadonlyMap<number, ArrowDef>, holes: readonly PencilHole[], moves: readonly Move[]): Move[] {
  return moves.filter((m) => {
    const used = holesUsedBy(b, arrows, holes, m);
    const next = new Map(arrows);
    for (const g of groupOf(arrows, arrows.get(m.id)!)) next.delete(g.id);
    return canFinish(b, next, used.length ? holes.filter((x) => !used.includes(x)) : holes);
  });
}
