import type { ArrowDef, Cell, Dir, Rubber } from '../core/types';
import { dirBetween } from '../core/types';

function pencil(id: number, color: number, cells: [number, number][], double = false): ArrowDef {
  const cs: Cell[] = cells.map(([x, y]) => ({ x, y }));
  const dir: Dir = dirBetween(cs[cs.length - 2], cs[cs.length - 1]);
  return double ? { id, color, cells: cs, dir, double: true } : { id, color, cells: cs, dir };
}

/**
 * Level 6 (generator v7): rubbers, taught on a board unlike level 3's.
 * Two double-headed pencils stand upright as mirror images. The orange one
 * has a rubber above it, so only its bottom end works: the hand shows that
 * move first. The yellow one has a rubber below it, so it can only leave
 * upwards, once the pencil over it and the one that pencil waits for have
 * gone. The pink pencil needs both doubles out of its row.
 * Double-headed pencils are always 4+ cells, tips 3+ apart (doubleFits).
 */
export const RUBBER_TUTORIAL: { width: number; height: number; arrows: ArrowDef[]; rubbers: Rubber[] } = {
  width: 7,
  height: 6,
  arrows: [
    pencil(0, 5, [[2, 1], [2, 2], [2, 3], [2, 4]], true),
    pencil(1, 1, [[5, 4], [5, 3], [5, 2], [5, 1]], true),
    pencil(2, 0, [[0, 2], [1, 2]]),
    pencil(3, 2, [[3, 4], [4, 4]]),
    pencil(4, 4, [[3, 0], [4, 0], [5, 0]]),
    pencil(5, 3, [[6, 0], [6, 1], [6, 2]]),
  ],
  rubbers: [
    { id: 1000, x: 2, y: 0, w: 1, h: 1 },
    { id: 1001, x: 5, y: 5, w: 1, h: 1 },
  ],
};
