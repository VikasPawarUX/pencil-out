import * as THREE from 'three';
import { SHADOW_OFFSET } from './light';

/**
 * Programmatic creature geometry (moulded-toy look).
 *
 * The body is ONE continuous surface built from a rounded-rectangle
 * cross-section (wide flat top, thick rounded sides):
 *  - the middle is that profile swept along the original arrow centreline
 *    (cell centres joined by circular fillets at the bends);
 *  - both ends are the same profile revolved half a turn around a cap
 *    centre, giving true rounded heads and tails (no pinching, no seams).
 * The head end is very slightly wider and taller than the body.
 *
 * The centreline continues straight past the head, so an escape is the swept
 * window sliding forward: the head leads and the whole body follows its own
 * path at constant length, width and thickness.
 */
/**
 * Which body to build: jelly 'creature' (rounded head with faces) or
 * 'pencil' (sharpened tip, ferrule and eraser). Gameplay is identical.
 */
export const BODY_STYLE: 'creature' | 'pencil' = 'pencil';
const IS_PENCIL = (BODY_STYLE as string) === 'pencil';

export const CREATURE = {
  width: IS_PENCIL ? 0.66 : 0.78,
  height: IS_PENCIL ? 0.34 : 0.36,
  corner: IS_PENCIL ? 0.15 : 0.16,
  /** Fillet radius at bends (must exceed width/2 for a clean inner curve). */
  fillet: 0.5,
  tailExt: 0.36,
  /** Body extends this far past the head cell centre (the nose). */
  noseExt: 0.42,
  headBulge: IS_PENCIL ? 1 : 1.16,
  headHeightBulge: IS_PENCIL ? 1 : 1.28,
  /** Length over which the body eases into the head width. */
  headZone: 0.34,
  /** Texture tile length for body patterns (world units). */
  patternTile: 0.62,
  /** Contact-shadow halo beyond the footprint. */
  shadowMargin: 0.018,
  /** Shadow footprint grows by the sticker's die-cut margin. */
  shadowGrow: 0.09,
};

export const HEAD_HALF_WIDTH = (CREATURE.width * CREATURE.headBulge) / 2;
export const HEAD_TOP = CREATURE.height * CREATURE.headHeightBulge;

/**
 * Pencil layout along the body, measured from the tail tip: a rounded pink
 * eraser, a ribbed metal ferrule, the painted barrel, then a sharpened cone
 * of bare wood ending in a coloured lead tip at the nose.
 */
export const PENCIL = {
  eraserEnd: 0.36,
  ferruleEnd: 0.56,
  coneLen: 0.52,
  /** Fraction of the cone that is bare wood; the rest is lead (short, so it reads as a point). */
  woodFrac: 0.8,
  /** Tip radius as a fraction of the barrel. */
  tip: 0.012,
};

/** Colour zones written to the `zone` attribute (integer part; fraction = position in zone). */
export const ZONE = { eraser: 0, ferrule: 1, paint: 2, wood: 3, lead: 4 };

/** Height of the head surface at distance rho from the head's axis/centre. */
export function headSurfaceHeight(rho: number): number {
  const B = CREATURE.headBulge;
  const hs = CREATURE.headHeightBulge;
  const rc = CREATURE.corner;
  const flat = (CREATURE.width / 2 - rc) * B;
  if (rho <= flat) return CREATURE.height * hs;
  const q = Math.min(1, (rho - flat) / (rc * B));
  return hs * (CREATURE.height - rc + rc * Math.sqrt(1 - q * q));
}

export interface Vec2 {
  x: number;
  z: number;
}

interface LineSeg {
  kind: 0;
  s0: number;
  len: number;
  px: number;
  pz: number;
  dx: number;
  dz: number;
}
interface ArcSeg {
  kind: 1;
  s0: number;
  len: number;
  cx: number;
  cz: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  r: number;
}

export interface Sample {
  x: number;
  z: number;
  tx: number;
  tz: number;
}

export class Centerline {
  private segs: (LineSeg | ArcSeg)[] = [];
  /** Arc length at the head cell centre. */
  readonly sHead: number;
  private startX: number;
  private startZ: number;
  private d0x: number;
  private d0z: number;
  private endX: number;
  private endZ: number;
  private dEx: number;
  private dEz: number;

