import { ESCAPE_ANIM } from '../config';
import * as THREE from 'three';
import { CreatureView } from './creatureView';
import { TILE_TOP } from './boardRenderer';
import { DX, DY, Dir } from '../core/types';
import { CREATURE } from './creatureGeometry';

export interface Anim {
  /** Returns true when finished. */
  update(dt: number): boolean;
  /** Optional: called if the animation is cancelled (level reset). */
  cancel?(): void;
}

export const ease = {
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inBack: (t: number) => 2.70158 * t * t * t - 1.70158 * t * t,
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t: number) => {
    const c1 = 1.6;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
};

/** Runs time-based tweens; rendering is only needed while something is active. */
export class AnimationController {
  private list: Anim[] = [];
  add(a: Anim): Anim {
    this.list.push(a);
    return a;
  }
  remove(a: Anim): void {
    const i = this.list.indexOf(a);
    if (i >= 0) this.list.splice(i, 1);
  }
  get active(): boolean {
    return this.list.length > 0;
  }
  update(dt: number): void {
    // Clamp so a dropped frame never teleports an arrow through anything.
    const step = Math.min(dt, 1 / 30);
    for (let i = this.list.length - 1; i >= 0; i--) {
      // An update may clear or shrink the list (e.g. a level transition
      // rebuilding the level), so re-check the slot.
      const a = this.list[i];
      if (!a) continue;
      if (a.update(step)) {
        const j = this.list.indexOf(a);
        if (j >= 0) this.list.splice(j, 1);
      }
    }
  }
  clear(): void {
    for (const a of this.list) a.cancel?.();
    this.list = [];
  }
}

/**
 * Exit: the creature squashes down to wind up, launches with dust puffs
 * kicked up from its tail, stretches flatter as it picks up speed, hops over
 * the board's edge and keeps running until it is off screen.
 */
export class EscapeAnim implements Anim {
  private v = 0;
  private t = 0;
  private released = false;
  private hopT = -1;
  private readonly tmp = { x: 0, z: 0, tx: 0, tz: 0 };
  private readonly hopAt: number;
  constructor(
    private readonly view: CreatureView,
    private readonly leaveOffset: number,
    private readonly onLeave: () => void,
    private readonly onDone: () => void,
    private readonly onHop: () => void = () => {},
    private readonly onLaunch: (at: THREE.Vector3, dirX: number, dirZ: number) => void = () => {},
  ) {
    view.setMood('happy', 999);
    this.hopAt = Math.max(0.25, leaveOffset - view.body.length + 0.3);
  }
  update(dt: number): boolean {
    this.t += dt;
    const WIND = ESCAPE_ANIM.wind;
    const g = this.view.group;
    if (this.t < WIND) {
      // Anticipation: scrunch back and squash down.
      const u = Math.sin((this.t / WIND) * Math.PI * 0.5);
      this.view.setOffset(-0.1 * u);
      this.view.squash = 0.3 * u;
      return false;
    }
    if (this.v === 0) {
      // Launch: a doodled impact burst just behind the eraser.
      this.v = ESCAPE_ANIM.v0;
      this.view.jiggle(-0.06); // a little stretch as it pushes off
      const p = this.view.line.sample(this.view.offset + 0.15, this.tmp);
      const at = new THREE.Vector3(p.x - p.tx * 0.42, TILE_TOP, p.z - p.tz * 0.42);
      this.onLaunch(at, p.tx, p.tz);
    }
    this.v = Math.min(ESCAPE_ANIM.vMax, this.v + ESCAPE_ANIM.accel * dt);
    this.view.setOffset(Math.max(0, this.view.offset) + this.v * dt);
    // Stretch: flatter while fast, with a small running ripple.
    this.view.squash = Math.min(0.16, this.v / 220) + 0.04 * Math.sin(this.t * 40);
    if (this.hopT < 0 && this.view.offset >= this.hopAt) {
      this.hopT = 0;
      this.onHop();
    }
    if (this.hopT >= 0) {
      this.hopT += dt;
      const u = Math.min(1, this.hopT / 0.32);
      g.position.y = TILE_TOP + Math.sin(u * Math.PI) * 0.55;
    } else {
      g.position.y = TILE_TOP;
    }
    if (!this.released && this.view.offset >= this.leaveOffset) {
      this.released = true;
      this.onLeave();
    }
    // Keep running until well off screen.
    if (this.view.offset >= this.leaveOffset + 14 || this.t > 3) {
      if (!this.released) this.onLeave();
      this.onDone();
      return true;
    }
    return false;
  }
}

