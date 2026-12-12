import type { ArrowDef, Cell, Dir, PencilHole, Rubber } from '../core/types';
import { dirBetween } from '../core/types';

function pencil(id: number, color: number, cells: [number, number][]): ArrowDef {
  const cs: Cell[] = cells.map(([x, y]) => ({ x, y }));
  const dir: Dir = dirBetween(cs[cs.length - 2], cs[cs.length - 1]);
  return { id, color, cells: cs, dir };
}

/**
 * Level 10 (generator v7): holes, taught on one small board.
 * The blue pencil points straight at a rubber, but the hole in front of it
 * carries it out at the top: the hand shows that move first. It was holding
 * up the pink pencil, which holds up the green one; the yellow one is free.
 * Only the blue pencil ever needs the hole, so its closing costs nothing.
 */
export const HOLE_TUTORIAL: { width: number; height: number; arrows: ArrowDef[]; rubbers: Rubber[]; holes: PencilHole[] } = {
  width: 5,
  height: 5,
  arrows: [
    pencil(0, 0, [[0, 2], [1, 2]]),
    pencil(1, 2, [[1, 4], [1, 3]]),
    pencil(2, 3, [[3, 4], [2, 4]]),
    pencil(3, 1, [[4, 3], [4, 4]]),
  ],
  rubbers: [{ id: 1000, x: 4, y: 2, w: 1, h: 1 }],
  holes: [{ entrance: { x: 3, y: 2 }, exit: { x: 1, y: 0 } }],
};