  /** `tailExt`: how far the body reaches behind the first cell (a double-headed pencil's back tip reaches as far as its nose). */
  constructor(points: Vec2[], tailExt: number = CREATURE.tailExt) {
    const n = points.length;
    const r = CREATURE.fillet;
    const dir = (a: Vec2, b: Vec2) => ({ x: Math.sign(b.x - a.x), z: Math.sign(b.z - a.z) });
    const d0 = dir(points[0], points[1]);
    this.d0x = d0.x;
    this.d0z = d0.z;
    this.startX = points[0].x - d0.x * tailExt;
    this.startZ = points[0].z - d0.z * tailExt;
    let cx = this.startX;
    let cz = this.startZ;
    let s = 0;
    const addLine = (tx: number, tz: number) => {
      const len = Math.hypot(tx - cx, tz - cz);
      if (len > 1e-6) {
        this.segs.push({ kind: 0, s0: s, len, px: cx, pz: cz, dx: (tx - cx) / len, dz: (tz - cz) / len });
        s += len;
      }
      cx = tx;
      cz = tz;
    };
    for (let i = 1; i < n - 1; i++) {
      const a = dir(points[i - 1], points[i]);
      const b = dir(points[i], points[i + 1]);
      if (a.x === b.x && a.z === b.z) continue;
      const p = points[i];
      addLine(p.x - a.x * r, p.z - a.z * r);
      const len = (Math.PI / 2) * r;
      this.segs.push({ kind: 1, s0: s, len, cx: p.x - a.x * r + b.x * r, cz: p.z - a.z * r + b.z * r, ax: a.x, az: a.z, bx: b.x, bz: b.z, r });
      s += len;
      cx = p.x + b.x * r;
      cz = p.z + b.z * r;
    }
    addLine(points[n - 1].x, points[n - 1].z);
    this.sHead = s;
    const dE = dir(points[n - 2], points[n - 1]);
    this.dEx = dE.x;
    this.dEz = dE.z;
    this.endX = points[n - 1].x;
    this.endZ = points[n - 1].z;
  }

  sample(s: number, out: Sample): Sample {
    if (s <= 0) {
      out.x = this.startX + this.d0x * s;
      out.z = this.startZ + this.d0z * s;
      out.tx = this.d0x;
      out.tz = this.d0z;
      return out;
    }
    if (s >= this.sHead) {
      const e = s - this.sHead;
      out.x = this.endX + this.dEx * e;
      out.z = this.endZ + this.dEz * e;
      out.tx = this.dEx;
      out.tz = this.dEz;
      return out;
    }
    for (const g of this.segs) {
      if (s > g.s0 + g.len) continue;
      const u = s - g.s0;
      if (g.kind === 0) {
        out.x = g.px + g.dx * u;
        out.z = g.pz + g.dz * u;
        out.tx = g.dx;
        out.tz = g.dz;
      } else {
        const th = (u / g.len) * (Math.PI / 2);
        const c = Math.cos(th);
        const sn = Math.sin(th);
        out.x = g.cx + (-g.bx * c + g.ax * sn) * g.r;
        out.z = g.cz + (-g.bz * c + g.az * sn) * g.r;
        out.tx = g.ax * c + g.bx * sn;
        out.tz = g.az * c + g.bz * sn;
      }
      return out;
    }
    out.x = this.endX;
    out.z = this.endZ;
    out.tx = this.dEx;
    out.tz = this.dEz;
    return out;
  }
}