let dashGeom: THREE.BufferGeometry | null = null;
let ringGeom: THREE.BufferGeometry | null = null;
/** A pencil stroke: a capsule from x=0 to x=1, 1 unit wide, lying flat. */
function strokeGeom(): THREE.BufferGeometry {
  if (dashGeom) return dashGeom;
  const s = new THREE.Shape();
  const r = 0.5;
  s.moveTo(0, -r);
  s.lineTo(1, -r);
  s.absarc(1, 0, r, -Math.PI / 2, Math.PI / 2, false);
  s.lineTo(0, r);
  s.absarc(0, 0, r, Math.PI / 2, (3 * Math.PI) / 2, false);
  dashGeom = new THREE.ShapeGeometry(s, 6).rotateX(-Math.PI / 2);
  return dashGeom;
}

/**
 * Launch impact: a quick doodled "whoosh" behind the pencil, like the action
 * lines a cartoonist draws: a fan of short ink strokes that shoot out from
 * the eraser end and a thin ring that pops open, both gone in ~0.3 s.
 */
export class ImpactAnim implements Anim {
  private t = 0;
  private readonly group = new THREE.Group();
  private readonly dashes: { mesh: THREE.Mesh; ax: number; az: number; len: number }[] = [];
  private readonly ring: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private static readonly DUR = 0.32;

  constructor(parent: THREE.Object3D, at: THREE.Vector3, dirX: number, dirZ: number, color: string) {
    this.mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false });
    this.ringMat = this.mat.clone();
    this.group.position.copy(at);
    this.group.position.y += 0.015;
    // Strokes fan out behind the pencil (opposite to where it is going).
    const back = Math.atan2(-dirZ, -dirX);
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = back + ((i - (n - 1) / 2) / ((n - 1) / 2)) * 0.95 + (Math.random() - 0.5) * 0.12;
      const mesh = new THREE.Mesh(strokeGeom(), this.mat);
      mesh.rotation.y = -a;
      mesh.renderOrder = 4;
      const len = i === (n - 1) / 2 ? 0.3 : 0.2 + Math.random() * 0.06;
      this.dashes.push({ mesh, ax: Math.cos(a), az: Math.sin(a), len });
      this.group.add(mesh);
    }
    if (!ringGeom) ringGeom = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeom, this.ringMat);
    this.ring.renderOrder = 4;
    this.group.add(this.ring);
    parent.add(this.group);
    this.update(0);
  }

  update(dt: number): boolean {
    this.t += dt;
    const u = Math.min(1, this.t / ImpactAnim.DUR);
    const out = ease.outCubic(u);
    // Strokes: shoot out, then shrink toward their outer end.
    for (const d of this.dashes) {
      const r0 = 0.12 + out * 0.38;
      const len = d.len * (u < 0.35 ? 0.4 + (u / 0.35) * 0.6 : 1 - ((u - 0.35) / 0.65) * 0.9);
      d.mesh.position.set(d.ax * r0, 0, d.az * r0);
      d.mesh.scale.set(len, 1, 0.045 * (1 - u * 0.4));
    }
    this.mat.opacity = u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4;
    // Ring: pops open and fades.
    this.ring.scale.setScalar(0.12 + out * 0.42);
    this.ringMat.opacity = 0.55 * (1 - u);
    if (u >= 1) {
      this.cancel();
      return true;
    }
    return false;
  }

  cancel(): void {
    this.group.removeFromParent();
    this.mat.dispose();
    this.ringMat.dispose();
  }
}

