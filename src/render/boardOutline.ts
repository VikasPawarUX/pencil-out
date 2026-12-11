import * as THREE from 'three';
import type { Cell } from '../core/types';

interface Edge {
  from: Cell;
  to: Cell;
  direction: number;
}

interface Outline {
  corners: Cell[];
  area: number;
}

const key = ({ x, y }: Cell) => `${x},${y}`;

/** Trace the cell union with paper on the right of each directed perimeter edge. */
function outlines(mask: readonly string[]): Outline[] {
  const edges = new Set<Edge>();
  const from = new Map<string, Edge[]>();
  const add = (a: Cell, b: Cell, direction: number) => {
    const edge = { from: a, to: b, direction };
    edges.add(edge);
    const k = key(a);
    const list = from.get(k);
    if (list) list.push(edge);
    else from.set(k, [edge]);
  };
  mask.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== '#') continue;
      const tl = { x, y };
      const tr = { x: x + 1, y };
      const br = { x: x + 1, y: y + 1 };
      const bl = { x, y: y + 1 };
      if (mask[y - 1]?.[x] !== '#') add(tl, tr, 0);
      if (row[x + 1] !== '#') add(tr, br, 1);
      if (mask[y + 1]?.[x] !== '#') add(br, bl, 2);
      if (row[x - 1] !== '#') add(bl, tl, 3);
    }
  });

  const loops: Outline[] = [];
  for (const first of edges) {
    const corners: Cell[] = [];
    let edge = first;
    let area = 0;
    do {
      edges.delete(edge);
      area += edge.from.x * edge.to.y - edge.to.x * edge.from.y;
      const choices = from.get(key(edge.to))!;
      // At a diagonal contact, prefer the right turn around the current cell.
      const direction = edge.direction;
      const next = [1, 0, 3].map((turn) => (direction + turn) % 4)
        .map((dir) => choices.find((option) => option.direction === dir && (option === first || edges.has(option))))
        .find((option) => option !== undefined)!;
      if (next.direction !== direction) corners.push(edge.to);
      edge = next;
    } while (edge !== first);
    loops.push({ corners, area: area / 2 });
  }
  return loops;
}

function contains(corners: Cell[], point: Cell): boolean {
  let inside = false;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    if ((a.y > point.y) !== (b.y > point.y) &&
        point.x < a.x + (b.x - a.x) * (point.y - a.y) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

function roundedPath(path: THREE.Path, corners: Cell[], width: number, height: number, grow: number, radius: number): void {
  const points = corners.map((corner, i) => {
    const prev = corners[(i + corners.length - 1) % corners.length];
    const next = corners[(i + 1) % corners.length];
    const dx = Math.sign(corner.y - prev.y) + Math.sign(next.y - corner.y);
    const dy = Math.sign(prev.x - corner.x) + Math.sign(corner.x - next.x);
    return new THREE.Vector2(corner.x + dx * grow - width / 2, height / 2 - corner.y - dy * grow);
  });
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    const prev = points[(i + points.length - 1) % points.length];
    const next = points[(i + 1) % points.length];
    const r = Math.min(radius, point.distanceTo(prev) * 0.45, point.distanceTo(next) * 0.45);
    const enter = prev.clone().sub(point).setLength(r).add(point);
    const exit = next.clone().sub(point).setLength(r).add(point);
    if (i === 0) path.moveTo(enter.x, enter.y);
    else path.lineTo(enter.x, enter.y);
    path.quadraticCurveTo(point.x, point.y, exit.x, exit.y);
  }
  path.closePath();
}

/** Build matching paper and sticker silhouettes from the same cell boundaries. */
export function boardOutline(mask: readonly string[]): (grow: number, radius: number) => THREE.Shape[] {
  const loops = outlines(mask);
  const outer = loops.filter(({ area }) => area > 0).sort((a, b) => a.area - b.area);
  const holes = new Map<Outline, Outline[]>();
  for (const hole of loops.filter(({ area }) => area < 0)) {
    const a = hole.corners[0];
    const b = hole.corners[1];
    const point = {
      x: (a.x + b.x) / 2 + Math.sign(b.y - a.y) * 0.25,
      y: (a.y + b.y) / 2 - Math.sign(b.x - a.x) * 0.25,
    };
    const parent = outer.find(({ corners }) => contains(corners, point));
    if (parent) holes.set(parent, [...(holes.get(parent) ?? []), hole]);
  }
  const width = mask[0].length;
  const height = mask.length;
  return (grow, radius) => outer.map((loop) => {
    const shape = new THREE.Shape();
    roundedPath(shape, loop.corners, width, height, grow, radius);
    for (const hole of holes.get(loop) ?? []) {
      const path = new THREE.Path();
      roundedPath(path, hole.corners, width, height, grow, radius);
      shape.holes.push(path);
    }
    return shape;
  });
}
