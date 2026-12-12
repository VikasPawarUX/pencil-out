import { GENERATOR_VERSION } from '../config';
import { analyzePuzzle } from '../core/analysis';
import { ArrowDef, Cell, LevelData, dirBetween } from '../core/types';

/**
 * Development-only visual test scene (`?visualtest`): one of each creature
 * type and shape on a small board in the Green Garden, used to tune geometry,
 * faces, materials, lighting, shadows, camera and movement. It runs through
 * the real game logic, so taps, escapes and bumps all work.
 */
function arrow(id: number, color: number, cells: [number, number][]): ArrowDef {
  const cs: Cell[] = cells.map(([x, y]) => ({ x, y }));
  return { id, color, cells: cs, dir: dirBetween(cs[cs.length - 2], cs[cs.length - 1]) };
}

export function visualTestLevel(): LevelData {
  const width = 6;
  const height = 6;
  const arrows = [
    arrow(0, 0, [[0, 0], [1, 0], [2, 0]]), // blue, straight
    arrow(1, 1, [[3, 0], [4, 0], [5, 0], [5, 1], [5, 2]]), // yellow, L
    arrow(2, 2, [[2, 2], [3, 2], [3, 1]]), // pink, ears
    arrow(3, 4, [[1, 4], [0, 4], [0, 3], [0, 2], [0, 1]]), // purple, ears + stripes
    arrow(4, 3, [[1, 1], [1, 2], [1, 3], [2, 3], [3, 3], [4, 3]]), // green, spots
    arrow(5, 5, [[3, 4], [2, 4]]), // orange, floppy ears, facing left
    arrow(6, 6, [[2, 5], [3, 5], [4, 5], [4, 4], [5, 4], [5, 5]]), // cyan, S-shape, heading down
  ];
  const { solvable: _s, cycle: _c, ...metrics } = analyzePuzzle(width, height, arrows);
  return {
    level: 0,
    width,
    height,
    arrows,
    themeIndex: 0,
    tier: 'Visual test',
    profile: 'tutorial',
    plannedStructure: 'open',
    seed: 0,
    attempt: 0,
    attempts: 1,
    fallback: false,
    generatorVersion: GENERATOR_VERSION,
    metrics,
  };
}
