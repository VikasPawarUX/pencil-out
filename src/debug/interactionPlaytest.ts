import { themeIndexForLevel } from '../config';
import { analyzePuzzle } from '../core/analysis';
import { boardPlacementErrors, trimBoard } from '../core/boardLayout';
import { ArrowDef, LevelData, Rubber, dirBetween } from '../core/types';

type Point = readonly [number, number];

function pencil(id: number, color: number, route: Point[], extras: Pick<ArrowDef, 'double' | 'tape'> = {}): ArrowDef {
  const cells = route.map(([x, y]) => ({ x, y }));
  return { id, color, cells, dir: dirBetween(cells[cells.length - 2], cells[cells.length - 1]), ...extras };
}

function rubber(x: number, y: number, w = 1, h = 1): Rubber {
  return { id: 1000, x, y, w, h };
}

type Layout = Pick<LevelData, 'width' | 'height' | 'boardMask' | 'arrows' | 'rubbers' | 'holes' | 'mechanics'>;

/** First milestone. Each board is an explicit layout with one teaching purpose. */
const INTRODUCTIONS: readonly Layout[] = [
  // 1. One tap removes a pencil; all three ways out are obvious.
  { width: 4, height: 3, arrows: [
    pencil(0, 0, [[2, 0], [1, 0], [0, 0]]),
    pencil(1, 2, [[0, 1], [0, 2]]),
    pencil(2, 3, [[3, 2], [3, 1], [3, 0]]),
  ] },
  // 2. A curved pencil waits for two pencils to leave in order.
  { width: 5, height: 5, arrows: [
    pencil(0, 2, [[0, 2], [1, 2], [2, 2]]),
    pencil(1, 0, [[4, 3], [4, 2], [4, 1]]),
    pencil(2, 4, [[3, 0], [2, 0], [1, 0], [1, 1]]),
    pencil(3, 1, [[4, 4], [3, 4]]),
  ] },
  // 3. The pink pencil blocks the right tip. The left tip frees the green pencil.
  { width: 5, height: 5, boardMask: ['..###', '#####', '.####', '.##..', '.##..'], mechanics: ['double'], arrows: [
    pencil(0, 0, [[0, 1], [1, 1], [2, 1], [3, 1]], { double: true }),
    pencil(1, 2, [[4, 2], [4, 1], [4, 0]]),
    pencil(2, 3, [[2, 4], [2, 3], [1, 3], [1, 2]]),
  ] },
  // 4. Both tips of the middle pencil are blocked. Open either side to release green.
  { width: 6, height: 5, mechanics: ['double'], arrows: [
    pencil(0, 2, [[1, 2], [2, 2], [3, 2], [4, 2]], { double: true }),
    pencil(1, 0, [[0, 2], [0, 3]]),
    pencil(2, 3, [[1, 4], [1, 3]]),
    pencil(3, 4, [[5, 1], [5, 2]]),
    pencil(4, 1, [[2, 4], [3, 4], [4, 4], [5, 4]], { double: true }),
  ] },
  // 5. The eraser permanently closes one lane. Read the other tip, then release green.
  { width: 5, height: 4, boardMask: ['.....', '#####', '.####', '.##..'], mechanics: ['double', 'rubber'], rubbers: [rubber(4, 1, 1, 2)], arrows: [
    pencil(0, 0, [[0, 1], [1, 1], [2, 1], [3, 1]], { double: true }),
    pencil(1, 3, [[2, 3], [1, 3], [1, 2]]),
  ] },
  // 6. Clear the corner, then the vertical pencil. Only then can the double leave right.
  { width: 7, height: 5, boardMask: ['.......', '.......', '######.', '######.', '..#####'], mechanics: ['double', 'rubber'], rubbers: [rubber(0, 2, 1, 2)], arrows: [
    pencil(0, 5, [[1, 2], [2, 2], [3, 2], [4, 2]], { double: true }),
    pencil(1, 0, [[5, 2], [5, 3]]),
    pencil(2, 2, [[5, 4], [6, 4]]),
    pencil(3, 3, [[2, 4], [2, 3]]),
  ] },
  // 7. The bent double's usable tip faces left. Trace the chain around the corner.
  { width: 5, height: 5, mechanics: ['double', 'rubber'], rubbers: [rubber(2, 0, 2, 1)], arrows: [
    pencil(0, 5, [[1, 3], [2, 3], [2, 2], [2, 1]], { double: true }),
    pencil(1, 0, [[0, 3], [0, 2]]),
    pencil(2, 2, [[1, 1], [0, 1]]),
    pencil(3, 3, [[4, 2], [3, 2]]),
    pencil(4, 4, [[4, 4], [4, 3]]),
  ] },
  // 8. One eraser blocks two doubles. Open the right side to unlock the whole left side.
  { width: 7, height: 6, boardMask: ['####...', '####...', '#######', '#######', '#######', '.....##'], mechanics: ['double', 'rubber'], rubbers: [rubber(4, 2, 1, 2)], arrows: [
    pencil(0, 0, [[3, 2], [2, 2], [1, 2], [1, 1]], { double: true }),
    pencil(1, 2, [[2, 0], [1, 0]]),
    pencil(2, 3, [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [2, 4], [3, 4], [4, 4], [5, 4], [5, 3]]),
    pencil(3, 4, [[5, 2], [6, 2], [6, 3], [6, 4]], { double: true }),
    pencil(4, 1, [[5, 5], [6, 5]]),
  ] },
  // 9. One pencil blocks only one tape lane, but neither taped pencil can leave.
  { width: 4, height: 4, mechanics: ['tape'], arrows: [
    pencil(0, 0, [[1, 3], [1, 2]], { tape: 1 }),
    pencil(1, 2, [[2, 3], [2, 2]], { tape: 0 }),
    pencil(2, 3, [[2, 1], [2, 0]]),
  ] },
  // 10. Both tape lanes are obstructed; the right lane is cleared first.
  { width: 6, height: 6, boardMask: ['......', '###...', '.##...', '.##...', '.##...', '.##...'], mechanics: ['tape'], arrows: [
    pencil(0, 0, [[1, 5], [1, 4], [1, 3]], { tape: 1 }),
    pencil(1, 2, [[2, 5], [2, 4], [2, 3]], { tape: 0 }),
    pencil(2, 1, [[0, 1], [1, 1]]),
    pencil(3, 3, [[2, 2], [2, 1]]),
  ] },
  // 11. The rubber dictates how the double-headed gate can free the tape.
  { width: 7, height: 6, mechanics: ['double', 'rubber', 'tape'], rubbers: [rubber(0, 1)], arrows: [
    pencil(0, 2, [[1, 5], [1, 4], [1, 3]], { tape: 1 }),
    pencil(1, 0, [[2, 5], [2, 4], [2, 3]], { tape: 0 }),
    pencil(2, 5, [[1, 1], [2, 1], [3, 1], [4, 1]], { double: true }),
    pencil(3, 3, [[5, 2], [5, 1], [5, 0]]),
  ] },
  // 12. Follow an open tunnel to get the first pencil out of the way.
  { width: 5, height: 4, holes: [{ entrance: { x: 3, y: 1 }, exit: { x: 4, y: 3 } }], arrows: [
    pencil(0, 0, [[0, 1], [1, 1], [2, 1]]),
    pencil(1, 3, [[1, 3], [1, 2]]),
  ] },
  // 13. Send the blue pencil down through the tunnel after clearing the lower lane.
  { width: 4, height: 7, holes: [{ entrance: { x: 3, y: 4 }, exit: { x: 1, y: 4 } }], arrows: [
    pencil(0, 0, [[3, 0], [3, 1], [3, 2]]),
    pencil(1, 2, [[1, 5], [1, 6]]),
    pencil(2, 3, [[0, 2], [1, 2], [2, 2]]),
  ] },
  // 14. Either tip can eventually win, but the two routes have different blockers.
  { width: 7, height: 6, mechanics: ['double'],
    holes: [{ entrance: { x: 5, y: 2 }, exit: { x: 4, y: 4 } }], arrows: [
      pencil(0, 5, [[1, 2], [2, 2], [3, 2], [4, 2]], { double: true }),
      pencil(1, 0, [[0, 2], [0, 1]]),
      pencil(2, 2, [[6, 2], [6, 3], [6, 4]]),
      pencil(3, 3, [[2, 5], [3, 5], [3, 4], [3, 3]]),
    ] },
  // 15. Clear the exit, send the traveller through, then release the gate and tape.
  { width: 7, height: 6, boardMask: ['.....#.', '#######', '###..##', '.##..##', '.##....', '.##....'], mechanics: ['double', 'rubber', 'tape'], rubbers: [rubber(0, 1)],
    holes: [{ entrance: { x: 5, y: 0 }, exit: { x: 6, y: 3 } }], arrows: [
      pencil(0, 0, [[1, 5], [1, 4], [1, 3]], { tape: 1 }),
      pencil(1, 2, [[2, 5], [2, 4], [2, 3]], { tape: 0 }),
      pencil(2, 5, [[1, 1], [2, 1], [3, 1], [4, 1]], { double: true }),
      pencil(3, 3, [[5, 3], [5, 2], [5, 1]]),
      pencil(4, 4, [[6, 1], [6, 2]]),
    ] },
];

export function interactionPlaytestLevels(): LevelData[] {
  return INTRODUCTIONS.map((authored, index) => {
    const level = index + 1;
    const errors = boardPlacementErrors(authored);
    if (errors.length) throw new Error(`Level ${level}: ${errors.join(', ')}`);
    const layout = trimBoard(authored);
    const { width, height, arrows, rubbers, holes } = layout;
    const { solvable: _solvable, cycle: _cycle, ...metrics } = analyzePuzzle(width, height, arrows, rubbers, holes);
    return {
      ...layout, level, metrics, tier: 'Interaction playtest',
      profile: [1, 2, 3, 5, 9, 12].includes(level) ? 'tutorial' : 'easy', plannedStructure: metrics.structure,
      themeIndex: themeIndexForLevel(1 + index * 4), seed: 0, attempt: 0, attempts: 0,
      fallback: false, generatorVersion: 8,
    };
  });
}
