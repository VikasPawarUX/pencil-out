import { ESCAPE_ANIM, MAX_HEARTS, TARGET_TIME } from '../config';
import type { LevelData } from '../core/types';

/**
 * Star rating: hearts measure accuracy, time measures efficiency.
 * Start from the hearts kept, drop one star when over the target time, and
 * never award less than one star for a completed level.
 */

type TimedLevel = Pick<LevelData, 'tier'> & Partial<Pick<LevelData, 'profile' | 'metrics'>>;
type TimedMetrics = Pick<LevelData['metrics'], 'arrowCount' | 'depth' | 'forcedMoves' | 'initialFree' | 'avgLength'> &
  Partial<Pick<LevelData['metrics'], 'special' | 'avgAvailable'>>;

/** Where a level's target time comes from (seconds; see TARGET_TIME). */
export interface TargetBreakdown {
  /** Successful moves needed to clear the board (a taped pair is one). */
  requiredMoves: number;
  base: number;
  moves: number;
  forced: number;
  /** Dependency layers. */
  dependency: number;
  /** Few ways in at the start: finding the first move. */
  openings: number;
  /** Double-headed pencils, rubbers and taped pairs. */
  special: number;
  /** Unavoidable waits for blockers to slide out of the way. */
  animation: number;
  /** Before rounding. */
  raw: number;
  target: number;
}

/** Seconds from a tap until an escaping pencil has slid `distance` cells (its path is then clear). */
export function escapeClearSeconds(distance: number): number {
  const { wind, v0, accel, vMax } = ESCAPE_ANIM;
  const tMax = (vMax - v0) / accel;
  const dMax = v0 * tMax + 0.5 * accel * tMax * tMax;
  const slide = distance <= dMax ? (-v0 + Math.sqrt(v0 * v0 + 2 * accel * distance)) / accel : tMax + (distance - dMax) / vMax;
  return wind + slide;
}

/** The target time and its parts for a generated puzzle. */
export function targetBreakdown(m: TimedMetrics): TargetBreakdown {
  const k = TARGET_TIME;
  const sp = m.special;
  const requiredMoves = m.arrowCount - (sp?.tape ?? 0);
  const base = k.base;
  const moves = k.perMove * requiredMoves;
  const forced = k.perForced * m.forcedMoves;
  const dependency = k.perDepth * m.depth;
  const openings = k.perMissingOpening * Math.max(0, k.openingsAtEase - m.initialFree);
  const special = sp ? k.perDouble * sp.double + k.perRubber * sp.rubber + k.perTape * sp.tape : 0;
  const animation = m.depth * escapeClearSeconds(m.avgLength + k.waitEdgeDistance + ESCAPE_ANIM.exitMargin);
  const raw = base + moves + forced + dependency + openings + special + animation;
  const target = Math.max(k.min, Math.ceil(raw - 1e-9));
  return { requiredMoves, base, moves, forced, dependency, openings, special, animation, raw, target };
}

/** Target time in seconds for a level, or null when there is no time goal (tutorials). */
export function targetTimeFor(level: TimedLevel): number | null {
  if (level.tier === 'Tutorial' || level.profile === 'tutorial' || !level.metrics) return null;
  return targetBreakdown(level.metrics).target;
}

/** Target time from a puzzle's metrics (see targetBreakdown). */
export function complexityTargetTime(m: TimedMetrics): number {
  return targetBreakdown(m).target;
}

export function starsFor(hearts: number, seconds: number, target: number | null): number {
  if (hearts <= 0) return 0;
  const h = Math.min(MAX_HEARTS, Math.floor(hearts));
  const late = target !== null && seconds > target;
  return Math.max(1, h - (late ? 1 : 0));
}

/** MM:SS (minutes keep counting past 59). */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
