import {
  DIFFICULTY_PROFILES,
  DifficultyProfile,
  CLASSIC_GENERATOR_VERSION,
  SPECIAL_MECHANICS_GENERATOR_VERSION,
  STRATEGY_GENERATOR_VERSION,
  EARLY_LEVELS_GENERATOR_VERSION,
  CURATED_GENERATOR_VERSION,
  GENERATOR_VERSION,
  GLOBAL_SEED,
  LEVEL_PLAN,
  MASTER_EASE_EVERY,
  PALETTE,
  RAMP_IN_LEVELS,
  ProfileName,
  PuzzleStructure,
  STRUCTURE_WEIGHTS,
  SHAPE_PROFILES,
  DIRECTION_RULES,
  CurvedShape,
  ShapeProfile,
  themeIndexForLevel,
} from '../config';
import { Composition, ShapeType, classifyShape } from './shapes';
import { PuzzleAnalysis, analyzePuzzle, structureTraits } from './analysis';
import { DifficultyParams, getDifficulty, isBreather } from './difficulty';
import { generateLevelV1 } from './generatorV1';
import { generateLevelV2 } from './generatorV2';
import { Grid, arrowGeometryErrors, puzzleGeometryErrors, rayCells } from './grid';
import { solve } from './solver';
import { Rng, hashString } from './rng';
import { EARLY_DEPENDENCY_BOARD, TUTORIAL_LEVELS } from './tutorialLevels';
import { generateLevelV4, mechanicsFor } from './mechanics';
import { EARLY_LEVELS, STRATEGY_LEVELS } from './strategyLevels';
import { curatedLevel } from '../levels/curated';
import { ArrowDef, Cell, DX, DY, Dir, LevelData, PuzzleMetrics, dirBetween } from './types';

/**
 * Level generator, version 3: v2's dependency-driven construction, plus
 * mandatory shape and direction variety.
 *
 * v3 additions (v2 is kept unchanged in generatorV2.ts for levels players
 * already reached there):
 *  - Every profile has a curved-pencil share, a minimum number of shape
 *    families and the families it introduces (config SHAPE_PROFILES): L and
 *    J early, U and S next, long multi-bend and zigzag pencils later.
 *  - Candidates are grown either freely or from a shape template (L, J, U, S,
 *    zigzag, multi-bend), and scored for curves, new families, direction
 *    balance and how snugly they sit against their neighbours.
 *  - Repair passes bend straight pencils and turn pencils from a crowded
 *    direction round, keeping each change only if the board stays solvable.
 *  - A level is rejected unless it meets the curved share, shape families,
 *    direction count and dominant-direction cap (diversityIssues).
 *  - Consecutive levels get different board proportions, puzzle structures,
 *    featured shape families and featured directions.
 *
 * Level generator, version 2: dependency-driven reverse construction.
 *
 * Why v1 levels felt easy: v1 only rewarded "block something" when placing a
 * pencil, so most pencils ended up with an open path. Measured over levels
 * 21-300 about a third of the board (6-9 pencils) could leave on the first
 * tap, and the open moves only dwindled late (e.g. 9 8 7 7 7 6 ... 2 1), so
 * the player rarely had to look for the one pencil that mattered.
 *
 * v2 keeps v1's construction guarantee and adds intent:
 *  - Pencils are placed in reverse solution order. Each new pencil's path out
 *    must be clear of every pencil already placed, so removing them in reverse
 *    placement order always works (no cycles, always solvable).
 *  - Each placement is scored against the current dependency graph: close
 *    open pencils (fewer openings), lengthen the longest chain, give a pencil
 *    a second blocker, unlock several pencils at once, or hold back a large
 *    part of the board. The level's puzzle structure decides the weights.
 *  - Candidate heads are aimed into the open paths of free pencils, which is
 *    where a new pencil can block them.
 *  - Finished boards are analysed by simulating the whole solution (moves
 *    available at every step) and scored against the level's profile; the
 *    best of a bounded number of seeded attempts wins.
 *
 * Seeds come from GLOBAL_SEED, CLASSIC_GENERATOR_VERSION, level and attempt only, and
 * only integer-exact arithmetic feeds decisions, so every device builds the
 * same puzzle.
 */
export const MAX_ATTEMPTS = 20;

export function levelSeed(level: number, attempt: number, version: number = CLASSIC_GENERATOR_VERSION): number {
  return hashString(`${GLOBAL_SEED}|v${version}|level|${level}|attempt|${attempt}`);
}

// ------------------------------------------------------------------ plan

export interface LevelPlan {
  profile: ProfileName;
  structure: PuzzleStructure;
  breather: boolean;
  tighten: number;
  /** Curved family this level features (differs from the level before). */
  focusShape: CurvedShape;
  /** Direction this level leans towards (differs from the level before). */
  focusDir: Dir;
}

/**
 * Index in [0, k) for a level such that consecutive levels never get the same
 * value: levels run in blocks of k, each block a seeded shuffle of 0..k-1, and
 * a block that would start with the previous block's last value swaps its
 * first two entries. Needs nothing but the level number (no recursion).
 */