/** Slides to the obstruction, bumps it, then eases back to rest. */
export class BumpAnim implements Anim {
  private t = 0;
  private impacted = false;
  private readonly d1: number;
  private readonly d2: number;
  constructor(
    private readonly view: CreatureView,
    private readonly target: number,
    private readonly makesContact: boolean,
    private readonly onImpact: () => void,
    private readonly onDone: () => void,
  ) {
    this.d1 = 0.07 + 0.045 * target;
    this.d2 = 0.24 + 0.035 * target;
    view.setMood('worried', this.d1 + this.d2 + 0.5);
  }
  update(dt: number): boolean {
    this.t += dt;
    if (this.t < this.d1) {
      this.view.setOffset(this.target * ease.inQuad(this.t / this.d1));
      return false;
    }
    if (!this.impacted) {
      this.impacted = true;
      this.view.setOffset(this.target);
      this.onImpact();
    }
    const u = Math.min(1, (this.t - this.d1) / this.d2);
    const pressure = this.makesContact && u < 0.26 ? Math.sin(Math.PI * u / 0.26) : 0;
    const retreat = Math.max(0, (u - 0.16) / 0.84);
    this.view.body.tipCompression = pressure * 0.075;
    this.view.squash = pressure * 0.09;
    this.view.setOffset(this.target * (1 - ease.outCubic(retreat)));
    if (u >= 1) {
      this.view.setOffset(0);
      this.view.squash = 0;
      this.view.group.position.y = TILE_TOP;
      this.onDone();
      return true;
    }
    return false;
  }
  cancel(): void {
    this.view.body.tipCompression = 0;
    this.view.setOffset(0);
    this.view.squash = 0;
  }
}

/** A small indentation at the side of the pencil that was hit. */
export class ContactDentAnim implements Anim {
  private t = 0;
  private readonly contact: NonNullable<CreatureView['body']['contact']>;

  constructor(private readonly view: CreatureView, dir: Dir, point: THREE.Vector3) {
    this.contact = { x: point.x - view.group.position.x, z: point.z - view.group.position.z, dx: DX[dir], dz: DY[dir], depth: 0 };
    view.body.contact = this.contact;
  }

  update(dt: number): boolean {
    if (this.view.body.contact !== this.contact) return true;
    this.t += dt;
    const progress = Math.min(1, this.t / 0.18);
    if (progress === 1) {
      this.cancel();
      return true;
    }
    this.contact.depth = 0.105 * Math.sin(Math.PI * Math.sqrt(progress));
    this.view.body.update(this.view.offset);
    return false;
  }
  cancel(): void {
    if (this.view.body.contact !== this.contact) return;
    this.view.body.contact = null;
    this.view.body.update(this.view.offset);
  }
}

/** Pulsing glow on the hinted arrow; runs until cancelled. */
export class HintPulseAnim implements Anim {
  private t = 0;
  stopped = false;
  constructor(private readonly view: CreatureView) {}
  update(dt: number): boolean {
    if (this.stopped) {
      this.view.setHighlight(0);
      this.view.group.position.y = TILE_TOP;
      return true;
    }
    this.t += dt;
    const s = 0.5 + 0.5 * Math.sin(this.t * 6);
    this.view.setHighlight(0.12 + s * 0.3);
    this.view.group.position.y = TILE_TOP + s * 0.06;
    return false;
  }
  cancel(): void {
    this.view.setHighlight(0);
  }
}

/**
 * Entry: the creature pops out of nothing at its own centre, twirling a
 * quarter turn and wobbling like jelly before it settles (no falling).
 */
