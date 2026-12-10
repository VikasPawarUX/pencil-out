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

  /**
   * Nearly top-down: just enough tilt to show depth while faces stay readable.
   * @param insetTop / insetBottom CSS pixels reserved for the HUD.
   */
  fit(boardW: number, boardH: number, viewW: number, viewH: number, insetTop: number, insetBottom: number, immediate: boolean, pencils = Infinity): void {
    this.viewW = viewW;
    this.viewH = viewH;
    // The whole mat sticker (die-cut margin and printed shadow) stays on
    // screen, with a little breathing room.
    const marginX = MAT_EXTENT.x + (viewW < viewH ? 0.06 : 0.25);
    const marginY = MAT_EXTENT.z * Math.cos(this.tilt) + MAT_EXTENT.shadowZ + 0.08;
    // Small boards are framed as if they were at least minFrameFor(pencils)
    // cells: larger when there are only a few pencils, never giant.
    const availW = viewW - 8;
    const availH = Math.max(120, viewH - insetTop - insetBottom);
    const ppuFor = (minFrame: number) => {
      const fw = Math.max(boardW, minFrame);
      const fh = Math.max(boardH, minFrame);
      const halfW = fw / 2 + BOARD.padding + marginX;
      const halfV = (fh / 2 + BOARD.padding) * Math.cos(this.tilt) + BOARD.thickness * Math.sin(this.tilt) + marginY;
      return Math.min(availW / (halfW * 2), availH / (halfV * 2));
    };
    // The usual framing, and the closer one allowed for few pencils; the
    // extra zoom stops at MAX_CELL_PX but never makes a board smaller.
    const usual = ppuFor(MIN_FRAME);
    this.targetPpu = Math.min(ppuFor(minFrameFor(pencils)), Math.max(usual, MAX_CELL_PX));
    this.targetCenterY = insetTop + availH / 2;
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
