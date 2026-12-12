import { writeFileSync } from 'node:fs';
import { generateMazePlaytestBoard, MAZE_GENERATOR_VERSION } from '../src/core/mazeGenerator';

const boards = Array.from({ length: 10 }, (_, index) => {
  const start = performance.now();
  const board = generateMazePlaytestBoard(index + 1);
  const d = board.diagnostics;
  console.log(`Level ${index + 1} ${d.focus}: ${board.routes.length} pencils, depth ${Math.max(...d.depths)}, longest ${d.maxLength}, ${d.distant} distant blockers, ${(performance.now() - start).toFixed(0)} ms`);
  return board;
});
writeFileSync(new URL('../src/debug/mazePlaytestBoards.json', import.meta.url), JSON.stringify({ version: MAZE_GENERATOR_VERSION, boards }, null, 2) + '\n');
