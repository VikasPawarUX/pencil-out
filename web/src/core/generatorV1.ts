import { GLOBAL_SEED, PALETTE, themeIndexForLevel } from '../config';
import { analyzePuzzle } from './analysis';
import { DifficultyParams, getDifficulty } from './difficulty';
import { Grid, countBends, puzzleGeometryErrors, rayCells } from './grid';
import { Rng, hashString } from './rng';
import { solve } from './solver';
import { TUTORIAL_LEVELS } from './tutorialLevels';
import { ArrowDef, Cell, DX, DY, Dir, LevelData } from './types';

/**
 * FROZEN: generator version 1, kept byte-for-byte in behaviour so every level
 * released with v1 can still be reproduced (tests/golden-v1.json guards it).
 * Do not change anything here that affects layouts; new work goes into
 * generator.ts (v2).
 *
 * Deterministic reverse-construction level generator.
 *
 * Arrows are placed one at a time. A new arrow is only accepted if the straight
 * ray in front of its head is clear of every arrow placed so far (and of its own
 * body). Reversing the placement order is therefore always a valid solution:
 * the last arrow placed is free, and each earlier arrow's ray only contains
 * arrows placed after it. Placements whose bodies land in existing arrows'
 * rays are preferred, which creates the blocking dependencies.
 *
 * Every candidate is then validated by the independent solver and scored; the
 * attempt sequence (seed per attempt) is fixed, so the output is identical on
 * every device.
 */
const V1 = 1;
const MAX_ATTEMPTS = 24;

function levelSeed(level: number, attempt: number): number {
  return hashString(`${GLOBAL_SEED}|v${V1}|level|${level}|attempt|${attempt}`);
}

interface Candidate {
  cells: Cell[];
  dir: Dir;
  score: number;
}

const ALL_DIRS: Dir[] = [0, 1, 2, 3];

