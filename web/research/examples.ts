/**
 * Example puzzles for the level-design proposal (docs/level-design-proposal.md).
 * Coordinates: x to the right, y down, (0,0) top-left. A pencil is its tail
 * cell plus steps (U R D L) to its head; the last step is the way it points.
 */
import type { BoardSpec } from './puzzleLab';
import type { Rules } from './puzzleLab';

export interface Example { id: string; rules: Rules; spec: BoardSpec }

export const EXAMPLES: Example[] = [
  {
    id: 'E1', rules: 'current', spec: {
      title: 'Rubber in Plain Sight', w: 6, h: 6,
      pencils: [
        { name: 'P', at: [0, 5], path: 'R' },
        { name: 'Q', at: [4, 3], path: 'U' },
        { name: 'S', at: [0, 0], path: 'D' },
        { name: 'T', at: [2, 2], path: 'R' },
      ],
      rubbers: [[5, 5]],
      holes: [{ in: [3, 5], out: [2, 0] }, { in: [4, 1], out: [0, 3] }],
    },
  },
  {
    id: 'E2', rules: 'current', spec: {
      title: 'The Hub', w: 6, h: 6,
      pencils: [
        { name: 'D', at: [1, 2], path: 'RRR', double: true },
        { name: 'A', at: [2, 0], path: 'D' },
        { name: 'B', at: [3, 4], path: 'U' },
        { name: 'X', at: [5, 1], path: 'DD' },
        { name: 'Y', at: [3, 5], path: 'RR' },
        { name: 'C', at: [0, 3], path: 'R' },
      ],
      rubbers: [[0, 2], [4, 0]],
    },
  },
  {
    id: 'E3', rules: 'current', spec: {
      title: 'Half a Pair', w: 5, h: 7,
      pencils: [
        { name: 'A', at: [1, 6], path: 'UU', tape: 'B' },
        { name: 'B', at: [2, 6], path: 'UU' },
        { name: 'C', at: [3, 0], path: 'L' },
        { name: 'E', at: [0, 0], path: 'D' },
        { name: 'G', at: [4, 5], path: 'L' },
        { name: 'F', at: [4, 1], path: 'DD' },
      ],
    },
  },
  {
    id: 'E4', rules: 'current', spec: {
      title: 'Remote Control', w: 7, h: 7,
      mask: ['###....', '###....', '###....', '#######', '#######', '#######', '#######'],
      pencils: [
        { name: 'L', at: [1, 2], path: 'U' },
        { name: 'M', at: [0, 0], path: 'DD' },
        { name: 'R', at: [3, 4], path: 'RR' },
        { name: 'S', at: [6, 6], path: 'UU' },
        { name: 'B', at: [0, 6], path: 'RR' },
        { name: 'K', at: [2, 1], path: 'D', double: true },
      ],
      holes: [{ in: [1, 0], out: [5, 5] }],
      rubbers: [[2, 0]],
    },
  },
  {
    id: 'E5', rules: 'current', spec: {
      title: 'Two Lanes', w: 6, h: 6,
      pencils: [
        { name: 'A', at: [2, 5], path: 'UU', tape: 'B' },
        { name: 'B', at: [3, 5], path: 'UU' },
        { name: 'C', at: [1, 1], path: 'R' },
        { name: 'D', at: [5, 0], path: 'LL' },
        { name: 'F', at: [5, 4], path: 'UUU' },
        { name: 'G', at: [0, 5], path: 'UU', double: true },
      ],
      rubbers: [[0, 1]],
    },
  },
  {
    id: 'E6', rules: 'current', spec: {
      title: 'Wrong Way Round', w: 7, h: 6,
      mask: ['#######', '#######', '###.###', '###.###', '#######', '#######'],
      pencils: [
        { name: 'D', at: [1, 1], path: 'RRRR', double: true },
        { name: 'E', at: [1, 4], path: 'RRRR', double: true },
        { name: 'P', at: [0, 2], path: 'D' },
        { name: 'Q', at: [6, 3], path: 'U' },
        { name: 'R', at: [2, 2], path: 'D' },
        { name: 'S', at: [4, 3], path: 'U' },
      ],
      rubbers: [[0, 1], [6, 4]],
    },
  },
  {
    id: 'E7', rules: 'current', spec: {
      title: 'Full Toolbox', w: 7, h: 7,
      pencils: [
        { name: 'A', at: [1, 6], path: 'UU', tape: 'B' },
        { name: 'B', at: [2, 6], path: 'UU' },
        { name: 'D', at: [1, 2], path: 'RR', double: true },
        { name: 'K', at: [4, 1], path: 'RR' },
        { name: 'M', at: [6, 6], path: 'UU' },
        { name: 'N', at: [4, 5], path: 'L' },
        { name: 'P', at: [4, 4], path: 'U', double: true },
      ],
      rubbers: [[0, 2]],
      holes: [{ in: [5, 2], out: [5, 5] }],
    },
  },
  {
    id: 'E8', rules: 'current', spec: {
      title: 'Everyone Looks Free', w: 6, h: 6,
      pencils: [
        { name: 'A', at: [0, 1], path: 'R' },
        { name: 'B', at: [4, 5], path: 'U' },
        { name: 'D', at: [5, 3], path: 'U' },
        { name: 'C', at: [0, 5], path: 'R' },
      ],
      holes: [{ in: [3, 1], out: [2, 4] }, { in: [4, 2], out: [5, 4] }],
    },
  },
  // ---- Variant rule: a hole closes after one pencil has used it ----
  {
    id: 'V1', rules: 'oneUseHoles', spec: {
      title: 'One Hole, Two Customers', w: 6, h: 6,
      pencils: [
        { name: 'A', at: [0, 2], path: 'R' },
        { name: 'B', at: [3, 0], path: 'D' },
        { name: 'C', at: [3, 4], path: 'R' },
        { name: 'D', at: [2, 5], path: 'U' },
      ],
      rubbers: [[5, 2]],
      holes: [{ in: [3, 2], out: [0, 5] }],
    },
  },
  {
    id: 'V2', rules: 'oneUseHoles', spec: {
      title: 'The Tempting End', w: 6, h: 6,
      pencils: [
        { name: 'D', at: [1, 3], path: 'RR', double: true },
        { name: 'E', at: [5, 4], path: 'U' },
        { name: 'F', at: [0, 5], path: 'U' },
        { name: 'G', at: [4, 1], path: 'D' },
      ],
      rubbers: [[0, 1]],
      holes: [{ in: [0, 3], out: [5, 0] }],
    },
  },
  {
    id: 'V3', rules: 'oneUseHoles', spec: {
      title: 'Queue at the Hole', w: 7, h: 7,
      pencils: [
        { name: 'A', at: [0, 3], path: 'R' },
        { name: 'B', at: [3, 6], path: 'U' },
        { name: 'D', at: [4, 3], path: 'R', double: true },
        { name: 'T', at: [4, 6], path: 'UU', tape: 'U' },
        { name: 'U', at: [5, 6], path: 'UU' },
        { name: 'E', at: [0, 5], path: 'R' },
      ],
      rubbers: [[6, 3]],
      holes: [{ in: [3, 3], out: [6, 1] }],
    },
  },
  // ---- Variant rule: a blocked tap slides the pencil up to the blocker ----
  {
    id: 'N1', rules: 'nudge', spec: {
      title: 'Make Room', w: 6, h: 6,
      pencils: [
        { name: 'A', at: [0, 2], path: 'R' },
        { name: 'B', at: [4, 2], path: 'U' },
        { name: 'C', at: [4, 0], path: 'LLLLD' },
      ],
    },
  },
];
