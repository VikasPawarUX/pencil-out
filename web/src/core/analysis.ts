import { countBends } from './grid';
import { buildOcc, groupOf, isRubberId, legalMoves, memberCheck, vacate } from './moves';
import { Composition, composition } from './shapes';
import { solve } from './solver';
import { ArrowDef, PencilHole, PuzzleStructure, Rubber } from './types';

/**
 * Whole-puzzle analysis used for difficulty scoring, generation targets, the
 * debug panel and the batch validator.
 *
 * Rules recap (core/moves, same as gameplay): a pencil escapes when the
 * straight ray in front of its leading tip holds no other pencil and no
 * rubber; a double-headed pencil may lead with either tip; a taped pair
 * needs both rays clear. Removing pencils can only ever open moves, never
 * close them. Dependencies follow the path each pencil actually uses
 * (see SolveResult.blockers).
 *
 * The full solution is simulated one move at a time (using the solver's
 * step-by-step extraction, i.e. the gameplay rules) and the number of valid
 * moves is recorded at every step. Moves are taken in the order they became
 * available, like a player working through the board.
 */
export interface PuzzleAnalysis {
  solvable: boolean;
  /** Pencils stuck in a circular dependency (empty when solvable). */
  cycle: number[];
  arrowCount: number;
  occupancy: number;
  initialFree: number;
  initialFreePct: number;
  /** Removal waves (all moves that are open at once) = depth + 1. */
  waves: number;
  /** Longest chain of "must remove X first" (0 = everything free). */
  depth: number;
  /** Valid moves before each removal in the simulated solution. */
  stages: number[];
  avgAvailable: number;
  /** Steps where exactly one move is valid. */
  forcedMoves: number;
  forcedShare: number;
  /** Pencils blocked by two or more different pencils. */
  multiDeps: number;
  /** Most pencils a single removal unlocks at once. */
  maxUnlock: number;
  /**
   * Largest share of the board held back (directly or not) by one pencil that
   * is itself blocked at the start: a hidden gate the player must find.
   */
  bottleneckShare: number;
  totalBends: number;
  avgLength: number;
  /** Distinct escape directions used (1-4). */
  dirVariety: number;
  /** Direct blocking relations (sum of distinct blockers per pencil). */
  blockedPairs: number;
  structure: PuzzleStructure;
  /** Shapes and escape directions on the board (visual variety). */
  composition: Composition;
  /** Special mechanics on the board (all zero on classic levels). */
  special: SpecialStats;
  /** Single comparable difficulty score (dependency-led). */
  score: number;
}

export interface SpecialStats {
  /** Pencils with an eraser end (neither double-headed). */
  regular: number;
  double: number;
  rubber: number;
  /** Taped pairs. */
  tape: number;
  /** Clear moves at the start (a double-headed pencil's two ends count separately). */
  initialMoves: number;
  /**
   * Ends of double-headed pencils that are a trap at the start: blocked
   * (by a pencil, or for good by a rubber) while the other end is the way out.
   */
  trapEnds: number;
  /** Rubbers that block at least one pencil end. */
  blockingRubbers: number;
  /** Taped pairs whose two pencils would not have been free at the same time on their own. */
  linkedTapes: number;
}

/** For every pencil: the pencils lying in the path it uses (its direct blockers). */
export function blockerGraph(w: number, h: number, arrows: ArrowDef[], rubbers: readonly Rubber[] = [], holes: readonly PencilHole[] = []): Map<number, number[]> {
  return solve(w, h, arrows, rubbers, holes).blockers;
}

/** Pencils on a dependency cycle (or waiting on one). */
function findCycle(ids: number[], blockers: Map<number, number[]>): number[] {
  const state = new Map<number, number>(); // 1 visiting, 2 done
  const stack: number[] = [];
  let found: number[] = [];
  const visit = (id: number): boolean => {
    state.set(id, 1);
    stack.push(id);
    for (const b of blockers.get(id) ?? []) {
      const s = state.get(b) ?? 0;
      if (s === 1) {
        found = stack.slice(stack.indexOf(b));
        return true;
      }
      if (s === 0 && visit(b)) return true;
    }
    stack.pop();
    state.set(id, 2);
    return false;
  };
  for (const id of ids) if ((state.get(id) ?? 0) === 0 && visit(id)) break;
  return found;
}

