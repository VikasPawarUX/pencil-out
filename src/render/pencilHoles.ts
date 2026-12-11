import * as THREE from 'three';
import { Dir, DX, DY, PencilHole } from '../core/types';
import { TILE_TOP } from './boardRenderer';
import { ease, type Anim } from './animationController';

/**
 * A pencil hole, drawn as a stationery reinforcement ring: a donut label
 * stuck around a hole punched through the paper. Every hole looks the same
 * (no colours or marks), so which hole leads where is for the player to
 * work out, not something the art gives away.
 *
 * A spent one-use hole is covered by a cross of masking tape: one opaque
 * piece, drawn in a single texture so the strips never show an overlap, and
 * the ring and hole underneath are hidden completely. Pencils slide over it.
 */

/** One neutral ring colour for every hole. */
const RING = '#e7d8be';
const INK = '#6b4239';
/** The marker's size on the board, in cells. */
const SIZE = 0.84;
/** The link: a faint dotted graphite line joining the two holes of a pair (no direction shown). */
const LINK = { color: '#5c534d', opacity: 0.34, dot: 0.021, step: 0.13, bow: 0.1, clear: SIZE * 0.44 };
/** The cross: masking tape, a little lighter than the taped pairs' cream. */
const CROSS = { tape: '#F4EBD8', length: 0.74, width: 0.18 };

const ringTextures = new Map<string, THREE.CanvasTexture>();

function ringTexture(): THREE.CanvasTexture {
  const ring = RING;
  const id = ring;
  const cached = ringTextures.get(id);
  if (cached) return cached;
  const px = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const ctx = cv.getContext('2d')!;
  const s = px / SIZE; // pixels per cell
  const c = px / 2;
  const R = 0.35 * s; // ring outer radius
  const r = 0.215 * s; // hole radius
  const circle = (x: number, y: number, rad: number) => {
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
  };

  // The ring: flat pastel (like the other stickers), with an ink outline.
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.arc(c, c, r + 0.012 * s, 0, Math.PI * 2, true);
  ctx.fillStyle = ring;
  ctx.globalAlpha = 1;
  ctx.fill('evenodd');
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.022 * s;
  circle(c, c, R - 0.011 * s);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Small glossy highlight on the upper left of the ring.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 0.022 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(c, c, (R + r) / 2, Math.PI * 1.12, Math.PI * 1.36);
  ctx.stroke();

  // The punched hole. Depth comes from inside: the lip casts a soft shadow
  // down into the hole, and the far (lower) wall stays a little lighter.
  ctx.save();
  circle(c, c, r);
  ctx.clip();
  const wall = ctx.createLinearGradient(0, c - r, 0, c + r);
  wall.addColorStop(0, '#2c2128');
  wall.addColorStop(1, '#5a4650');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, px, px);
  // Inner shadow: a band just outside the hole, blurred and pushed down, so
  // only its shadow falls inside, deepest under the top edge.
  ctx.shadowColor = 'rgba(8, 4, 8, 0.95)';
  ctx.shadowBlur = 0.07 * s;
  ctx.shadowOffsetY = 0.05 * s;
  ctx.beginPath();
  ctx.arc(c, c, r + 0.12 * s, 0, Math.PI * 2);
  ctx.arc(c, c, r, 0, Math.PI * 2, true);
  ctx.fillStyle = '#000';
  ctx.fill('evenodd');
  ctx.restore();
  // Paper edge of the hole.
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.02 * s;
  circle(c, c, r);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  ringTextures.set(id, tex);
  return tex;
}

let crossTex: THREE.CanvasTexture | null = null;

