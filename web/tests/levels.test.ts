import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DIFFICULTY_PROFILES, EARLY_LEVELS_GENERATOR_VERSION, GENERATOR_VERSION, PALETTE, THEMES, themeIndexForLevel } from '../src/config';
import { boardDims, compositionTargets, diversityIssues, generateLevel, levelFingerprint, planFor, profileShapes, profileTargets } from '../src/core/generator';
import { generateLevelV1 } from '../src/core/generatorV1';
import { generateLevelV2 } from '../src/core/generatorV2';
import { leadDir, leadShape } from '../src/debug/batchValidate';
import { analyzePuzzle } from '../src/core/analysis';
import { puzzleGeometryErrors } from '../src/core/grid';
import { endsOf, memberCheck, oriented } from '../src/core/moves';
import { simulateExtraction, solve } from '../src/core/solver';
import { PuzzleState } from '../src/game/puzzleState';
import { LevelData } from '../src/core/types';
import { getDifficulty } from '../src/core/difficulty';
import { EARLY_LEVELS, STRATEGY_LEVELS } from '../src/core/strategyLevels';
import { EARLY_DEPENDENCY_BOARD } from '../src/core/tutorialLevels';

const LEVEL_COUNT = 1000;
const here = dirname(fileURLToPath(import.meta.url));
const GOLDEN = join(here, 'golden.json');
const GOLDEN_V1 = join(here, 'golden-v1.json');
const GOLDEN_V2 = join(here, 'golden-v2.json');
const GOLDEN_V3 = join(here, 'golden-v3.json');
const GOLDEN_V6 = join(here, 'golden-v6.json');

// The generator's own rules are checked on its output (v6). Since generator v7,
// levels 1-100 are curated boards instead (tests/curatedLevels.test.ts);
// v6 still builds every level after 100 and the levels players kept from it.
const V6 = EARLY_LEVELS_GENERATOR_VERSION;
// Generate once, timing each level.
const levels: LevelData[] = [];
const times: number[] = [];
for (let l = 1; l <= LEVEL_COUNT; l++) {
  const t0 = performance.now();
  levels.push(generateLevel(l, V6));
  times.push(performance.now() - t0);
}