export function analyzePuzzle(w: number, h: number, arrows: ArrowDef[], rubbers: readonly Rubber[] = [], holes: readonly PencilHole[] = []): PuzzleAnalysis {
  const n = arrows.length;
  const res = solve(w, h, arrows, rubbers, holes);
  const blockers = res.blockers;
  const blocks = new Map<number, number[]>(); // reverse: who I hold back
  for (const a of arrows) blocks.set(a.id, []);
  for (const [id, bs] of blockers) for (const b of bs) blocks.get(b)?.push(id);

  // Step-by-step solution, taking moves in the order they opened up (one
  // move per pencil or taped pair, whichever end opened first).
  const occ = buildOcc(w, h, arrows, rubbers);
  const left = new Map(arrows.map((a) => [a.id, a]));
  const queue: number[] = [];
  const queued = new Set<number>();
  const refresh = () => {
    for (const m of legalMoves(w, h, occ, left, holes)) {
      if (!queued.has(m.id)) {
        queue.push(m.id);
        queued.add(m.id);
      }
    }
  };
  refresh();
  const stages: number[] = [];
  let maxUnlock = 0;
  while (queue.length) {
    stages.push(queue.length);
    const id = queue.shift()!;
    const group = groupOf(left, left.get(id)!);
    vacate(w, occ, group);
    for (const g of group) left.delete(g.id);
    const before = queue.length;
    refresh();
    maxUnlock = Math.max(maxUnlock, queue.length - before);
  }

  // Depth: longest blocker chain (only meaningful when acyclic).
  const depthMemo = new Map<number, number>();
  const depthOf = (id: number, guard: number): number => {
    const m = depthMemo.get(id);
    if (m !== undefined) return m;
    if (guard > n) return 0;
    let d = 0;
    for (const b of blockers.get(id) ?? []) d = Math.max(d, 1 + depthOf(b, guard + 1));
    depthMemo.set(id, d);
    return d;
  };
  let depth = 0;
  for (const a of arrows) depth = Math.max(depth, depthOf(a.id, 0));

  // Bottleneck: how many pencils a blocked pencil holds back, directly or not.
  let bottleneck = 0;
  const startFree = new Set(res.initialFree);
  for (const a of arrows) {
    if (startFree.has(a.id)) continue;
    const seen = new Set<number>();
    const st = [...(blocks.get(a.id) ?? [])];
    while (st.length) {
      const x = st.pop()!;
      if (seen.has(x)) continue;
      seen.add(x);
      st.push(...(blocks.get(x) ?? []));
    }
    bottleneck = Math.max(bottleneck, seen.size);
  }

  let cells = 0;
  let bends = 0;
  let pairs = 0;
  let multiDeps = 0;
  const dirs = new Set<number>();
  for (const a of arrows) {
    cells += a.cells.length;
    bends += countBends(a);
    const b = blockers.get(a.id)?.length ?? 0;
    pairs += b;
    if (b >= 2) multiDeps++;
    dirs.add(a.dir);
  }
  const initialFree = res.initialFree.length;
  const forcedMoves = stages.filter((s) => s === 1).length;
  const avgAvailable = stages.length ? stages.reduce((x, y) => x + y, 0) / stages.length : 0;
  const a: PuzzleAnalysis = {
    solvable: res.solvable,
    cycle: res.solvable ? [] : findCycle([...left.keys()], blockers),
    arrowCount: n,
    occupancy: cells / (w * h),
    initialFree,
    initialFreePct: n ? initialFree / n : 0,
    waves: res.waves.length,
    depth,
    stages,
    avgAvailable,
    forcedMoves,
    forcedShare: stages.length ? forcedMoves / stages.length : 0,
    multiDeps,
    maxUnlock,
    bottleneckShare: n > 1 ? bottleneck / (n - 1) : 0,
    totalBends: bends,
    avgLength: n ? cells / n : 0,
    dirVariety: dirs.size,
    blockedPairs: pairs,
    structure: 'open',
    composition: composition(arrows),
    special: specialStats(w, h, arrows, rubbers, res.initialFree, stages[0] ?? 0),
    score: 0,
  };
  a.structure = classifyStructure(a);
  a.score = difficultyScore(a);
  return a;
}