/** The closed hole: two strips of tape in an X, as one opaque shape (no overlap, no outline). */
function crossTexture(): THREE.CanvasTexture {
  if (crossTex) return crossTex;
  const px = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const ctx = cv.getContext('2d')!;
  const s = px / SIZE;
  const c = px / 2;
  // Seeded noise: the same tape on every device.
  let seed = 0x5bd1e995;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const L = (CROSS.length / 2) * s;
  const W = (CROSS.width / 2) * s;
  const strip = (angle: number) => {
    // A strip with torn short ends, around the centre.
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const pt = (u: number, v: number): [number, number] => [c + u * cos - v * sin, c + u * sin + v * cos];
    ctx.moveTo(...pt(-L + rnd() * 5, -W));
    ctx.lineTo(...pt(L - rnd() * 5, -W));
    for (let v = -W; v <= W; v += 4) ctx.lineTo(...pt(L - rnd() * 7, v));
    ctx.lineTo(...pt(L - rnd() * 5, W));
    ctx.lineTo(...pt(-L + rnd() * 5, W));
    for (let v = W; v >= -W; v -= 4) ctx.lineTo(...pt(-L + rnd() * 7, v));
    ctx.closePath();
  };
  // Both strips in one path, filled once with 'nonzero': the crossing is just more tape.
  ctx.beginPath();
  strip(Math.PI / 4 + 0.05);
  strip(-Math.PI / 4 + 0.03);
  // Flat tape: no shadow, no outline.
  ctx.fillStyle = CROSS.tape;
  ctx.fill('nonzero');
  // Crepe texture and fibres, clipped to the tape.
  ctx.save();
  ctx.clip('nonzero');
  for (let i = 0; i < 520; i++) {
    ctx.fillStyle = rnd() < 0.5 ? `rgba(120, 90, 60, ${0.03 + rnd() * 0.04})` : `rgba(255, 255, 255, ${0.12 + rnd() * 0.14})`;
    ctx.fillRect(rnd() * px, rnd() * px, 1 + rnd() * 5, 1);
  }
  ctx.restore();
  crossTex = new THREE.CanvasTexture(cv);
  crossTex.colorSpace = THREE.SRGBColorSpace;
  crossTex.anisotropy = 4;
  return crossTex;
}

export class PencilHoleView {
  readonly group = new THREE.Group();
  /** Ring stickers (hidden once taped over) and tape crosses, one each at the entrance and exit. */
  private readonly rings: THREE.Mesh[] = [];
  private readonly crosses: THREE.Mesh[] = [];
  /** The pencil line linking the entrance to its exit (fades out once taped shut). */
  private readonly link = new THREE.Group();
  private readonly linkMat = new THREE.MeshBasicMaterial({ color: LINK.color, transparent: true, opacity: LINK.opacity, depthWrite: false, toneMapped: false });
  closed = false;

