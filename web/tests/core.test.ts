import { describe, expect, it } from 'vitest';
import { Rng, hashString, mulberry32 } from '../src/core/rng';
import { simulateExtraction, solve } from '../src/core/solver';
import { Grid, arrowGeometryErrors, checkEscape } from '../src/core/grid';
import { ArrowDef } from '../src/core/types';
import { SaveManager } from '../src/save/saveManager';

describe('rng', () => {
  it('is reproducible and engine-independent (known values)', () => {
    const r = mulberry32(12345);
    const seq = [r(), r(), r()].map((v) => Math.floor(v * 1e9));
    const r2 = mulberry32(12345);
    expect([r2(), r2(), r2()].map((v) => Math.floor(v * 1e9))).toEqual(seq);
    // Pinned reference values: if these change, every level changes.
    expect(hashString('ArrowOut3D')).toBe(3724951822);
    const p = mulberry32(12345);
    expect([p(), p(), p()].map((v) => v * 4294967296)).toEqual([4207900869, 1317490944, 2079646450]);
  });
  it('int stays within bounds', () => {
    const r = new Rng(7);
    for (let i = 0; i < 1000; i++) {
      const v = r.int(-3, 5);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThanOrEqual(5);
    }
  });
});

describe('collision rules', () => {
  const mk = (id: number, cells: [number, number][], dir: 0 | 1 | 2 | 3): ArrowDef => ({
    id,
    color: 0,
    dir,
    cells: cells.map(([x, y]) => ({ x, y })),
  });

  it('blocks when another arrow is anywhere in the ray, frees when removed', () => {
    const a = mk(0, [[0, 0], [1, 0]], 1);
    const b = mk(1, [[3, 1], [3, 0]], 0);
    const g = new Grid(5, 3);
    g.place(a);
    g.place(b);
    const c = checkEscape(g, a);
    expect(c.free).toBe(false);
    expect(c.blockerId).toBe(1);
    expect(c.freeSteps).toBe(1);
    g.remove(b);
    expect(checkEscape(g, a).free).toBe(true);
  });

  it('detects self-blocking geometry (body in front of head)', () => {
    // Spiral whose head points back into its own body (index 2 is still there
    // when the head arrives, so the snake would collide with itself).
    const a = mk(0, [[0, 1], [0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [1, 1]], 0);
    expect(arrowGeometryErrors(3, 3, a).some((e) => e.includes('self-blocking'))).toBe(true);
    const occ = new Int16Array(9).fill(-1);
    for (const c of a.cells) occ[c.y * 3 + c.x] = 0;
    expect(simulateExtraction(3, 3, occ, a)).toBe(false);
  });

  it('solver detects head-on deadlock as unsolvable', () => {
    const a = mk(0, [[0, 0], [1, 0]], 1);
    const b = mk(1, [[3, 0], [2, 0]], 3);
    expect(solve(4, 1, [a, b]).solvable).toBe(false);
  });
});

describe('save data', () => {
  it('migrates and sanitises stored values', () => {
    const d = SaveManager.migrate({ currentLevel: -4, highestCompleted: 12.7, sound: false, music: 'x' });
    expect(d.currentLevel).toBe(1);
    expect(d.highestCompleted).toBe(12);
    expect(d.sound).toBe(false);
    expect(d.music).toBe(true);
    expect(SaveManager.migrate(null).currentLevel).toBe(1);
  });
});