export class DropInAnim implements Anim {
  private t = 0;
  private readonly cx: number;
  private readonly cz: number;
  private landed = false;
  constructor(private readonly view: CreatureView, private readonly delay: number, private readonly onLand: () => void = () => {}) {
    const pts = view.line;
    const a = pts.sample(view.body.length * 0.5, { x: 0, z: 0, tx: 0, tz: 0 });
    this.cx = a.x;
    this.cz = a.z;
    view.group.visible = false;
  }
  private place(s: number, yaw: number, lift: number): void {
    const g = this.view.group;
    g.scale.setScalar(Math.max(0.001, s));
    g.rotation.y = yaw;
    // Keep the creature's centre fixed while it scales and twirls.
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const rx = (this.cx * c + this.cz * sn) * s;
    const rz = (-this.cx * sn + this.cz * c) * s;
    g.position.set(this.cx - rx, TILE_TOP + lift, this.cz - rz);
  }
  update(dt: number): boolean {
    this.t += dt;
    const u = (this.t - this.delay) / 0.5;
    if (u < 0) return false;
    if (!this.landed) {
      this.landed = true;
      this.view.group.visible = true;
      this.onLand();
    }
    const k = Math.min(1, u);
    // Elastic scale: overshoot then settle.
    const s = 1 - Math.exp(-6 * k) * Math.cos(k * 11);
    const yaw = (1 - ease.outCubic(Math.min(1, k * 1.6))) * -Math.PI * 0.5;
    const lift = Math.sin(Math.min(1, k * 1.8) * Math.PI) * 0.25;
    this.place(s, yaw, lift);
    this.view.squash = k > 0.4 ? Math.sin((k - 0.4) * 18) * 0.12 * (1 - k) : 0;
    if (u >= 1) {
      this.place(1, 0, 0);
      this.view.group.rotation.y = 0;
      this.view.group.position.set(0, TILE_TOP, 0);
      this.view.squash = 0;
      return true;
    }
    return false;
  }
  cancel(): void {
    this.view.group.visible = true;
    this.view.group.scale.setScalar(1);
    this.view.group.rotation.y = 0;
    this.view.group.position.set(0, TILE_TOP, 0);
    this.view.squash = 0;
  }
}

/** Scales/sinks the whole level group in or out for level transitions. */
export class LevelTransitionAnim implements Anim {
  private t = 0;
  constructor(
    private readonly root: THREE.Object3D,
    private readonly mode: 'out' | 'away' | 'grow',
    private readonly duration: number,
    private readonly onDone: () => void,
  ) {}
  update(dt: number): boolean {
    this.t += dt;
    const u = Math.min(1, this.t / this.duration);
    if (this.mode === 'away') {
      // Level cleared: the board pops, then shrinks away completely.
      const pop = u < 0.25 ? ease.outQuad(u / 0.25) : 1 - ease.inBack((u - 0.25) / 0.75);
      this.root.scale.setScalar(Math.max(0.001, u < 0.25 ? 1 + 0.06 * pop : 1.06 * pop));
      this.root.position.y = 0;
      if (u >= 1) this.root.visible = false;
    } else if (this.mode === 'grow') {
      // First appearance: grow from nothing with a soft overshoot (no pop-in frame).
      const v = u - 1;
      const e = 1 + 2.1 * v * v * v + 1.1 * v * v;
      this.root.scale.setScalar(Math.max(0.001, e));
      this.root.position.y = 0;
    } else {
      this.root.scale.setScalar(Math.max(0.001, 1 - ease.inQuad(u)));
      this.root.position.y = 0;
    }
    if (u >= 1) {
      this.onDone();
      return true;
    }
    return false;
  }
}

let strokeTex: THREE.CanvasTexture | null = null;
/** Pencil-grain stroke: soft edges and streaky graphite texture (alpha only). */
function strokeTexture(): THREE.CanvasTexture {
  if (strokeTex) return strokeTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const x = c.getContext('2d')!;
  const img = x.createImageData(128, 32);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let v = 0; v < 32; v++) {
    const edge = Math.sin((v / 31) * Math.PI); // soft across the width
    const streak = 0.75 + 0.25 * Math.sin(v * 1.9);
    for (let u = 0; u < 128; u++) {
      const a = Math.max(0, Math.min(1, edge * 1.4 - 0.15)) * streak * (0.7 + 0.3 * rnd());
      const i = (v * 128 + u) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 255);
    }
  }
  x.putImageData(img, 0, 0);
  strokeTex = new THREE.CanvasTexture(c);
  strokeTex.wrapS = THREE.RepeatWrapping;
  return strokeTex;
}

