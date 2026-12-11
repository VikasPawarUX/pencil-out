/** Direction: 0 = up (-y), 1 = right (+x), 2 = down (+y), 3 = left (-x). */
export type Dir = 0 | 1 | 2 | 3;
export const DX: readonly number[] = [0, 1, 0, -1];
export const DY: readonly number[] = [-1, 0, 1, 0];

export interface Cell {
  x: number;
  y: number;
}

export interface ArrowDef {
  /** Id of the regular pencil that must escape before this ghost can move. */
  ghostFrom?: number;
  /** Matching barrel pattern, shared by the regular pencil and its ghost. */
  ghostMark?: number;
  id: number;
  /** Tail first, head last. Consecutive cells are 4-neighbours. */
  cells: Cell[];
  /** Escape direction = direction of the final segment. */
  dir: Dir;
  /** Index into PALETTE. */
  color: number;
  /**
   * Double-headed pencil (generator v4): sharpened at both ends, so it can
   * also escape from its first cell, in the direction cells[1] -> cells[0].
   */
  double?: boolean;
  /** Id of the pencil this one is taped to (generator v4). Both move as one. */
  tape?: number;
}

/** Which end of a pencil leads a move: 0 = head (last cell), 1 = tail (first cell, double-headed only). */
export type End = 0 | 1;

/**
 * Rubber (eraser) obstacle: a fixed w x h block of cells at (x, y). Never
 * moves; blocks every pencil path for the whole level. Ids start at
 * RUBBER_ID_BASE (core/moves) so they never clash with pencil ids.
 */
export interface Rubber {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Special mechanics a level can contain (generator v4). */
export type Mechanic = 'double' | 'rubber' | 'tape';
export type TutorialMechanic = Mechanic | 'hole' | 'ghost';

export interface PencilHole {
  entrance: Cell;
  exit: Cell;
}

export type { ProfileName, PuzzleStructure } from '../config';
import type { ProfileName, PuzzleStructure } from '../config';
import type { PuzzleAnalysis } from './analysis';

/** Difficulty metrics of a level (see core/analysis). */
export type PuzzleMetrics = Omit<PuzzleAnalysis, 'solvable' | 'cycle'>;

export interface LevelData {
  level: number;
  width: number;
  height: number;
  /** Optional placement mask, top row first. '#' is paper and '.' is cut away. */
  boardMask?: readonly string[];
  arrows: ArrowDef[];
  themeIndex: number;
  /** Board-size tier name from core/difficulty (kept for reference). */
  tier: string;
  /** Difficulty profile the level was generated for. */
  profile: ProfileName;
  /** Structure the generator aimed for (metrics.structure is what it got). */
  plannedStructure: PuzzleStructure;
  seed: number;
  /** Attempt index of the accepted candidate (-1 = fallback). */
  attempt: number;
  /** Candidates generated before one was accepted. */
  attempts: number;
  fallback: boolean;
  generatorVersion: number;
  metrics: PuzzleMetrics;
  /**
   * Shape and direction rules the level misses (v3 and later; empty = passes,
   * and hand-made tutorials are exempt). Absent on v1 and v2 levels.
   */
  validation?: string[];
  /** Rubber obstacles (generator v4; absent = none). */
  rubbers?: Rubber[];
  holes?: PencilHole[];
  /**
   * Each hole patches over after one pencil has gone through it (see
   * core/holeRules). Set on every curated level with holes (generator v7).
   */
  oneUseHoles?: boolean;
  /** Either hole of a pair works as the way in (see core/moves passages). Set with oneUseHoles. */
  twoWayHoles?: boolean;
  /** What a curated level is about (shown in the debug panel). */
  idea?: string;
  /** Special mechanics on the board (generator v4; absent = a classic level). */
  mechanics?: Mechanic[];
  /**
   * Planned mechanics the board had no valid place for (e.g. no two
   * neighbouring pencils can be taped without a deadlock). The level stays
   * solvable and is simply played without them.
   */
  mechanicNotes?: string[];
}

export function dirBetween(a: Cell, b: Cell): Dir {
  if (b.x > a.x) return 1;
  if (b.x < a.x) return 3;
  if (b.y > a.y) return 2;
  return 0;
}