export function noRepeatIndex(level: number, k: number, salt: string): number {
  if (k <= 1) return 0;
  if (k === 2) return (level + (hashString(`${GLOBAL_SEED}|v${CLASSIC_GENERATOR_VERSION}|${salt}`) & 1)) % 2;
  const perm = (blk: number) => new Rng(hashString(`${GLOBAL_SEED}|v${CLASSIC_GENERATOR_VERSION}|${salt}|${blk}`)).shuffle(Array.from({ length: k }, (_, i) => i));
  const blk = Math.floor(level / k);
  const p = perm(blk);
  if (p[0] === perm(blk - 1)[k - 1]) [p[0], p[1]] = [p[1], p[0]];
  return p[level % k];
}

/** Curved families a profile uses, in a fixed order. */
export function profileShapes(profile: ProfileName): CurvedShape[] {
  const order: CurvedShape[] = ['L', 'J', 'U', 'S', 'zigzag', 'multi'];
  return order.filter((s) => (SHAPE_PROFILES[profile].weights[s] ?? 0) > 0);
}

const PROFILE_ORDER: ProfileName[] = ['tutorial', 'easy', 'medium', 'hard', 'expert', 'master'];

/** Which difficulty profile and puzzle structure a level is generated for. */
export function planFor(level: number): LevelPlan {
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
  // Structures rotate so two levels in a row never share one.
  const options = [...new Set(entry.structures)];
  let structure = options[noRepeatIndex(level, options.length, 'structure')];
  if (breather && (structure === 'mixed' || structure === 'single')) structure = 'chain';
  const shapes = profileShapes(profile);
  const focusShape = shapes[noRepeatIndex(level, shapes.length, `shape-${profile}`)];
  const focusDir = noRepeatIndex(level, 4, 'dir') as Dir;
  return { profile, structure, breather, tighten: breather ? 0 : tighten, focusShape, focusDir };
}

/** Board proportions rotate (never the same twice in a row): width/height offsets. */
const DIM_VARIANTS: [number, number][] = [
  [0, 0],
  [0, 1],
  [1, 0],
  [-1, 1],
  [1, -1],
];

/** A level's board size with variant k (clamped to the tier's limits). */
function dimsWith(level: number, k: number): [number, number] {
  const base = getDifficulty(level);
  const [dx, dy] = DIM_VARIANTS[k % DIM_VARIANTS.length];
  const lo = level > 100 ? 8 : 4;
  const clamp = (v: number) => Math.max(lo, Math.min(12, v));
  return [clamp(base.width + dx), clamp(base.height + dy)];
}

/**
 * Board size: variants rotate per level, and where clamping at the board
 * limits would repeat the previous level's size the next variant is used.
 */
export function boardDims(level: number): [number, number] {
  const k = noRepeatIndex(level, DIM_VARIANTS.length, 'dims');
  const prev = dimsWith(level - 1, noRepeatIndex(level - 1, DIM_VARIANTS.length, 'dims'));
  for (let i = 0; i < DIM_VARIANTS.length; i++) {
    const d = dimsWith(level, k + i);
    if (d[0] !== prev[0] || d[1] !== prev[1]) return d;
  }
  return dimsWith(level, k);
}

/** v3 board and pencil parameters: the tier's, with varied proportions and room for curves. */
export function levelParams(level: number, plan: LevelPlan): DifficultyParams {
  const base = getDifficulty(level);
  const sp = SHAPE_PROFILES[plan.profile];
  const [width, height] = boardDims(level);
  // Keep pencil counts in proportion to the board area.
  const k = (width * height) / (base.width * base.height);
  return {
    ...base,
    width,
    height,
    minArrows: Math.max(3, Math.round(base.minArrows * k)),
    maxArrows: Math.max(4, Math.round(base.maxArrows * k)),
    maxLen: base.maxLen + sp.lenBonus,
    turnChance: Math.min(0.8, base.turnChance + sp.turnBoost),
    // Shape templates make better candidates than free growth, so fewer are needed.
    candidates: Math.max(12, Math.round(base.candidates * 0.8)),
  };
}

/** Whole pencils needed for the profile's shape and direction rules on a board of n. */
export function compositionTargets(profile: ProfileName, n: number): { curved: number; types: number; dirs: number; maxDominant: number } {
  const sp = SHAPE_PROFILES[profile];
  const curved = Math.floor((sp.curvedPct * n + 50) / 100);
  const types = Math.min(sp.minTypes, Math.max(2, Math.ceil(n / 3)));
  const large = n >= DIRECTION_RULES.largeFrom;
  const dirs = large ? DIRECTION_RULES.minDirsLarge : Math.min(DIRECTION_RULES.minDirsSmall, n);
  const maxDominant = large ? Math.floor((DIRECTION_RULES.maxDominantPct * n) / 100) : n;
  return { curved, types, dirs, maxDominant };
}

/**
 * Mandatory shape and direction checks (empty = passes). A level that fails
 * any of these is never accepted.
 */
