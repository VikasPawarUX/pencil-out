import type { ArrowDef } from '../../src/core/types';

/**
 * Hand edits to generated levels, kept here so a rebuild reproduces them.
 * The board is regrown from `seed` with the plan row's recipe, using `grow`
 * pencils instead of the row's count, then `add` goes on top. The finished
 * board must still pass every gate for its plan row (whose pencil count
 * includes the added ones).
 */
export interface LevelEdit {
  seed: number;
  grow: [number, number];
  add: ArrowDef[];
}

export const LEVEL_EDITS: Record<number, LevelEdit> = {
  // An upward pencil in the open right column: a way out through the top,
  // and one more pencil another has to wait for. The board under it is
  // chosen so the order matters (5 winning orders, see EARLY_ORDER_CAP).
  7: {
    seed: 72368470,
    grow: [5, 5],
    add: [{ id: 5, color: 2, dir: 0, cells: [{ x: 4, y: 2 }, { x: 4, y: 1 }] }],
  },
};
