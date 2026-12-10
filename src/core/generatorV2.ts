import {
  DIFFICULTY_PROFILES,
  DifficultyProfile,
  GLOBAL_SEED,
  LEVEL_PLAN,
  MASTER_EASE_EVERY,
  PALETTE,
  RAMP_IN_LEVELS,
  ProfileName,
  PuzzleStructure,
  STRUCTURE_WEIGHTS,
  themeIndexForLevel,
} from '../config';
import { PuzzleAnalysis, analyzePuzzle, structureTraits } from './analysis';
import { DifficultyParams, getDifficulty, isBreather } from './difficulty';
import { generateLevelV1 } from './generatorV1';
import { Grid, arrowGeometryErrors, puzzleGeometryErrors, rayCells } from './grid';
import { solve } from './solver';
import { Rng, hashString } from './rng';
import { TUTORIAL_LEVELS } from './tutorialLevels';
import { ArrowDef, Cell, DX, DY, Dir, LevelData, PuzzleMetrics, dirBetween } from './types';

/**
 * FROZEN: generator version 2, exactly as released in build v1.01.
 *
 * Players who reached levels on v2 keep these layouts for those levels (see
 * SaveManager.generatorVersionFor), so nothing in this file may change:
 * tests/golden-v2.json checks every one of the first 1000 levels against it.
 * It still reads the shared difficulty config (profiles, level plan,
 * structure weights); v3 adds its own settings instead of editing those.
 *
 * Dependency-driven reverse construction; see generator.ts for the approach.
 */
const V2 = 2;
const MAX_ATTEMPTS = 14;

function levelSeed(level: number, attempt: number): number {
  return hashString(`${GLOBAL_SEED}|v${V2}|level|${level}|attempt|${attempt}`);
}

// ------------------------------------------------------------------ plan

interface LevelPlan {
  profile: ProfileName;
  structure: PuzzleStructure;
  breather: boolean;
  tighten: number;
}

const PROFILE_ORDER: ProfileName[] = ['tutorial', 'easy', 'medium', 'hard', 'expert', 'master'];

/** Which difficulty profile and puzzle structure a level is generated for. */
function planFor(level: number): LevelPlan {
  const idx = LEVEL_PLAN.findIndex((e) => level >= e.from && level <= e.to);
  const entry = LEVEL_PLAN[idx < 0 ? LEVEL_PLAN.length - 1 : idx];
  let profile = entry.profile;
  let tighten = entry.tighten ?? 0;
  const breather = isBreather(level);
  // Ramp in: the first levels of a harder range stay on the previous profile, pushed harder.
  const prev = idx > 0 ? LEVEL_PLAN[idx - 1] : null;
  if (prev && level - entry.from < RAMP_IN_LEVELS && PROFILE_ORDER.indexOf(prev.profile) < PROFILE_ORDER.indexOf(profile)) {
    profile = prev.profile;
    tighten = (prev.tighten ?? 0) + 1 + (level - entry.from) * 0.5;
  }
  if (profile === 'master' && level % MASTER_EASE_EVERY === 0) profile = 'expert';
  if (breather) profile = PROFILE_ORDER[Math.max(1, PROFILE_ORDER.indexOf(profile) - 1)];
  const rng = new Rng(hashString(`${GLOBAL_SEED}|v${V2}|structure|${level}`));
  let structure = rng.pick(entry.structures);
  if (breather && (structure === 'mixed' || structure === 'single')) structure = 'chain';
  return { profile, structure, breather, tighten: breather ? 0 : tighten };
}

/** Opening and depth targets in absolute numbers for a board of n pencils. */
function profileTargets(prof: DifficultyProfile, n: number): { open: [number, number]; depth: [number, number] } {
  let open: [number, number];
  if (prof.openings.count) open = [prof.openings.count[0], prof.openings.count[1]];
  else {
    const [lo, hi] = prof.openings.pct!;
    // Round to the nearest whole pencil (integer-exact: n is small).
    open = [Math.max(1, Math.floor(lo * n + 0.5)), Math.max(1, Math.floor(hi * n + 0.5))];
  }
  open[0] = Math.min(open[0], n);
  open[1] = Math.max(open[0], Math.min(open[1], n));
  // A chain can be at most n-1 deep; ask a little less than that at most.
  const cap = Math.max(0, n - 2);
  const depth: [number, number] = [Math.min(prof.depth[0], cap), Math.max(Math.min(prof.depth[0], cap), prof.depth[1])];
  return { open, depth };
}

