/**
 * Puzzle lab: an exact solver and metrics for hand-designed Pencil Out! boards.
 *
 * It reuses the game's own move rules (src/core/moves.ts), so every result
 * here matches what the game does. On top of them it models two candidate
 * rule changes, for research only:
 *
 *  - 'oneUseHoles': a hole closes after one pencil has gone through it.
 *  - 'nudge':       a blocked tap slides the pencil (or taped pair) forward
 *                   until it touches the blocker, and it stays there.
 *
 * Run the examples with: npx vite-node research/verifyExamples.ts
 */
import { buildOcc, checkMove, endsOf, groupOf, isRubberId, legalMoves, oriented, tipRay, type MoveCheck } from '../src/core/moves';
import { DX, DY, dirBetween, type ArrowDef, type Cell, type Dir, type End, type PencilHole, type Rubber } from '../src/core/types';

export type Rules = 'current' | 'oneUseHoles' | 'nudge';

/* ------------------------------------------------------------------ */
/* Board description (a small DSL so examples are easy to write)       */
/* ------------------------------------------------------------------ */

export interface PencilSpec {
  /** One capital letter; shown in the ASCII grid. */
  name: string;
  /** Tail cell. */
  at: [number, number];
  /** Steps from the tail to the head: U R D L. The last step is the head's direction. */
  path: string;
  double?: boolean;
  /** Name of the taped partner (give it on one of the two). */
  tape?: string;
}

export interface BoardSpec {
  title: string;
  w: number;
  h: number;
  /** Optional mask, top row first: '#' paper, '.' cut away. */
  mask?: string[];
  pencils: PencilSpec[];
  rubbers?: [number, number][];
  holes?: { in: [number, number]; out: [number, number] }[];
}

export interface Board {
  title: string;
  w: number;
  h: number;
  mask?: string[];
  arrows: ArrowDef[];
  rubbers: Rubber[];
  holes: PencilHole[];
  names: string[];
}

const STEP: Record<string, Dir> = { U: 0, R: 1, D: 2, L: 3 };

export function build(spec: BoardSpec): Board {
  const names = spec.pencils.map((p) => p.name);
  const arrows: ArrowDef[] = spec.pencils.map((p, id) => {
    const cells: Cell[] = [{ x: p.at[0], y: p.at[1] }];
    for (const s of p.path) {
      const d = STEP[s];
      if (d === undefined) throw new Error(`${spec.title}: bad step ${s} in ${p.name}`);
      const last = cells[cells.length - 1];
      cells.push({ x: last.x + DX[d], y: last.y + DY[d] });
    }
    return { id, cells, dir: STEP[p.path[p.path.length - 1]], color: id, double: p.double || undefined };
  });
  for (const p of spec.pencils) {
    if (!p.tape) continue;
    const a = arrows[names.indexOf(p.name)];
    const b = arrows[names.indexOf(p.tape)];
    if (!b) throw new Error(`${spec.title}: tape partner ${p.tape} missing`);
    a.tape = b.id;
    b.tape = a.id;
  }
  const rubbers = (spec.rubbers ?? []).map(([x, y], i) => ({ id: 1000 + i, x, y, w: 1, h: 1 }));
  const holes = (spec.holes ?? []).map((h) => ({ entrance: { x: h.in[0], y: h.in[1] }, exit: { x: h.out[0], y: h.out[1] } }));
  const board: Board = { title: spec.title, w: spec.w, h: spec.h, mask: spec.mask, arrows, rubbers, holes, names };
  const problems = boardErrors(board);
  if (problems.length) throw new Error(`${spec.title}: ${problems.join('; ')}`);
  return board;
}