export function diversityIssues(profile: ProfileName, n: number, c: Composition): string[] {
  const t = compositionTargets(profile, n);
  const out: string[] = [];
  if (c.curved === 0 && n > 0) out.push('only straight pencils');
  if (c.curved < t.curved) out.push(`curved ${c.curved}/${t.curved}`);
  if (c.shapeTypes < t.types) out.push(`shape types ${c.shapeTypes}/${t.types}`);
  const dirs = c.dirCounts.filter((x) => x > 0).length;
  if (dirs < t.dirs) out.push(`directions ${dirs}/${t.dirs}`);
  if (c.dirCounts[c.dominantDir] > t.maxDominant) out.push(`one direction ${c.dirCounts[c.dominantDir]}/${n}`);
  return out;
}

/** Opening and depth targets in absolute numbers for a board of n pencils. */
export function profileTargets(prof: DifficultyProfile, n: number): { open: [number, number]; depth: [number, number] } {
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
  shapeCounts: Record<string, number>;
  dirCounts: number[];
  curved: number;
}

/** What the current level asks for, shared by every placement. */
interface Design {
  sp: ShapeProfile;
  plan: LevelPlan;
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

/**
 * Shape template, head first: segs[0] = cells in the straight run ending at
 * the head (>= 2, so the tip always shows the direction), then the cells of
 * each further run; sides[i] = turn (+1 / -1) into run i + 1. Inner runs are
 * at least 2 cells so a pencil never folds back against itself.
 */
interface Template {
  segs: number[];
  sides: number[];
}

function templateFor(rng: Rng, shape: CurvedShape | 'straight', maxLen: number): Template | null {
  const side = () => (rng.chance(0.5) ? 1 : -1);
  let t: Template;
  switch (shape) {
    case 'straight':
      t = { segs: [rng.int(2, Math.max(2, Math.min(5, maxLen)))], sides: [] };
      break;
    case 'L':
      t = { segs: [rng.int(2, 3), rng.int(1, 3)], sides: [side()] };
      break;
    case 'J': {
      const a = rng.int(2, 4);
      const c2 = a - 1 === 1 ? rng.int(2, 3) : a - 1 === 2 ? rng.pick([1, 3]) : rng.int(1, 2);
      const s = side();
      t = { segs: [a, rng.int(2, 3), c2], sides: [s, s] };
      break;
    }
    case 'U': {
      const a = rng.int(2, 3);
      const s = side();
      t = { segs: [a, rng.int(2, 3), a - 1], sides: [s, s] };
      break;
    }
    case 'S': {
      const s = side();
      t = { segs: [rng.int(2, 3), rng.int(2, 3), rng.int(1, 2)], sides: [s, -s] };
      break;
    }
    case 'zigzag': {
      const bends = rng.int(3, 4);
      const s = side();
      const segs = [2];
      const sides: number[] = [];
      for (let i = 0; i < bends; i++) {
        segs.push(i === bends - 1 ? rng.int(1, 2) : 2);
        sides.push(i % 2 ? -s : s);
      }
      t = { segs, sides };
      break;
    }
    case 'multi': {
      const bends = rng.int(3, 4);
      const segs = [rng.int(2, 3)];
      const sides: number[] = [];
      for (let i = 0; i < bends; i++) {
        segs.push(i === bends - 1 ? rng.int(1, 3) : rng.int(2, 3));
        sides.push(side());
      }
      sides[1] = sides[0]; // at least one cup-like double turn: winding, not a staircase
      t = { segs, sides };
      break;
    }
  }
  // Shorten to fit the length budget: inner runs to 2, then the tail to 1.
  const total = () => t.segs.reduce((a, b) => a + b, 0);
  for (let i = 1; i < t.segs.length - 1 && total() > maxLen; i++) t.segs[i] = 2;
  if (total() > maxLen && t.segs.length > 1) t.segs[t.segs.length - 1] = 1;
  return total() > maxLen ? null : t;
}

/** Fewest cells each family can have (the compact templates below). */
const FAMILY_MIN_CELLS: Record<ShapeType, number> = { straight: 2, L: 3, U: 5, S: 5, J: 6, zigzag: 7, multi: 7 };

/** Smallest pencil of a family, for tight spots where the full template does not fit. */
function compactTemplate(rng: Rng, shape: CurvedShape | 'straight'): Template {
  const s = rng.chance(0.5) ? 1 : -1;
  switch (shape) {
    case 'straight':
      return { segs: [2], sides: [] };
    case 'L':
      return { segs: [2, 1], sides: [s] };
    case 'J':
      return { segs: [2, 2, 2], sides: [s, s] };
    case 'U':
      return { segs: [2, 2, 1], sides: [s, s] };
    case 'S':
      return { segs: [2, 2, 1], sides: [s, -s] };
    case 'zigzag':
      return { segs: [2, 2, 2, 1], sides: [s, -s, s] };
    case 'multi':
      return { segs: [2, 2, 2, 1], sides: [s, s, -s] };
  }
}

/** Grows a templated pencil from `head`; tries each direction once. */
function growTemplate(rng: Rng, b: Build, head: number, t: Template): Candidate | null {
  const { w, h, grid } = b;
  const hx = head % w;
  const hy = (head - hx) / w;
  for (const dir of rng.shuffle(ALL_DIRS.slice())) {
    const ray = new Set<number>();
    let clear = true;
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
    const used = new Set<number>([head]);
    const cells: Cell[] = [{ x: hx, y: hy }];
    let cx = hx;
    let cy = hy;
    let travel: Dir = dir;
    let ok = true;
    for (let s = 0; s < t.segs.length && ok; s++) {
      if (s > 0) travel = ((travel + (t.sides[s - 1] === 1 ? 1 : 3)) % 4) as Dir;
      const n = s === 0 ? t.segs[0] - 1 : t.segs[s];
      for (let i = 0; i < n; i++) {
        const nx = cx - DX[travel];
        const ny = cy - DY[travel];
        const k = ny * w + nx;
        if (!grid.inBounds(nx, ny) || grid.get(nx, ny) !== -1 || used.has(k) || ray.has(k)) {
          ok = false;
          break;
        }
        cells.push({ x: nx, y: ny });
        used.add(k);
        cx = nx;
        cy = ny;
      }
    }
    if (!ok) continue;
    cells.reverse(); // tail first
    const covers: number[] = [];
    for (const c of cells) for (const o of b.rayOwners[c.y * w + c.x]) if (!covers.includes(o)) covers.push(o);
    return { cells, dir, covers, rayLen: ray.size, score: 0 };
  }
  return null;
}

/** Which family to aim the next templated candidate at. */
function pickShape(rng: Rng, b: Build, d: Design): CurvedShape | 'straight' {
  const n = b.arrows.length;
  const opts: [CurvedShape | 'straight', number][] = [];
  let curvedW = 0;
  for (const [shape, wt] of Object.entries(d.sp.weights) as [CurvedShape, number][]) {
    let v = wt * (shape === d.plan.focusShape ? 3 : 1);
    if ((b.shapeCounts[shape] ?? 0) >= 2 + n / 4) v *= 0.5;
    opts.push([shape, v]);
    curvedW += v;
  }
  // Straight pencils only when the curved share is comfortably met.
  const curvedShare = n ? b.curved / n : 0;
  const straightW = curvedShare >= d.sp.curvedPct / 100 ? (curvedW * (100 - d.sp.curvedPct)) / d.sp.curvedPct : curvedW * 0.08;
  opts.push(['straight', straightW]);
  let r = rng.next() * opts.reduce((a, o) => a + o[1], 0);
  for (const [shape, v] of opts) {
    r -= v;
    if (r <= 0) return shape;
  }
  return opts[0][0];
}

/** Fraction of a candidate's sides that touch other pencils (0-1): snug fits score higher. */
function snugness(b: Build, cells: Cell[]): number {
  const own = new Set(cells.map((c) => c.y * b.w + c.x));
  let touch = 0;
  for (const c of cells) {
    for (let d = 0; d < 4; d++) {
      const nx = c.x + DX[d];
      const ny = c.y + DY[d];
      if (!b.grid.inBounds(nx, ny) || own.has(ny * b.w + nx)) continue;
      if (b.grid.get(nx, ny) !== -1) touch++;
    }
  }
  return Math.min(1, touch / (cells.length * 1.5));
}

/**
 * How much shape, direction and fit preferences weigh against the dependency
 * (difficulty) terms when choosing a placement. Kept modest: difficulty leads,
 * and the mandatory variety rules are enforced by repairs and validation.
 */
const COMPOSITION_WEIGHT = 0.9;

/** Shape, direction and fit preferences for one candidate. */
function compositionScore(b: Build, c: Candidate, d: Design): number {
  const type: ShapeType = classifyShape(c.cells);
  const n1 = b.arrows.length + 1;
  const curved = type !== 'straight';
  // Curves are pushed hard until the profile's share is met, then gently.
  const short = b.curved < (d.sp.curvedPct * n1) / 100;
  let s = curved ? (short ? 1.2 : 0.4) : short ? -2.6 * (d.sp.curvedPct / 100) : -0.2;
  const have = b.shapeCounts[type] ?? 0;
  if (curved && have === 0) s += 1;
  // The featured family leads; no other family may take over the board.
  const focusHave = b.shapeCounts[d.plan.focusShape] ?? 0;
  if (type === d.plan.focusShape) s += 1.4;
  else if (curved && have + 1 > Math.max(1, focusHave)) s -= 1.2;
  else if (have + 1 > Math.max(2, n1 * 0.3)) s -= 1.6;
  const dc = b.dirCounts[c.dir] + 1;
  // Direction bonuses never reward a tip pointing straight off the board:
  // such a pencil can never be blocked and stays an opening for good.
  const edge = c.rayLen === 0;
  if (b.dirCounts[c.dir] === 0 && !edge) s += 0.8;
  if (n1 >= 4 && dc / n1 > 0.42) s -= (dc / n1 - 0.42) * 8;
  if (c.dir === d.plan.focusDir && !edge) s += 0.9;
  s += d.sp.snug * snugness(b, c.cells);
  return s * COMPOSITION_WEIGHT;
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
  const type = classifyShape(c.cells);
  b.shapeCounts[type] = (b.shapeCounts[type] ?? 0) + 1;
  b.dirCounts[c.dir]++;
  if (type !== 'straight') b.curved++;
  b.arrows.push(a);
  b.grid.place(a);
  b.blockers.push([]);
  b.blocks.push(c.covers.slice());
  for (const o of c.covers) b.blockers[o].push(a.id);
  for (const r of rayCells(b.w, b.h, a)) b.rayOwners[r.y * b.w + r.x].push(a.id);
  return a;
}

function buildCandidate(rng: Rng, p: DifficultyParams, prof: DifficultyProfile, st: PuzzleStructure, occTarget: number, d: Design): ArrowDef[] {
  const { width: w, height: h } = p;
  const b: Build = {
    w,
    h,
    grid: new Grid(w, h),
    arrows: [],
    rayOwners: Array.from({ length: w * h }, () => []),
    blockers: [],
    blocks: [],
    shapeCounts: {},
    dirCounts: [0, 0, 0, 0],
    curved: 0,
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
      let c: Candidate | null = null;
      // Most candidates follow a shape template (two tries); the rest grow freely.
      if (rng.chance(0.8)) {
        for (let tries = 0; tries < 2 && !c; tries++) {
          const shape = pickShape(rng, b, d);
          const t = templateFor(rng, shape, p.maxLen);
          if (t) c = growTemplate(rng, b, head, t);
          if (!c) c = growTemplate(rng, b, head, compactTemplate(rng, shape));
        }
      }
      if (!c) c = growShape(rng, b, p, head);
      if (!c) continue;
      // Length beyond the ideal costs score, but every family may use its own smallest size.
      const fit = Math.max(ideal, Math.min(ideal + 2, FAMILY_MIN_CELLS[classifyShape(c.cells)]));
      c.score = scoreCandidate(rng, b, c, p, prof, st, depth, fit) + compositionScore(b, c, d);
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

/**
 * Bends straight pencils until the curved share is met: the tail cell swings
 * to the side (same length), or a cell is added at the tail, sideways. Each
 * change is kept only if the solver still clears the board.
 */
function curveStraights(rng: Rng, w: number, h: number, arrows: ArrowDef[], need: number, maxLen: number): ArrowDef[] {
  let list = arrows;
  let curved = list.filter((a) => classifyShape(a.cells) !== 'straight').length;
  if (curved >= need) return list;
  // Moving a tail can uncover another pencil's path: never add openings.
  let open = solve(w, h, list).initialFree.length;
  for (const id of rng.shuffle(list.map((a) => a.id))) {
    if (curved >= need) break;
    const a = list[id];
    if (classifyShape(a.cells) !== 'straight') continue;
    const occ = new Int16Array(w * h).fill(-1);
    for (const x of list) for (const c of x.cells) occ[c.y * w + c.x] = x.id;
    const free = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && occ[y * w + x] === -1;
    const along = dirBetween(a.cells[0], a.cells[1]);
    const sides = rng.shuffle([(along + 1) % 4, (along + 3) % 4]);
    const options: Cell[][] = [];
    for (const sd of sides) {
      // Swing the tail sideways (needs a straight run of 2+ cells left at the head).
      if (a.cells.length >= 3) {
        const nx = a.cells[1].x + DX[sd];
        const ny = a.cells[1].y + DY[sd];
        if (free(nx, ny)) options.push([{ x: nx, y: ny }, ...a.cells.slice(1)]);
      }
      // Grow one cell sideways from the tail.
      if (a.cells.length < maxLen) {
        const nx = a.cells[0].x + DX[sd];
        const ny = a.cells[0].y + DY[sd];
        if (free(nx, ny)) options.push([{ x: nx, y: ny }, ...a.cells]);
      }
    }
    for (const cells of options) {
      const next: ArrowDef = { ...a, cells };
      if (arrowGeometryErrors(w, h, next).length) continue;
      const cand = list.map((x) => (x.id === id ? next : x));
      const r = solve(w, h, cand);
      if (!r.solvable || r.initialFree.length > open) continue;
      open = r.initialFree.length;
      list = cand;
      curved++;
      break;
    }
  }
  return list;
}

/**
 * Turns pencils round (same cells, head and tail swapped) to bring in missing
 * directions and thin out a crowded one, then to put the level's featured
 * direction strictly in front (still within the cap). Kept only if the board
 * stays solvable, the spread improves and, for the featured-direction step,
 * no new opening appears.
 */
function balanceDirections(rng: Rng, w: number, h: number, arrows: ArrowDef[], profile: ProfileName, focus?: Dir): ArrowDef[] {
  let list = arrows;
  const n = list.length;
  const t = compositionTargets(profile, n);
  const counts = () => {
    const c = [0, 0, 0, 0];
    for (const a of list) c[a.dir]++;
    return c;
  };
  const rules = (c: number[]) => Math.max(0, t.dirs - c.filter((x) => x > 0).length) * 100 + Math.max(0, Math.max(...c) - t.maxDominant) * 10;
  // How far the featured direction is from a strict lead.
  const lead = (c: number[]) => (focus === undefined ? 0 : Math.max(0, Math.max(...c.filter((_, i) => i !== focus)) - c[focus] + 1));
  const badness = (c: number[]) => rules(c) * 10 + (rules(c) ? Math.max(...c) : lead(c));
  let open = -1;
  for (let pass = 0; pass < n; pass++) {
    const c = counts();
    if (rules(c) === 0 && lead(c) === 0) break;
    const leadStep = rules(c) === 0;
    if (leadStep && open < 0) open = solve(w, h, list).initialFree.length;
    const before = badness(c);
    let done = false;
    for (const id of rng.shuffle(list.map((a) => a.id))) {
      const a = list[id];
      const cells = a.cells.slice().reverse();
      const flipped: ArrowDef = { ...a, cells, dir: dirBetween(cells[cells.length - 2], cells[cells.length - 1]) };
      const c2 = c.slice();
      c2[a.dir]--;
      c2[flipped.dir]++;
      if (badness(c2) >= before) continue;
      if (arrowGeometryErrors(w, h, flipped).length) continue;
      // A tip facing straight off the board can never be blocked: that adds an
      // opening for good, so only do it when a direction is still missing.
      const missing = c.filter((x) => x > 0).length < t.dirs;
      if (!missing && rayCells(w, h, flipped).length === 0 && rayCells(w, h, a).length > 0) continue;
      const cand = list.map((x) => (x.id === id ? flipped : x));
      const r = solve(w, h, cand);
      if (!r.solvable) continue;
      if (leadStep && r.initialFree.length > open) continue;
      if (leadStep) open = r.initialFree.length;
      list = cand;
      done = true;
      break;
    }
    if (!done) break;
  }
  return list;
}

// ------------------------------------------------------------------ evaluation

/** Must-haves for any accepted puzzle. */
function hardValid(w: number, h: number, arrows: ArrowDef[], m: PuzzleAnalysis, profile: ProfileName): boolean {
  if (!m.solvable || m.initialFree < 1 || arrows.length < 2) return false;
  if (puzzleGeometryErrors(w, h, arrows).length) return false;
  // Never a pure one-way corridor on bigger boards.
  if (m.arrowCount >= 10 && m.forcedShare >= 1) return false;
  // Shape and direction variety are mandatory.
  return diversityIssues(profile, arrows.length, m.composition).length === 0;
}

/** Does the puzzle show the trait its planned structure is about? */
export function structureMet(st: PuzzleStructure, m: PuzzleMetrics): boolean {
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
export function targetMiss(m: PuzzleMetrics, p: DifficultyParams, prof: DifficultyProfile, st: PuzzleStructure): number {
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

/**
 * Distance from the level's visual plan (0 = ideal): its featured shape family
 * leads the board, its featured direction is the most common, and the mix of
 * shapes and directions is rich. Neighbouring levels feature different
 * families and directions, so this keeps consecutive boards looking different.
 */
export function compositionMiss(m: PuzzleMetrics, plan: LevelPlan): number {
  const c = m.composition;
  let s = 0;
  let top = 0;
  for (const v of Object.values(c.shapeCounts)) top = Math.max(top, v);
  const focusCount = c.shapeCounts[plan.focusShape];
  if (focusCount < top) s += 0.6 + (top - focusCount) * 0.35;
  if (c.dirCounts[plan.focusDir] < c.dirCounts[c.dominantDir]) s += 0.8 + (c.dirCounts[c.dominantDir] - c.dirCounts[plan.focusDir]) * 0.3;
  s += Math.max(0, 70 - c.shapeDiversity) * 0.01 + Math.max(0, 80 - c.dirDiversity) * 0.01;
  return s;
}

/** A candidate this close to both plans is accepted without further attempts. */
const GOOD_ENOUGH = { difficulty: 0, composition: 0.25 };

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
    generatorVersion: CLASSIC_GENERATOR_VERSION,
    metrics,
    validation: TUTORIAL_LEVELS[level] ? [] : diversityIssues(plan.profile, arrows.length, metrics.composition),
  };
}

/**
 * Brings a board up to the profile's shape and direction rules where it can:
 * bend straight pencils, then turn pencils round out of a crowded direction.
 * Every change keeps the board solvable.
 */
function diversify(rng: Rng, w: number, h: number, maxLen: number, profile: ProfileName, arrows: ArrowDef[], focus?: Dir): ArrowDef[] {
  const need = compositionTargets(profile, arrows.length).curved;
  let list = curveStraights(rng, w, h, arrows, need, maxLen);
  list = balanceDirections(rng, w, h, list, profile, focus);
  return list;
}

/** Extra attempts allowed when none of the first MAX_ATTEMPTS met the mandatory rules. */
export const EXTRA_ATTEMPTS = 16;

/** More attempts for a level whose best board so far is clearly off target. */
export const BONUS_ATTEMPTS = 10;

/**
 * Last attempts before the v2 fallback: the same construction without the
 * difficulty-closing passes (an easier board), still held to every shape and
 * direction rule.
 */
export const RELAXED_ATTEMPTS = 24;

/**
 * The puzzle for a level. Versions 1 to 3 rebuild the layouts of earlier
 * releases, which players keep for the levels they already reached there.
 * Version 4 adds special mechanics. Version 5 curates a strategy progression
 * with fixed candidate seeds. Version 6 revises the early progression.
 * Version 7 replaces levels 1-100 with fixed, curated boards and keeps the
 * v6 layouts after that.
 */
export function generateLevel(level: number, version: number = GENERATOR_VERSION): LevelData {
  level = Math.max(1, Math.floor(level));
  if (version >= CURATED_GENERATOR_VERSION) return curatedLevel(level) ?? generateLevel(level, EARLY_LEVELS_GENERATOR_VERSION);
  if (version === 1) return generateLevelV1(level);
  if (version === 2) return generateLevelV2(level);
  if (version >= STRATEGY_GENERATOR_VERSION) {
    const early = version >= EARLY_LEVELS_GENERATOR_VERSION;
    if (early && level === EARLY_DEPENDENCY_BOARD.level) {
      const { width, height, arrows } = EARLY_DEPENDENCY_BOARD;
      const plan = { ...planFor(level), structure: 'multi' as const };
      const copy = arrows.map((a) => ({ ...a, cells: a.cells.map((c) => ({ ...c })) }));
      const layout = finalize(level, { ...getDifficulty(level), width, height }, plan, copy, 0, 0, 0, false);
      return { ...layout, generatorVersion: EARLY_LEVELS_GENERATOR_VERSION };
    }
    const candidate = (early ? EARLY_LEVELS[level] : undefined) ?? STRATEGY_LEVELS[level];
    const layout = candidate
      ? generateLevelV4(level, candidate.seedOffset, mechanicsFor(level, version), candidate.buildStructure, candidate.tighten)
      : generateLevelV4(level);
    return { ...layout, generatorVersion: early ? EARLY_LEVELS_GENERATOR_VERSION : STRATEGY_GENERATOR_VERSION };
  }
  if (version === SPECIAL_MECHANICS_GENERATOR_VERSION) return generateLevelV4(level);
  return generateClassic(level);
}

/** Generator v3: the classic board for a level (frozen; v4 builds on it). */
export function generateClassic(level: number, seedOffset = 0, structure?: PuzzleStructure, tighten?: number): LevelData {
  level = Math.max(1, Math.floor(level));
  const tutorial = TUTORIAL_LEVELS[level];
  if (tutorial) {
    // Hand-made introductions (straight pencils first, on purpose).
    const arrows = tutorial.arrows.map((a) => ({ ...a, cells: a.cells.map((c) => ({ ...c })) }));
    const p = { ...getDifficulty(4), tier: 'Tutorial', width: tutorial.width, height: tutorial.height };
    const plan: LevelPlan = { profile: 'tutorial', structure: level === 3 ? 'chain' : 'open', breather: false, tighten: 0, focusShape: 'L', focusDir: 0 };
    return finalize(level, p, plan, arrows, 0, 0, 0, false);
  }

  const plan = planFor(level);
  if (structure) plan.structure = structure;
  if (tighten !== undefined) plan.tighten = tighten;
  const p = levelParams(level, plan);
  const base = DIFFICULTY_PROFILES[plan.profile];
  const prof: DifficultyProfile = { ...base, closeOpenings: base.closeOpenings + plan.tighten, minForcedShare: base.minForcedShare + plan.tighten * 0.1 };
  const design: Design = { sp: SHAPE_PROFILES[plan.profile], plan };
  // Fill aim: the middle of the profile's range, never past what v1 found workable.
  const occTarget = Math.min(0.9, (prof.occupancy[0] + prof.occupancy[1]) / 2 + 0.03);
  type Best = { arrows: ArrowDef[]; seed: number; attempt: number; miss: number };
  // (Assigned inside attemptOnce; the cast stops TypeScript narrowing it to null.)
  let best = null as Best | null;
  let tried = 0;
  const relaxedProf: DifficultyProfile = { ...prof, closeOpenings: 0 };
  const attemptOnce = (attempt: number, relaxed = false) => {
    tried++;
    const seed = levelSeed(level, attempt + seedOffset);
    const rng = new Rng(seed);
    let arrows = buildCandidate(rng, p, relaxed ? relaxedProf : prof, plan.structure, occTarget, design);
    const n0 = arrows.length;
    const t = profileTargets(prof, n0);
    // Aim for the middle of the openings range (exactly one for single-opening puzzles).
    const aimOpen = plan.structure === 'single' ? 1 : Math.floor((t.open[0] + t.open[1]) / 2);
    arrows = trimFreebies(p.width, p.height, arrows, t.open[1], Math.ceil(p.width * p.height * prof.occupancy[0]), Math.max(3, n0 - 4));
    // Difficulty passes and variety repairs take turns, so each round's
    // repairs are tightened up again by the next round's closing passes.
    arrows = diversify(rng, p.width, p.height, p.maxLen, plan.profile, arrows, plan.focusDir);
    if (prof.closeOpenings > 0 && !relaxed) {
      for (let round = 0; round < 3; round++) {
        arrows = closeOpenings(rng, p.width, p.height, arrows, aimOpen, p.maxLen + 2);
        arrows = flipOpenings(rng, p.width, p.height, arrows, aimOpen);
        arrows = trimFreebies(p.width, p.height, arrows, aimOpen, Math.ceil(p.width * p.height * prof.occupancy[0]), Math.max(3, n0 - 5));
        arrows = diversify(rng, p.width, p.height, p.maxLen, plan.profile, arrows, plan.focusDir);
      }
    }
    const m = analyzePuzzle(p.width, p.height, arrows);
    if (!hardValid(p.width, p.height, arrows, m, plan.profile)) return;
    const diffMiss = targetMiss(m, p, prof, plan.structure);
    const compMiss = compositionMiss(m, plan);
    // Difficulty decides; the visual plan breaks near-ties.
    const miss = diffMiss + compMiss * 0.3;
    if (!best || miss < best.miss) {
      assignColors(rng, p.width, p.height, arrows);
      best = { arrows, seed, attempt, miss };
    }
    if (diffMiss <= GOOD_ENOUGH.difficulty && compMiss <= GOOD_ENOUGH.composition) done = true;
  };
  let done = false;
  for (let attempt = 0; attempt < MAX_ATTEMPTS && !done; attempt++) attemptOnce(attempt);
  // A best board still clearly off its difficulty target gets a few more tries.
  for (let attempt = MAX_ATTEMPTS; best && best.miss >= 1 && attempt < MAX_ATTEMPTS + BONUS_ATTEMPTS; attempt++) attemptOnce(attempt);
  // Difficulty targets are soft, shape and direction variety are not: keep trying.
  for (let attempt = MAX_ATTEMPTS; !best && attempt < MAX_ATTEMPTS + EXTRA_ATTEMPTS; attempt++) attemptOnce(attempt);
  // (Bonus and extra attempts share seeds: bonus ones only run once a valid board exists, extra ones only when none does.)
  if (best) return finalize(level, p, plan, best.arrows, best.seed, best.attempt, tried, false);
  const relaxedFrom = MAX_ATTEMPTS + EXTRA_ATTEMPTS;
  for (let attempt = relaxedFrom; !best && attempt < relaxedFrom + RELAXED_ATTEMPTS; attempt++) attemptOnce(attempt, true);
  const relaxedBest = best as Best | null; // set inside attemptOnce
  if (relaxedBest) return finalize(level, p, plan, relaxedBest.arrows, relaxedBest.seed, relaxedBest.attempt, tried, true);

  // Last resort (never reached in the first 1,000 levels): this level's v2
  // layout, brought as close to the variety rules as the solvability-preserving
  // repairs allow. finalize records any rule it still misses in `validation`.
  const v2 = generateLevelV2(level);
  const rng = new Rng(levelSeed(level, -1));
  const fp = { ...p, width: v2.width, height: v2.height };
  const arrows = diversify(rng, fp.width, fp.height, p.maxLen, plan.profile, v2.arrows.map((a) => ({ ...a, cells: a.cells.map((c) => ({ ...c })) })), plan.focusDir);
  assignColors(rng, fp.width, fp.height, arrows);
  return finalize(level, fp, plan, arrows, v2.seed, -1, tried, true);
}

/** Stable fingerprint of a level's puzzle content (used by determinism tests). */
export function levelFingerprint(l: Pick<LevelData, 'width' | 'height' | 'arrows' | 'rubbers' | 'holes'>): string {
  const parts = [`${l.width}x${l.height}`];
  for (const a of l.arrows) {
    // Special flags only appear when set, so classic fingerprints are unchanged.
    const extra = (a.double ? ':D' : '') + (a.tape !== undefined ? `:T${a.tape}` : '') +
      (a.ghostMark !== undefined ? `:G${a.ghostMark}/${a.ghostFrom ?? '-'}` : '');
    parts.push(`${a.color}:${a.dir}:${a.cells.map((c) => `${c.x},${c.y}`).join(';')}${extra}`);
  }
  for (const r of l.rubbers ?? []) parts.push(`R${r.id}:${r.x},${r.y},${r.w},${r.h}`);
  for (const h of l.holes ?? []) parts.push(`H${h.entrance.x},${h.entrance.y}:${h.exit.x},${h.exit.y}`);
  return hashString(parts.join('|')).toString(16).padStart(8, '0');
}