// ------------------------------------------------------------------ construction

interface Build {
  w: number;
  h: number;
  grid: Grid;
  arrows: ArrowDef[];
  /** cell -> pencils whose escape ray passes over it */
  rayOwners: number[][];
  /** id -> pencils lying in its ray (its blockers) */
  blockers: number[][];
  /** id -> pencils it blocks */
  blocks: number[][];
}

interface Candidate {
  cells: Cell[];
  dir: Dir;
  /** Pencils the new pencil would block. */
  covers: number[];
  /** Cells between its head and the edge (0 = it can never be blocked). */
  rayLen: number;
  score: number;
}

const ALL_DIRS: Dir[] = [0, 1, 2, 3];

function growShape(rng: Rng, b: Build, p: DifficultyParams, head: number): Candidate | null {
  const { w, h, grid } = b;
  const hx = head % w;
  const hy = (head - hx) / w;
  for (const dir of rng.shuffle(ALL_DIRS.slice())) {
    // The path out in front of the head must be clear of every placed pencil.
    let clear = true;
    const ray = new Set<number>();
    let x = hx + DX[dir];
    let y = hy + DY[dir];
    while (x >= 0 && y >= 0 && x < w && y < h) {
      if (grid.get(x, y) !== -1) {
        clear = false;
        break;
      }
      ray.add(y * w + x);
      x += DX[dir];
      y += DY[dir];
    }
    if (!clear) continue;
    const bx = hx - DX[dir];
    const by = hy - DY[dir];
    if (!grid.inBounds(bx, by) || grid.get(bx, by) !== -1) continue;

    const r = rng.next();
    const target = p.minLen + Math.floor((0.4 * r + 0.6 * r * r) * (p.maxLen - p.minLen + 1));
    const used = new Set<number>([hy * w + hx, by * w + bx]);
    const cells: Cell[] = [{ x: hx, y: hy }, { x: bx, y: by }];
    let cx = bx;
    let cy = by;
    let travel: Dir = dir;
    let lastTurnAt = -10;
    while (cells.length < target) {
      const wantTurn = rng.chance(p.turnChance) && cells.length - lastTurnAt > 1;
      const perp: Dir[] = rng.chance(0.5)
        ? [((travel + 1) % 4) as Dir, ((travel + 3) % 4) as Dir]
        : [((travel + 3) % 4) as Dir, ((travel + 1) % 4) as Dir];
      const options: Dir[] = wantTurn ? [...perp, travel] : [travel, ...perp];
      let grown = false;
      for (const t of options) {
        const nx = cx - DX[t];
        const ny = cy - DY[t];
        if (!grid.inBounds(nx, ny)) continue;
        const k = ny * w + nx;
        if (grid.get(nx, ny) !== -1 || used.has(k) || ray.has(k)) continue;
        if (t !== travel) lastTurnAt = cells.length;
        cells.push({ x: nx, y: ny });
        used.add(k);
        cx = nx;
        cy = ny;
        travel = t;
        grown = true;
        break;
      }
      if (!grown) break;
    }
    if (cells.length < p.minLen) continue;
    cells.reverse(); // tail first
    const covers: number[] = [];
    for (const c of cells) for (const o of b.rayOwners[c.y * w + c.x]) if (!covers.includes(o)) covers.push(o);
    return { cells, dir, covers, rayLen: ray.size, score: 0 };
  }
  return null;
}

