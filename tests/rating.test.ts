import { describe, expect, it } from 'vitest';
import { formatTime, starsFor } from '../src/game/rating';
import { SaveManager } from '../src/save/saveManager';
import { generateLevel } from '../src/core/generator';
import { GENERATOR_VERSION } from '../src/config';

describe('star rating', () => {
  it('is the hearts left: 3 hearts 3 stars, 2 hearts 2, 1 heart 1, none fails', () => {
    expect(starsFor(3)).toBe(3);
    expect(starsFor(2)).toBe(2);
    expect(starsFor(1)).toBe(1);
    expect(starsFor(0)).toBe(0);
    expect(starsFor(-1)).toBe(0);
    expect(starsFor(9)).toBe(3);
  });

  it('ignores time: the same hearts give the same stars however long it took', () => {
    // starsFor takes only hearts; completion time is shown as MM:SS and never rated.
    expect(starsFor.length).toBe(1);
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(24.9)).toBe('00:24');
    expect(formatTime(605)).toBe('10:05');
  });

  it('has no time goal anywhere: levels carry no target time', () => {
    for (const l of [1, 3, 20, 50, 100, 150]) expect('targetTime' in generateLevel(l)).toBe(false);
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

  it('starts new players with 10 hints and leaves an existing balance alone', () => {
    expect(SaveManager.migrate({}).hints).toBe(10);
    expect(SaveManager.migrate({ version: 7, hints: 3 }).hints).toBe(3);
    expect(SaveManager.migrate({ version: 7, hints: 0 }).hints).toBe(0);
  });

  it('keeps the best stars on a replay (never lower), and old stars as they were', () => {
    const s = new SaveManager();
    s.data.levels = { '7': { stars: 3, best: 61 } };
    let r = s.recordResult(7, 1, 20); // a replay with one heart left
    expect(s.data.levels['7'].stars).toBe(3);
    expect(r).toMatchObject({ newBestStars: false, gained: 0 });
    r = s.recordResult(8, 1, 20);
    expect(r).toMatchObject({ firstClear: true, stars: 1 });
    r = s.recordResult(8, 3, 90); // slower, but more hearts left: better
    expect(r).toMatchObject({ newBestStars: true, gained: 2, stars: 3 });
  });

  it('only ever improves stars and the tracked best time, independently', () => {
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