function boardErrors(b: Board): string[] {
  const out: string[] = [];
  const seen = new Map<string, string>();
  const put = (c: Cell, who: string) => {
    if (c.x < 0 || c.y < 0 || c.x >= b.w || c.y >= b.h) out.push(`${who} off the board at ${c.x},${c.y}`);
    else if (b.mask && b.mask[c.y][c.x] !== '#') out.push(`${who} on cut-away paper at ${c.x},${c.y}`);
    const k = `${c.x},${c.y}`;
    if (seen.has(k)) out.push(`${who} overlaps ${seen.get(k)} at ${k}`);
    seen.set(k, who);
  };
  b.arrows.forEach((a) => a.cells.forEach((c) => put(c, b.names[a.id])));
  b.rubbers.forEach((r) => put({ x: r.x, y: r.y }, 'rubber'));
  b.holes.forEach((h, i) => { put(h.entrance, `hole ${i + 1} in`); put(h.exit, `hole ${i + 1} out`); });
  for (const a of b.arrows) {
    if (a.cells.length < 2) out.push(`${b.names[a.id]} is shorter than 2 cells`);
    const keys = new Set(a.cells.map((c) => `${c.x},${c.y}`));
    if (keys.size !== a.cells.length) out.push(`${b.names[a.id]} crosses itself`);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* ASCII rendering: two characters per cell                            */
/* ------------------------------------------------------------------ */

const HEAD = ['^', '>', 'v', '<'];

export function ascii(b: Board, arrows: readonly ArrowDef[] = b.arrows, holes: readonly PencilHole[] = b.holes): string {
  const grid: string[][] = Array.from({ length: b.h }, (_, y) =>
    Array.from({ length: b.w }, (_, x) => (b.mask && b.mask[y][x] !== '#' ? '  ' : ' .')));
  for (const r of b.rubbers) grid[r.y][r.x] = '##';
  b.holes.forEach((h, i) => {
    const open = holes.includes(h);
    grid[h.entrance.y][h.entrance.x] = open ? `${i + 1}o` : ' x';
    grid[h.exit.y][h.exit.x] = open ? `${i + 1}*` : ' x';
  });
  for (const a of arrows) {
    const n = b.names[a.id];
    a.cells.forEach((c) => { grid[c.y][c.x] = n.toLowerCase() + " "; });
    const head = a.cells[a.cells.length - 1];
    grid[head.y][head.x] = n + HEAD[a.dir];
    if (a.double) {
      const t = a.cells[0];
      grid[t.y][t.x] = n + HEAD[dirBetween(a.cells[1], a.cells[0])];
    }
  }
  const cols = '   ' + Array.from({ length: b.w }, (_, x) => String(x).padStart(2)).join(' ');
  return [cols, ...grid.map((row, y) => String(y).padStart(2) + ' ' + row.join(' '))].join('\n');
}

/* ------------------------------------------------------------------ */
/* State and moves                                                     */
/* ------------------------------------------------------------------ */

export interface State {
  arrows: Map<number, ArrowDef>;
  /** Holes still open (all of them under the current rules). */
  holes: PencilHole[];
}

export interface Action {
  id: number;
  end: End;
}

export function initial(b: Board): State {
  return { arrows: new Map(b.arrows.map((a) => [a.id, a])), holes: b.holes.slice() };
}

/** One tap target per pencil end; a taped pair is listed once per pencil (both are tappable). */
export function actions(s: State): Action[] {
  const out: Action[] = [];
  for (const a of s.arrows.values()) for (const end of endsOf(a)) out.push({ id: a.id, end });
  return out;
}

export function check(b: Board, s: State, act: Action): MoveCheck {
  const occ = buildOcc(b.w, b.h, s.arrows.values(), b.rubbers);
  return checkMove(b.w, b.h, occ, s.arrows, act.id, act.end, s.holes)!;
}

export function label(b: Board, act: Action, s?: State): string {
  const a = (s?.arrows.get(act.id)) ?? b.arrows[act.id];
  const n = b.names[act.id];
  const dir = act.end === 0 ? a.dir : dirBetween(a.cells[1], a.cells[0]);
  const arrow = '↑→↓←'[dir];
  return a.double ? `${n}${arrow}` : n;
}

/** Applies a tap. Returns the new state, or null when nothing changes (a failed tap). */
export function apply(b: Board, s: State, act: Action, rules: Rules): State | null {
  const mc = check(b, s, act);
  const a = s.arrows.get(act.id)!;
  const group = groupOf(s.arrows, a);
  if (mc.free) {
    const arrows = new Map(s.arrows);
    for (const g of group) arrows.delete(g.id);
    let holes = s.holes;
    if (rules === 'oneUseHoles') {
      const used = mc.members.map((m) => m.transit).filter(Boolean);
      holes = s.holes.filter((h) => !used.some((t) => t!.entrance.x === h.entrance.x && t!.entrance.y === h.entrance.y));
    }
    return { arrows, holes };
  }
  if (rules !== 'nudge') return null;
  const k = Math.min(...mc.members.map((m) => m.freeSteps));
  if (k <= 0) return null;
  const arrows = new Map(s.arrows);
  for (const m of mc.members) {
    const p = s.arrows.get(m.id)!;
    const o = oriented(p, m.end);
    const ray = tipRay(b.w, b.h, p, m.end);
    const path = [...o.cells, ...ray.slice(0, k)];
    let cells = path.slice(path.length - o.cells.length);
    if (m.end === 1) cells = cells.reverse();
    const dir = dirBetween(cells[cells.length - 2], cells[cells.length - 1]);
    arrows.set(m.id, { ...p, cells, dir });
  }
  return { arrows, holes: s.holes };
}

export function key(s: State, rules: Rules): string {
  const ids = [...s.arrows.keys()].sort((x, y) => x - y);
  const body = rules === 'nudge'
    ? ids.map((id) => id + ':' + s.arrows.get(id)!.cells.map((c) => c.x + '.' + c.y).join('-')).join('|')
    : ids.join(',');
  return body + '/' + s.holes.map((h) => h.entrance.x + '.' + h.entrance.y).join(',');
}

/* ------------------------------------------------------------------ */
/* Exhaustive search                                                   */
/* ------------------------------------------------------------------ */

export interface SearchResult {
  solvable: boolean;
  states: number;
  /** States reachable with pencils left and no way to finish. */
  deadStates: number;
  /** Reachable states where some successful move loses the level (a real decision). */
  decisionStates: number;
  /** Fraction of successful first moves from the start that still allow a win. */
  safeFirstMoves: [number, number];
  /** A shortest winning sequence (in successful taps). */
  solution: Action[];
  truncated: boolean;
}

export function search(b: Board, rules: Rules, limit = 300_000): SearchResult {
  const start = initial(b);
  const win = new Map<string, boolean>();
  const next = new Map<string, { act: Action; to: State }[]>();
  const states = new Map<string, State>();
  let truncated = false;
  // Forward exploration.
  const queue: State[] = [start];
  states.set(key(start, rules), start);
  while (queue.length) {
    const s = queue.shift()!;
    const ks = key(s, rules);
    const outs: { act: Action; to: State }[] = [];
    const seenGroup = new Set<string>();
    for (const act of actions(s)) {
      const to = apply(b, s, act, rules);
      if (!to) continue;
      const kt = key(to, rules);
      // Taping both pencils of a pair gives the same move; keep one.
      const g = `${act.end}:${kt}`;
      if (seenGroup.has(kt) && rules !== 'nudge') continue;
      seenGroup.add(kt);
      void g;
      outs.push({ act, to });
      if (!states.has(kt)) {
        if (states.size >= limit) { truncated = true; continue; }
        states.set(kt, to);
        queue.push(to);
      }
    }
    next.set(ks, outs);
  }
  // Backward: a state wins when it is empty or some move leads to a winning state.
  const memo = (k: string, s: State, stack: Set<string>): boolean => {
    if (win.has(k)) return win.get(k)!;
    if (s.arrows.size === 0) { win.set(k, true); return true; }
    if (stack.has(k)) return false; // cycles only exist under 'nudge'; a cycle alone never wins
    stack.add(k);
    let ok = false;
    for (const { to } of next.get(k) ?? []) {
      const kt = key(to, rules);
      if (memo(kt, states.get(kt) ?? to, stack)) { ok = true; break; }
    }
    stack.delete(k);
    win.set(k, ok);
    return ok;
  };
  for (const [k, s] of states) memo(k, s, new Set());
  let dead = 0;
  let decisions = 0;
  for (const [k, s] of states) {
    if (s.arrows.size && !win.get(k)) dead++;
    if (win.get(k)) {
      const outs = next.get(k) ?? [];
      if (outs.some(({ to }) => !win.get(key(to, rules)))) decisions++;
    }
  }
  const firstOuts = next.get(key(start, rules)) ?? [];
  const safe = firstOuts.filter(({ to }) => win.get(key(to, rules))).length;
  // Shortest solution by BFS over winning states.
  const solution: Action[] = [];
  if (win.get(key(start, rules))) {
    const prev = new Map<string, { from: string; act: Action }>();
    const q = [key(start, rules)];
    const seen = new Set(q);
    let goal = '';
    while (q.length && !goal) {
      const k = q.shift()!;
      for (const { act, to } of next.get(k) ?? []) {
        const kt = key(to, rules);
        if (seen.has(kt) || !win.get(kt)) continue;
        seen.add(kt);
        prev.set(kt, { from: k, act });
        if (to.arrows.size === 0) { goal = kt; break; }
        q.push(kt);
      }
    }
    for (let k = goal; prev.has(k); k = prev.get(k)!.from) solution.unshift(prev.get(k)!.act);
  }
  return {
    solvable: !!win.get(key(start, rules)), states: states.size, deadStates: dead, decisionStates: decisions,
    safeFirstMoves: [safe, firstOuts.length], solution, truncated,
  };
}

/* ------------------------------------------------------------------ */
/* Perception metrics for the current (monotone) rules                 */
/* ------------------------------------------------------------------ */

export type TrapKind = 'far' | 'remote' | 'tape' | 'otherEnd' | 'holeDetour' | 'rubberBehind';

export interface Classified {
  act: Action;
  free: boolean;
  /** Cells a careful player must look at to decide (tip to blocker, or to the edge). */
  scan: number;
  traps: TrapKind[];
}

/**
 * Sorts every tap target into free or blocked, and names why a blocked one
 * looks free at a glance:
 *  - far:          the first 3+ cells are clear; the blocker is a long way off.
 *  - remote:       blocked after a hole, somewhere else on the board.
 *  - holeDetour:   the straight line is clear, but a hole on it sends the pencil to a blocked exit.
 *  - tape:         this pencil is clear, its taped partner is not.
 *  - otherEnd:     double-headed, and the other end is the free one.
 *  - rubberBehind: blocked only by a rubber (permanently: never worth tapping).
 */
export function classify(b: Board, s: State): Classified[] {
  const occ = buildOcc(b.w, b.h, s.arrows.values(), b.rubbers);
  const out: Classified[] = [];
  for (const act of actions(s)) {
    const mc = checkMove(b.w, b.h, occ, s.arrows, act.id, act.end, s.holes)!;
    const me = mc.members.find((m) => m.id === act.id)!;
    const others = mc.members.filter((m) => m.id !== act.id);
    const scan = mc.members.reduce((t, m) => t + (m.free ? m.distanceToEdge : m.freeSteps + 1), 0);
    const traps: TrapKind[] = [];
    if (!mc.free) {
      if (me.free && others.some((m) => !m.free)) traps.push('tape');
      for (const m of mc.members) {
        if (m.free) continue;
        if (m.transit?.blockedAtExit) {
          // Would the straight line (ignoring the hole) have been clear?
          const straight = tipRay(b.w, b.h, s.arrows.get(m.id)!, m.end);
          const clear = straight.every((c) => { const v = occ[c.y * b.w + c.x]; return v === -1 || v === m.id; });
          traps.push(clear ? 'holeDetour' : 'remote');
        } else if (m.freeSteps >= 3) traps.push('far');
        if (isRubberId(m.blockerId)) traps.push('rubberBehind');
      }
      const a = s.arrows.get(act.id)!;
      if (a.double && checkMove(b.w, b.h, occ, s.arrows, act.id, act.end === 0 ? 1 : 0, s.holes)!.free) traps.push('otherEnd');
    }
    out.push({ act, free: mc.free, scan, traps: [...new Set(traps)] });
  }
  return out;
}

export interface Profile {
  pencils: number;
  /** Per step of the solution: tap targets, free ones, and plausible traps. */
  steps: { targets: number; free: number; traps: number; scanToFind: number }[];
  /** Mean share of tap targets that are free. */
  freeShare: number;
  /** Mean number of free moves at each step. */
  meanFree: number;
  /** Steps with exactly one free move (forced). */
  forced: number;
  /** Plausible-but-wrong taps summed over the solution. */
  traps: number;
  trapKinds: Record<string, number>;
  /** Expected cells scanned to find a free move, checking targets in random order. */
  meanScan: number;
  /** Most distinct dependency levels (longest chain of 'must wait for'). */
  depth: number;
}

function expectedScanToFind(cs: Classified[]): number {
  // Random order without replacement: E[cost] = sum over blocked of P(checked before first free) * cost + mean free cost.
  const free = cs.filter((c) => c.free);
  const blocked = cs.filter((c) => !c.free);
  if (!free.length) return Infinity;
  const pBefore = 1 / (free.length + 1);
  const freeCost = free.reduce((t, c) => t + c.scan, 0) / free.length;
  return blocked.reduce((t, c) => t + pBefore * c.scan, 0) + freeCost;
}

export function profile(b: Board): Profile {
  let s = initial(b);
  const steps: Profile['steps'] = [];
  const trapKinds: Record<string, number> = {};
  let depth = 0;
  while (s.arrows.size) {
    const cs = classify(b, s);
    const free = cs.filter((c) => c.free);
    if (!free.length) break;
    const trapped = cs.filter((c) => !c.free && c.traps.some((t) => t !== 'rubberBehind' || c.traps.length > 1));
    for (const c of cs) for (const t of c.traps) trapKinds[t] = (trapKinds[t] ?? 0) + 1;
    steps.push({ targets: cs.length, free: free.length, traps: trapped.length, scanToFind: expectedScanToFind(cs) });
    // Remove every currently free group at once: one "wave" of the dependency structure.
    depth++;
    const arrows = new Map(s.arrows);
    let holes = s.holes;
    for (const c of free) {
      const a = s.arrows.get(c.act.id);
      if (!a) continue;
      for (const g of groupOf(s.arrows, a)) arrows.delete(g.id);
    }
    // For the per-step profile we take one move at a time; the wave count is the depth.
    s = { arrows, holes };
  }
  // Per-move profile along a greedy solution (lowest id first).
  s = initial(b);
  const perMove: Profile['steps'] = [];
  while (s.arrows.size) {
    const cs = classify(b, s);
    const free = cs.filter((c) => c.free);
    if (!free.length) break;
    perMove.push({
      targets: cs.length, free: new Set(free.map((c) => groupKey(s, c.act.id))).size,
      traps: cs.filter((c) => !c.free && c.traps.some((t) => t !== 'rubberBehind')).length,
      scanToFind: expectedScanToFind(cs),
    });
    s = apply(b, s, free[0].act, 'current')!;
  }
  const n = perMove.length || 1;
  return {
    pencils: b.arrows.length,
    steps: perMove,
    freeShare: perMove.reduce((t, x) => t + x.free / x.targets, 0) / n,
    meanFree: perMove.reduce((t, x) => t + x.free, 0) / n,
    forced: perMove.filter((x) => x.free === 1).length,
    traps: perMove.reduce((t, x) => t + x.traps, 0),
    trapKinds,
    meanScan: perMove.reduce((t, x) => t + x.scanToFind, 0) / n,
    depth,
  };
}

function groupKey(s: State, id: number): number {
  const a = s.arrows.get(id)!;
  return a.tape !== undefined && s.arrows.has(a.tape) ? Math.min(id, a.tape) : id;
}

/** Initial free moves, as labels (a taped pair is shown as A+B). */
export function freeLabels(b: Board, s: State = initial(b)): string[] {
  const occ = buildOcc(b.w, b.h, s.arrows.values(), b.rubbers);
  return legalMoves(b.w, b.h, occ, s.arrows, s.holes).map((m) => {
    const a = s.arrows.get(m.id)!;
    const p = a.tape !== undefined ? s.arrows.get(a.tape) : undefined;
    return p ? `${b.names[Math.min(a.id, p.id)]}+${b.names[Math.max(a.id, p.id)]}` : label(b, m, s);
  });
}

/** True when the straight line from the tip (ignoring holes) hits a pencil or rubber. */
export function tipRayStraightBlocked(b: Board, s: State, act: Action): boolean {
  const occ = buildOcc(b.w, b.h, s.arrows.values(), b.rubbers);
  const a = s.arrows.get(act.id)!;
  return groupOf(s.arrows, a).some((m) => tipRay(b.w, b.h, m, m.id === act.id ? act.end : 0)
    .some((c) => { const v = occ[c.y * b.w + c.x]; return v !== -1 && v !== m.id; }));
}
