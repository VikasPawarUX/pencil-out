import { ArrowDef, Cell, Dir, dirBetween } from './types';

/**
 * Pencil shape families, read from the path a pencil's body takes.
 *
 *   straight  no bends
 *   L         one bend
 *   J         two bends turning the same way, end legs of different length (a hook)
 *   U         two bends turning the same way, end legs of equal length (a cup)
 *   S         two bends turning opposite ways (a step)
 *   zigzag    three or more bends, always alternating, short runs (a staircase)
 *   multi     three or more bends otherwise (long winding pencils)
 *
 * Every shape ends in a straight run at the head, so the tip always points
 * the way the pencil moves.
 */
export type ShapeType = 'straight' | 'L' | 'J' | 'U' | 'S' | 'zigzag' | 'multi';
export const SHAPE_TYPES: ShapeType[] = ['straight', 'L', 'J', 'U', 'S', 'zigzag', 'multi'];

/** Lengths (in steps) of the straight runs along a path, tail to head, and the turn at each bend (+1 / -1). */
export function runsOf(cells: Cell[]): { runs: number[]; turns: number[] } {
  const runs: number[] = [];
  const turns: number[] = [];
  let prev: Dir | -1 = -1;
  for (let i = 1; i < cells.length; i++) {
    const d = dirBetween(cells[i - 1], cells[i]);
    if (d === prev) runs[runs.length - 1]++;
    else {
      if (prev !== -1) turns.push(((d - prev + 4) % 4) === 1 ? 1 : -1);
      runs.push(1);
      prev = d;
    }
  }
  return { runs, turns };
}

export function classifyShape(cells: Cell[]): ShapeType {
  const { runs, turns } = runsOf(cells);
  const bends = turns.length;
  if (bends === 0) return 'straight';
  if (bends === 1) return 'L';
  if (bends === 2) {
    if (turns[0] !== turns[1]) return 'S';
    // Same way twice: a cup. Even ends read as a U, uneven ends as a hook (J).
    return runs[0] === runs[2] ? 'U' : 'J';
  }
  let alternating = true;
  for (let i = 1; i < turns.length; i++) if (turns[i] === turns[i - 1]) alternating = false;
  let shortInner = true;
  for (let i = 1; i < runs.length - 1; i++) if (runs[i] > 2) shortInner = false;
  return alternating && shortInner ? 'zigzag' : 'multi';
}

export interface Composition {
  straight: number;
  curved: number;
  /** Curved share of all pencils (0-1). */
  curvedPct: number;
  shapeCounts: Record<ShapeType, number>;
  /** Distinct shape families on the board (straight counts as one). */
  shapeTypes: number;
  /** Pencils pointing up, right, down, left. */
  dirCounts: [number, number, number, number];
  dominantDir: Dir;
  /** Share of pencils pointing the most common way (0-1). */
  dominantDirPct: number;
  /**
   * Diversity scores, 0-100 (Gini-Simpson index, normalised to the most
   * diverse mix possible for this many pencils). Only + - * / are used, so
   * the values are identical on every device.
   */
  shapeDiversity: number;
  dirDiversity: number;
}

function diversity(counts: number[], kinds: number): number {
  const n = counts.reduce((a, b) => a + b, 0);
  if (n <= 1) return 0;
  let sum = 0;
  for (const c of counts) sum += (c * (c - 1)) / (n * (n - 1));
  const raw = 1 - sum;
  // Best possible: pencils spread as evenly as possible over min(kinds, n) kinds.
  const k = Math.min(kinds, n);
  let best = 0;
  for (let i = 0; i < k; i++) {
    const c = Math.floor(n / k) + (i < n % k ? 1 : 0);
    best += (c * (c - 1)) / (n * (n - 1));
  }
  const max = 1 - best;
  return max > 0 ? Math.round((raw / max) * 100) : 0;
}

export function composition(arrows: ArrowDef[]): Composition {
  const shapeCounts = Object.fromEntries(SHAPE_TYPES.map((s) => [s, 0])) as Record<ShapeType, number>;
  const dirCounts: [number, number, number, number] = [0, 0, 0, 0];
  for (const a of arrows) {
    shapeCounts[classifyShape(a.cells)]++;
    dirCounts[a.dir]++;
  }
  const n = arrows.length;
  const straight = shapeCounts.straight;
  let dominantDir: Dir = 0;
  for (let d = 1; d < 4; d++) if (dirCounts[d] > dirCounts[dominantDir]) dominantDir = d as Dir;
  return {
    straight,
    curved: n - straight,
    curvedPct: n ? (n - straight) / n : 0,
    shapeCounts,
    shapeTypes: SHAPE_TYPES.filter((s) => shapeCounts[s] > 0).length,
    dirCounts,
    dominantDir,
    dominantDirPct: n ? dirCounts[dominantDir] / n : 0,
    shapeDiversity: diversity(SHAPE_TYPES.map((s) => shapeCounts[s]), SHAPE_TYPES.length),
    dirDiversity: diversity(dirCounts, 4),
  };
}