  constructor(hole: PencilHole, width: number, height: number, _index: number) {
    const ringMat = new THREE.MeshBasicMaterial({ map: ringTexture(), transparent: true, depthWrite: false, toneMapped: false });
    // Subtle, see-through tape (the ring underneath is hidden, so only paper shows through).
    const crossMat = new THREE.MeshBasicMaterial({ map: crossTexture(), transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false });
    for (const cell of [hole.entrance, hole.exit]) {
      const marker = new THREE.Group();
      marker.position.set(cell.x - (width - 1) / 2, TILE_TOP + 0.006, cell.y - (height - 1) / 2);
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), ringMat);
      ring.renderOrder = 1;
      const cross = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), crossMat);
      cross.position.y = 0.004;
      cross.rotation.y = cell === hole.entrance ? 0.08 : -0.06; // a quick hand fix, never quite square
      cross.renderOrder = 2;
      cross.visible = false;
      cross.scale.setScalar(0.001);
      marker.add(ring, cross);
      this.rings.push(ring);
      this.crosses.push(cross);
      this.group.add(marker);
    }
    this.buildLink(hole, width, height);
  }

  /**
   * A light dotted pencil line, gently bowed (so it never reads as a grid
   * line or a pencil's path), joining the two rings of a pair. It shows
   * which holes belong together and nothing else: no direction.
   */
  private buildLink(hole: PencilHole, width: number, height: number): void {
    const ax = hole.entrance.x - (width - 1) / 2;
    const az = hole.entrance.y - (height - 1) / 2;
    const bx = hole.exit.x - (width - 1) / 2;
    const bz = hole.exit.y - (height - 1) / 2;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < SIZE) return; // neighbouring holes: the rings already touch
    // Quadratic curve, bowed to one side by a fixed share of its length.
    const nx = -(bz - az) / len;
    const nz = (bx - ax) / len;
    const bow = Math.min(0.6, LINK.bow * len);
    const cx = (ax + bx) / 2 + nx * bow;
    const cz = (az + bz) / 2 + nz * bow;
    const at = (t: number) => ({
      x: (1 - t) ** 2 * ax + 2 * (1 - t) * t * cx + t * t * bx,
      z: (1 - t) ** 2 * az + 2 * (1 - t) * t * cz + t * t * bz,
    });
    // Sample by arc length so the dashes are even.
    const samples: { x: number; z: number; d: number }[] = [];
    let d = 0;
    for (let i = 0; i <= 200; i++) {
      const p = at(i / 200);
      if (i) d += Math.hypot(p.x - samples[i - 1].x, p.z - samples[i - 1].z);
      samples.push({ ...p, d });
    }
    const total = d;
    const pointAt = (dist: number) => {
      const i = Math.max(1, samples.findIndex((s) => s.d >= dist));
      const a = samples[i - 1];
      const b = samples[i];
      const k = (dist - a.d) / Math.max(1e-6, b.d - a.d);
      return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
    };
    const y = TILE_TOP + 0.003;
    const dotGeo = new THREE.CircleGeometry(LINK.dot, 12).rotateX(-Math.PI / 2);
    const start = LINK.clear;
    const end = total - LINK.clear;
    // Evenly spaced dots, centred between the rings.
    const n = Math.max(1, Math.floor((end - start) / LINK.step) + 1);
    const span = (n - 1) * LINK.step;
    for (let i = 0; i < n; i++) {
      const p = pointAt(start + (end - start - span) / 2 + i * LINK.step);
      const m = new THREE.Mesh(dotGeo, this.linkMat);
      m.position.set(p.x, y, p.z);
      m.renderOrder = 0;
      this.link.add(m);
    }
    this.group.add(this.link);
  }

  /**
   * Tape the hole shut (animated): the tape slaps on and the ring underneath
   * is gone. Or, for a rewind, peel it off and the hole is back.
   */
  setClosed(closed: boolean): Anim {
    this.closed = closed;
    const from = this.crosses[0].scale.x;
    const to = closed ? 1 : 0.001;
    const dur = closed ? 0.3 : 0.22;
    let t = 0;
    for (const c of this.crosses) c.visible = true;
    for (const r of this.rings) r.visible = true;
    this.link.visible = true;
    const fromOpacity = this.linkMat.opacity;
    const toOpacity = closed ? 0 : LINK.opacity;
    return {
      update: (dt: number) => {
        t = Math.min(1, t + dt / dur);
        const k = closed ? ease.outBack(t) : ease.inQuad(t);
        const scale = Math.max(0.001, from + (to - from) * k);
        for (const c of this.crosses) c.scale.setScalar(scale);
        this.linkMat.opacity = fromOpacity + (toOpacity - fromOpacity) * Math.min(1, t);
        if (t >= 1) this.link.visible = !closed;
        if (t >= 1) {
          // Closed: only the tape is left. Open: only the ring.
          for (const r of this.rings) r.visible = !closed;
          for (const c of this.crosses) c.visible = closed;
        }
        return t >= 1;
      },
    };
  }

  dispose(): void {
    // Textures are shared (cached per colour), so only geometry and materials go.
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        object.material.dispose();
      }
    });
    this.group.removeFromParent();
  }
}

export function exitCells(length: number, hole: PencilHole, dir: Dir): { x: number; y: number }[] {
  return Array.from({ length }, (_, i) => {
    const behind = length - 1 - i;
    return { x: hole.exit.x - DX[dir] * behind, y: hole.exit.y - DY[dir] * behind };
  });
}
