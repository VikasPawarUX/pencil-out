import { describe, expect, it } from 'vitest';
import { EARLY_LEVELS_GENERATOR_VERSION, GENERATOR_VERSION, SPECIAL_MECHANICS_GENERATOR_VERSION } from '../src/config';
import { generateLevel, levelFingerprint } from '../src/core/generator';
import { puzzleGeometryErrors } from '../src/core/grid';
import { mechanicsFor } from '../src/core/mechanics';
import { buildOcc, endsOf, tipRay } from '../src/core/moves';
import { Rng } from '../src/core/rng';
import { solve } from '../src/core/solver';
import { STRATEGY_LEVELS } from '../src/core/strategyLevels';
import type { LevelData } from '../src/core/types';
import { PuzzleState } from '../src/game/puzzleState';
import { SaveManager } from '../src/save/saveManager';
import goldenV4 from './golden-v4.json';

const levelNumbers = Object.keys(STRATEGY_LEVELS).map(Number);
const current = levelNumbers.map((level) => generateLevel(level, EARLY_LEVELS_GENERATOR_VERSION));
const previous = levelNumbers.map((level) => generateLevel(level, SPECIAL_MECHANICS_GENERATOR_VERSION));

function blindClears(level: LevelData): number {
  const rng = new Rng(level.level);
  let clears = 0;
  for (let run = 0; run < 1024; run++) {
    const state = new PuzzleState(level);
    while (!state.won && !state.lost) {
      const pencil = rng.pick([...state.arrows.values()]);
      state.tap(pencil.id, rng.pick(endsOf(pencil)));
    }
    if (state.won) clears++;
  }
  return clears;
}

describe('v5 strategy progression', () => {
  it('alternates single openings, multiple dependencies, and group unlocks', () => {
    expect(levelNumbers).toEqual(Array.from({ length: 12 }, (_, i) => i + 31));
    for (const [index, level] of current.entries()) {
      const { width, height, arrows, rubbers, metrics } = level;
      expect(puzzleGeometryErrors(width, height, arrows, rubbers)).toEqual([]);
      expect(solve(width, height, arrows, rubbers).solvable, `level ${level.level}`).toBe(true);
      expect([...(level.mechanics ?? [])].sort()).toEqual(mechanicsFor(level.level).sort());
      expect(level.validation).toEqual([]);
      expect(metrics.forcedShare).toBeLessThan(0.8);
      if (index % 3 === 0) expect(metrics.initialFree).toBe(1);
      if (index % 3 === 1) {
        expect(metrics.initialFree).toBeGreaterThanOrEqual(2);
        expect(metrics.multiDeps).toBeGreaterThanOrEqual(4);
      }
      if (index % 3 === 2) expect(metrics.maxUnlock).toBeGreaterThanOrEqual(3);
    }
    const depth = (start: number) => current.slice(start, start + 4).reduce((sum, level) => sum + level.metrics.depth, 0);
    expect(depth(0)).toBeLessThan(depth(4));
    expect(depth(4)).toBeLessThan(depth(8));
  });

  it('puts different blockers in the paths of each taped pair on the featured levels', () => {
    for (const level of current.filter((level) => level.mechanics?.includes('tape'))) {
      const { width, height, arrows, rubbers } = level;
      const occ = buildOcc(width, height, arrows, rubbers);
      const blockers = (arrow: LevelData['arrows'][number]) =>
        new Set(tipRay(width, height, arrow, 0).map(({ x, y }) => occ[y * width + x]).filter((id) => id >= 0));
      const split = arrows.some((arrow) => {
        if (arrow.tape === undefined || arrow.id > arrow.tape) return false;
        const partner = arrows.find((candidate) => candidate.id === arrow.tape)!;
        const first = blockers(arrow);
        const second = blockers(partner);
        return [...first].some((id) => !second.has(id)) && [...second].some((id) => !first.has(id));
      });
      expect(split, `level ${level.level}`).toBe(true);
    }
  });

  it('makes blind tapping less effective with the normal three-heart rules', () => {
    const wins = (levels: LevelData[]) => levels.reduce((sum, level) => sum + blindClears(level), 0);
    expect(wins(current) / (1024 * current.length)).toBeLessThan(0.01);
    expect(wins(current)).toBeLessThan(wins(previous));
  });

  it('preserves v4 layouts already reached, including recorded levels', () => {
    const save = new SaveManager();
    save.data = SaveManager.migrate({ version: 4, currentLevel: 38, levels: { '40': { stars: 2, best: 40 } } });
    expect(save.data.v4UpTo).toBe(40);
    expect(SaveManager.migrate(save.data).v4UpTo).toBe(40);
    expect(save.generatorVersionFor(40)).toBe(SPECIAL_MECHANICS_GENERATOR_VERSION);
    expect(save.generatorVersionFor(41)).toBe(GENERATOR_VERSION);
    for (const level of previous) expect(levelFingerprint(level)).toBe(goldenV4.fingerprints[level.level - 1]);
  });
});
