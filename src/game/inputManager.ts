import * as THREE from 'three';
import { Grid } from '../core/grid';
import { CREATURE } from '../render/creatureGeometry';
import { TILE_TOP } from '../render/boardRenderer';

/**
 * Converts taps/clicks into arrow ids. Picking is grid-based (the whole cell
 * an arrow occupies is a target, plus a small tolerance into empty
 * neighbouring cells), which is far more forgiving on touch screens than
 * raycasting thin meshes.
 */
export class InputManager {
  private downX = 0;
  private downY = 0;
  private downId = -1;
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TILE_TOP + CREATURE.height * 0.6));
  private readonly ndc = new THREE.Vector2();
  private readonly hit = new THREE.Vector3();

  constructor(
    private readonly el: HTMLElement,
    private readonly camera: THREE.Camera,
    private readonly getGrid: () => Grid | null,
    /** `at`: the tap in board cells (fractional), so a double-headed pencil can tell which tip was meant. */
    private readonly onTap: (arrowId: number, at: { x: number; y: number }) => void,
    private readonly onAnyInput: () => void,
    /** World point → board-local point (the board may be rotated/scaled). */
    private readonly toLocal: (p: THREE.Vector3) => THREE.Vector3 = (p) => p,
  ) {
    el.addEventListener('pointerdown', this.down);
    el.addEventListener('pointerup', this.up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    this.onAnyInput();
    this.downX = e.clientX;
    this.downY = e.clientY;
    this.downId = e.pointerId;
  };

  private up = (e: PointerEvent) => {
    if (e.pointerId !== this.downId) return;
    this.downId = -1;
    if (Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > 18) return;
    const id = this.pick(e.clientX, e.clientY);
    if (id >= 0) this.onTap(id, { ...this.lastAt });
  };

  /** Board-cell position of the last pick. */
  private lastAt = { x: 0, y: 0 };

  pick(clientX: number, clientY: number): number {
    const grid = this.getGrid();
    if (!grid) return -1;
    const r = this.el.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.plane, this.hit)) return -1;
    this.toLocal(this.hit);
    const fx = this.hit.x + (grid.width - 1) / 2;
    const fy = this.hit.z + (grid.height - 1) / 2;
    this.lastAt = { x: fx, y: fy };
    const cx = Math.round(fx);
    const cy = Math.round(fy);
    if (grid.inBounds(cx, cy) && grid.get(cx, cy) !== -1) return grid.get(cx, cy);
    // Tolerance: nearest occupied neighbouring cell within reach.
    let best = -1;
    let bestD = 0.8;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (!grid.inBounds(x, y)) continue;
        const v = grid.get(x, y);
        if (v === -1) continue;
        const d = Math.hypot(fx - x, fy - y);
        if (d < bestD) {
          bestD = d;
          best = v;
        }
      }
    }
    return best;
  }
}