/**
 * Exit trail: the escaping pencil draws a line on the notebook paper with its
 * tip, in its own colour, with a slight hand-drawn wobble. The line stops at
 * the page edge, then fades and erases from its start.
 */
export class PencilTrailAnim implements Anim {
  private readonly pts: { x: number; z: number; d: number }[] = [];
  private readonly mesh: THREE.Mesh;
  private readonly geom = new THREE.BufferGeometry();
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly tmp = { x: 0, z: 0, tx: 0, tz: 0 };
  private t = 0;
  private idle = 0;
  private fade = -1;
  private readonly seed: number;
  private static readonly MAX = 160;

  constructor(
    private readonly parent: THREE.Object3D,
    private readonly view: CreatureView,
    color: string,
    /** Page half extents: the line is only drawn on the paper. */
    private readonly hw: number,
    private readonly hd: number,
  ) {
    const c = new THREE.Color(color);
    const hsl = { h: 0, s: 0, l: 0 };
    c.getHSL(hsl);
    c.setHSL(hsl.h, Math.min(1, hsl.s * 1.05), hsl.l * 0.82);
    this.mat = new THREE.MeshBasicMaterial({
      color: c,
      alphaMap: strokeTexture(),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      toneMapped: false,
    });
    const n = PencilTrailAnim.MAX;
    this.geom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    this.geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2 * 2), 2));
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    this.geom.setIndex(idx);
    this.geom.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geom, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -0.9; // under the pencil and its shadow-free outline, over the paper
    this.mesh.position.y = 0.004;
    parent.add(this.mesh);
    this.seed = (view.def.id * 2.39) % 6.28;
  }

  private tip(): { x: number; z: number } {
    const v = this.view;
    const p = v.line.sample(v.offset + v.body.length - 0.03, this.tmp);
    return { x: p.x, z: p.z };
  }

  private rebuild(start: number): void {
    const pos = this.geom.attributes.position as THREE.BufferAttribute;
    const uv = this.geom.attributes.uv as THREE.BufferAttribute;
    const pts = this.pts;
    const W = 0.085;
    let k = 0;
    for (let i = start; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[Math.min(pts.length - 1, i + 1)];
      const o = pts[Math.max(0, i - 1)];
      let dx = q.x - o.x;
      let dz = q.z - o.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      // Taper the first and last bit like a real stroke.
      const fromStart = p.d - pts[start].d;
      const toEnd = pts[pts.length - 1].d - p.d;
      const w = W * Math.min(1, 0.35 + fromStart / 0.25) * Math.min(1, 0.5 + toEnd / 0.2);
      const wob = Math.sin(p.d * 9 + this.seed) * 0.012 + Math.sin(p.d * 23 + this.seed * 2) * 0.006;
      const cx = p.x - dz * wob;
      const cz = p.z + dx * wob;
      pos.setXYZ(k * 2, cx - dz * w * 0.5, 0, cz + dx * w * 0.5);
      pos.setXYZ(k * 2 + 1, cx + dz * w * 0.5, 0, cz - dx * w * 0.5);
      uv.setXY(k * 2, p.d * 2.2, 0);
      uv.setXY(k * 2 + 1, p.d * 2.2, 1);
      k++;
    }
    pos.needsUpdate = true;
    uv.needsUpdate = true;
    this.geom.setDrawRange(0, Math.max(0, (k - 1) * 6));
  }

  update(dt: number): boolean {
    this.t += dt;
    if (this.fade < 0) {
      const p = this.tip();
      const inside = Math.abs(p.x) <= this.hw && Math.abs(p.z) <= this.hd && this.view.group.parent;
      const last = this.pts[this.pts.length - 1];
      if (inside && this.pts.length < PencilTrailAnim.MAX) {
        const d = last ? last.d + Math.hypot(p.x - last.x, p.z - last.z) : 0;
        if (!last || d - last.d > 0.035) {
          this.pts.push({ x: p.x, z: p.z, d });
          this.rebuild(0);
        }
        this.idle = 0;
      } else if (this.pts.length) {
        this.idle += dt;
        if (this.idle > 0.3) this.fade = 0;
      } else if (this.t > 3) {
        this.fade = 0;
      }
      return false;
    }
    // Fade and erase from the start.
    this.fade += dt;
    const u = Math.min(1, this.fade / 0.55);
    this.mat.opacity = 0.9 * (1 - u * u);
    const start = Math.min(this.pts.length - 2, Math.floor(u * (this.pts.length - 1)));
    if (start >= 0) this.rebuild(start);
    if (u >= 1) {
      this.cancel();
      return true;
    }
    return false;
  }

  cancel(): void {
    this.parent.remove(this.mesh);
    this.geom.dispose();
    this.mat.dispose();
  }
}

