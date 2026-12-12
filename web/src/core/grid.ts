import { RUBBER_ID_BASE, isRubberId, memberCheck, rubberCells, tipRay } from './moves';
import { ArrowDef, Cell, DX, DY, Rubber, dirBetween } from './types';

/**
 * Gameplay grid and collision rules. An arrow escapes by sliding along its own
 * body path (snake-like) and then straight on in the direction of its head.
 * Its swept area is therefore its own cells plus the straight ray from the head
 * to the board edge. It escapes if that ray contains no occupied cell.
 */
export interface EscapeCheck {
  free: boolean;
  /** Id of the first arrow in the ray, or -1. */
  blockerId: number;
  /** Free cells the head can advance before contact (or to the edge). */
  freeSteps: number;
  /** Cells from the head to the board edge (ray length). */
  distanceToEdge: number;
}

export class Grid {
  readonly occ: Int16Array;
  constructor(readonly width: number, readonly height: number) {
    this.occ = new Int16Array(width * height).fill(-1);
  }
  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }
  get(x: number, y: number): number {
    return this.occ[y * this.width + x];
  }
  set(x: number, y: number, v: number): void {
    this.occ[y * this.width + x] = v;
  }
  place(a: ArrowDef): void {
    for (const c of a.cells) this.set(c.x, c.y, a.id);
  }
  placeRubber(r: Rubber): void {
    for (const c of rubberCells(r)) this.set(c.x, c.y, r.id);
  }
  remove(a: ArrowDef): void {
    for (const c of a.cells) if (this.get(c.x, c.y) === a.id) this.set(c.x, c.y, -1);
  }
  clone(): Grid {
    const g = new Grid(this.width, this.height);
    g.occ.set(this.occ);
    return g;
  }
}

export function headOf(a: ArrowDef): Cell {
  return a.cells[a.cells.length - 1];
}

/** Cells in front of the head up to (not including) the board edge. */
export function rayCells(width: number, height: number, a: ArrowDef): Cell[] {
  const out: Cell[] = [];
  const h = headOf(a);
  let x = h.x + DX[a.dir];
  let y = h.y + DY[a.dir];
  while (x >= 0 && y >= 0 && x < width && y < height) {
    out.push({ x, y });
    x += DX[a.dir];
    y += DY[a.dir];
  }
  return out;
}

/** Head-end escape check of a single pencil (core/moves has the full rules). */
export function checkEscape(grid: Grid, a: ArrowDef): EscapeCheck {
  const m = memberCheck(grid.width, grid.height, grid.occ, a, 0);
  return { free: m.free, blockerId: m.blockerId, freeSteps: m.freeSteps, distanceToEdge: m.distanceToEdge };
}

/** Structural validation of an arrow (bounds, adjacency, direction, self-blocking). */
export function arrowGeometryErrors(width: number, height: number, a: ArrowDef): string[] {
  const errs: string[] = [];
  if (a.cells.length < 2) errs.push(`arrow ${a.id}: too short`);
  const seen = new Set<number>();
  for (let i = 0; i < a.cells.length; i++) {
    const c = a.cells[i];
    if (!Number.isInteger(c.x) || !Number.isInteger(c.y) || c.x < 0 || c.y < 0 || c.x >= width || c.y >= height) {
      errs.push(`arrow ${a.id}: cell out of bounds (${c.x},${c.y})`);
    }
    const k = c.y * width + c.x;
    if (seen.has(k)) errs.push(`arrow ${a.id}: revisits cell (${c.x},${c.y})`);
    seen.add(k);
    if (i > 0) {
      const p = a.cells[i - 1];
      if (Math.abs(p.x - c.x) + Math.abs(p.y - c.y) !== 1) errs.push(`arrow ${a.id}: non-adjacent cells`);
    }
  }
  if (a.cells.length >= 2) {
    const d = dirBetween(a.cells[a.cells.length - 2], a.cells[a.cells.length - 1]);
    if (d !== a.dir) errs.push(`arrow ${a.id}: dir does not match final segment`);
  }
  for (const r of rayCells(width, height, a)) {
    if (seen.has(r.y * width + r.x)) errs.push(`arrow ${a.id}: self-blocking`);
  }
  if (a.double && a.cells.length >= 2) {
    for (const r of tipRay(width, height, a, 1)) {
      if (seen.has(r.y * width + r.x)) errs.push(`arrow ${a.id}: tail end self-blocking`);
    }
  }
  return errs;
}

export function countBends(a: ArrowDef): number {
  let n = 0;
  for (let i = 2; i < a.cells.length; i++) {
    if (dirBetween(a.cells[i - 2], a.cells[i - 1]) !== dirBetween(a.cells[i - 1], a.cells[i])) n++;
  }
  return n;
}

/** Full-puzzle structural validation (no solvability). */
export function puzzleGeometryErrors(width: number, height: number, arrows: ArrowDef[], rubbers: readonly Rubber[] = []): string[] {
  const errs: string[] = [];
  const g = new Grid(width, height);
  const ids = new Set<number>();
  for (const r of rubbers) {
    if (r.id < RUBBER_ID_BASE || ids.has(r.id)) errs.push(`rubber ${r.id}: bad id`);
    ids.add(r.id);
    if (r.w < 1 || r.h < 1 || r.x < 0 || r.y < 0 || r.x + r.w > width || r.y + r.h > height) errs.push(`rubber ${r.id}: out of bounds`);
    for (const c of rubberCells(r)) {
      if (!g.inBounds(c.x, c.y)) continue;
      if (g.get(c.x, c.y) !== -1) errs.push(`rubber overlap at (${c.x},${c.y})`);
      g.set(c.x, c.y, r.id);
    }
  }
  const byId = new Map(arrows.map((a) => [a.id, a]));
  for (const a of arrows) {
    if (isRubberId(a.id)) errs.push(`arrow ${a.id}: id in rubber range`);
    if (a.tape === undefined) continue;
    const p = byId.get(a.tape);
    if (!p || p.tape !== a.id || p.id === a.id) errs.push(`arrow ${a.id}: bad tape partner`);
    else if (p.dir !== a.dir) errs.push(`arrow ${a.id}: taped to a pencil facing another way`);
    if (a.double) errs.push(`arrow ${a.id}: double-headed pencils cannot be taped`);
  }
  for (const a of arrows) {
    if (ids.has(a.id)) errs.push(`duplicate id ${a.id}`);
    ids.add(a.id);
    errs.push(...arrowGeometryErrors(width, height, a));
    for (const c of a.cells) {
      if (!g.inBounds(c.x, c.y)) continue;
      if (g.get(c.x, c.y) !== -1) errs.push(`overlap at (${c.x},${c.y})`);
      g.set(c.x, c.y, a.id);
    }
  }
  return errs;
}