function tryGrowArrow(rng: Rng, grid: Grid, p: DifficultyParams, rayOwners: number[][], empties: number[]): Candidate | null {
  const { width: w, height: h } = grid;
  const start = empties[Math.floor(rng.next() * empties.length)];
  const hx = start % w;
  const hy = (start - hx) / w;

  const dirs = rng.shuffle(ALL_DIRS.slice());
  for (const dir of dirs) {
    // Ray in front of the head must be clear of all placed arrows.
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
    // Cell behind the head starts the body.
    const bx = hx - DX[dir];
    const by = hy - DY[dir];
    if (!grid.inBounds(bx, by) || grid.get(bx, by) !== -1) continue;

    // Length skewed slightly towards the short end, so boards hold enough arrows.
    const r = rng.next();
    const target = p.minLen + Math.floor((0.4 * r + 0.6 * r * r) * (p.maxLen - p.minLen + 1));
    const used = new Set<number>([hy * w + hx, by * w + bx]);
    const cells: Cell[] = [{ x: hx, y: hy }, { x: bx, y: by }]; // head first while growing
    let cx = bx;
    let cy = by;
    let travel: Dir = dir; // direction of travel towards the head
    let lastTurnAt = -10;
    while (cells.length < target) {
      const options: Dir[] = [];
      const wantTurn = rng.chance(p.turnChance) && cells.length - lastTurnAt > 1;
      const perp: Dir[] = rng.chance(0.5)
        ? [((travel + 1) % 4) as Dir, ((travel + 3) % 4) as Dir]
        : [((travel + 3) % 4) as Dir, ((travel + 1) % 4) as Dir];
      if (wantTurn) options.push(...perp, travel);
      else options.push(travel, ...perp);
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

    // Score: blocking existing arrows, length, bends.
    const blocked = new Set<number>();
    for (const c of cells) for (const owner of rayOwners[c.y * w + c.x]) blocked.add(owner);
    let bends = 0;
    for (let i = 2; i < cells.length; i++) {
      const d1x = cells[i - 1].x - cells[i - 2].x;
      const d2x = cells[i].x - cells[i - 1].x;
      const d1y = cells[i - 1].y - cells[i - 2].y;
      const d2y = cells[i].y - cells[i - 1].y;
      if (d1x !== d2x || d1y !== d2y) bends++;
    }
    // Penalise arrows longer than the ideal length for this board, otherwise
    // long arrows (which block more rays) crowd out the target arrow count.
    const ideal = (p.targetOccupancy * w * h) / ((p.minArrows + p.maxArrows) / 2);
    const over = Math.max(0, cells.length - ideal);
    const score = blocked.size * p.blockWeight - over * p.blockWeight * 0.6 + bends * 0.5 + rng.next() * 1.5;
    return { cells, dir, score };
  }
  return null;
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

interface LegacyMetrics {
  arrowCount: number;
  occupancy: number;
  initialFree: number;
  depth: number;
  totalBends: number;
  avgLength: number;
  blockedPairs: number;
  score: number;
}

/** v1's own acceptance metrics (depth = removal waves). */
function computeMetrics(w: number, h: number, arrows: ArrowDef[]): LegacyMetrics & { solvable: boolean } {
  const res = solve(w, h, arrows);
  let cellsUsed = 0;
  let bends = 0;
  let blockedPairs = 0;
  for (const a of arrows) {
    cellsUsed += a.cells.length;
    bends += countBends(a);
    blockedPairs += res.blockers.get(a.id)?.length ?? 0;
  }
  const n = arrows.length;
  const occupancy = cellsUsed / (w * h);
  const depth = res.waves.length;
  const score = n * 1.0 + depth * 4 + bends * 0.5 + blockedPairs * 0.6 - res.initialFree.length * 1.2;
  return {
    solvable: res.solvable,
    arrowCount: n,
    occupancy,
    initialFree: res.initialFree.length,
    depth,
    totalBends: bends,
    avgLength: n ? cellsUsed / n : 0,
    blockedPairs,
    score,
  };
}

function buildCandidate(rng: Rng, p: DifficultyParams): ArrowDef[] {
  const { width: w, height: h } = p;
  const grid = new Grid(w, h);
  const rayOwners: number[][] = Array.from({ length: w * h }, () => []);
  const arrows: ArrowDef[] = [];
  const targetCells = Math.floor(w * h * p.targetOccupancy);
  let filled = 0;
  let failures = 0;
  while (arrows.length < p.maxArrows && filled < targetCells && failures < 6) {
    const empties: number[] = [];
    for (let i = 0; i < w * h; i++) if (grid.occ[i] === -1) empties.push(i);
    if (empties.length < p.minLen) break;
    let best: Candidate | null = null;
    for (let k = 0; k < p.candidates; k++) {
      const c = tryGrowArrow(rng, grid, p, rayOwners, empties);
      if (c && (!best || c.score > best.score)) best = c;
    }
    if (!best) {
      failures++;
      continue;
    }
    failures = 0;
    const a: ArrowDef = { id: arrows.length, cells: best.cells, dir: best.dir, color: 0 };
    arrows.push(a);
    grid.place(a);
    filled += a.cells.length;
    for (const r of rayCells(w, h, a)) rayOwners[r.y * w + r.x].push(a.id);
  }
  return arrows;
}

function acceptable(m: LegacyMetrics, p: DifficultyParams): boolean {
  return (
    m.arrowCount >= p.minArrows &&
    m.arrowCount <= p.maxArrows &&
    m.occupancy >= p.minOccupancy &&
    m.initialFree <= Math.max(1, Math.ceil(m.arrowCount * p.maxFreeRatio)) &&
    m.depth >= p.minDepth
  );
}

/** Hard requirements every puzzle must meet, strict or not. */
function hardValid(w: number, h: number, arrows: ArrowDef[], m: LegacyMetrics & { solvable: boolean }): boolean {
  if (!m.solvable || m.initialFree < 1 || arrows.length < 2) return false;
  if (puzzleGeometryErrors(w, h, arrows).length) return false;
  // Avoid repetitive layouts: no single direction dominates a larger puzzle.
  if (arrows.length >= 6) {
    const counts = [0, 0, 0, 0];
    for (const a of arrows) counts[a.dir]++;
    if (Math.max(...counts) > arrows.length * 0.6) return false;
  }
  return true;
}

/** How far a soft-failing candidate is from the targets (lower is better). */
function shortfall(m: LegacyMetrics, p: DifficultyParams): number {
  let s = 0;
  if (m.arrowCount < p.minArrows) s += (p.minArrows - m.arrowCount) * 2;
  if (m.occupancy < p.minOccupancy) s += (p.minOccupancy - m.occupancy) * 20;
  const maxFree = Math.max(1, Math.ceil(m.arrowCount * p.maxFreeRatio));
  if (m.initialFree > maxFree) s += m.initialFree - maxFree;
  if (m.depth < p.minDepth) s += (p.minDepth - m.depth) * 3;
  return s;
}

/**
 * Deterministic prevalidated fallback: rows of rightward arrows. The rightmost
 * arrow in each row is free, and each row clears right to left.
 */
function fallbackArrows(w: number, h: number): ArrowDef[] {
  const arrows: ArrowDef[] = [];
  for (let y = 0; y < h; y++) {
    const dir: Dir = y % 2 === 0 ? 1 : 3;
    for (let x0 = 0; x0 + 1 < w; x0 += 3) {
      const cells: Cell[] = dir === 1 ? [{ x: x0, y }, { x: x0 + 1, y }] : [{ x: x0 + 1, y }, { x: x0, y }];
      arrows.push({ id: arrows.length, cells, dir, color: arrows.length % PALETTE.length });
    }
  }
  return arrows;
}

function finalize(level: number, p: DifficultyParams, arrows: ArrowDef[], seed: number, attempt: number, fallback: boolean): LevelData {
  const { solvable: _s, cycle: _c, ...metrics } = analyzePuzzle(p.width, p.height, arrows);
  return {
    level,
    width: p.width,
    height: p.height,
    arrows,
    themeIndex: themeIndexForLevel(level),
    tier: p.tier,
    profile: level <= 3 ? 'tutorial' : 'medium',
    plannedStructure: metrics.structure,
    seed,
    attempt,
    attempts: attempt + 1,
    fallback,
    generatorVersion: V1,
    metrics,
  };
}

/** A level exactly as generator v1 produced it. */
export function generateLevelV1(level: number): LevelData {
  level = Math.max(1, Math.floor(level));
  const tutorial = TUTORIAL_LEVELS[level];
  if (tutorial) {
    const arrows = tutorial.arrows.map((a) => ({ ...a, cells: a.cells.map((c) => ({ ...c })) }));
    const p = { ...getDifficulty(4, V1), tier: 'Tutorial', width: tutorial.width, height: tutorial.height };
    return finalize(level, p, arrows, 0, 0, false);
  }

  const p = getDifficulty(level, V1);
  let best: { arrows: ArrowDef[]; seed: number; attempt: number; short: number } | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const seed = levelSeed(level, attempt);
    const rng = new Rng(seed);
    const arrows = buildCandidate(rng, p);
    const m = computeMetrics(p.width, p.height, arrows);
    if (!hardValid(p.width, p.height, arrows, m)) continue;
    assignColors(rng, p.width, p.height, arrows);
    if (acceptable(m, p)) return finalize(level, p, arrows, seed, attempt, false);
    const short = shortfall(m, p);
    if (!best || short < best.short) best = { arrows, seed, attempt, short };
  }
  if (best) return finalize(level, p, best.arrows, best.seed, best.attempt, false);
  return finalize(level, p, fallbackArrows(p.width, p.height), levelSeed(level, -1), -1, true);
}
