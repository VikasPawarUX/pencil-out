import { ArrowDef, Cell, DX, DY, Dir, End, PencilHole, Rubber, dirBetween } from './types';

/**
 * The move rules, shared by gameplay (PuzzleState), the solver, the analysis,
 * the generator and hints, so all of them always agree.
 *
 * - A pencil escapes by sliding along its own body and then straight on past
 *   its leading tip. The move is clear when the straight ray from that tip to
 *   the board edge holds no other pencil and no rubber.
 * - A double-headed pencil has two tips; each end is its own move with its own
 *   direction. It escapes once, by whichever end the player chooses.
 * - Rubbers are fixed cells that block every ray for the whole level.
 * - Taped pencils (always two, same direction, never double-headed) move as
 *   one: the move is clear only when both rays are clear (the partner counts
 *   as an obstacle too), and a failed attempt costs one heart.
 *
 * Every successful move only removes pencils and never adds obstacles, so a
 * move that was available stays available until it is taken: no legal move
 * can ever turn a solvable board into an unsolvable one, and the greedy
 * solver is complete.
 */

/** Rubber ids start here (pencil ids are small, 0-based). */
export const RUBBER_ID_BASE = 1000;
export const isRubberId = (id: number): boolean => id >= RUBBER_ID_BASE;

export function rubberCells(r: Rubber): Cell[] {
  const out: Cell[] = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push({ x, y });
  return out;
}

/** Ends a pencil can leave by. */
export function endsOf(a: ArrowDef): End[] {
  return a.double ? [0, 1] : [0];
}

/** Cell holding the leading tip for `end`. */
export function tipCell(a: ArrowDef, end: End): Cell {
  return end === 0 ? a.cells[a.cells.length - 1] : a.cells[0];
}

/** Travel direction when leaving by `end`. */
export function tipDir(a: ArrowDef, end: End): Dir {
  return end === 0 ? a.dir : dirBetween(a.cells[1], a.cells[0]);
}

/** The pencil as seen when leaving by `end` (cells reversed for the tail end). */
export function oriented(a: ArrowDef, end: End): ArrowDef {
  if (end === 0) return a;
  return { ...a, cells: a.cells.slice().reverse(), dir: tipDir(a, 1) };
}

/** Cells from just past the tip to the board edge. */
export function rayFrom(w: number, h: number, tip: Cell, dir: Dir): Cell[] {
  const out: Cell[] = [];
  let x = tip.x + DX[dir];
  let y = tip.y + DY[dir];
  while (x >= 0 && y >= 0 && x < w && y < h) {
    out.push({ x, y });
    x += DX[dir];
    y += DY[dir];
  }
  return out;
}

export function tipRay(w: number, h: number, a: ArrowDef, end: End): Cell[] {
  return rayFrom(w, h, tipCell(a, end), tipDir(a, end));
}

/** Occupancy: pencil id or rubber id per cell, -1 = empty. */
export function buildOcc(w: number, h: number, arrows: Iterable<ArrowDef>, rubbers: readonly Rubber[] = []): Int16Array {
  const occ = new Int16Array(w * h).fill(-1);
  for (const r of rubbers) for (const c of rubberCells(r)) occ[c.y * w + c.x] = r.id;
  for (const a of arrows) for (const c of a.cells) occ[c.y * w + c.x] = a.id;
  return occ;
}

export interface MemberCheck {
  id: number;
  end: End;
  dir: Dir;
  free: boolean;
  /** First pencil or rubber in the ray, or -1. */
  blockerId: number;
  blockerCell?: Cell;
  /** Free cells the tip can advance before contact (or to the edge). */
  freeSteps: number;
  /** Cells from the tip to the board edge. */
  distanceToEdge: number;
  transit?: PencilHole & { exitDir: Dir; entranceSteps: number; exitSteps: number; blockedAtExit: boolean };
}

export interface MoveCheck {
  /** The pencil tapped and the end it leads with. */
  id: number;
  end: End;
  /** Every pencil that moves (one, or two when taped). */
  members: MemberCheck[];
  free: boolean;
}

/**
 * Two-way holes (opt-in per level with `twoWayHoles`): either hole of a pair
 * takes a pencil in and sends it out of the other. Expressed as each pair
 * plus its reverse, so moveRoute's "first hole on the ray" rule applies
 * unchanged. One-way levels pass their holes through as they are.
 */
export function passages(holes: readonly PencilHole[], twoWay = false): readonly PencilHole[] {
  return twoWay ? holes.flatMap((h) => [h, { entrance: h.exit, exit: h.entrance }]) : holes;
}

/** A passage preserves the leading tip's direction. Taped pairs travel over the holes. */
export function moveRoute(w: number, h: number, a: ArrowDef, end: End, holes: readonly PencilHole[] = []) {
  const dir = tipDir(a, end);
  const ray = rayFrom(w, h, tipCell(a, end), dir);
  if (!holes.length || a.tape !== undefined) return { ray, transit: undefined };
  const entrance = ray.findIndex((c) => holes.some((h) => h.entrance.x === c.x && h.entrance.y === c.y));
  if (entrance < 0) return { ray, transit: undefined };
  const hole = holes.find((h) => h.entrance.x === ray[entrance].x && h.entrance.y === ray[entrance].y)!;
  const exitRay = rayFrom(w, h, hole.exit, dir);
  return {
    ray: [...ray.slice(0, entrance + 1), hole.exit, ...exitRay],
    transit: { ...hole, exitDir: dir, entranceSteps: entrance + 1, exitSteps: exitRay.length, blockedAtExit: false },
  };
}

