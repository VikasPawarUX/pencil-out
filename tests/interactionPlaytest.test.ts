import { describe, expect, it } from 'vitest';
import { levelFingerprint } from '../src/core/generator';
import { puzzleGeometryErrors } from '../src/core/grid';
import { doubleFits } from '../src/core/mechanics';
import { moveRoute } from '../src/core/moves';
import { solve } from '../src/core/solver';
import { DX, DY, type Dir } from '../src/core/types';
import { interactionPlaytestLevels } from '../src/debug/interactionPlaytest';
import { PuzzleState } from '../src/game/puzzleState';

const levels = interactionPlaytestLevels();

describe('interaction playtest', () => {
  it('gives double-headed pencils the same tip spacing as campaign pencils', () => {
    for (const { level, arrows } of levels) {
      for (const arrow of arrows.filter(({ double }) => double)) {
        expect(doubleFits(arrow), `Level ${level}, pencil ${arrow.id}`).toBe(true);
      }
    }
  });

  it('has fifteen distinct authored levels that can be solved through real taps', () => {
    expect(levels).toHaveLength(15);
    expect(new Set(levels.map(levelFingerprint)).size).toBe(15);
    for (const level of levels) {
      const { width, height, arrows, rubbers, holes } = level;
      expect(puzzleGeometryErrors(width, height, arrows, rubbers), String(level.level)).toEqual([]);
      const result = solve(width, height, arrows, rubbers, holes);
      expect(result.solvable, String(level.level)).toBe(true);
      const state = new PuzzleState(level);
      for (const { id, end } of result.moves) {
        expect(state.tap(id, end).kind, String(level.level)).toBe('escape');
      }
      expect(state.won).toBe(true);
      expect(state.hearts).toBe(3);
    }
  });

  it('introduces double tips, erasers, tape, and tunnels in that order', () => {
    expect(levels.find(({ arrows }) => arrows.some(({ double }) => double))?.level).toBe(3);
    expect(levels.find(({ rubbers }) => rubbers?.length)?.level).toBe(5);
    expect(levels.find(({ arrows }) => arrows.some(({ tape }) => tape !== undefined))?.level).toBe(9);
    expect(levels.find(({ holes }) => holes?.length)?.level).toBe(12);
    expect(levels[2].arrows[0].double).toBe(true);
    const introduction = new PuzzleState(levels[2]);
    expect(introduction.checkMove(0, 0)?.free).toBe(false);
    expect(introduction.checkMove(0, 1)?.free).toBe(true);

    const reinforcement = new PuzzleState(levels[3]);
    expect(reinforcement.checkMove(0, 0)?.free).toBe(false);
    expect(reinforcement.checkMove(0, 1)?.free).toBe(false);
    expect(reinforcement.tap(1).kind).toBe('escape');
    expect(reinforcement.checkMove(0, 1)?.free).toBe(true);
  });

  it('uses the Level 5 eraser to force the blue pencil left before freeing green', () => {
    const state = new PuzzleState(levels[4]);
    expect(state.checkMove(0, 0)?.members[0].blockerId).toBe(state.rubbers[0].id);
    expect(state.checkMove(1)?.free).toBe(false);
    expect(state.tap(0, 0).kind).toBe('blocked');
    expect(state.hearts).toBe(2);
    expect(state.tap(0, 1).kind).toBe('escape');
    expect(state.tap(1).kind).toBe('escape');
  });

  it.each([
    [6, [2, 1, 0, 3], [[0, 1]]],
    [7, [2, 1, 0, 3, 4], [[0, 0]]],
    [8, [4, 3, 2, 1, 0], [[0, 1], [3, 1]]],
  ] as const)('requires the planned move order on Level %i', (level, order, blockedTips) => {
    const state = new PuzzleState(levels[level - 1]);
    for (const [id, end] of blockedTips) {
      expect(state.checkMove(id, end)?.members[0].blockerId).toBe(state.rubbers[0].id);
    }
    for (const id of order) {
      const moves = state.freeMoves();
      expect(moves.map((move) => move.id)).toEqual([id]);
      expect(state.tap(id, moves[0].end).kind).toBe('escape');
    }
    expect(state.won).toBe(true);
  });

  it('keeps both taped pencils on the page when only one lane is blocked in Level 9', () => {
    const state = new PuzzleState(levels[8]);
    expect(state.tap(0).kind).toBe('blocked');
    expect(state.remaining).toBe(3);
    expect(state.tap(2).kind).toBe('escape');
    expect(state.tap(0).kind).toBe('escape');
    expect(state.won).toBe(true);
  });

  it('charges one heart for a blocked exit and leaves the pencil in place', () => {
    const state = new PuzzleState(levels[12]);
    const slots = [...state.grid.occ];
    expect(state.checkMove(0)?.members[0].transit?.blockedAtExit).toBe(true);
    expect(state.freeMoves().some(({ id }) => id === 0)).toBe(false);
    expect(state.tap(0).kind).toBe('blocked');
    expect(state.hearts).toBe(2);
    expect([...state.grid.occ]).toEqual(slots);
    expect(state.tap(1).kind).toBe('escape');
    expect(state.freeMoves().some(({ id }) => id === 0)).toBe(true);
    expect(state.tap(0).kind).toBe('escape');
  });

  it.each([0, 1, 2, 3] as Dir[])('keeps direction %i through a tunnel from either tip', (dir) => {
    const step = (x: number, y: number, n: number) => ({ x: x + DX[dir] * n, y: y + DY[dir] * n });
    const cells = [step(3, 3, -1), { x: 3, y: 3 }];
    const holes = [{ entrance: step(3, 3, 1), exit: { x: 6, y: 6 } }];
    const arrow = { id: 0, color: 0, cells, dir };
    const front = moveRoute(9, 9, arrow, 0, holes);
    const back = moveRoute(9, 9, { ...arrow, cells: [...cells].reverse(), dir: ((dir + 2) % 4) as Dir, double: true }, 1, holes);
    for (const route of [front, back]) {
      expect(route.transit?.exitDir).toBe(dir);
      expect(route.ray.slice(0, 3)).toEqual([holes[0].entrance, holes[0].exit, step(6, 6, 1)]);
    }
  });

  it('lets the two ends of a double-headed pencil use different escape routes', () => {
    const state = new PuzzleState(levels[13]);
    expect(state.checkMove(0, 0)?.free).toBe(false);
    expect(state.checkMove(0, 1)?.free).toBe(false);
    expect(state.tap(2).kind).toBe('escape');
    expect(state.checkMove(0, 0)?.members[0].transit).toBeTruthy();
    expect(state.checkMove(0, 0)?.free).toBe(true);
    expect(state.checkMove(0, 1)?.free).toBe(false);
  });

  it('connects all four mechanics in the final teaching puzzle', () => {
    const state = new PuzzleState(levels[14]);
    expect(state.freeMoves()).toEqual([{ id: 4, end: 0 }]);
    expect(state.tap(0).kind).toBe('blocked');
    expect(state.hearts).toBe(2);
    expect(state.tap(4).kind).toBe('escape');
    expect(state.tap(3).kind).toBe('escape');
    expect(state.checkMove(2, 1)?.free).toBe(false);
    expect(state.tap(2, 0).kind).toBe('escape');
    expect(state.tap(1).kind).toBe('escape');
    expect(state.won).toBe(true);
  });
});