describe(`first ${LEVEL_COUNT} levels`, () => {
  it('have valid geometry: in-bounds, connected, no overlaps, no self-blocking', () => {
    for (const lv of levels) {
      const errs = puzzleGeometryErrors(lv.width, lv.height, lv.arrows, lv.rubbers);
      expect(errs, `level ${lv.level}`).toEqual([]);
      for (const a of lv.arrows) {
        expect(a.cells.length).toBeGreaterThanOrEqual(2);
        expect(a.color).toBeGreaterThanOrEqual(0);
        expect(a.color).toBeLessThan(PALETTE.length);
      }
    }
  });

  it('are all solvable and start with at least one available move', () => {
    for (const lv of levels) {
      const res = solve(lv.width, lv.height, lv.arrows, lv.rubbers);
      expect(res.solvable, `level ${lv.level}`).toBe(true);
      expect(res.initialFree.length, `level ${lv.level}`).toBeGreaterThanOrEqual(1);
      expect(res.order.length).toBe(lv.arrows.length);
    }
  });

  it('never use the emergency fallback', () => {
    expect(levels.filter((l) => l.fallback).map((l) => l.level)).toEqual([]);
  });

  it('gameplay collision rules agree with the solver at every step', () => {
    for (const lv of levels) {
      const state = new PuzzleState(lv);
      const res = solve(lv.width, lv.height, lv.arrows, lv.rubbers);
      for (const mv of res.moves) {
        // At each step, every end of every pencil: the shared ray rule matches
        // an independent step-by-step slide simulation (rubbers and a taped
        // partner count as obstacles).
        for (const a of state.arrows.values()) {
          for (const e of endsOf(a)) {
            expect(memberCheck(lv.width, lv.height, state.grid.occ, a, e).free, `level ${lv.level} arrow ${a.id} end ${e}`).toBe(
              simulateExtraction(lv.width, lv.height, state.grid.occ, oriented(a, e)),
            );
          }
        }
        const r = state.tap(mv.id, mv.end);
        expect(r.kind, `level ${lv.level} arrow ${mv.id}`).toBe('escape');
      }
      expect(state.won).toBe(true);
      expect(state.hearts).toBe(3);
    }
  });

  it('cost a heart for blocked taps and fail at zero hearts', () => {
    const lv = levels[2]; // level 3 has blocked arrows
    const state = new PuzzleState(lv);
    const free = new Set(state.freeArrowIds());
    const blocked = lv.arrows.find((a) => !free.has(a.id))!;
    for (let i = 0; i < 3; i++) expect(state.tap(blocked.id).kind).toBe('blocked');
    expect(state.hearts).toBe(0);
    expect(state.lost).toBe(true);
    expect(state.tap([...free][0]).kind).toBe('ignored');
  });

  it('are deterministic on repeated generation', () => {
    for (const l of [1, 2, 3, 4, 17, 50, 99, 101, 250, 500, 777, 1000]) {
      expect(levelFingerprint(generateLevel(l, V6))).toBe(levelFingerprint(levels[l - 1]));
    }
  });

  it('match the committed golden fingerprints (cross-browser / cross-version guard)', () => {
    // What players get today: curated levels 1-100, then the generator.
    const current = {
      generatorVersion: GENERATOR_VERSION,
      fingerprints: levels.map((l) => levelFingerprint(l.level <= 100 ? generateLevel(l.level) : l)),
    };
    if (!existsSync(GOLDEN) || process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN, JSON.stringify(current, null, 0) + '\n');
      return;
    }
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8'));
    expect(golden.generatorVersion, 'bump GENERATOR_VERSION and regenerate golden.json deliberately').toBe(GENERATOR_VERSION);
    const diffs = current.fingerprints.map((f, i) => (f === golden.fingerprints[i] ? null : i + 1)).filter(Boolean);
    expect(diffs, 'levels whose content changed').toEqual([]);
  });

  it('keep every v6 layout exactly, for players pinned to it and for every level after 100', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_V6, 'utf8')) as { generatorVersion: number; fingerprints: string[] };
    expect(golden.generatorVersion).toBe(6);
    const diffs = levels.map((l, i) => (levelFingerprint(l) === golden.fingerprints[i] ? null : i + 1)).filter(Boolean);
    expect(diffs).toEqual([]);
    for (const l of [101, 250, 1000]) expect(levelFingerprint(generateLevel(l))).toBe(golden.fingerprints[l - 1]);
  });

  it('keep every classic (v3) layout exactly, for players pinned to it and as the base of v4', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_V3, 'utf8')) as { generatorVersion: number; fingerprints: string[] };
    expect(golden.generatorVersion).toBe(3);
    const diffs: number[] = [];
    for (let l = 1; l <= golden.fingerprints.length; l++) {
      if (levelFingerprint(generateLevel(l, 3)) !== golden.fingerprints[l - 1]) diffs.push(l);
    }
    expect(diffs).toEqual([]);
    // Classic levels outside the curated progressions reuse the v3 board.
    for (const lv of levels.filter(({ level, mechanics }) =>
      !mechanics && !STRATEGY_LEVELS[level] && !EARLY_LEVELS[level] && level !== EARLY_DEPENDENCY_BOARD.level)) {
      expect(levelFingerprint(lv)).toBe(golden.fingerprints[lv.level - 1]);
    }
  });

  it('generate quickly', () => {
    // Other test files run in parallel, so a single reading can catch a stall
    // (GC, another worker): re-time any outlier on its own and keep the faster.
    const settled = times.map((ms, i) => {
      if (ms < 250) return ms;
      const t0 = performance.now();
      generateLevel(i + 1, V6);
      return Math.min(ms, performance.now() - t0);
    });
    const worst = Math.max(...settled);
    const avg = settled.reduce((a, b) => a + b, 0) / settled.length;
    // v3 runs 20-30 full attempts per level (shape templates, repairs).
    expect(avg).toBeLessThan(120);
    expect(worst).toBeLessThan(400);
  });

  it('use varied board sizes near the tier size, readable sizes, and deterministic themes', () => {
    for (const lv of levels) {
      const p = getDifficulty(lv.level);
      if (lv.level > 3 && lv.profile !== 'tutorial') {
        expect([lv.width, lv.height]).toEqual(boardDims(lv.level));
        expect(Math.abs(lv.width - p.width), `level ${lv.level}`).toBeLessThanOrEqual(1);
        expect(Math.abs(lv.height - p.height), `level ${lv.level}`).toBeLessThanOrEqual(1);
      }
      expect(Math.max(lv.width, lv.height)).toBeLessThanOrEqual(12);
      expect(lv.themeIndex).toBe(themeIndexForLevel(lv.level));
      expect(lv.themeIndex).toBeLessThan(THEMES.length);
    }
    expect(themeIndexForLevel(1)).toBe(themeIndexForLevel(10));
    expect(themeIndexForLevel(11)).not.toBe(themeIndexForLevel(10));
  });

  it('get harder as the player progresses', () => {
    const bands: [number, number][] = [[4, 10], [11, 20], [21, 35], [36, 50], [51, 75], [76, 100]];
    const avg = (from: number, to: number, f: (l: LevelData) => number) => {
      const s = levels.slice(from - 1, to);
      return s.reduce((a, l) => a + f(l), 0) / s.length;
    };
    const scores = bands.map(([a, b]) => avg(a, b, (l) => l.metrics.score));
    const arrows = bands.map(([a, b]) => avg(a, b, (l) => l.metrics.arrowCount));
    for (let i = 1; i < bands.length; i++) {
      expect(scores[i], `score band ${i}`).toBeGreaterThan(scores[i - 1]);
      expect(arrows[i], `arrow band ${i}`).toBeGreaterThan(arrows[i - 1]);
    }
    // Advanced levels stay at least as demanding as the 51-75 band.
    expect(avg(101, 1000, (l) => l.metrics.score)).toBeGreaterThan(scores[4]);
  });

  it('avoid trivially simple puzzles after the tutorial', () => {
    for (const lv of levels.slice(10).filter((l) => l.profile !== 'tutorial')) {
      const m = lv.metrics;
      expect(m.depth, `level ${lv.level}`).toBeGreaterThanOrEqual(2);
      expect(m.initialFree / m.arrowCount, `level ${lv.level}`).toBeLessThanOrEqual(0.6);
      expect(m.occupancy, `level ${lv.level}`).toBeGreaterThanOrEqual(0.55);
    }
  });

  it('limit openings by difficulty profile (hard and up: one to a few)', () => {
    const avgFree = (p: string, which: 'classic' | 'all' = 'classic') => {
      const s = levels.filter((l) => l.profile === p && l.level > 3 && (which === 'all' || !l.mechanics));
      return s.reduce((a, l) => a + l.metrics.initialFree, 0) / s.length;
    };
    expect(avgFree('hard')).toBeLessThanOrEqual(3);
    expect(avgFree('expert')).toBeLessThanOrEqual(2.5);
    // v3's longer curved pencils leave slightly more openings than v2's 2.0.
    expect(avgFree('master')).toBeLessThanOrEqual(2.15);
    // Special mechanics may add a little: a double-headed pencil stopped by a
    // rubber is meant to be free at its other end.
    expect(avgFree('expert', 'all')).toBeLessThanOrEqual(2.5);
    expect(avgFree('master', 'all')).toBeLessThanOrEqual(2.25);
    // Nearly every level stays within one opening of its profile's range.
    const off = levels.filter((l) => {
      if (l.level <= 3 || l.profile === 'tutorial') return false;
      const t = profileTargets(DIFFICULTY_PROFILES[l.profile], l.metrics.arrowCount);
      return l.metrics.initialFree > t.open[1] + 2;
    });
    // Targets are soft (best of a bounded number of attempts): allow a rare miss.
    expect(off.length, `levels ${off.map((l) => l.level).join(',')}`).toBeLessThanOrEqual(3);
    // Single-opening puzzles are common later on.
    expect(levels.slice(100).filter((l) => l.metrics.initialFree === 1).length).toBeGreaterThan(150);
  });

  it('keep the pressure on through the solve on hard levels', () => {
    for (const lv of levels.filter((l) => l.level > 30 && (l.profile === 'expert' || l.profile === 'master'))) {
      const m = lv.metrics;
      expect(m.avgAvailable, `level ${lv.level}`).toBeLessThan(4);
      // ...but are never a pure one-way corridor.
      if (m.arrowCount >= 10) expect(m.forcedShare, `level ${lv.level}`).toBeLessThan(1);
    }
  });

  it('reach the planned dependency depth on average', () => {
    for (const p of ['medium', 'hard', 'expert', 'master'] as const) {
      const s = levels.filter((l) => l.profile === p && l.level > 3);
      const avg = s.reduce((a, l) => a + l.metrics.depth, 0) / s.length;
      expect(avg, p).toBeGreaterThanOrEqual(DIFFICULTY_PROFILES[p].depth[0]);
    }
  });

  it('carry metrics that match a fresh analysis', () => {
    for (const lv of levels.filter((_, i) => i % 37 === 0)) {
      const { solvable, cycle: _c, ...m } = analyzePuzzle(lv.width, lv.height, lv.arrows, lv.rubbers);
      expect(solvable).toBe(true);
      expect(m).toEqual(lv.metrics);
    }
  });
});