/** Longest dependency chain if a new free pencil were to block `covers`. */
function depthWith(b: Build, covers: number[]): number {
  const n = b.arrows.length;
  const memo = new Int16Array(n).fill(-1);
  const coverSet = new Set(covers);
  const depth = (id: number): number => {
    if (memo[id] >= 0) return memo[id];
    let d = coverSet.has(id) ? 1 : 0;
    for (const x of b.blockers[id]) d = Math.max(d, 1 + depth(x));
    memo[id] = d;
    return d;
  };
  let best = 0;
  for (let i = 0; i < n; i++) best = Math.max(best, depth(i));
  return best;
}

/** How many pencils end up waiting (directly or not) on the new pencil. */
function downstream(b: Build, covers: number[]): number {
  const seen = new Set<number>();
  const stack = covers.slice();
  while (stack.length) {
    const x = stack.pop()!;
    if (seen.has(x)) continue;
    seen.add(x);
    stack.push(...b.blocks[x]);
  }
  return seen.size;
}

function scoreCandidate(rng: Rng, b: Build, c: Candidate, p: DifficultyParams, prof: DifficultyProfile, st: PuzzleStructure, baseDepth: number, ideal: number): number {
  const wts = STRUCTURE_WEIGHTS[st];
  let freeCovered = 0;
  let multi = 0;
  for (const o of c.covers) {
    if (b.blockers[o].length === 0) freeCovered++;
    else multi++;
  }
  const n = b.arrows.length + 1;
  // Net change in openings: the new pencil is free, each covered free one closes.
  const closes = freeCovered - 1;
  const depthGain = c.covers.length ? depthWith(b, c.covers) - baseDepth : 0;
  const down = downstream(b, c.covers);
  const over = Math.max(0, c.cells.length - ideal);
  let bends = 0;
  for (let i = 2; i < c.cells.length; i++) {
    const ax = c.cells[i - 1].x - c.cells[i - 2].x;
    const bx = c.cells[i].x - c.cells[i - 1].x;
    const ay = c.cells[i - 1].y - c.cells[i - 2].y;
    const by = c.cells[i].y - c.cells[i - 1].y;
    if (ax !== bx || ay !== by) bends++;
  }
  // A pencil with no room in front of its head stays an opening for good;
  // one with a single cell of room is hard to cover later.
  const unblockable = c.rayLen === 0 ? 1.6 : c.rayLen === 1 ? 0.5 : 0;
  return (
    wts.open * prof.closeOpenings * (closes - unblockable) +
    wts.chain * depthGain * (prof.closeOpenings > 0 ? 1 : 0.3) +
    wts.multi * Math.min(multi, 2) +
    wts.branch * Math.max(0, freeCovered - 1) +
    (wts.bottle * 4 * down) / n +
    c.covers.length * p.blockWeight * 0.25 -
    over * 1.2 +
    bends * 0.3 +
    rng.next() * 1.2
  );
}

function place(b: Build, c: Candidate): ArrowDef {
  const a: ArrowDef = { id: b.arrows.length, cells: c.cells, dir: c.dir, color: 0 };
  b.arrows.push(a);
  b.grid.place(a);
  b.blockers.push([]);
  b.blocks.push(c.covers.slice());
  for (const o of c.covers) b.blockers[o].push(a.id);
  for (const r of rayCells(b.w, b.h, a)) b.rayOwners[r.y * b.w + r.x].push(a.id);
  return a;
}

