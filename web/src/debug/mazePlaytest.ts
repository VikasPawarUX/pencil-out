import { themeIndexForLevel } from '../config';
import { analyzePuzzle } from '../core/analysis';
import type { MazeBoard } from '../core/mazeGenerator';
import { Dir, DX, DY, LevelData, dirBetween } from '../core/types';
import pack from './mazePlaytestBoards.json';

const boards = pack.boards as unknown as readonly MazeBoard[];

export function mazePlaytestBoard(level: number): MazeBoard | undefined {
  return boards[level - 1];
}

export function mazePlaytestLevels(): LevelData[] {
  return boards.map(({ width, height, seed, attempt, attempts, routes }, index) => {
    const level = index + 1;
    const arrows = routes.map(([x, y, steps, color], id) => {
      const cells = [{ x, y }];
      for (const step of steps) {
        const dir = 'URDL'.indexOf(step) as Dir;
        x += DX[dir];
        y += DY[dir];
        cells.push({ x, y });
      }
      return { id, cells, color, dir: dirBetween(cells[cells.length - 2], cells[cells.length - 1]) };
    });
    const { solvable: _solvable, cycle: _cycle, ...metrics } = analyzePuzzle(width, height, arrows);
    return {
      level, width, height, arrows, metrics, themeIndex: themeIndexForLevel(level + index * 2),
      tier: 'Maze playtest', profile: level === 1 ? 'tutorial' : level <= 4 ? 'easy' : 'medium',
      plannedStructure: metrics.structure, seed, attempt, attempts, fallback: false,
      generatorVersion: pack.version,
    };
  });
}
