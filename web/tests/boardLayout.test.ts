import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { boardPlacementErrors, tapedPortalConflicts } from '../src/core/boardLayout';
import type { ArrowDef } from '../src/core/types';
import { interactionPlaytestLevels } from '../src/debug/interactionPlaytest';
import { PuzzleState } from '../src/game/puzzleState';
import { boardOutline } from '../src/render/boardOutline';
import { CameraController } from '../src/render/cameraController';

const levels = interactionPlaytestLevels();

describe('authored board layouts', () => {
  it('checks both tape lanes beyond a blocker and ignores portals in other lanes', () => {
    const arrows: ArrowDef[] = [
      { id: 0, tape: 1, color: 0, dir: 1, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }] },
      { id: 1, tape: 0, color: 1, dir: 1, cells: [{ x: 0, y: 1 }, { x: 1, y: 1 }] },
      { id: 2, color: 2, dir: 1, cells: [{ x: 2, y: 0 }, { x: 3, y: 0 }] },
    ];
    expect(tapedPortalConflicts({ width: 6, height: 3, arrows, holes: [
      { entrance: { x: 5, y: 0 }, exit: { x: 5, y: 1 } },
      { entrance: { x: 4, y: 2 }, exit: { x: 5, y: 2 } },
    ] })).toEqual([
      { pencil: 0, partner: 1, portal: 0, end: 'entrance', cell: { x: 5, y: 0 } },
      { pencil: 1, partner: 0, portal: 0, end: 'exit', cell: { x: 5, y: 1 } },
    ]);
  });

  it('crops a tape puzzle to its occupied bounds and preserves the asymmetrical mask', () => {
    const level = levels[9];
    expect([level.width, level.height]).toEqual([3, 5]);
    expect(level.boardMask).toEqual(['###', '.##', '.##', '.##', '.##']);
    expect(boardPlacementErrors(level)).toEqual([]);
  });

  it('validates every pencil, eraser and tunnel cell against the paper', () => {
    const level = levels[14];
    expect(boardPlacementErrors(level)).toEqual([]);
    const cells = [level.arrows[0].cells[0], level.rubbers![0], level.holes![0].entrance, level.holes![0].exit];
    for (const { x, y } of cells) {
      const boardMask = level.boardMask!.map((row, i) => i === y ? row.slice(0, x) + '.' + row.slice(x + 1) : row);
      expect(boardPlacementErrors({ ...level, boardMask })).toEqual([`Puzzle piece at (${x}, ${y}) is outside the board paper`]);
    }
  });

  it('lets a pencil cross a cutout while respecting a blocker on the far side', () => {
    const level = {
      ...levels[0], width: 5, height: 3,
      boardMask: ['##..#', '#...#', '#####'],
      arrows: [
        { id: 0, color: 0, dir: 1 as const, cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }] },
        { id: 1, color: 1, dir: 0 as const, cells: [{ x: 4, y: 1 }, { x: 4, y: 0 }] },
      ],
    };
    expect(boardPlacementErrors(level)).toEqual([]);
    const state = new PuzzleState(level);
    expect(state.checkMove(0)?.members[0].blockerId).toBe(1);
    expect(state.tap(1).kind).toBe('escape');
    expect(state.tap(0).kind).toBe('escape');
  });
});

describe('board silhouettes', () => {
  it.each([
    ['rectangle', ['#####', '#####']],
    ['square', ['##', '##']],
    ['L', ['#..', '#..', '###']],
    ['T', ['###', '.#.', '.#.']],
    ['U', ['#.#', '#.#', '###']],
    ['cross', ['.#.', '###', '.#.']],
    ['staircase', ['##..', '###.', '.###', '..##']],
    ['enclosed cutout', ['###', '#.#', '###']],
    ['diagonal contact', ['#.', '.#']],
  ])('triangulates the paper for a %s', (_name, mask) => {
    const geometry = new THREE.ShapeGeometry(boardOutline(mask)(0, 0));
    const pos = geometry.getAttribute('position');
    const index = geometry.getIndex()!;
    let area = 0;
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      const b = index.getX(i + 1);
      const c = index.getX(i + 2);
      area += Math.abs(
        (pos.getX(b) - pos.getX(a)) * (pos.getY(c) - pos.getY(a)) -
        (pos.getY(b) - pos.getY(a)) * (pos.getX(c) - pos.getX(a)),
      ) / 2;
    }
    geometry.dispose();
    expect(area).toBe(mask.join('').replace(/\./g, '').length);
  });
});

it('fits a rectangular board with uniform scale and room for the HUD', () => {
  const camera = new CameraController();
  const insets = { top: 90, bottom: 70, sides: 10 };
  camera.fit(4, 6, 390, 844, insets, true, { pencils: 4, compact: true, rotation: 0.035 });
  const rect = camera.boardRect(4, 6);
  expect(rect.left).toBeGreaterThan(insets.sides);
  expect(rect.right).toBeLessThan(390 - insets.sides);
  expect(rect.top).toBeGreaterThan(insets.top);
  expect(rect.bottom).toBeLessThan(844 - insets.bottom);
  expect((rect.top + rect.bottom) / 2).toBe((insets.top + 844 - insets.bottom) / 2);
  expect(camera.worldPerPixel()).toBeGreaterThanOrEqual(1 / 72);
});