function buildCandidate(rng: Rng, p: DifficultyParams, prof: DifficultyProfile, st: PuzzleStructure, occTarget: number): ArrowDef[] {
  const { width: w, height: h } = p;
  const b: Build = {
    w,
    h,
    grid: new Grid(w, h),
    arrows: [],
    rayOwners: Array.from({ length: w * h }, () => []),
    blockers: [],
    blocks: [],
  };
  const targetCells = Math.floor(w * h * occTarget);
  const ideal = (occTarget * w * h) / ((p.minArrows + p.maxArrows) / 2);
  // How often a new head is aimed into a free pencil's open path.
  const aim = prof.closeOpenings <= 0 ? 0.15 : Math.min(0.85, 0.35 + prof.closeOpenings * 0.14);
  let filled = 0;
  let failures = 0;
  let depth = 0;
  while (b.arrows.length < p.maxArrows && filled < targetCells && failures < 6) {
    const empties: number[] = [];
    for (let i = 0; i < w * h; i++) if (b.grid.occ[i] === -1) empties.push(i);
    if (empties.length < p.minLen) break;
    // Open path cells of currently free pencils.
    const aimCells: number[] = [];
    for (const a of b.arrows) {
      if (b.blockers[a.id].length) continue;
      for (const r of rayCells(w, h, a)) aimCells.push(r.y * w + r.x);
    }
    let best: Candidate | null = null;
    for (let k = 0; k < p.candidates; k++) {
      const head = aimCells.length && rng.chance(aim) ? rng.pick(aimCells) : rng.pick(empties);
      const c = growShape(rng, b, p, head);
      if (!c) continue;
      c.score = scoreCandidate(rng, b, c, p, prof, st, depth, ideal);
      if (!best || c.score > best.score) best = c;
    }
    if (!best) {
      failures++;
      continue;
    }
    failures = 0;
    place(b, best);
    filled += best.cells.length;
    if (best.covers.length) depth = depthWith(b, []);
  }
  return b.arrows;
}

/**
 * Drops free pencils that give the player nothing to work out while the board
 * has more openings than the profile wants and stays full enough: ones that
 * hold nothing back, or whose every blockee is also held by another pencil
 * (so removing them opens nothing new). Removing a pencil only frees space,
 * so the puzzle stays solvable.
 */
function trimFreebies(w: number, h: number, arrows: ArrowDef[], maxOpen: number, minCells: number, minArrows: number): ArrowDef[] {
  let list = arrows;
  for (;;) {
    const occ = new Int16Array(w * h).fill(-1);
    for (const a of list) for (const c of a.cells) occ[c.y * w + c.x] = a.id;
    const blockersOf: number[][] = list.map(() => []);
    for (const a of list) {
      for (const r of rayCells(w, h, a)) {
        const v = occ[r.y * w + r.x];
        if (v !== -1 && !blockersOf[a.id].includes(v)) blockersOf[a.id].push(v);
      }
    }
    const free = list.filter((a) => blockersOf[a.id].length === 0);
    /** Would removing `id` leave every pencil it blocks still blocked? */
    const redundant = (id: number) => list.every((b) => !blockersOf[b.id].includes(id) || blockersOf[b.id].length >= 2);
    if (free.length <= maxOpen || list.length <= minArrows) return list;
    let cells = 0;
    for (const a of list) cells += a.cells.length;
    // Shortest freebie first: it costs the least fill.
    const loose = free.filter((a) => redundant(a.id)).sort((a, b) => a.cells.length - b.cells.length || a.id - b.id);
    const drop = loose.find((a) => cells - a.cells.length >= minCells);
    if (!drop) return list;
    list = list.filter((a) => a !== drop).map((a, i) => ({ ...a, id: i }));
  }
}

/**
 * Closes surplus openings by growing an existing pencil's tail (one or two
 * cells) into a free pencil's path. Unlike placing a new pencil, this adds no
 * new opening. The head and direction never change, a tail never enters its
 * own path, and an extension is refused if it would create a circular wait,
 * so the puzzle stays solvable.
 */
