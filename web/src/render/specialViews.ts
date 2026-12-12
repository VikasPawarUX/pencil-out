import * as THREE from 'three';
import { rubberCells, tapeAnchor } from '../core/moves';
import { ArrowDef, Rubber } from '../core/types';
import { Anim } from './animationController';
import { TILE_TOP } from './boardRenderer';
import { ORDER, getOutlineMaterial } from './characters';
import { CREATURE, headSurfaceHeight } from './creatureGeometry';
import { CreatureView, cellToWorld } from './creatureView';
import { LIGHT_DIR, SHADOW_OFFSET } from './light';

/**
 * Rubbers (fixed eraser obstacles) and the masking tape on taped pencils.
 * Same sticker language as the pencils: baked soft shading, white die-cut
 * border with a deeper-shade ink line, and a soft contact shadow.
 */

// ------------------------------------------------------------------ rubber

/** The classic two-tone stationery eraser. */
const RUBBER = { pink: '#F7A8C0', blue: '#86B2EE', ink: '#8C5E7E', height: 0.31, inset: 0.1, radius: 0.11, bevel: 0.04 };

/**
 * The sticker outline's base: the whole eraser silhouette as one block, with
 * every normal pointing straight out from the rounded rectangle (horizontal),
 * so the inflated outline shells are an even band all round, the top edge
 * included, and there is no line across the pink/blue join.
 */
function rubberShell(len: number, d: number): THREE.BufferGeometry {
  const g = rubberBlock(-len / 2, len / 2, d, true, true);
  const r = Math.min(RUBBER.radius, d / 2 - 0.01, len / 2 - 0.01);
  const cx = len / 2 - r;
  const cz = d / 2 - r;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let dx = x - Math.max(-cx, Math.min(cx, x));
    let dz = z - Math.max(-cz, Math.min(cz, z));
    const l = Math.hypot(dx, dz);
    if (l < 1e-5) {
      // Inside the core (not expected): push out along the nearer side.
      dx = cx - Math.abs(x) < cz - Math.abs(z) ? Math.sign(x) : 0;
      dz = dx === 0 ? Math.sign(z) || 1 : 0;
    } else {
      dx /= l;
      dz /= l;
    }
    nrm.setXYZ(i, dx, 0, dz);
  }
  return g;
}

/** A rounded-rectangle block standing on the board (shape only, no colour). */
function rubberBlock(x0: number, x1: number, d: number, roundLeft: boolean, roundRight: boolean): THREE.BufferGeometry {
  const r = Math.min(RUBBER.radius, d / 2 - 0.01, (x1 - x0) / 2 - 0.01);
  const hz = d / 2;
  const s = new THREE.Shape();
  s.moveTo(x0 + (roundLeft ? r : 0), -hz);
  if (roundRight) {
    s.lineTo(x1 - r, -hz);
    s.quadraticCurveTo(x1, -hz, x1, -hz + r);
    s.lineTo(x1, hz - r);
    s.quadraticCurveTo(x1, hz, x1 - r, hz);
  } else {
    s.lineTo(x1, -hz);
    s.lineTo(x1, hz);
  }
  if (roundLeft) {
    s.lineTo(x0 + r, hz);
    s.quadraticCurveTo(x0, hz, x0, hz - r);
    s.lineTo(x0, -hz + r);
    s.quadraticCurveTo(x0, -hz, x0 + r, -hz);
  } else {
    s.lineTo(x0, hz);
    s.lineTo(x0, -hz);
  }
  const g = new THREE.ExtrudeGeometry(s, {
    depth: RUBBER.height - RUBBER.bevel * 2,
    bevelEnabled: true,
    bevelThickness: RUBBER.bevel,
    bevelSize: RUBBER.bevel * 0.8,
    bevelSegments: 3,
    curveSegments: 6,
  });
  // Shape lies in XY, extruded along +Z: turn it so the block stands up on the board.
  g.rotateX(-Math.PI / 2);
  g.translate(0, RUBBER.bevel, 0);
  g.computeVertexNormals();
  return g;
}

/** Where the pink part ends and the blue sleeve begins, along the eraser. */
const RUBBER_SPLIT = 0.58;

/**
 * The whole eraser as one block. Vertex colours hold only the baked light
 * (grey with a warm paper bounce low down); `u` runs 0..1 along the length
 * so the material can paint the pink/blue split crisply per pixel, with a
 * fine groove, and no seam or notch where two meshes would meet.
 */
