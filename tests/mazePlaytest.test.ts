import { describe, expect, it } from 'vitest';
import { levelFingerprint } from '../src/core/generator';
import { puzzleGeometryErrors } from '../src/core/grid';
import { generateMazePlaytestBoard, reconstructMazeGraph } from '../src/core/mazeGenerator';
import { tipRay } from '../src/core/moves';
import { mazePlaytestBoard, mazePlaytestLevels } from '../src/debug/mazePlaytest';
import { PuzzleState } from '../src/game/puzzleState';
import { Centerline, CreatureBodyGeometry } from '../src/render/creatureGeometry';

const levels = mazePlaytestLevels();

describe('maze playtest pack', () => {
  it('contains exactly ten deterministic boards and valid reverse solutions', () => {
    expect(levels).toHaveLength(10);
    expect(new Set(levels.map(levelFingerprint)).size).toBe(10);
    for (const { level, width, height, arrows } of levels) {
      const board = mazePlaytestBoard(level)!;
      const d = board.diagnostics;
      expect(puzzleGeometryErrors(width, height, arrows)).toEqual([]);
      expect(arrows.every((a) => a.cells.every(({ x, y }) => d.maskRows[y][x] === '#'))).toBe(true);
      const graph = reconstructMazeGraph(width, height, arrows);
      expect(graph.acyclic).toBe(true);
      expect(graph.depths).toEqual(d.depths);
      const state = new PuzzleState(levels[level - 1]);
      for (const id of d.reverseOrder) {
        const before = state.remaining;
        expect(state.tap(id).kind).toBe('escape');
        expect(state.remaining).toBe(before - 1);
      }
      expect(state.won).toBe(true);
      expect(state.hearts).toBe(3);
    }
    expect(generateMazePlaytestBoard(1)).toEqual(mazePlaytestBoard(1));
    expect(generateMazePlaytestBoard(8)).toEqual(mazePlaytestBoard(8));
    expect(levels[2].metrics.initialFree).toBe(1);
    expect(mazePlaytestBoard(6)?.diagnostics.distant).toBeGreaterThanOrEqual(2);
    expect(mazePlaytestBoard(8)?.diagnostics.mask).toBe('arrow');
    expect(Math.max(...mazePlaytestBoard(10)!.diagnostics.depths)).toBeGreaterThanOrEqual(7);
  });

  it('keeps the winding animation in the logical footprint and exit ray', () => {
    for (const { width, height, arrows } of levels) for (const a of arrows) {
      const allowed = new Set([...a.cells, ...tipRay(width, height, a, 0)].map(({ x, y }) => y * width + x));
      const line = new Centerline(a.cells.map(({ x, y }) => ({ x, z: y })));
      const body = new CreatureBodyGeometry(line, false, 0.62);
      body.widthScale = 0.72;
      let stray: string | undefined;
      for (let offset = 0; offset <= line.sHead + width + height; offset += 0.25) {
        body.update(offset);
        const position = body.geometry.getAttribute('position');
        for (let i = 0; i < position.count; i++) {
          const x = Math.round(position.getX(i));
          const y = Math.round(position.getZ(i));
          if (x >= 0 && x < width && y >= 0 && y < height && !allowed.has(y * width + x)) {
            stray = `pencil ${a.id} at ${offset}: ${x},${y}`;
            break;
          }
        }
        if (stray) break;
      }
      body.dispose();
      expect(stray).toBeUndefined();
    }
  });
});
