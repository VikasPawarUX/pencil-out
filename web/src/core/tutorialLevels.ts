import { ArrowDef, Cell, Dir, Mechanic, Rubber, dirBetween } from './types';

/**
 * Hand-authored teaching levels (validated by the same tests as generated ones).
 *  1: tap an unobstructed arrow (all arrows free).
 *  2: arrows move the way they point (one arrow waits for another).
 *  3: blocked arrows (a dependency chain; only one arrow starts free).
 */
interface TutorialLevel {
  width: number;
  height: number;
  arrows: ArrowDef[];
  rubbers?: Rubber[];
}

function arrow(id: number, color: number, cells: [number, number][], extra: Partial<Pick<ArrowDef, 'double' | 'tape'>> = {}): ArrowDef {
  const cs: Cell[] = cells.map(([x, y]) => ({ x, y }));
  const dir: Dir = dirBetween(cs[cs.length - 2], cs[cs.length - 1]);
  return { id, color, cells: cs, dir, ...extra };
}

export const TUTORIAL_LEVELS: Record<number, TutorialLevel> = {
  1: {
    width: 4,
    height: 4,
    arrows: [
      arrow(0, 0, [[0, 0], [1, 0], [2, 0]]),
      arrow(1, 2, [[1, 2], [2, 2], [3, 2]]),
      arrow(2, 3, [[0, 1], [0, 2], [0, 3]]),
    ],
  },
  2: {
    width: 4,
    height: 4,
    arrows: [
      arrow(0, 4, [[1, 1], [1, 0]]),
      arrow(1, 1, [[0, 1], [0, 2], [0, 3]]),
      arrow(2, 0, [[2, 3], [3, 3], [3, 2]]),
      arrow(3, 2, [[2, 1], [2, 2], [1, 2]]),
    ],
  },
  3: {
    width: 4,
    height: 4,
    arrows: [
      arrow(0, 1, [[3, 3], [3, 2], [3, 1]]),
      arrow(1, 0, [[1, 0], [2, 0], [3, 0]]),
      arrow(2, 3, [[0, 3], [1, 3], [2, 3]]),
      arrow(3, 4, [[0, 0], [0, 1], [0, 2]]),
      arrow(4, 2, [[1, 2], [2, 2], [2, 1]]),
    ],
  },
};

/** V6 level 4. Two paths converge before the final pencil can leave. */
export const EARLY_DEPENDENCY_BOARD = {
  level: 4,
  width: 5,
  height: 5,
  arrows: [
    arrow(0, 1, [[0, 0], [1, 0], [2, 0]]),
    arrow(1, 0, [[4, 2], [4, 1], [4, 0]]),
    arrow(2, 2, [[0, 3], [0, 2], [1, 2], [2, 2]]),
    arrow(3, 4, [[3, 3], [3, 2], [3, 1], [2, 1]]),
    arrow(4, 3, [[2, 4], [2, 3]]),
  ],
};

/**
 * Generator v4: one small, deliberate board per special mechanic, played at
 * that mechanic's MECHANIC_MILESTONES intro level. Each teaches one idea:
 * - double: the double-headed pencil's front is blocked, its back tip is free.
 * - rubber: a rubber sits right in front of one tip of a double-headed
 *   pencil (the only kind of pencil a rubber can hold up without trapping it).
 * - tape: one of the taped pencils is blocked, so the pair waits for it.
 */
export const MECHANIC_TUTORIALS: Record<Mechanic, TutorialLevel> = {
  double: {
    width: 5,
    height: 5,
    arrows: [
      arrow(0, 2, [[0, 2], [1, 2], [2, 2], [3, 2]], { double: true }),
      arrow(1, 0, [[4, 3], [4, 2], [4, 1]]),
      arrow(2, 3, [[3, 0], [2, 0], [2, 1]]),
      arrow(3, 1, [[0, 4], [1, 4], [2, 4]]),
    ],
  },
  rubber: {
    width: 5,
    height: 5,
    rubbers: [{ id: 1000, x: 4, y: 2, w: 1, h: 2 }],
    arrows: [
      arrow(0, 5, [[0, 2], [1, 2], [2, 2], [3, 2]], { double: true }),
      arrow(1, 3, [[3, 4], [3, 3]]),
      arrow(2, 0, [[0, 0], [1, 0], [2, 0]]),
      arrow(3, 1, [[4, 1], [4, 0]]),
      arrow(4, 2, [[1, 4], [0, 4], [0, 3]]),
    ],
  },
  tape: {
    width: 5,
    height: 5,
    arrows: [
      arrow(0, 0, [[1, 4], [1, 3], [1, 2]], { tape: 1 }),
      arrow(1, 2, [[2, 4], [2, 3], [2, 2]], { tape: 0 }),
      arrow(2, 1, [[2, 0], [3, 0], [4, 0]]),
      arrow(3, 3, [[4, 2], [3, 2]]),
      arrow(4, 5, [[3, 4], [4, 4], [4, 3]]),
    ],
  },
};
