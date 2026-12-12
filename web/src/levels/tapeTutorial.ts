import type { ArrowDef, Cell, Dir } from '../core/types';
import { dirBetween } from '../core/types';

function pencil(id: number, color: number, cells: [number, number][], tape?: number): ArrowDef {
  const cs: Cell[] = cells.map(([x, y]) => ({ x, y }));
  const dir: Dir = dirBetween(cs[cs.length - 2], cs[cs.length - 1]);
  return tape === undefined ? { id, color, cells: cs, dir } : { id, color, cells: cs, dir, tape };
}

/**
 * Level 15 (generator v7): taped pencils, taught on one small board.
 * The older generator's tape tutorial without its empty first column.
 * The blue and pink pencils are taped together and both point up; the yellow
 * pencil across the top holds up the pink one, so it goes first (the hand
 * shows it), then the pair leaves together.
 */
export const TAPE_TUTORIAL: { width: number; height: number; arrows: ArrowDef[] } = {
  width: 4,
  height: 5,
  arrows: [
    pencil(0, 0, [[0, 4], [0, 3], [0, 2]], 1),
    pencil(1, 2, [[1, 4], [1, 3], [1, 2]], 0),
    pencil(2, 1, [[1, 0], [2, 0], [3, 0]]),
    pencil(3, 3, [[3, 2], [2, 2]]),
    pencil(4, 5, [[2, 4], [3, 4], [3, 3]]),
  ],
};