describe('shape and direction variety', () => {
  // Hand-made tutorials (levels 1-3 and the mechanic introductions) are exempt.
  const generated = levels.filter((l) => l.level > 3 && l.profile !== 'tutorial');

  it('never generates a board of only straight pencils after the hand-made tutorials', () => {
    expect(generated.filter((l) => l.metrics.composition.curved === 0).map((l) => l.level)).toEqual([]);
  });

  it('meets every shape and direction rule on every generated level', () => {
    const bad = generated.map((l) => ({ l: l.level, i: diversityIssues(l.profile, l.arrows.length, l.metrics.composition) })).filter((x) => x.i.length);
    expect(bad, JSON.stringify(bad.slice(0, 5))).toEqual([]);
    for (const l of generated) expect(l.validation, `level ${l.level}`).toEqual([]);
  });

  it('reaches each profile’s curved share and direction spread', () => {
    for (const l of generated) {
      const c = l.metrics.composition;
      const t = compositionTargets(l.profile, l.arrows.length);
      expect(c.curved, `level ${l.level}`).toBeGreaterThanOrEqual(t.curved);
      const dirs = c.dirCounts.filter((x) => x > 0).length;
      if (l.arrows.length >= 6) {
        expect(dirs, `level ${l.level}`).toBeGreaterThanOrEqual(3);
        expect(Math.max(...c.dirCounts) * 2, `level ${l.level}`).toBeLessThanOrEqual(l.arrows.length);
      } else expect(dirs, `level ${l.level}`).toBeGreaterThanOrEqual(2);
    }
    // On average all four directions appear on larger boards.
    const large = generated.filter((l) => l.arrows.length >= 10);
    expect(large.reduce((a, l) => a + l.metrics.composition.dirCounts.filter((x) => x > 0).length, 0) / large.length).toBeGreaterThan(3.8);
  });

  it('introduces shape families by profile: L and J early, multi-bend later', () => {
    const has = (p: string, shape: string) => generated.filter((l) => l.profile === p && l.metrics.composition.shapeCounts[shape as 'L'] > 0).length;
    expect(has('easy', 'L') + has('easy', 'J')).toBeGreaterThan(0);
    expect(has('medium', 'U') + has('medium', 'S')).toBeGreaterThan(0);
    const master = generated.filter((l) => l.profile === 'master');
    expect(has('master', 'multi') / master.length).toBeGreaterThan(0.8);
  });

  it('varies neighbouring levels: size, structure, featured shape and direction', () => {
    let size = 0;
    let structure = 0;
    let shape = 0;
    let dir = 0;
    for (let i = 1; i < generated.length; i++) {
      const a = generated[i - 1];
      const b = generated[i];
      if (a.width === b.width && a.height === b.height) size++;
      if (a.plannedStructure === b.plannedStructure) structure++;
      if (leadShape(a.metrics.composition) && leadShape(a.metrics.composition) === leadShape(b.metrics.composition)) shape++;
      if (leadDir(a.metrics.composition) >= 0 && leadDir(a.metrics.composition) === leadDir(b.metrics.composition)) dir++;
      // The plan itself never repeats a featured family or direction (between true neighbours).
      const pa = planFor(a.level);
      const pb = planFor(b.level);
      if (b.level !== a.level + 1) continue;
      if (pa.profile === pb.profile && profileShapes(pa.profile).length > 1) expect(pa.focusShape, `level ${b.level}`).not.toBe(pb.focusShape);
      expect(pa.focusDir, `level ${b.level}`).not.toBe(pb.focusDir);
    }
    const n = generated.length - 1;
    expect(size / n).toBeLessThan(0.01);
    expect(structure / n).toBeLessThan(0.05);
    expect(shape / n).toBeLessThan(0.25);
    expect(dir / n).toBeLessThan(0.15);
  });
});

