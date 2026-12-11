import { Move, buildOcc, groupOf, legalMoves, moveRoute, vacate } from './moves';
import { ArrowDef, DX, DY, PencilHole, Rubber } from './types';

/**
 * Puzzle solver. Move legality comes from core/moves, the same rules the
 * gameplay and hints use. Every move only removes pencils (rubbers never
 * move), so a move stays available once it opens up: greedy removal is
 * complete, and if greedy gets stuck the puzzle is unsolvable.
 *
 * simulateExtraction is an independent, step-by-step re-implementation of a
 * single pencil's slide, used by the tests to cross-check the ray rule.
 */
export interface SolveResult {
  solvable: boolean;
  /** Pencil ids in a valid removal order (taped pairs adjacent). */
  order: number[];
  /** The moves in that order (one per pencil or taped pair). */
  moves: Move[];
  /** Pencils removable in each wave (all removable at once from the wave's state). */
  waves: number[][];
  initialFree: number[];
  /**
   * For each pencil, the pencils in the path it actually uses (initial
   * state): its head path, a double-headed pencil's chosen end, a taped
   * pair's two paths together (each partner listed with the pair's blockers).
   */
  blockers: Map<number, number[]>;
}

/**
 * Simulates extraction of `a` (leading with its head) against occupancy `occ`
 * (id per cell, -1 empty; anything else blocks, rubbers included).
 */
export function simulateExtraction(width: number, height: number, occ: Int16Array, a: ArrowDef): boolean {
  if (a.ghostFrom !== undefined && occ.includes(a.ghostFrom)) return false;
  const n = a.cells.length;
  // Body as a queue of cell indices, tail first.
  const body: number[] = a.cells.map((c) => c.y * width + c.x);
  let hx = a.cells[n - 1].x;
  let hy = a.cells[n - 1].y;
  // Safety bound: the head leaves the board within width+height steps.
  for (let step = 0; step < width + height + 2; step++) {
    hx += DX[a.dir];
    hy += DY[a.dir];
    if (hx < 0 || hy < 0 || hx >= width || hy >= height) return true; // head is out; body follows its own trail
    const k = hy * width + hx;
    // The tail vacates its cell in the same step the head advances.
    body.shift();
    if (body.includes(k)) return false; // would collide with own body
    const v = occ[k];
    if (v !== -1 && v !== a.id) return false;
    body.push(k);
  }
  return false;
}

/** Distinct pencils (not rubbers, not `self`) in a path. */
function pathBlockers(w: number, occ: Int16Array, cells: { x: number; y: number }[], self: Set<number>, byId: ReadonlyMap<number, ArrowDef>): number[] {
  const list: number[] = [];
  for (const c of cells) {
    const v = occ[c.y * w + c.x];
    if (v !== -1 && !self.has(v) && byId.has(v) && !list.includes(v)) list.push(v);
  }
  return list;
}

export function solve(width: number, height: number, arrows: ArrowDef[], rubbers: readonly Rubber[] = [], holes: readonly PencilHole[] = []): SolveResult {
  const byId = new Map(arrows.map((a) => [a.id, a]));
  const occ0 = buildOcc(width, height, arrows, rubbers);
  const occ = occ0.slice();
  const left = new Map(byId);
  const order: number[] = [];
  const moves: Move[] = [];
  const waves: number[][] = [];
  const endUsed = new Map<number, 0 | 1>();
  let initialFree: number[] = [];
  while (left.size > 0) {
    const wave = legalMoves(width, height, occ, left, holes);
    if (waves.length === 0) {
      const ids = new Set<number>();
      for (const m of wave) for (const g of groupOf(left, left.get(m.id)!)) ids.add(g.id);
      initialFree = arrows.filter((a) => ids.has(a.id)).map((a) => a.id);
    }
    if (wave.length === 0) break;
    // A double-headed pencil can appear once per end: take it once.
    const seen = new Set<number>();
    const waveIds: number[] = [];
    for (const m of wave) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      const group = groupOf(left, left.get(m.id)!);
      for (const g of group) {
        order.push(g.id);
        waveIds.push(g.id);
      }
      endUsed.set(m.id, m.end);
      moves.push(m);
    }
    for (const id of waveIds) {
      vacate(width, occ, [left.get(id)!]);
      left.delete(id);
    }
    waves.push(waveIds);
  }

  // Direct blockers in the initial state, along the path each pencil uses.
  const blockers = new Map<number, number[]>();
  for (const a of arrows) {
    let end: 0 | 1 = endUsed.get(a.id) ?? 0;
    if (a.double && !endUsed.has(a.id)) {
      // Unsolved: report the end with fewer blockers.
      const b0 = pathBlockers(width, occ0, moveRoute(width, height, a, 0, holes).ray, new Set([a.id]), byId);
      const b1 = pathBlockers(width, occ0, moveRoute(width, height, a, 1, holes).ray, new Set([a.id]), byId);
      end = b1.length < b0.length ? 1 : 0;
    }
    const dependencies = pathBlockers(width, occ0, moveRoute(width, height, a, a.double ? end : 0, holes).ray, new Set([a.id]), byId);
    if (a.ghostFrom !== undefined && byId.has(a.ghostFrom) && !dependencies.includes(a.ghostFrom)) dependencies.push(a.ghostFrom);
    blockers.set(a.id, dependencies);
  }
  for (const a of arrows) {
    if (a.tape === undefined || a.tape < a.id || !byId.has(a.tape)) continue;
    const pair = new Set([a.id, a.tape]);
    const union = [...new Set([...(blockers.get(a.id) ?? []), ...(blockers.get(a.tape) ?? [])])].filter((x) => !pair.has(x));
    blockers.set(a.id, union);
    blockers.set(a.tape, union.slice());
  }
  return { solvable: left.size === 0, order, moves, waves, initialFree, blockers };
}

/** Ids of pencils that can escape right now. */
export function freeArrows(width: number, height: number, arrows: ArrowDef[], rubbers: readonly Rubber[] = []): number[] {
  const byId = new Map(arrows.map((a) => [a.id, a]));
  const occ = buildOcc(width, height, arrows, rubbers);
  const ids = new Set<number>();
  for (const m of legalMoves(width, height, occ, byId)) for (const g of groupOf(byId, byId.get(m.id)!)) ids.add(g.id);
  return arrows.filter((a) => ids.has(a.id)).map((a) => a.id);
}