/** Shrink a pencil into the entrance, then grow it out of the paired exit. */
export class HoleEscapeAnim implements Anim {
  private time = 0;
  private intakeStarted = false;
  private entered = false;
  private left = false;
  private readonly entrance = new THREE.Vector3();
  private readonly outlet = new THREE.Vector3();
  private readonly dx: number;
  private readonly dz: number;

  constructor(
    private readonly entry: CreatureView,
    private readonly exit: CreatureView,
    private readonly travel: number,
    private readonly exitTravel: number,
    private readonly onIntake: () => void,
    private readonly onTransit: () => void,
    private readonly onDone: () => void,
  ) {
    this.dx = DX[exit.def.dir];
    this.dz = DY[exit.def.dir];
    entry.setMood('happy', 2);
    exit.setMood('happy', 2);
    exit.group.visible = false;
    exit.pointOf(0, this.outlet);
    this.outlet.x -= this.dx * CREATURE.noseExt;
    this.outlet.z -= this.dz * CREATURE.noseExt;
  }

  update(dt: number): boolean {
    this.time += dt;
    const approach = 0.1 + this.travel * 0.055;
    const intake = 0.17;
    const emerge = 0.19;
    const elapsed = this.time - approach;
    if (elapsed < 0) {
      this.entry.setOffset(this.travel * ease.inQuad(this.time / approach));
      return false;
    }
    if (!this.intakeStarted) {
      this.intakeStarted = true;
      this.onIntake();
    }
    if (elapsed < intake) {
      this.entry.setOffset(this.travel);
      this.entry.group.position.set(0, TILE_TOP, 0);
      this.entry.pointOf(0, this.entrance);
      this.place(this.entry, this.entrance, 1 - ease.inQuad(elapsed / intake));
      return false;
    }
    if (!this.entered) {
      this.entered = true;
      this.entry.group.visible = false;
      this.exit.group.visible = true;
      this.onTransit();
    }
    const onward = elapsed - intake;
    const length = this.exit.body.length + 0.05;
    if (onward < emerge) {
      const scale = ease.outCubic(onward / emerge);
      this.place(this.exit, this.outlet, scale, scale * length);
      return false;
    }
    const distance = (onward - emerge) * 16;
    this.place(this.exit, this.outlet, 1, length + distance);
    if (distance < this.exitTravel + 1.15) return false;
    this.left = true;
    this.exit.dispose();
    this.onDone();
    return true;
  }

  private place(view: CreatureView, anchor: THREE.Vector3, size: number, advance = 0): void {
    const scale = Math.max(0.001, size);
    view.group.scale.setScalar(scale);
    view.group.position.set(
      anchor.x * (1 - scale) + advance * this.dx,
      TILE_TOP,
      anchor.z * (1 - scale) + advance * this.dz,
    );
  }

  cancel(): void {
    if (!this.left) this.exit.dispose();
  }
}