describe('tutorial levels', () => {
  it('teach in order: all free, then one dependency, then a chain', () => {
    const [l1, l2, l3] = levels;
    expect(l1.metrics.initialFree).toBe(l1.arrows.length);
    expect(l2.metrics.initialFree).toBe(l2.arrows.length - 1);
    expect(l3.metrics.initialFree).toBe(1);
    expect(l3.metrics.depth).toBeGreaterThanOrEqual(3);
  });
});

describe('generator v2 (levels released before v3)', () => {
  it('still reproduces every released v2 layout exactly', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_V2, 'utf8')) as { generatorVersion: number; fingerprints: string[] };
    expect(golden.generatorVersion).toBe(2);
    const diffs: number[] = [];
    for (let l = 1; l <= golden.fingerprints.length; l++) {
      if (levelFingerprint(generateLevelV2(l)) !== golden.fingerprints[l - 1]) diffs.push(l);
      if (l % 100 === 0) expect(levelFingerprint(generateLevel(l, 2))).toBe(golden.fingerprints[l - 1]);
    }
    expect(diffs).toEqual([]);
  });
});

describe('generator v1 (levels released before v2)', () => {
  it('still reproduces every released v1 layout exactly', () => {
    const golden = JSON.parse(readFileSync(GOLDEN_V1, 'utf8')) as { generatorVersion: number; fingerprints: string[] };
    expect(golden.generatorVersion).toBe(1);
    const diffs: number[] = [];
    for (let l = 1; l <= golden.fingerprints.length; l++) {
      const lv = generateLevelV1(l);
      if (levelFingerprint(lv) !== golden.fingerprints[l - 1]) diffs.push(l);
      if (l % 50 === 0) expect(levelFingerprint(generateLevel(l, 1))).toBe(golden.fingerprints[l - 1]);
    }
    expect(diffs).toEqual([]);
  });
});
