import { themeIndexForLevel } from '../config';
import { analyzePuzzle } from '../core/analysis';
import { passages } from '../core/moves';
import type { ArrowDef, LevelData, Mechanic, PencilHole, ProfileName, Rubber } from '../core/types';
import data from './curatedLevels.json';

/**
 * Levels 1-100 of generator v7: fixed, hand-planned and exactly checked
 * (built by scripts/curate, plan in scripts/curate/plan.ts, every board
 * drawn in docs/levels-v7.md). Holes on these levels are one-use and
 * two-way. Levels past 100 keep coming from the generator.
 */
export interface CuratedLevel {
  level: number;
  idea: string;
  width: number;
  height: number;
  boardMask?: string[];
  arrows: ArrowDef[];
  rubbers: Rubber[];
  holes: PencilHole[];
  hand?: string;
  breather: boolean;
  showcase: boolean;
  seed: number;
  candidates: number;
}

export const CURATED: readonly CuratedLevel[] = data as CuratedLevel[];
export const CURATED_COUNT = CURATED.length;
export const CURATED_GENERATOR_VERSION = 7;

function profileFor(c: CuratedLevel): ProfileName {
  if (c.hand || (c.level === 20 && c.arrows.some((a) => a.ghostFrom !== undefined))) return 'tutorial';
  if (c.breather || c.level < 15) return 'easy';
  if (c.level < 40) return 'medium';
  if (c.level < 70) return 'hard';
  return 'expert';
}

/** The game's LevelData for a curated level (a fresh copy each call). */
export function curatedLevel(n: number): LevelData | null {
  const c = CURATED[n - 1];
  if (!c || c.level !== n) return null;
  const arrows = c.arrows.map((a) => ({ ...a, cells: a.cells.map((p) => ({ ...p })) }));
  const rubbers = c.rubbers.map((r) => ({ ...r }));
  const holes = c.holes.map((h) => ({ entrance: { ...h.entrance }, exit: { ...h.exit } }));
  const { solvable: _s, cycle: _c, ...metrics } = analyzePuzzle(c.width, c.height, arrows, rubbers, passages(holes, true));
  const mechanics: Mechanic[] = [];
  if (arrows.some((a) => a.double)) mechanics.push('double');
  if (rubbers.length) mechanics.push('rubber');
  if (arrows.some((a) => a.tape !== undefined)) mechanics.push('tape');
  const profile = profileFor(c);
  return {
    level: n, width: c.width, height: c.height, boardMask: c.boardMask ? [...c.boardMask] : undefined,
    arrows, rubbers, holes,
    oneUseHoles: holes.length > 0 || undefined,
    twoWayHoles: holes.length > 0 || undefined,
    mechanics: mechanics.length ? mechanics : undefined,
    themeIndex: themeIndexForLevel(n),
    tier: profile === 'tutorial' ? 'Tutorial' : `Curated ${c.breather ? 'breather' : c.showcase ? 'showcase' : 'level'}`,
    profile, plannedStructure: metrics.structure, metrics,
    seed: c.seed, attempt: 0, attempts: c.candidates, fallback: false,
    generatorVersion: CURATED_GENERATOR_VERSION,
    idea: c.idea,
  };
}
