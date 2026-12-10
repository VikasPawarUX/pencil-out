import { describe, expect, it } from 'vitest';
import { generateLevel } from '../src/core/generator';
import { DX, DY } from '../src/core/types';
import { CREATURE, Centerline, CreatureBodyGeometry } from '../src/render/creatureGeometry';

const toWorld = (x: number, y: number, w: number, h: number) => ({ x: x - (w - 1) / 2, z: y - (h - 1) / 2 });

describe('creature geometry', () => {
  it('stays inside its own grid cells (creatures never overlap) for levels 1-300', () => {
    for (let l = 1; l <= 300; l++) {
      const lv = generateLevel(l);
      for (const a of lv.arrows) {
        const own = new Set(a.cells.map((c) => `${c.x},${c.y}`));
        const line = new Centerline(a.cells.map((c) => toWorld(c.x, c.y, lv.width, lv.height)));
        const body = new CreatureBodyGeometry(line);
        const pos = body.geometry.attributes.position.array as Float32Array;
        for (let i = 0; i < pos.length; i += 3) {
          const gx = Math.round(pos[i] + (lv.width - 1) / 2);
          const gy = Math.round(pos[i + 2] + (lv.height - 1) / 2);
          expect(own.has(`${gx},${gy}`), `level ${l} creature ${a.id} vertex outside its cells`).toBe(true);
        }
        body.dispose();
      }
    }
  });

  it('has one head at the leading end', () => {
    const lv = generateLevel(27);
    for (const a of lv.arrows) {
      const line = new Centerline(a.cells.map((c) => toWorld(c.x, c.y, lv.width, lv.height)));
      const body = new CreatureBodyGeometry(line);
      const pos = body.geometry.attributes.position.array as Float32Array;
      const head = a.cells[a.cells.length - 1];
      const hw = toWorld(head.x, head.y, lv.width, lv.height);
      // The furthest point along the travel direction is the nose, in the head cell.
      let best = -Infinity;
      for (let i = 0; i < pos.length; i += 3) {
        const along = (pos[i] - hw.x) * DX[a.dir] + (pos[i + 2] - hw.z) * DY[a.dir];
        best = Math.max(best, along);
      }
      expect(best).toBeCloseTo(CREATURE.noseExt, 2);
      // The head cell is full barrel width (the sharpened cone starts at its far edge).
      const width = (cell: { x: number; y: number }) => {
        const w = toWorld(cell.x, cell.y, lv.width, lv.height);
        let m = 0;
        for (let i = 0; i < pos.length; i += 3) {
          if (Math.abs(pos[i] - w.x) < 0.5 && Math.abs(pos[i + 2] - w.z) < 0.5) {
            const across = DX[a.dir] !== 0 ? Math.abs(pos[i + 2] - w.z) : Math.abs(pos[i] - w.x);
            m = Math.max(m, across);
          }
        }
        return m * 2;
      };
      expect(width(head)).toBeGreaterThanOrEqual(CREATURE.width - 1e-4);
      expect(width(head)).toBeLessThanOrEqual(CREATURE.width * 1.2 + 1e-3);
      body.dispose();
    }
  });
});