function closeOpenings(rng: Rng, w: number, h: number, arrows: ArrowDef[], maxOpen: number, maxLen: number): ArrowDef[] {
  const list = arrows.map((a) => ({ ...a, cells: a.cells.slice() }));
  const N = [0, 1, 2, 3];
  for (let pass = 0; pass < list.length * 2; pass++) {
    const occ = new Int16Array(w * h).fill(-1);
    for (const a of list) for (const c of a.cells) occ[c.y * w + c.x] = a.id;
    const rays = list.map((a) => rayCells(w, h, a).map((r) => r.y * w + r.x));
    const owners: number[][] = Array.from({ length: w * h }, () => []);
    rays.forEach((r, id) => r.forEach((k) => owners[k].push(id)));
    const blockers = rays.map((r) => {
      const out: number[] = [];
      for (const k of r) if (occ[k] !== -1 && !out.includes(occ[k])) out.push(occ[k]);
      return out;
    });
    const free = list.filter((a) => blockers[a.id].length === 0);
    if (free.length <= maxOpen) break;
    /** Does `x` wait (directly or not) on `y`? */
    const waitsOn = (x: number, y: number): boolean => {
      const seen = new Set<number>();
      const st = [x];
      while (st.length) {
        const v = st.pop()!;
        if (v === y) return true;
        if (seen.has(v)) continue;
        seen.add(v);
        st.push(...blockers[v]);
      }
      return false;
    };
    /** Can pencil `x` own cell `k` without a cycle or blocking itself? */
    const okCell = (x: number, k: number) => occ[k] === -1 && !rays[x].includes(k) && owners[k].every((o) => o !== x && !waitsOn(x, o));
    let done = false;
    for (const y of rng.shuffle(free.slice())) {
      for (const r of rays[y.id]) {
        const rx = r % w;
        const ry = (r - rx) / w;
        for (const d of N) {
          // One step: the cell next to r is some pencil's tail.
          const tx = rx + DX[d];
          const ty = ry + DY[d];
          if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
          const t = occ[ty * w + tx];
          if (t !== -1 && t !== y.id) {
            const x = list[t];
            const tail = x.cells[0];
            if (tail.x === tx && tail.y === ty && x.cells.length < maxLen && okCell(t, r)) {
              x.cells.unshift({ x: rx, y: ry });
              done = true;
              break;
            }
          }
          // Two steps: an empty cell between r and a tail.
          if (t !== -1) continue;
          const mid = ty * w + tx;
          for (const d2 of N) {
            const ux = tx + DX[d2];
            const uy = ty + DY[d2];
            if (ux < 0 || uy < 0 || ux >= w || uy >= h || (ux === rx && uy === ry)) continue;
            const u = occ[uy * w + ux];
            if (u === -1 || u === y.id) continue;
            const x = list[u];
            const tail = x.cells[0];
            if (tail.x !== ux || tail.y !== uy || x.cells.length + 1 >= maxLen) continue;
            if (!okCell(u, mid) || !okCell(u, r)) continue;
            x.cells.unshift({ x: rx, y: ry }, { x: tx, y: ty });
            done = true;
            break;
          }
          if (done) break;
        }
        if (done) break;
      }
      if (done) break;
    }
    if (!done) break;
  }
  return list;
}

/**
 * Turns surplus free pencils round (same cells, head and tail swapped) so they
 * face into the board and wait on something. Everything they held back stays
 * held back, since their cells don't move. A flip is kept only if the shape is
 * still valid and the solver still clears the board.
 */
function flipOpenings(rng: Rng, w: number, h: number, arrows: ArrowDef[], maxOpen: number): ArrowDef[] {
  let list = arrows;
  let res = solve(w, h, list);
  const tried = new Set<number>();
  while (res.initialFree.length > maxOpen) {
    const options = res.initialFree.filter((id) => !tried.has(id));
    if (!options.length) break;
    const id = rng.pick(options);
    tried.add(id);
    const a = list[id];
    const cells = a.cells.slice().reverse();
    const flipped: ArrowDef = { ...a, cells, dir: dirBetween(cells[cells.length - 2], cells[cells.length - 1]) };
    if (arrowGeometryErrors(w, h, flipped).length) continue;
    const next = list.map((x) => (x.id === id ? flipped : x));
    const r = solve(w, h, next);
    if (!r.solvable) continue;
    // Keep a flip that closes an opening, or one that turns an edge-facing
    // pencil inward so the closing pass can then block it.
    const closes = r.initialFree.length < res.initialFree.length;
    const opensRoom = r.initialFree.length === res.initialFree.length && rayCells(w, h, a).length === 0 && rayCells(w, h, flipped).length >= 2;
    if (!closes && !opensRoom) continue;
    list = next;
    res = r;
  }
  return list;
}

