import { describe, expect, it } from 'vitest';
import { escapeClearSeconds, formatTime, starsFor, targetBreakdown, targetTimeFor } from '../src/game/rating';
import { SaveManager } from '../src/save/saveManager';
import { generateLevel } from '../src/core/generator';
import { ESCAPE_ANIM, GENERATOR_VERSION, MECHANIC_MILESTONES, TARGET_TIME } from '../src/config';

describe('star rating', () => {
  it('follows the hearts x time table', () => {
    expect(starsFor(3, 20, 30)).toBe(3);
    expect(starsFor(3, 31, 30)).toBe(2);
    expect(starsFor(2, 20, 30)).toBe(2);
    expect(starsFor(2, 40, 30)).toBe(1);
    expect(starsFor(1, 20, 30)).toBe(1);
    expect(starsFor(1, 40, 30)).toBe(1);
    expect(starsFor(0, 10, 30)).toBe(0);
    expect(starsFor(3, 999, null)).toBe(3);
  });

  it('has no target for tutorials or levels without measured complexity', () => {
    expect(targetTimeFor({ tier: 'Tutorial' })).toBeNull();
    expect(targetTimeFor({ tier: 'Hard' })).toBeNull();
    expect(targetTimeFor(generateLevel(2))).toBeNull();
    expect(targetTimeFor(generateLevel(MECHANIC_MILESTONES.tape.intro))).toBeNull();
  });

  it('works the target out from the puzzle, the same for everyone', () => {
    const simple = generateLevel(8);
    const complex = generateLevel(150);
    const t1 = targetTimeFor(simple)!;
    const t2 = targetTimeFor(complex)!;
    expect(Number.isInteger(t1)).toBe(true);
    expect(t2).toBeGreaterThan(t1);
    expect(targetTimeFor(generateLevel(150))).toBe(t2);
    // A small early board gets a short target, not a fixed difficulty-band minute.
    expect(t1).toBeLessThanOrEqual(15);
    // Pre-v2 layouts use the same model (no fixed tier targets any more).
    const v1 = generateLevel(60, 1);
    expect(targetTimeFor(v1)).toBe(targetBreakdown(v1.metrics).target);
  });

  it('adds up its parts, counting a taped pair as one move', () => {
    for (const l of [12, 26, 41, 52, 99, 300]) {
      const lv = generateLevel(l);
      const b = targetBreakdown(lv.metrics);
      const k = TARGET_TIME;
      const sp = lv.metrics.special;
      expect(b.requiredMoves).toBe(lv.metrics.arrowCount - sp.tape);
      expect(b.moves).toBeCloseTo(k.perMove * b.requiredMoves);
      expect(b.special).toBeCloseTo(k.perDouble * sp.double + k.perRubber * sp.rubber + k.perTape * sp.tape);
      expect(b.raw).toBeCloseTo(b.base + b.moves + b.forced + b.dependency + b.openings + b.special + b.animation);
      expect(b.target).toBe(Math.max(k.min, Math.ceil(b.raw - 1e-9)));
    }
  });

  it('allows for the escape slide a waiting pencil cannot skip', () => {
    // Step the same motion EscapeAnim runs (60 fps) and compare.
    const sim = (dist: number) => {
      const dt = 1 / 240;
      let t = ESCAPE_ANIM.wind;
      let v = ESCAPE_ANIM.v0;
      let x = 0;
      while (x < dist) {
        v = Math.min(ESCAPE_ANIM.vMax, v + ESCAPE_ANIM.accel * dt);
        x += v * dt;
        t += dt;
      }
      return t;
    };
    for (const d of [1, 4, 7, 12]) expect(Math.abs(escapeClearSeconds(d) - sim(d))).toBeLessThan(0.02);
    const lv = generateLevel(150);
    expect(targetBreakdown(lv.metrics).animation).toBeCloseTo(lv.metrics.depth * escapeClearSeconds(lv.metrics.avgLength + TARGET_TIME.waitEdgeDistance + ESCAPE_ANIM.exitMargin));
  });

  it('formats MM:SS', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(24.9)).toBe('00:24');
    expect(formatTime(605)).toBe('10:05');
  });
});

describe('save records', () => {
  it('keeps old saves working and drops bad records', () => {
    const d = SaveManager.migrate({ version: 1, currentLevel: 7, highestCompleted: 6 });
    expect(d.currentLevel).toBe(7);
    expect(d.levels).toEqual({});
    const e = SaveManager.migrate({ levels: { '3': { stars: 2, best: 12.5 }, x: { stars: 9 }, '4': { stars: 5, best: -1 } } });
    expect(e.levels['3']).toEqual({ stars: 2, best: 12.5 });
    expect(e.levels['x']).toBeUndefined();
    expect(e.levels['4']).toEqual({ stars: 3, best: null });
  });

  it('pins pre-v2 players to the layouts they already reached', () => {
    const old = SaveManager.migrate({ version: 1, currentLevel: 42, highestCompleted: 41, levels: { '41': { stars: 3, best: 20 } } });
    expect(old.legacyUpTo).toBe(42);
    const fresh = SaveManager.migrate({ version: 2, currentLevel: 42, highestCompleted: 41, legacyUpTo: 0 });
    expect(fresh.legacyUpTo).toBe(0);
    const kept = SaveManager.migrate(JSON.parse(JSON.stringify(old)));
    expect(kept.legacyUpTo).toBe(42);
    const s = new SaveManager();
    s.data.legacyUpTo = 42;
    expect(s.generatorVersionFor(42)).toBe(1);
    expect(s.generatorVersionFor(43)).toBe(GENERATOR_VERSION);
    s.data.legacyUpTo = 0;
    expect(s.generatorVersionFor(1)).toBe(GENERATOR_VERSION);
  });

  it('pins v2-era players to the v2 layouts they already reached', () => {
    const v2 = SaveManager.migrate({ version: 2, currentLevel: 30, highestCompleted: 29, legacyUpTo: 10 });
    expect(v2.legacyUpTo).toBe(10);
    expect(v2.v2UpTo).toBe(30);
    expect(SaveManager.migrate(JSON.parse(JSON.stringify(v2))).v2UpTo).toBe(30);
    expect(SaveManager.migrate({ version: 1, currentLevel: 12 }).v2UpTo).toBe(0);
    const s = new SaveManager();
    s.data.legacyUpTo = 10;
    s.data.v2UpTo = 30;
    expect(s.generatorVersionFor(10)).toBe(1);
    expect(s.generatorVersionFor(11)).toBe(2);
    expect(s.generatorVersionFor(30)).toBe(2);
    expect(s.generatorVersionFor(31)).toBe(GENERATOR_VERSION);
  });

  it('only ever improves stars and best time, independently', () => {
    const s = new SaveManager();
    s.data.levels = {};
    let r = s.recordResult(5, 2, 40);
    expect(r).toMatchObject({ stars: 2, best: 40, newBestTime: true, newBestStars: true, gained: 2 });
    r = s.recordResult(5, 1, 30); // faster, fewer stars
    expect(s.data.levels['5']).toEqual({ stars: 2, best: 30 });
    expect(r).toMatchObject({ newBestTime: true, newBestStars: false, gained: 0 });
    r = s.recordResult(5, 3, 50); // more stars, slower
    expect(s.data.levels['5']).toEqual({ stars: 3, best: 30 });
    expect(r.gained).toBe(1);
    expect(s.totalStars()).toBe(3);
  });
});
