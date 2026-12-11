import * as THREE from 'three';
import { BOARD, MAT_EXTENT } from './boardRenderer';

/** Boards smaller than this (in cells) are framed at this size... */
const MIN_FRAME = 6.5;
/** ...except boards with few pencils, which may be framed this close. */
const MIN_FRAME_FEW = 4.2;
/** Largest cell on screen (CSS px), so small boards never turn giant on big monitors. */
const MAX_CELL_PX = 118;

/**
 * Smallest framing (in cells) for a board with `pencils` pencils: early boards
 * with only a few pencils are shown larger (bigger creatures, easier taps),
 * reaching the usual framing at about eight pencils.
 */
export function minFrameFor(pencils: number): number {
  return Math.min(MIN_FRAME, Math.max(MIN_FRAME_FEW, 3.2 + pencils * 0.42));
}

/**
 * Fixed orthographic camera with a slight downward tilt. It never rotates; it
 * only re-frames (smoothly) when the board size or the viewport changes.
 */
export class CameraController {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private readonly tilt = THREE.MathUtils.degToRad(27);
  private ppu = 0;
  private targetPpu = 0;
  private centerY = 0;
  private targetCenterY = 0;
  private viewW = 1;
  private viewH = 1;

  constructor() {
    const d = 30;
    this.camera.position.set(0, Math.cos(this.tilt) * d, Math.sin(this.tilt) * d);
    this.camera.lookAt(0, 0, 0);
  }

  /** Fit the notebook and its shadow between the HUD and safe-area margins. */
  fit(
    boardW: number, boardH: number, viewW: number, viewH: number,
    insets: { top: number; bottom: number; sides: number }, immediate: boolean,
    { pencils, compact, rotation }: { pencils: number; compact: boolean; rotation: number },
  ): void {
    this.viewW = viewW;
    this.viewH = viewH;
    const margin = 12;
    const availW = Math.max(1, viewW - 2 * (insets.sides + margin));
    const availH = Math.max(1, viewH - insets.top - insets.bottom);
    const cos = Math.abs(Math.cos(rotation));
    const sin = Math.abs(Math.sin(rotation));
    const frame = minFrameFor(pencils);
    const halfW = Math.max(boardW, frame) / 2 + BOARD.padding + MAT_EXTENT.x;
    const halfD = Math.max(boardH, frame) / 2 + BOARD.padding + MAT_EXTENT.z + MAT_EXTENT.shadowZ;
    const halfX = halfW * cos + halfD * sin;
    const halfY = (halfD * cos + halfW * sin) * Math.cos(this.tilt) + BOARD.thickness * Math.sin(this.tilt);
    const cap = compact ? Math.min(MAX_CELL_PX, 72 + Math.max(0, pencils - 4) * 8) : MAX_CELL_PX;
    this.targetPpu = Math.min(availW / (halfX * 2), availH / (halfY * 2), cap);
    this.targetCenterY = insets.top + availH / 2;
    if (immediate || this.ppu === 0) {
      this.ppu = this.targetPpu;
      this.centerY = this.targetCenterY;
    }
    this.apply();
  }

  /** Screen-space rectangle (CSS px) of the board at the target framing. */
  boardRect(boardW: number, boardH: number): { left: number; top: number; right: number; bottom: number } {
    const hw = (boardW / 2 + BOARD.padding) * this.targetPpu;
    const hv = ((boardH / 2 + BOARD.padding) * Math.cos(this.tilt) + BOARD.thickness * Math.sin(this.tilt)) * this.targetPpu;
    const cx = this.viewW / 2;
    const cy = this.targetCenterY;
    return { left: cx - hw, right: cx + hw, top: cy - hv, bottom: cy + hv };
  }

  /** World units per CSS pixel at the target framing. */
  worldPerPixel(): number {
    return 1 / (this.targetPpu || 1);
  }

  /**
   * World point at height y that appears at screen (sx, sy) once the camera
   * has settled on its target framing.
   */
  groundAt(sx: number, sy: number, y: number): { x: number; z: number } {
    const p = this.targetPpu || 1;
    const v = (sy - this.targetCenterY) / p;
    return { x: (sx - this.viewW / 2) / p, z: (v + y * Math.sin(this.tilt)) / Math.cos(this.tilt) };
  }

  /** Sets `out` to this camera as it will be once settled on the target framing. */
  targetCamera(out: THREE.OrthographicCamera): void {
    const p = this.targetPpu || 1;
    out.position.copy(this.camera.position);
    out.quaternion.copy(this.camera.quaternion);
    out.near = this.camera.near;
    out.far = this.camera.far;
    out.left = -this.viewW / 2 / p;
    out.right = this.viewW / 2 / p;
    out.top = this.targetCenterY / p;
    out.bottom = -(this.viewH - this.targetCenterY) / p;
    out.updateProjectionMatrix();
    out.updateMatrixWorld(true);
  }

  /** Screen position (CSS px) of a world point at the target framing. */
  toScreen(x: number, y: number, z: number): { x: number; y: number } {
    const p = this.targetPpu || 1;
    return { x: x * p + this.viewW / 2, y: this.targetCenterY + (z * Math.cos(this.tilt) - y * Math.sin(this.tilt)) * p };
  }

  /** Returns true while still easing towards the target framing. */
  update(dt: number): boolean {
    const k = 1 - Math.exp(-dt * 8);
    const dp = this.targetPpu - this.ppu;
    const dc = this.targetCenterY - this.centerY;
    if (Math.abs(dp) < 0.01 && Math.abs(dc) < 0.05) {
      if (dp !== 0 || dc !== 0) {
        this.ppu = this.targetPpu;
        this.centerY = this.targetCenterY;
        this.apply();
        return true;
      }
      return false;
    }
    this.ppu += dp * k;
    this.centerY += dc * k;
    this.apply();
    return true;
  }

  private apply(): void {
    const c = this.camera;
    const ppu = this.ppu;
    c.left = -this.viewW / 2 / ppu;
    c.right = this.viewW / 2 / ppu;
    // Places the world origin at screen y = centerY (measured from the top).
    c.top = this.centerY / ppu;
    c.bottom = -(this.viewH - this.centerY) / ppu;
    c.updateProjectionMatrix();
  }

  /** Projects a world point to CSS pixel coordinates. */
  project(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * this.viewW, y: ((1 - v.y) / 2) * this.viewH };
  }
}