function specialStats(w: number, h: number, arrows: ArrowDef[], rubbers: readonly Rubber[], initialFree: number[], initialMoves: number): SpecialStats {
  const occ = buildOcc(w, h, arrows, rubbers);
  const byId = new Map(arrows.map((a) => [a.id, a]));
  const free = new Set(initialFree);
  let double = 0;
  let tape = 0;
  let trapEnds = 0;
  let linkedTapes = 0;
  const blockingRubbers = new Set<number>();
  for (const a of arrows) {
    if (a.double) {
      double++;
      const ends = [memberCheck(w, h, occ, a, 0), memberCheck(w, h, occ, a, 1)];
      for (const e of ends) if (isRubberId(e.blockerId)) blockingRubbers.add(e.blockerId);
      // A trap: one end blocked while the other is (or will be) the way out.
      if (ends[0].free !== ends[1].free || ends.some((e) => isRubberId(e.blockerId))) trapEnds++;
    }
    if (a.tape !== undefined && a.tape > a.id && byId.has(a.tape)) {
      tape++;
      const p = byId.get(a.tape)!;
      // Linked: on its own, one of the two would be free at a different time.
      const solo = (x: ArrowDef) => {
        const o = occ.slice();
        for (const c of byId.get(x.tape!)!.cells) o[c.y * w + c.x] = -1;
        return memberCheck(w, h, o, x, 0).free;
      };
      if (solo(a) !== solo(p) || !free.has(a.id)) linkedTapes++;
    }
  }
  return { regular: arrows.length - double, double, rubber: rubbers.length, tape, initialMoves, trapEnds, blockingRubbers: blockingRubbers.size, linkedTapes };
}

/** The puzzle's dominant structure, read from its actual dependency graph. */
export function classifyStructure(a: PuzzleAnalysis): PuzzleStructure {
  if (a.initialFreePct >= 0.5 || a.depth <= 1) return 'open';
  const t = structureTraits(a);
  if (t.length >= 3) return 'mixed';
  if (a.initialFree === 1 && t.length <= 1) return 'single';
  if (t.length) return t[0];
  return a.initialFree <= 2 ? 'single' : 'chain';
}

/** Structural traits a puzzle shows, strongest signal first. */
export function structureTraits(a: Pick<PuzzleAnalysis, 'arrowCount' | 'depth' | 'forcedShare' | 'maxUnlock' | 'multiDeps' | 'bottleneckShare'>): PuzzleStructure[] {
  const n = a.arrowCount;
  const t: PuzzleStructure[] = [];
  if (a.bottleneckShare >= 0.4) t.push('bottleneck');
  if (a.forcedShare >= 0.5 && a.depth >= Math.max(4, Math.floor(n * 0.4))) t.push('chain');
  if (a.maxUnlock >= 3) t.push('branching');
  if (a.multiDeps >= Math.max(2, Math.floor(n * 0.3 + 0.5))) t.push('multi');
  return t;
}

/**
 * Difficulty score. Dependency depth, forced moves and scarce openings
 * dominate; size, occupancy and shape complexity add a little on top, so a
 * deep 5x5 can outrank a wide-open 10x10.
 */
export function difficultyScore(a: PuzzleAnalysis): number {
  const n = Math.max(1, a.arrowCount);
  // Special mechanics add decisions on top (zero on classic levels).
  const sp = a.special;
  const special = sp ? sp.trapEnds * 1.5 + sp.linkedTapes * 2 + sp.tape * 0.5 + sp.blockingRubbers * 1 + sp.rubber * 0.3 : 0;
  return (
    special +
    a.depth * 5 +
    a.forcedMoves * 2 +
    a.forcedShare * 12 +
    a.multiDeps * 1.5 +
    a.bottleneckShare * 6 -
    a.initialFree * 3 -
    a.initialFreePct * 18 -
    a.avgAvailable * 2 +
    n * 0.35 +
    a.occupancy * 6 +
    a.totalBends * 0.12 +
    a.dirVariety * 0.8
  );
}