function rubberBody(len: number, d: number): THREE.BufferGeometry {
  const g = rubberBlock(-len / 2, len / 2, d, true, true);
  const top = RUBBER.height;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const u = new Float32Array(pos.count);
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  const warm = new THREE.Color('#f0d2b4');
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nrm, i);
    const lit = Math.max(0, n.dot(LIGHT_DIR));
    const y = Math.max(0, Math.min(1, pos.getY(i) / top));
    let k: number;
    if (n.y > 0.97) k = 1.03; // flat, slightly lifted top
    else if (n.y > 0.25) k = 0.95 + 0.17 * lit; // rounded rim catching the light
    else k = 0.61 + 0.2 * lit + 0.17 * y; // darker where the base meets the paper
    c.setRGB(k, k, k);
    if (y < 0.35 && n.y <= 0.97) c.lerp(warm, 0.12 * (1 - y / 0.35));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    u[i] = (pos.getX(i) + len / 2) / len;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('ru', new THREE.BufferAttribute(u, 1));
  return g;
}

let rubberMat: THREE.MeshBasicMaterial | null = null;

/** Unlit, like the pencils: baked light (vertex colour) times pink or blue by `ru`, with a fine groove at the join. */
function rubberMaterial(): THREE.MeshBasicMaterial {
  // Transparent like the pencils' bodies, so it sorts with the sticker outline shells (renderOrder).
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true });
  const pink = new THREE.Color(RUBBER.pink);
  const blue = new THREE.Color(RUBBER.blue);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPink = { value: pink };
    sh.uniforms.uBlue = { value: blue };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float ru;\nvarying float vRu, vRubberTop;\nvarying vec2 vRubberPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRu = ru;\nvRubberTop = normal.y;\nvRubberPosition = position.xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uPink;\nuniform vec3 uBlue;\nvarying float vRu, vRubberTop;\nvarying vec2 vRubberPosition;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float w = fwidth(vRu);