function assignColors(rng: Rng, w: number, h: number, arrows: ArrowDef[]): void {
  const grid = new Grid(w, h);
  for (const a of arrows) grid.place(a);
  const usage = new Array(PALETTE.length).fill(0);
  const order = rng.shuffle(PALETTE.map((_, i) => i));
  for (const a of arrows) {
    const near = new Set<number>();
    for (const c of a.cells) {
      for (let d = 0; d < 4; d++) {
        const nx = c.x + DX[d];
        const ny = c.y + DY[d];
        if (!grid.inBounds(nx, ny)) continue;
        const o = grid.get(nx, ny);
        if (o !== -1 && o !== a.id && o < a.id) near.add(arrows[o].color);
      }
    }
    let best = -1;
    for (const ci of order) {
      if (near.has(ci)) continue;
      if (best === -1 || usage[ci] < usage[best]) best = ci;
    }
    if (best === -1) best = order[a.id % order.length];
    a.color = best;
    usage[best]++;
  }
}

// ------------------------------------------------------------------ evaluation

/** Must-haves for any accepted puzzle. */
function hardValid(w: number, h: number, arrows: ArrowDef[], m: PuzzleAnalysis): boolean {
  if (!m.solvable || m.initialFree < 1 || arrows.length < 2) return false;
  if (puzzleGeometryErrors(w, h, arrows).length) return false;
  // No single direction dominates a larger puzzle (keeps boards varied).
  if (arrows.length >= 6) {
    const counts = [0, 0, 0, 0];
    for (const a of arrows) counts[a.dir]++;
    if (Math.max(...counts) > arrows.length * 0.6) return false;
  }
  return true;
}

/** Does the puzzle show the trait its planned structure is about? */
function structureMet(st: PuzzleStructure, m: PuzzleMetrics): boolean {
  if (st === 'open') return true;
  if (st === 'single') return m.initialFree === 1;
  const t = structureTraits(m);
  if (st === 'mixed') return t.length >= 2;
  return t.includes(st);
}

/**
 * Distance from the profile targets (0 = on target). Openings and depth weigh
 * most, then how long the board keeps the player to few choices.
 */
function targetMiss(m: PuzzleMetrics, p: DifficultyParams, prof: DifficultyProfile, st: PuzzleStructure): number {
  const t = profileTargets(prof, m.arrowCount);
  if (st === 'single') t.open = [1, 1];
  const outside = (v: number, [lo, hi]: [number, number]) => (v < lo ? lo - v : v > hi ? v - hi : 0);
  let s = 0;
  s += outside(m.initialFree, t.open) * 3;
  // Within the range, fewer openings are still a little better (the aim is the low end).
  s += Math.max(0, m.initialFree - t.open[0]) * 0.3;
  // Too shallow makes a level easy; too deep makes it a spike for its place in the game.
  s += m.depth < t.depth[0] ? (t.depth[0] - m.depth) * 1.5 : Math.max(0, m.depth - t.depth[1]) * 2.5;
  s += outside(m.occupancy, prof.occupancy) * 20;
  // A sparse board reads as unfinished: well under the fill target is nearly disqualifying.
  s += Math.max(0, prof.occupancy[0] - 0.08 - m.occupancy) * 80;
  if (m.forcedShare < prof.minForcedShare) s += (prof.minForcedShare - m.forcedShare) * 10;
  // Never a pure one-way corridor on bigger boards: leave some choices.
  if (m.arrowCount >= 8 && m.forcedShare > 0.85) s += (m.forcedShare - 0.85) * 40;
  const minArrows = Math.max(3, Math.floor((p.minArrows * (prof.occupancy[0] + prof.occupancy[1])) / 1.7));
  if (m.arrowCount < minArrows) s += (minArrows - m.arrowCount) * 1.5;
  // Keep the pressure on through the whole solve: open moves shouldn't balloon
  // after the first few removals (1 -> 8 -> 7 ... is easy however it starts).
  if (prof.minForcedShare > 0) {
    const peak = Math.max(...m.stages);
    s += Math.max(0, peak - (t.open[1] + 2)) * 1.5;
    s += Math.max(0, m.avgAvailable - (t.open[1] + 1)) * 2;
  }
  if (!structureMet(st, m)) s += 1.5;
  return s;
}

