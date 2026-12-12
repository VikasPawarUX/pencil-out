import type { ArrowDef, PencilHole } from '../../src/core/types';

/**
 * Hand edits to generated levels, kept here so a rebuild reproduces them.
 * The board is regrown from `seed` with the plan row's recipe, using `grow`
 * pencils (and no portals) instead of the row's counts, then `add` and
 * `holes` go on top. The finished
 * board must still pass every gate for its plan row (whose pencil count
 * includes the added ones).
 */
export interface LevelEdit {
  seed: number;
  grow: [number, number];
  add: ArrowDef[];
  /** Hand-placed portals, replacing any the plan row would grow. */
  holes?: PencilHole[];
  trimLeft?: number;
  boardMask?: string[];
}

export const LEVEL_EDITS: Record<number, LevelEdit> = {
  // An upward pencil in the open right column: a way out through the top,
  // and one more pencil another has to wait for. The board under it is
  // chosen so the order matters (5 winning orders, see EARLY_ORDER_CAP).
  7: {
    seed: 72368470,
    grow: [5, 5],
    add: [
      { id: 5, color: 2, dir: 0, cells: [{ x: 4, y: 2 }, { x: 4, y: 1 }] },
      // The decoy: an L-shaped pencil in the empty bottom-left corner, aimed up
      // the open left column. It looks like a free first move, but the red
      // pencil at the top of that column only leaves late in the chain.
      { id: 6, color: 3, dir: 0, cells: [{ x: 1, y: 4 }, { x: 0, y: 4 }, { x: 0, y: 3 }, { x: 0, y: 2 }] },
    ],
  },
  // A portal between the top-left corner and the gap beside the rubber, plus
  // a short pencil in the left column aimed down at the rubber. Opening the
  // portal early wastes it: it is the way out for a pencil that needs it later.
  18: {
    seed: 3596870056,
    grow: [7, 7],
    add: [{ id: 7, color: 3, dir: 2, cells: [{ x: 0, y: 2 }, { x: 0, y: 3 }] }],
    holes: [{ entrance: { x: 0, y: 1 }, exit: { x: 2, y: 4 } }],
  },
  // Fill the bottom row of the U's notch, beside the portal, so that row
  // runs unbroken across the board.
  27: {
    seed: 3963934948,
    grow: [7, 7],
    add: [],
    boardMask: ['##..##', '##..##', '######', '######', '######', '######'],
  },
  // Cut the unused two-by-three corner below the green pencil.
  23: {
    seed: 1870116457,
    grow: [7, 7],
    add: [],
    boardMask: ['..####', '######', '######', '..####', '..###.', '..###.'],
  },
};