float side = smoothstep(${RUBBER_SPLIT.toFixed(3)} - w, ${RUBBER_SPLIT.toFixed(3)} + w, vRu);
float groove = 1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.012 + w, abs(vRu - ${RUBBER_SPLIT.toFixed(3)})));
// Use local board units so every obstacle size has the same stripe spacing.
float stripeCoord = (vRubberPosition.y + vRubberPosition.x * 0.42) / 0.1;
float stripeAA = min(0.24, fwidth(stripeCoord));
float stripe = 1.0 - smoothstep(0.24 - stripeAA, 0.24 + stripeAA, abs(fract(stripeCoord) - 0.5));
float hatch = stripe * smoothstep(0.55, 0.98, vRubberTop) * (1.0 - smoothstep(0.18, 0.42, fwidth(stripeCoord)));
vec3 ink = mix(uPink, uBlue, side);
diffuseColor.rgb *= mix(ink, vec3(1.0), 0.17 * hatch) * groove;`,
      );
  };
  m.customProgramCacheKey = () => 'rubber-split-hatch';
  return m;
}
let shadowMat: THREE.MeshBasicMaterial | null = null;

/** A fixed eraser on the board. No face: it is an object, not a character. */
export class RubberView {
  readonly group = new THREE.Group();
  readonly bodyMesh: THREE.Mesh;
  private readonly block = new THREE.Group();
  private readonly geoms: THREE.BufferGeometry[] = [];
  /** Board-local centre. */
  readonly center: { x: number; z: number };
  /** Long side runs along x (true) or z. */
  private readonly alongX: boolean;
  squash = 0;
  compression = { x: 0, z: 0 };
  nudge = { x: 0, z: 0 };

  constructor(readonly def: Rubber, boardW: number, boardH: number) {
    const c0 = cellToWorld(def.x, def.y, boardW, boardH);
    this.center = { x: c0.x + (def.w - 1) / 2, z: c0.z + (def.h - 1) / 2 };
    this.alongX = def.w >= def.h;
    const len = (this.alongX ? def.w : def.h) - RUBBER.inset * 2;
    const dep = (this.alongX ? def.h : def.w) - RUBBER.inset * 2;
    // Transparent like the pencils' bodies, so it sorts with the sticker outline shells (renderOrder) instead of drawing before them.
    rubberMat ??= rubberMaterial();
    const body = rubberBody(len, dep);
    const outline = rubberShell(len, dep);
    this.geoms.push(outline);
    for (const kind of ['edge', 'cut', 'ink'] as const) {
      const shell = new THREE.Mesh(outline, getOutlineMaterial(kind, RUBBER.ink));
      shell.renderOrder = ORDER[kind];
      this.block.add(shell);
    }
    this.geoms.push(body);
    this.bodyMesh = new THREE.Mesh(body, rubberMat);
    this.bodyMesh.renderOrder = ORDER.body;
    this.block.add(this.bodyMesh);
    if (!this.alongX) this.block.rotation.y = Math.PI / 2;

    // A close shadow makes the wide, flat base read as resting on the paper.
    shadowMat ??= new THREE.MeshBasicMaterial({ color: '#594341', transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false });
    const sw = (this.alongX ? len : dep) + 0.10;
    const sd = (this.alongX ? dep : len) + 0.10;
    const sh = new THREE.Shape();
    const r = RUBBER.radius + 0.04;
    sh.moveTo(-sw / 2 + r, -sd / 2);
    sh.lineTo(sw / 2 - r, -sd / 2);
    sh.quadraticCurveTo(sw / 2, -sd / 2, sw / 2, -sd / 2 + r);
    sh.lineTo(sw / 2, sd / 2 - r);
    sh.quadraticCurveTo(sw / 2, sd / 2, sw / 2 - r, sd / 2);
    sh.lineTo(-sw / 2 + r, sd / 2);
    sh.quadraticCurveTo(-sw / 2, sd / 2, -sw / 2, sd / 2 - r);
    sh.lineTo(-sw / 2, -sd / 2 + r);
    sh.quadraticCurveTo(-sw / 2, -sd / 2, -sw / 2 + r, -sd / 2);
    const sg = new THREE.ShapeGeometry(sh, 4).rotateX(-Math.PI / 2);
    this.geoms.push(sg);
    const shadow = new THREE.Mesh(sg, shadowMat);
    shadow.position.set(SHADOW_OFFSET.x * 0.65, 0.004, SHADOW_OFFSET.z * 0.65);
    shadow.renderOrder = -1;
    this.group.add(shadow, this.block);
    this.group.position.set(this.center.x, TILE_TOP, this.center.z);
    this.apply();
  }

  /** Board cells it covers (for picking and tests). */
  cells() {
    return rubberCells(this.def);
  }

  apply(): void {
    const spread = 1 + this.squash * 0.35;
    this.block.scale.set(
      spread - (this.alongX ? this.compression.x : this.compression.z),
      1 - this.squash,
      spread - (this.alongX ? this.compression.z : this.compression.x),
    );
    this.block.position.set(this.nudge.x, 0, this.nudge.z);
  }

  dispose(): void {
    for (const g of this.geoms) g.dispose();
    this.group.removeFromParent();
  }
}

/**
 * A pencil bumped into the rubber: it gives a little (squash and a tiny push
 * in the hit direction), then springs back. `soft` = a direct tap (smaller).
 */
export class RubberBumpAnim implements Anim {
  private t = 0;
  constructor(
    private readonly view: RubberView,
    private readonly dx: number,
    private readonly dz: number,
    private readonly soft = false,
  ) {}
  update(dt: number): boolean {
    this.t += dt;
    const d = 0.34;
    const u = Math.min(1, this.t / d);
    const k = Math.sin(u * Math.PI) * (1 - u * 0.5);
    this.view.squash = 0.07 * k;
    const press = this.soft ? 0 : Math.sin(Math.PI * Math.sqrt(u)) * 0.14;
    this.view.compression = { x: Math.abs(this.dx) * press, z: Math.abs(this.dz) * press };
    this.view.nudge = { x: this.dx * press * 0.16, z: this.dz * press * 0.16 };
    this.view.apply();
    if (u >= 1) {
      this.cancel();
      return true;
    }
    return false;
  }
  cancel(): void {
    this.view.squash = 0;
    this.view.compression = { x: 0, z: 0 };
    this.view.nudge = { x: 0, z: 0 };
    this.view.apply();
  }
}

// ------------------------------------------------------------------ tape

/** Cream masking tape, the same on every taped pair. */
const TAPE_COLOR = '#F4E9CF';
const TAPE_WRAP_SEGMENTS = 8;
const TAPE_BRIDGE_SEGMENTS = 12;
const TAPE_SEGMENTS = TAPE_WRAP_SEGMENTS * 2 + TAPE_BRIDGE_SEGMENTS;

const tapeTextures = new Map<string, THREE.CanvasTexture>();
/** Paper-textured tape strip: fibres, a faint crepe, torn edges (alpha). */
export function tapeTexture(color: string): THREE.CanvasTexture {
  let t = tapeTextures.get(color);
  if (t) return t;
  const W = 256;
  const H = 96;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  // Seeded noise: the same tape on every device.
  let seed = 0x9e3779b9 ^ color.charCodeAt(1);
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  // Torn ends: a jagged outline across each short side.
  const tear = 14;
  ctx.beginPath();
  ctx.moveTo(tear * rnd(), 0);
  for (let y = 0; y <= H; y += 6) ctx.lineTo(W - tear * rnd(), y);
  for (let y = H; y >= 0; y -= 6) ctx.lineTo(tear * rnd(), y);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.94;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 1;
  // Crepe: faint lines across the tape, and paper fibres.
  for (let x = 0; x < W; x += 3) {
    ctx.fillStyle = `rgba(255,255,255,${0.05 + rnd() * 0.07})`;
    ctx.fillRect(x, 0, 1, H);
  }
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = rnd() < 0.5 ? `rgba(120,90,60,${0.04 + rnd() * 0.05})` : `rgba(255,255,255,${0.08 + rnd() * 0.1})`;
    ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 6, 1);
  }
  // The raised fold catches the light on one side and casts a narrow shadow on the other.
  const crease = ctx.createLinearGradient(W * 0.45, 0, W * 0.59, 0);
  crease.addColorStop(0, 'rgba(255,255,255,0)');
  crease.addColorStop(0.34, 'rgba(255,255,255,0.5)');
  crease.addColorStop(0.5, 'rgba(153,113,69,0.29)');
  crease.addColorStop(1, 'rgba(153,113,69,0)');
  ctx.fillStyle = crease;
  ctx.fillRect(W * 0.45, 0, W * 0.14, H);
  // Slightly deeper long edges, like real masking tape.
  ctx.fillStyle = 'rgba(150,110,70,0.12)';
  ctx.fillRect(0, 0, W, 3);
  ctx.fillRect(0, H - 3, W, 3);
  ctx.restore();
  t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  tapeTextures.set(color, t);
  return t;
}

/** Arc length along a view's centreline closest to a board point. */
function arcAt(v: CreatureView, x: number, z: number): number {
  const tmp = { x: 0, z: 0, tx: 0, tz: 0 };
  let best = 0;
  let bestD = Infinity;
  for (let u = 0; u <= v.body.length; u += 0.02) {
    v.line.sample(u, tmp);
    const d = Math.hypot(tmp.x - x, tmp.z - z);
    if (d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best;
}

/**
 * Masking tape joining two taped pencils. It is stuck to both bodies at the
 * anchor cells (core/moves tapeAnchor: never over a face or tip) and is
 * re-laid every frame from where the two pencils are, so it travels, stretches
 * and turns with them through bumps and escapes.
 */
export class TapeView {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly geom: THREE.PlaneGeometry;
  private readonly positions: THREE.BufferAttribute;
  private readonly ua: number;
  private readonly ub: number;
  private readonly tmp = { x: 0, z: 0, tx: 0, tz: 0 };
  private readonly pa = new THREE.Vector3();
  private readonly pb = new THREE.Vector3();
  private glow = 0;

  constructor(
    readonly a: CreatureView,
    readonly b: CreatureView,
    boardW: number,
    boardH: number,
  ) {
    const anchor = tapeAnchor(a.def, b.def) ?? { ia: 0, ib: 0 };
    const ca = cellToWorld(a.def.cells[anchor.ia].x, a.def.cells[anchor.ia].y, boardW, boardH);
    const cb = cellToWorld(b.def.cells[anchor.ib].x, b.def.cells[anchor.ib].y, boardW, boardH);
    this.ua = arcAt(a, ca.x, ca.z);
    this.ub = arcAt(b, cb.x, cb.z);
    const color = TAPE_COLOR;
    this.mat = new THREE.MeshBasicMaterial({ map: tapeTexture(color), transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.geom = new THREE.PlaneGeometry(1, 1, TAPE_SEGMENTS, 1);
    this.positions = (this.geom.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.mesh = new THREE.Mesh(this.geom, this.mat);
    this.mesh.renderOrder = ORDER.face + 1;
    this.mesh.frustumCulled = false;
    this.update();
  }

  /** True while both pencils are on the board (or still running off it). */
  get alive(): boolean {
    return !!this.a.group.parent || !!this.b.group.parent;
  }

  private point(v: CreatureView, u: number, out: THREE.Vector3): THREE.Vector3 {
    v.line.sample(v.offset + u, this.tmp);
    v.group.updateMatrix();
    return out.set(this.tmp.x, 0, this.tmp.z).applyMatrix4(v.group.matrix);
  }

  setHighlight(amount: number): void {
    this.glow = amount;
  }

  update(): void {
    const ga = this.a.group;
    const gb = this.b.group;
    this.mesh.visible = !!ga.parent && !!gb.parent && ga.visible && gb.visible;
    if (!this.mesh.visible) return;
    const p = this.point(this.a, this.ua, this.pa);
    const q = this.point(this.b, this.ub, this.pb);
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const distance = Math.hypot(dx, dz);
    const radius = CREATURE.width * 0.5;
    const reachA = Math.min(radius * this.a.body.widthScale * ga.scale.x, distance * 0.45);
    const reachB = Math.min(radius * this.b.body.widthScale * gb.scale.x, distance * 0.45);
    const halfWidth = 0.19 * Math.min(ga.scale.x, gb.scale.x);
    const heightA = this.a.bodyHeightScale;
    const heightB = this.b.bodyHeightScale;
    // Keep the paper just above the rounded shoulder as the bodies deform.
    const wrapRadius = radius * 0.92;
    const shoulder = headSurfaceHeight(wrapRadius);
    const edgeA = p.y + shoulder * heightA;
    const edgeB = q.y + shoulder * heightB;
    const centerY = (edgeA + edgeB) / 2;
    this.mesh.position.set((p.x + q.x) / 2, centerY + 0.045, (p.z + q.z) / 2);
    this.mesh.rotation.y = -Math.atan2(dz, dx);

    // Follow both rounded shoulders and put a small raised fold in the gap.
    for (let i = 0; i <= TAPE_SEGMENTS; i++) {
      let x: number;
      let y: number;
      if (i <= TAPE_WRAP_SEGMENTS) {
        const across = i / TAPE_WRAP_SEGMENTS * 2 - 1;
        x = -distance / 2 + reachA * across;
        y = p.y + headSurfaceHeight(wrapRadius * Math.abs(across)) * heightA;
      } else if (i >= TAPE_WRAP_SEGMENTS + TAPE_BRIDGE_SEGMENTS) {
        const across = (i - TAPE_WRAP_SEGMENTS - TAPE_BRIDGE_SEGMENTS) / TAPE_WRAP_SEGMENTS * 2 - 1;
        x = distance / 2 + reachB * across;
        y = q.y + headSurfaceHeight(wrapRadius * Math.abs(across)) * heightB;
      } else {
        const across = (i - TAPE_WRAP_SEGMENTS) / TAPE_BRIDGE_SEGMENTS;
        x = THREE.MathUtils.lerp(-distance / 2 + reachA, distance / 2 - reachB, across);
        const fold = Math.max(0, 1 - Math.abs(across - 0.5) * 5) * 0.05;
        y = THREE.MathUtils.lerp(edgeA, edgeB, across) + fold;
      }
      const localY = y + 0.016 - this.mesh.position.y;
      this.positions.setXYZ(i, x, localY, -halfWidth);
      this.positions.setXYZ(i + TAPE_SEGMENTS + 1, x, localY, halfWidth);
    }
    this.positions.needsUpdate = true;
    this.mat.color.setScalar(1 + this.glow * 0.35);
  }

  dispose(): void {
    this.geom.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}

/** Ids of the taped pairs on a board (lower id first). */
export function tapePairs(arrows: readonly ArrowDef[]): [number, number][] {
  const out: [number, number][] = [];
  for (const a of arrows) if (a.tape !== undefined && a.tape > a.id) out.push([a.id, a.tape]);
  return out;
}

/** Rubbers appear with the board: a soft elastic pop after `delay` seconds. */
export class PopInAnim implements Anim {
  private t = 0;
  constructor(private readonly obj: THREE.Object3D, private readonly delay: number) {
    obj.scale.setScalar(0.001);
  }
  update(dt: number): boolean {
    this.t += dt;
    const u = (this.t - this.delay) / 0.45;
    if (u < 0) return false;
    const k = Math.min(1, u);
    this.obj.scale.setScalar(Math.max(0.001, 1 - Math.exp(-6 * k) * Math.cos(k * 10)));
    if (u >= 1) {
      this.obj.scale.setScalar(1);
      return true;
    }
    return false;
  }
  cancel(): void {
    this.obj.scale.setScalar(1);
  }
}

/** Hint glow on a taped pair's tape; runs until stopped. */
export class TapePulseAnim implements Anim {
  private t = 0;
  stopped = false;
  constructor(private readonly tape: TapeView) {}
  update(dt: number): boolean {
    if (this.stopped || !this.tape.alive) {
      this.tape.setHighlight(0);
      return true;
    }
    this.t += dt;
    this.tape.setHighlight(0.3 + 0.35 * Math.sin(this.t * 6));
    return false;
  }
  cancel(): void {
    this.tape.setHighlight(0);
  }
}