// ------------------------------------------------------------------ levels

function finalize(level: number, p: DifficultyParams, plan: LevelPlan, arrows: ArrowDef[], seed: number, attempt: number, attempts: number, fallback: boolean): LevelData {
  const { solvable: _s, cycle: _c, ...metrics } = analyzePuzzle(p.width, p.height, arrows);
  return {
    level,
    width: p.width,
    height: p.height,
    arrows,
    themeIndex: themeIndexForLevel(level),
    tier: p.tier,
    profile: plan.profile,
    plannedStructure: plan.structure,
    seed,
    attempt,
    attempts,
    fallback,
    generatorVersion: V2,
    metrics,
  };
}

/** The v2 puzzle for a level. */
export function generateLevelV2(level: number): LevelData {
  level = Math.max(1, Math.floor(level));
  const tutorial = TUTORIAL_LEVELS[level];
  if (tutorial) {
    const arrows = tutorial.arrows.map((a) => ({ ...a, cells: a.cells.map((c) => ({ ...c })) }));
    const p = { ...getDifficulty(4, V2), tier: 'Tutorial', width: tutorial.width, height: tutorial.height };
    return finalize(level, p, { profile: 'tutorial', structure: level === 3 ? 'chain' : 'open', breather: false, tighten: 0 }, arrows, 0, 0, 0, false);
  }

  const p = getDifficulty(level, V2);
  const plan = planFor(level);
  const base = DIFFICULTY_PROFILES[plan.profile];
  const prof: DifficultyProfile = { ...base, closeOpenings: base.closeOpenings + plan.tighten, minForcedShare: base.minForcedShare + plan.tighten * 0.1 };
  // Fill aim: the middle of the profile's range, never past what v1 found workable.
  const occTarget = Math.min(0.9, (prof.occupancy[0] + prof.occupancy[1]) / 2 + 0.03);
  let best: { arrows: ArrowDef[]; seed: number; attempt: number; miss: number } | null = null;
  let tried = 0;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    tried++;
    const seed = levelSeed(level, attempt);
    const rng = new Rng(seed);
    let arrows = buildCandidate(rng, p, prof, plan.structure, occTarget);
    const n0 = arrows.length;
    const t = profileTargets(prof, n0);
    // Aim for the middle of the openings range (exactly one for single-opening puzzles).
    const aimOpen = plan.structure === 'single' ? 1 : Math.floor((t.open[0] + t.open[1]) / 2);
    arrows = trimFreebies(p.width, p.height, arrows, t.open[1], Math.ceil(p.width * p.height * prof.occupancy[0]), Math.max(3, n0 - 4));
    if (prof.closeOpenings > 0) {
      for (let round = 0; round < 3; round++) {
        arrows = closeOpenings(rng, p.width, p.height, arrows, aimOpen, p.maxLen + 2);
        arrows = flipOpenings(rng, p.width, p.height, arrows, aimOpen);
        arrows = trimFreebies(p.width, p.height, arrows, aimOpen, Math.ceil(p.width * p.height * prof.occupancy[0]), Math.max(3, n0 - 5));
      }
    }
    const m = analyzePuzzle(p.width, p.height, arrows);
    if (!hardValid(p.width, p.height, arrows, m)) continue;
    const miss = targetMiss(m, p, prof, plan.structure);
    if (!best || miss < best.miss) {
      assignColors(rng, p.width, p.height, arrows);
      best = { arrows, seed, attempt, miss };
    }
    if (miss === 0) break;
  }
  if (best) return finalize(level, p, plan, best.arrows, best.seed, best.attempt, tried, false);
  // Deterministic, validated fallback: the v1 layout for this level.
  const v1 = generateLevelV1(level);
  return finalize(level, { ...p, width: v1.width, height: v1.height }, plan, v1.arrows, v1.seed, -1, tried, true);
}
