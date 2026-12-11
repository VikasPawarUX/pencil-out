import { rubberCells, tipRay } from './moves';
import type { ArrowDef, Cell, LevelData, PencilHole } from './types';

export type BoardLayout = Pick<LevelData, 'width' | 'height' | 'boardMask' | 'arrows' | 'rubbers' | 'holes'>;

function placementCells(layout: BoardLayout): Cell[] {
  return [
    ...layout.arrows.flatMap(({ cells }) => cells),
    ...(layout.rubbers ?? []).flatMap(rubberCells),
    ...(layout.holes ?? []).flatMap(({ entrance, exit }) => [entrance, exit]),
  ];
}

/** Validate starting positions only. Escape rays still traverse the rectangular grid. */
export function boardPlacementErrors(layout: BoardLayout): string[] {
  const { width, height, boardMask } = layout;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    return ['Board dimensions must be positive whole numbers'];
  }
  if (boardMask && (boardMask.length !== height ||
      boardMask.some((row) => row.length !== width || /[^.#]/.test(row)) ||
      !boardMask.some((row) => row.includes('#')))) {
    return ['Board mask must match the board dimensions and contain paper cells'];
  }
  return placementCells(layout)
    .filter(({ x, y }) => !Number.isInteger(x) || !Number.isInteger(y) ||
      x < 0 || x >= width || y < 0 || y >= height || (boardMask && boardMask[y][x] !== '#'))
    .map(({ x, y }) => `Puzzle piece at (${x}, ${y}) is outside the board paper`);
}

/** Check the whole lane, including cells currently behind removable blockers. */
export function tapedPortalConflicts(
  { width, height, arrows, holes }: {
    width: number; height: number; arrows: readonly ArrowDef[]; holes?: readonly PencilHole[];
  },
): { pencil: number; partner: number; portal: number; end: 'entrance' | 'exit'; cell: Cell }[] {
  if (!holes?.length) return [];
  return arrows.flatMap((arrow) => {
    if (arrow.tape === undefined) return [];
    const lane = [...arrow.cells, ...tipRay(width, height, arrow, 0)];
    const partner = arrow.tape;
    return holes.flatMap((hole, portal) => (['entrance', 'exit'] as const).flatMap((end) => {
      const cell = hole[end];
      return lane.some(({ x, y }) => cell.x === x && cell.y === y)
        ? [{ pencil: arrow.id, partner, portal, end, cell }] : [];
    }));
  });
}

/** Remove unused perimeter rows and columns from an authored puzzle before play. */
export function trimBoard<T extends BoardLayout>(layout: T): T {
  const { boardMask } = layout;
  const cells = boardMask
    ? boardMask.flatMap((row, y) => Array.from(row).flatMap((cell, x) => cell === '#' ? [{ x, y }] : []))
    : placementCells(layout);
  if (!cells.length) return layout;
  const left = Math.min(...cells.map(({ x }) => x));
  const top = Math.min(...cells.map(({ y }) => y));
  const right = Math.max(...cells.map(({ x }) => x)) + 1;
  const bottom = Math.max(...cells.map(({ y }) => y)) + 1;
  if (left === 0 && top === 0 && right === layout.width && bottom === layout.height) return layout;
  const shift = <C extends Cell>(cell: C): C => ({ ...cell, x: cell.x - left, y: cell.y - top });
  return {
    ...layout,
    width: right - left,
    height: bottom - top,
    boardMask: boardMask?.slice(top, bottom).map((row) => row.slice(left, right)),
    arrows: layout.arrows.map((arrow) => ({ ...arrow, cells: arrow.cells.map(shift) })),
    rubbers: layout.rubbers?.map(shift),
    holes: layout.holes?.map((hole) => ({ ...hole, entrance: shift(hole.entrance), exit: shift(hole.exit) })),
  };
}