interface ProfilePt {
  x: number;
  y: number;
  nx: number;
  ny: number;
  t: number;
}
/** Rounded rectangle, open at the bottom (never seen). Slightly tucked base. */
function buildProfile(): ProfilePt[] {
  const W = CREATURE.width / 2;
  const H = CREATURE.height;
  const rc = CREATURE.corner;
  const rb = 0.03;
  const steps = 7;
  const raw: Omit<ProfilePt, 't'>[] = [];
  // bottom-left tuck
  raw.push({ x: -W + rb, y: 0, nx: -0.4, ny: -0.9 });
  raw.push({ x: -W, y: rb, nx: -1, ny: 0 });
  raw.push({ x: -W, y: H - rc, nx: -1, ny: 0 });
  for (let k = 1; k <= steps; k++) {
    const a = Math.PI - (k / steps) * (Math.PI / 2);
    raw.push({ x: -W + rc + Math.cos(a) * rc, y: H - rc + Math.sin(a) * rc, nx: Math.cos(a), ny: Math.sin(a) });
  }
  raw.push({ x: 0, y: H, nx: 0, ny: 1 });
  for (let k = 0; k <= steps; k++) {
    const a = Math.PI / 2 - (k / steps) * (Math.PI / 2);
    raw.push({ x: W - rc + Math.cos(a) * rc, y: H - rc + Math.sin(a) * rc, nx: Math.cos(a), ny: Math.sin(a) });
  }
  raw.push({ x: W, y: rb, nx: 1, ny: 0 });
  raw.push({ x: W - rb, y: 0, nx: 0.4, ny: -0.9 });
  const len: number[] = [0];
  for (let i = 1; i < raw.length; i++) len.push(len[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
  return raw.map((p, i) => ({ ...p, t: len[i] / len[len.length - 1] }));
}
const PROFILE = buildProfile();

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Ring descriptor: a swept ring at arc length u, or a cap ring at angle phi. */
interface Ring {
  kind: 0 | 1 | 2 | 3; // 0 tail cap, 1 swept middle, 2 rounded head cap, 3 sharpened cone
  /** Cone at the back end (double-headed pencils): it narrows backwards. */
  back?: boolean;
  u: number;
  phi: number;
  /** Cone progress 0..1 (kind 3). */
  k: number;
  /** Colour zone (kind 1 and 3; the tail cap is all eraser). */
  zone: number;
}

/**
 * Swept creature body (and its contact-shadow ribbon) whose vertices are
 * rewritten in place while animating; no allocations per frame.
 */
export class CreatureBodyGeometry {
  readonly geometry = new THREE.BufferGeometry();
  readonly shadow = new THREE.BufferGeometry();
  /** Tail tip to nose tip. */
  readonly length: number;
  /** Arc length (from the tail tip) near the start of the sharpened tip. */
  readonly headCenterU: number;
  /** Arc length where the sharpened cone begins. */
  readonly coneStart: number;
  private readonly rings: Ring[] = [];
  private readonly pos: Float32Array;
  private readonly nrm: Float32Array;
  private readonly tipLight: THREE.BufferAttribute;
  private readonly frontConeVertex: number;
  private readonly sPos: Float32Array;
  private readonly sU: number[] = [];
  private readonly tmp: Sample = { x: 0, z: 0, tx: 0, tz: 0 };

  /** Arc length of the back tip's face (double-headed pencils), else -1. */
  readonly tailCenterU: number;

  constructor(
    private readonly line: Centerline,
    /** Double-headed: a sharpened cone at the back too, instead of eraser and ferrule. */
    private readonly double = false,
    private readonly shadowScale = 1,
  ) {
    const L = line.sHead + CREATURE.noseExt;
    this.length = L;
    const Rt = CREATURE.width / 2;
    const coneStart = IS_PENCIL ? L - PENCIL.coneLen : L;
    this.coneStart = coneStart;
    this.tailCenterU = -1;
    // Pencils wear their eyes on the barrel just behind the sharpened wood.
    // (clear of both the ferrule and the sharpened wood, even on two-cell pencils).
    this.headCenterU = IS_PENCIL ? Math.max(PENCIL.ferruleEnd + 0.19, coneStart - 0.2) : L - HEAD_HALF_WIDTH;
    const capSteps = 9;
    if (!IS_PENCIL) {
      // Creature: rounded tail cap, swept middle, slightly bulging rounded head cap.
      for (let k = 0; k < capSteps; k++) this.rings.push({ kind: 0, u: Rt, phi: (Math.PI / 2) * (1 - k / capSteps), k: 0, zone: ZONE.paint });
      const midC = this.headCenterU - Rt;
      const nC = Math.max(2, Math.ceil(midC * 16));
      for (let k = 0; k <= nC; k++) this.rings.push({ kind: 1, u: Rt + (midC * k) / nC, phi: 0, k: 0, zone: ZONE.paint });
      for (let k = 1; k <= capSteps; k++) this.rings.push({ kind: 2, u: this.headCenterU, phi: (Math.PI / 2) * (k / capSteps), k: 0, zone: ZONE.paint });
    } else if (double) {
      // Mirror image of the front: lead tip, bare wood, then the painted
      // barrel, so both ends read as sharpened points.
      this.headCenterU = Math.max(L / 2 + 0.2, coneStart - 0.2);
      this.tailCenterU = L - this.headCenterU;
      const coneSteps = 8;
      for (let i = coneSteps; i >= 1; i--) {
        const k = i / coneSteps;
        const zone = k <= PENCIL.woodFrac ? ZONE.wood + Math.min(0.999, k / PENCIL.woodFrac) : ZONE.lead;
        this.rings.push({ kind: 3, back: true, u: (1 - k) * PENCIL.coneLen, phi: 0, k, zone });
        if (k > PENCIL.woodFrac && (i - 1) / coneSteps <= PENCIL.woodFrac) {
          const kw = PENCIL.woodFrac;
          this.rings.push({ kind: 3, back: true, u: (1 - kw) * PENCIL.coneLen, phi: 0, k: kw, zone: ZONE.lead });
          this.rings.push({ kind: 3, back: true, u: (1 - kw) * PENCIL.coneLen, phi: 0, k: kw, zone: ZONE.wood + 0.999 });
        }
      }
      this.rings.push({ kind: 3, back: true, u: PENCIL.coneLen, phi: 0, k: 0, zone: ZONE.wood });
      const mid = coneStart - PENCIL.coneLen;
      const n = Math.max(2, Math.ceil(mid * 16));
      for (let k = 0; k <= n; k++) this.rings.push({ kind: 1, u: PENCIL.coneLen + (mid * k) / n, phi: 0, k: 0, zone: ZONE.paint });
      this.pushFrontCone(coneStart);
    } else {
    for (let k = 0; k < capSteps; k++) this.rings.push({ kind: 0, u: Rt, phi: (Math.PI / 2) * (1 - k / capSteps), k: 0, zone: ZONE.eraser });
    // Barrel: evenly spaced rings plus doubled rings at each colour boundary,
    // so zones never blend into each other.
    const zoneAt = (u: number) => (u < PENCIL.eraserEnd ? ZONE.eraser : u < PENCIL.ferruleEnd ? ZONE.ferrule : ZONE.paint);
    const mid = coneStart - Rt;
    const n = Math.max(2, Math.ceil(mid * 16));
    const us: number[] = [];
    for (let k = 0; k <= n; k++) us.push(Rt + (mid * k) / n);
    const cuts = [PENCIL.eraserEnd, PENCIL.ferruleEnd].filter((c) => c > Rt && c < coneStart);
    for (const c of cuts) us.push(c);
    us.sort((x, y) => x - y);
    for (const u of us) {
      const isCut = cuts.some((c) => Math.abs(c - u) < 1e-6);
      if (isCut) {
        this.rings.push({ kind: 1, u, phi: 0, k: 0, zone: zoneAt(u - 1e-4) });
        this.rings.push({ kind: 1, u, phi: 0, k: 0, zone: zoneAt(u + 1e-4) });
      } else this.rings.push({ kind: 1, u, phi: 0, k: 0, zone: zoneAt(u) });
    }
    this.pushFrontCone(coneStart);
    }

    const P = PROFILE.length;
    const R = this.rings.length;
    const frontCone = this.rings.findIndex((ring) => ring.kind === 3 && !ring.back);
    this.frontConeVertex = (frontCone < 0 ? R : frontCone) * P;
    this.tipLight = new THREE.BufferAttribute(new Float32Array(R * P), 1).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('tipLight', this.tipLight);
    this.pos = new Float32Array(R * P * 3);
    this.nrm = new Float32Array(R * P * 3);
    const uv = new Float32Array(R * P * 2);
    const zoneAttr = new Float32Array(R * P);
    let o = 0;
    let zo = 0;
    for (const r of this.rings) {
      const sn = Math.sin(r.phi);
      for (let j = 0; j < P; j++) {
        const ax = Math.abs(PROFILE[j].x) * sn;
        const uu = r.kind === 0 ? Rt - ax : r.kind === 2 ? r.u + ax * CREATURE.headBulge : r.u;
        uv[o++] = uu;
        uv[o++] = PROFILE[j].t;
        zoneAttr[zo++] = r.zone;
      }
    }
    this.geometry.setAttribute('zone', new THREE.BufferAttribute(zoneAttr, 1));
    const idx: number[] = [];
    for (let i = 0; i < R - 1; i++) {
      for (let j = 0; j < P - 1; j++) {
        const a = i * P + j;
        const b = (i + 1) * P + j;
        const c = (i + 1) * P + j + 1;
        const d = i * P + j + 1;
        idx.push(a, c, b, a, d, c);
      }
    }
    this.geometry.setIndex(idx);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));

    // Contact shadow ribbon: 4 vertices per ring (outer, inner, inner, outer).
    const m = CREATURE.shadowMargin + CREATURE.shadowGrow;
    const sn = Math.ceil((L + 2 * m) * 12);
    for (let k = 0; k <= sn; k++) this.sU.push(-m + ((L + 2 * m) * k) / sn);
    this.sPos = new Float32Array(this.sU.length * 4 * 3);
    const col = new Float32Array(this.sU.length * 4 * 4);
    const sIdx: number[] = [];
    for (let i = 0; i < this.sU.length - 1; i++) {
      for (let j = 0; j < 3; j++) {
        const a = i * 4 + j;
        const b = (i + 1) * 4 + j;
        sIdx.push(a, b + 1, b, a, a + 1, b + 1);
      }
    }
    this.shadow.setIndex(sIdx);
    this.shadow.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.shadow.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));

    this.update(0);
    this.geometry.computeBoundingSphere();
    this.shadow.computeBoundingSphere();
  }

  /** Brighten only the front cone. The active end is oriented forward before a move. */
  setTipLight(amount: number): void {
    const count = this.tipLight.count - this.frontConeVertex;
    if (count === 0) return;
    this.tipLight.array.fill(amount, this.frontConeVertex);
    this.tipLight.clearUpdateRanges();
    this.tipLight.addUpdateRange(this.frontConeVertex, count);
    this.tipLight.needsUpdate = true;
  }

  /** The sharpened front: paint ends, bare wood, then the lead tip at the nose. */
  private pushFrontCone(coneStart: number): void {
    this.rings.push({ kind: 3, u: coneStart, phi: 0, k: 0, zone: ZONE.wood });
    const coneSteps = 8;
    for (let i = 1; i <= coneSteps; i++) {
      const k = i / coneSteps;
      if (k > PENCIL.woodFrac && (i - 1) / coneSteps <= PENCIL.woodFrac) {
        const kw = PENCIL.woodFrac;
        this.rings.push({ kind: 3, u: coneStart + kw * PENCIL.coneLen, phi: 0, k: kw, zone: ZONE.wood + 0.999 });
        this.rings.push({ kind: 3, u: coneStart + kw * PENCIL.coneLen, phi: 0, k: kw, zone: ZONE.lead });
      }
      const zone = k <= PENCIL.woodFrac ? ZONE.wood + Math.min(0.999, k / PENCIL.woodFrac) : ZONE.lead;
      this.rings.push({ kind: 3, u: coneStart + k * PENCIL.coneLen, phi: 0, k, zone });
    }
  }

  /** Footprint half-width at arc length u (tail cap, swell, head cap). */
  private halfWidth(u: number): { hw: number; edge: number } {
    const Rt = CREATURE.width / 2;
    if (this.double) {
      if (u < 0) return { hw: 0, edge: -u };
      if (u < PENCIL.coneLen) return { hw: Rt * (1 - (1 - PENCIL.tip) * (1 - u / PENCIL.coneLen)), edge: 0 };
    }
    if (u < Rt) return { hw: Rt, edge: Rt - u };
    if (!IS_PENCIL) {
      const Rh = HEAD_HALF_WIDTH;
      if (u > this.headCenterU) return { hw: Rh, edge: u - this.headCenterU };
      return { hw: Rt + (Rh - Rt) * smooth((u - (this.headCenterU - CREATURE.headZone)) / CREATURE.headZone), edge: 0 };
    }
    if (u > this.length) return { hw: 0, edge: u - this.length };
    if (u > this.coneStart) return { hw: Rt * (1 - (1 - PENCIL.tip) * ((u - this.coneStart) / PENCIL.coneLen)), edge: 0 };
    return { hw: Rt, edge: 0 };
  }

  /** Sideways scale of the body (jelly squash-and-stretch); 1 = normal. */
  widthScale = 1;
  /** Axial compression of the leading cone on impact. */
  tipCompression = 0;
  /** Local indentation where another pencil hits this body. */
  contact: { x: number; z: number; dx: number; dz: number; depth: number } | null = null;

  /** Slides the body `offset` units forward along the centreline. */
  update(offset: number): void {
    const P = PROFILE.length;
    const pos = this.pos;
    const nrm = this.nrm;
    const t = this.tmp;
    const Rt = CREATURE.width / 2;
    const H2 = CREATURE.height / 2;
    // Cone side slope, for tilting normals forward along the tip.
    const slope = (Rt * (1 - PENCIL.tip)) / PENCIL.coneLen;
    let o = 0;
    for (const r of this.rings) {
      this.line.sample(offset + r.u, t);
      const sx = -t.tz;
      const sz = t.tx;
      if (r.kind === 3) {
        const sc = 1 - (1 - PENCIL.tip) * r.k;
        const compression = r.back ? 0 : this.tipCompression * r.k * r.k;
        for (let j = 0; j < P; j++) {
          const p = PROFILE[j];
          const lat = p.x * sc * this.widthScale;
          pos[o] = t.x + sx * lat - t.tx * compression;
          pos[o + 1] = H2 + (p.y - H2) * sc;
          pos[o + 2] = t.z + sz * lat - t.tz * compression;
          const ax = (r.back ? -slope : slope) * Math.hypot(p.nx, p.ny);
          const nx = sx * p.nx + t.tx * ax;
          const nz = sz * p.nx + t.tz * ax;
          const ny = p.ny;
          const l = Math.hypot(nx, ny, nz) || 1;
          nrm[o] = nx / l;
          nrm[o + 1] = ny / l;
          nrm[o + 2] = nz / l;
          o += 3;
        }
        continue;
      }
      let ws = 1;
      let hs = 1;
      if (!IS_PENCIL && r.kind === 1) {
        const kk = smooth((r.u - (this.headCenterU - CREATURE.headZone)) / CREATURE.headZone);
        ws = 1 + (CREATURE.headBulge - 1) * kk;
        hs = 1 + (CREATURE.headHeightBulge - 1) * kk;
      } else if (r.kind === 2) {
        ws = CREATURE.headBulge;
        hs = CREATURE.headHeightBulge;
      }
      const c = Math.cos(r.phi);
      const s = Math.sin(r.phi);
      const axSign = r.kind === 0 ? -1 : 1;
      for (let j = 0; j < P; j++) {
        const p = PROFILE[j];
        const lat = p.x * ws * c * this.widthScale;
        const ax = axSign * Math.abs(p.x) * ws * s;
        pos[o] = t.x + sx * lat + t.tx * ax;
        pos[o + 1] = p.y * hs;
        pos[o + 2] = t.z + sz * lat + t.tz * ax;
        const an = axSign * Math.abs(p.nx) * s;
        const nx = sx * p.nx * c + t.tx * an;
        const nz = sz * p.nx * c + t.tz * an;
        const ny = p.ny;
        const l = Math.hypot(nx, ny, nz) || 1;
        nrm[o] = nx / l;
        nrm[o + 1] = ny / l;
        nrm[o + 2] = nz / l;
        o += 3;
      }
    }
    const contact = this.contact;
    if (contact) {
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i] - contact.x;
        const z = pos[i + 2] - contact.z;
        const dent = contact.depth * smooth(1 - (x * x + z * z) / 0.1);
        pos[i] += contact.dx * dent;
        pos[i + 2] += contact.dz * dent;
      }
    }
    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.normal as THREE.BufferAttribute).needsUpdate = true;

    // Drop shadow: the footprint, offset away from the light, with a short soft edge.
    const m = CREATURE.shadowMargin;
    const sp = this.sPos;
    const col = (this.shadow.attributes.color as THREE.BufferAttribute).array as Float32Array;
    let so = 0;
    let co = 0;
    for (const u of this.sU) {
      const uc = Math.min(Math.max(u, this.double ? 0 : Rt), IS_PENCIL ? this.length : this.headCenterU);
      this.line.sample(offset + uc, t);
      const along = u - uc; // beyond a cap centre: move along the end tangent
      // Cast away from the light source.
      const cx = t.x + t.tx * along + SHADOW_OFFSET.x * this.shadowScale;
      const cz = t.z + t.tz * along + SHADOW_OFFSET.z * this.shadowScale;
      const { hw: bodyHw, edge } = this.halfWidth(u);
      const hw = bodyHw * this.widthScale + CREATURE.shadowGrow * this.shadowScale;
      const inner = Math.sqrt(Math.max(0, hw * hw - edge * edge));
      const outer = Math.sqrt(Math.max(0, (hw + m) * (hw + m) - edge * edge));
      const a = 0.3 * this.shadowScale * smooth((hw + m - edge) / m);
      const sx = -t.tz;
      const sz = t.tx;
      const lat = [-outer, -inner, inner, outer];
      const al = [0, a, a, 0];
      for (let j = 0; j < 4; j++) {
        sp[so++] = cx + sx * lat[j];
        sp[so++] = 0.004;
        sp[so++] = cz + sz * lat[j];
        col[co++] = 1;
        col[co++] = 1;
        col[co++] = 1;
        col[co++] = al[j];
      }
    }
    (this.shadow.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.shadow.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.shadow.dispose();
  }
}