export function ghostLocked(a: ArrowDef, arrows: ReadonlyMap<number, ArrowDef>): boolean {
  return a.ghostFrom !== undefined && arrows.has(a.ghostFrom);
}

export function memberCheck(w: number, h: number, occ: Int16Array, a: ArrowDef, end: End, holes: readonly PencilHole[] = []): MemberCheck {
  const dir = tipDir(a, end);
  const { ray, transit } = moveRoute(w, h, a, end, holes);
  const blocked = ray.findIndex(({ x, y }) => occ[y * w + x] !== -1 && occ[y * w + x] !== a.id);
  if (blocked < 0) return { id: a.id, end, dir, free: true, blockerId: -1, freeSteps: ray.length, distanceToEdge: ray.length, transit };
  const blocker = ray[blocked];
  const blockedAtExit = !!transit && blocked >= transit.entranceSteps;
  return {
    id: a.id, end, dir, free: false, blockerId: occ[blocker.y * w + blocker.x], blockerCell: blocker,
    freeSteps: blockedAtExit ? transit.entranceSteps - 1 : blocked,
    distanceToEdge: ray.length, transit: transit && { ...transit, blockedAtExit },
  };
}

/** The pencils that move together with `a` (itself, plus its taped partner if still on the board). */
export function groupOf(arrows: ReadonlyMap<number, ArrowDef>, a: ArrowDef): ArrowDef[] {
  const p = a.tape !== undefined ? arrows.get(a.tape) : undefined;
  return p ? (p.id < a.id ? [p, a] : [a, p]) : [a];
}

export function checkMove(w: number, h: number, occ: Int16Array, arrows: ReadonlyMap<number, ArrowDef>, id: number, end: End, holes: readonly PencilHole[] = []): MoveCheck | null {
  const a = arrows.get(id);
  if (!a) return null;
  const e: End = a.double ? end : 0;
  if (ghostLocked(a, arrows)) {
    return { id, end: e, free: false, members: [{
      id, end: e, dir: tipDir(a, e), free: false, blockerId: a.ghostFrom!, freeSteps: 0, distanceToEdge: 0,
    }] };
  }
  const members = groupOf(arrows, a).map((m) => memberCheck(w, h, occ, m, m.id === id ? e : 0, holes));
  return { id, end: e, members, free: members.every((m) => m.free) };
}

export interface Move {
  id: number;
  end: End;
}

/**
 * Every move that is clear right now: one per free end of each pencil, and
 * one per taped pair (listed under whichever pencil comes first). In the
 * map's order, so results are deterministic.
 */
export function legalMoves(w: number, h: number, occ: Int16Array, arrows: ReadonlyMap<number, ArrowDef>, holes: readonly PencilHole[] = []): Move[] {
  const out: Move[] = [];
  const listed = new Set<number>();
  for (const a of arrows.values()) {
    if (a.tape !== undefined && listed.has(a.tape)) continue;
    listed.add(a.id);
    for (const end of endsOf(a)) if (checkMove(w, h, occ, arrows, a.id, end, holes)!.free) out.push({ id: a.id, end });
  }
  return out;
}

/** Removes a whole group from the occupancy. */
export function vacate(w: number, occ: Int16Array, group: readonly ArrowDef[]): void {
  for (const a of group) for (const c of a.cells) if (occ[c.y * w + c.x] === a.id) occ[c.y * w + c.x] = -1;
}

/**
 * Where the masking tape joins two taped pencils: a pair of side-by-side
 * cells (index ia in a, ib in b), never a head cell (face and tip stay
 * clear). Prefers cells away from the heads, off the eraser, with the tape
 * running across both bodies. Null when they don't touch.
 */
export function tapeAnchor(a: ArrowDef, b: ArrowDef): { ia: number; ib: number; score: number } | null {
  // `score` is the pair's fit used by the generator (best over all adjacent
  // cells; unchanged since v4 shipped, so layouts stay fixed). The cells
  // returned are where the tape is drawn: mid-body, off the eraser and
  // ferrule, clear of the head, running across both bodies.
  let best: { ia: number; ib: number; look: number } | null = null;
  let fit = -Infinity;
  const tangent = (p: ArrowDef, i: number) => dirBetween(p.cells[i], p.cells[i + 1]);
  for (let i = 0; i < a.cells.length - 1; i++) {
    for (let j = 0; j < b.cells.length - 1; j++) {
      const ca = a.cells[i];
      const cb = b.cells[j];
      if (Math.abs(ca.x - cb.x) + Math.abs(ca.y - cb.y) !== 1) continue;
      const across = dirBetween(ca, cb) % 2;
      const da = a.cells.length - 1 - i;
      const db = b.cells.length - 1 - j;
      const crossA = tangent(a, i) % 2 !== across ? 0.6 : 0;
      const crossB = tangent(b, j) % 2 !== across ? 0.6 : 0;
      fit = Math.max(fit, Math.min(2, da) + Math.min(2, db) + (i > 0 ? 0.5 : 0) + (j > 0 ? 0.5 : 0) + crossA + crossB);
      const mid = Math.abs(i - (a.cells.length - 1) / 2) + Math.abs(j - (b.cells.length - 1) / 2);
      const look = Math.min(1, da) + Math.min(1, db) + (i > 0 ? 1 : 0) + (j > 0 ? 1 : 0) + crossA + crossB - mid * 0.1;
      if (!best || look > best.look) best = { ia: i, ib: j, look };
    }
  }
  return best ? { ia: best.ia, ib: best.ib, score: fit } : null;
}
