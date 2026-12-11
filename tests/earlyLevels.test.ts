import { expect, it } from 'vitest';
import { CURATED_GENERATOR_VERSION, EARLY_LEVELS_GENERATOR_VERSION, STRATEGY_GENERATOR_VERSION } from '../src/config';
import { generateLevel, levelFingerprint } from '../src/core/generator';
import { puzzleGeometryErrors } from '../src/core/grid';
import { solve } from '../src/core/solver';
import { SaveManager } from '../src/save/saveManager';
import goldenV5 from './golden-v5.json';

const levels = Array.from({ length: 15 }, (_, index) => generateLevel(index + 1, EARLY_LEVELS_GENERATOR_VERSION));

it('keeps both introductions and varies the decisions on the next boards', () => {
  for (const index of [0, 1, 2, 10]) {
    expect(levelFingerprint(levels[index])).toBe(goldenV5.fingerprints[index]);
  }
  for (const level of levels.slice(3).filter(({ level }) => level !== 11)) {
    const { width, height, arrows, rubbers, metrics } = level;
    expect(puzzleGeometryErrors(width, height, arrows, rubbers)).toEqual([]);
    expect(solve(width, height, arrows, rubbers).solvable).toBe(true);
    expect(metrics.initialFree).toBeLessThan(metrics.arrowCount);
    expect(metrics.depth).toBeGreaterThanOrEqual(2);
    expect(levelFingerprint(level)).not.toBe(goldenV5.fingerprints[level.level - 1]);
  }
  expect(levels[3].metrics.multiDeps).toBeGreaterThanOrEqual(2);
  expect(levels[5].metrics.maxUnlock).toBeGreaterThanOrEqual(2);
  expect(levels[7].metrics.initialFree).toBe(1);
  expect(levels[9].metrics.multiDeps).toBeGreaterThanOrEqual(2);
  expect(levels[13].metrics.score).toBeLessThan(levels[12].metrics.score);
  expect(levels[14].metrics.depth).toBeGreaterThan(levels[12].metrics.depth);
  for (const index of [11, 12, 14]) expect(levels[index].mechanics).toContain('double');
});

it('keeps reached v5 boards for returning players', () => {
  const save = new SaveManager();
  save.data = SaveManager.migrate({ version: 5, currentLevel: 8 });
  expect(save.data.v5UpTo).toBe(8);
  expect(SaveManager.migrate(save.data).v5UpTo).toBe(8);
  expect(save.generatorVersionFor(8)).toBe(STRATEGY_GENERATOR_VERSION);
  // Past what they reached on v5, a v5-era player goes straight to today's levels.
  expect(save.generatorVersionFor(9)).toBe(CURATED_GENERATOR_VERSION);
  for (const number of [4, 8, 12, 15, 31, 42]) {
    expect(levelFingerprint(generateLevel(number, STRATEGY_GENERATOR_VERSION))).toBe(goldenV5.fingerprints[number - 1]);
  }
});

it('keeps reached v6 boards for returning players, and the curated levels after them', () => {
  const save = new SaveManager();
  save.data = SaveManager.migrate({ version: 6, currentLevel: 23, highestCompleted: 22, v5UpTo: 4 });
  expect(save.data.v5UpTo).toBe(4);
  expect(save.data.v6UpTo).toBe(23);
  expect(SaveManager.migrate(save.data).v6UpTo).toBe(23);
  expect(save.generatorVersionFor(4)).toBe(STRATEGY_GENERATOR_VERSION);
  expect(save.generatorVersionFor(23)).toBe(EARLY_LEVELS_GENERATOR_VERSION);
  expect(save.generatorVersionFor(24)).toBe(CURATED_GENERATOR_VERSION);
  // A new player starts on the curated levels.
  const fresh = new SaveManager();
  fresh.data = SaveManager.migrate({});
  expect(fresh.generatorVersionFor(1)).toBe(CURATED_GENERATOR_VERSION);
});
