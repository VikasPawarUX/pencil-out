import { themeIndexForLevel } from '../config';
import { analyzePuzzle } from '../core/analysis';
import { passages } from '../core/moves';
import type { LevelData } from '../core/types';
import { EXAMPLES } from '../../research/examples';
import { build } from '../../research/puzzleLab';

/**
 * One-use holes playtest (dev only, `?holes`): the solver-verified boards
 * from docs/level-design-proposal.md, played with holes that patch over
 * after one use. 1 teaches the rule (E8, no traps), 2–4 are V1–V3, where
 * one tempting first move loses the level.
 */
export const HOLE_PLAYTEST_IDS = ['E8', 'V1', 'V2', 'V3'] as const;

export function holePlaytestLevels(): LevelData[] {
  return HOLE_PLAYTEST_IDS.map((id, index) => {
    const ex = EXAMPLES.find((e) => e.id === id)!;
    const b = build(ex.spec);
    const { solvable: _solvable, cycle: _cycle, ...metrics } = analyzePuzzle(b.w, b.h, b.arrows, b.rubbers, passages(b.holes, true));
    const level = index + 1;
    return {
      level, width: b.w, height: b.h, boardMask: b.mask, arrows: b.arrows, rubbers: b.rubbers, holes: b.holes,
      oneUseHoles: true,
      twoWayHoles: true,
      mechanics: [...new Set(b.arrows.flatMap((a) => [a.double ? 'double' as const : null, a.tape !== undefined ? 'tape' as const : null]).filter((m) => m !== null)),
        ...(b.rubbers.length ? ['rubber' as const] : [])],
      metrics, tier: 'One-use holes playtest', profile: 'easy', plannedStructure: metrics.structure,
      themeIndex: themeIndexForLevel(1 + index * 4), seed: 0, attempt: 0, attempts: 0, fallback: false, generatorVersion: 9,
    };
  });
}
