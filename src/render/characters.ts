import * as THREE from 'three';
import { BODY_STYLE, PENCIL } from './creatureGeometry';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from '../config';
import { Dir } from '../core/types';
import { HEAD_TOP } from './creatureGeometry';
import { LIGHT_GLSL } from './light';

/**
 * The creature family. Looks are chosen by the palette colour index the
 * deterministic generator already assigns, so everyone sees the same cast.
 * All creatures share one body geometry recipe; variants differ only in
 * colour, face details, ears and a subtle body pattern.
 *
 * Shared resources: one face atlas (every variant x expression), one material
 * per colour, one merged accessory mesh per variant.
 */
export type Expression = 'look0' | 'look1' | 'look2' | 'look3' | 'center' | 'blink' | 'happy' | 'worried' | 'angry';
const FRAMES: Expression[] = ['look0', 'look1', 'look2', 'look3', 'center', 'blink', 'happy', 'worried', 'angry'];
export const lookFrame = (d: Dir): Expression => FRAMES[d];

type Ears = 'none' | 'round' | 'pointy' | 'floppy' | 'tuft' | 'antennae';
type Pattern = 'plain' | 'spots' | 'stripes';

interface Variant {
  name: string;
  eye: number; // eye size multiplier
  cheeks: number; // 0..1
  faceMask: boolean;
  ears: Ears;
  pattern: Pattern;
}

/** Indexed like PALETTE: blue, yellow, pink, green, purple, orange, cyan, red. */
export const VARIANTS: Variant[] = [
  { name: 'Blue', eye: 0.95, cheeks: 0.8, faceMask: false, ears: 'none', pattern: 'plain' },
  { name: 'Yellow', eye: 1.0, cheeks: 1, faceMask: false, ears: 'none', pattern: 'plain' },
  { name: 'Pink', eye: 1.0, cheeks: 0.8, faceMask: false, ears: 'round', pattern: 'plain' },
  { name: 'Green', eye: 1.0, cheeks: 0.7, faceMask: false, ears: 'none', pattern: 'spots' },
  { name: 'Purple', eye: 1.0, cheeks: 0.8, faceMask: false, ears: 'pointy', pattern: 'stripes' },
  { name: 'Orange', eye: 1.0, cheeks: 0.8, faceMask: false, ears: 'floppy', pattern: 'plain' },
  { name: 'Cyan', eye: 1.0, cheeks: 0.8, faceMask: false, ears: 'tuft', pattern: 'plain' },
  { name: 'Red', eye: 0.95, cheeks: 0.7, faceMask: false, ears: 'antennae', pattern: 'plain' },
];

const CELL = 160;
const INK = '#2b1d3a';
const LOOK: Record<string, [number, number]> = {
  look0: [0, -1],
  look1: [1, 0],
  look2: [0, 1],
  look3: [-1, 0],
  center: [0, 0],
};

// ------------------------------------------------------------------ face atlas

/** Faces are always drawn upright (screen up = canvas up). */
function drawFace(ctx: CanvasRenderingContext2D, ox: number, oy: number, v: Variant, frame: Expression): void {
  const S = CELL;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (v.faceMask) {
    ctx.fillStyle = '#f4fdff';
    ctx.beginPath();
    ctx.ellipse(S * 0.5, S * 0.53, S * 0.46, S * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const ex = [S * 0.31, S * 0.69];
  const ey = S * 0.42;
  const rx = S * 0.095 * v.eye;
  const ry = S * 0.112 * v.eye;
  const angry = frame === 'angry';

  // Cheeks
  if (frame !== 'worried') {
    ctx.fillStyle = `rgba(241, 110, 189, ${0.5 + 0.3 * v.cheeks})`;
    for (const x of [S * 0.13, S * 0.87]) {
      ctx.beginPath();
      ctx.ellipse(x, S * 0.6, S * 0.075, S * 0.05, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.strokeStyle = INK;
  for (const x of ex) {
    if (frame === 'blink') {
      ctx.lineWidth = S * 0.03;
      ctx.beginPath();
      ctx.arc(x, ey - ry * 0.3, rx * 0.95, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      continue;
    }
    if (frame === 'happy') {
      ctx.lineWidth = S * 0.034;
      ctx.beginPath();
      ctx.arc(x, ey + ry * 0.45, rx * 0.95, 1.12 * Math.PI, 1.88 * Math.PI);
      ctx.stroke();
      continue;
    }
    const worried = frame === 'worried';
    const wr = worried ? 1.25 : 1;
    const eyeHeight = angry ? 0.8 : 1;
    // White surround
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(x, ey, rx * 1.28 * wr, ry * 1.22 * wr * eyeHeight, 0, 0, Math.PI * 2);
    ctx.fill();
    // Black eye (shifted towards the look direction)
    const [lx, ly] = LOOK[frame] ?? [0, 0];
    const k = worried ? 0.5 : 1;
    const px = x + lx * rx * 0.32;
    const py = ey + ly * ry * 0.26;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(px, py, rx * k, ry * k * eyeHeight, 0, 0, Math.PI * 2);
    ctx.fill();
    // Highlights
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(px - rx * 0.32 * k, py - ry * 0.38 * k, Math.max(2, rx * 0.36 * k), 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px + rx * 0.35 * k, py + ry * 0.38 * k, Math.max(1.2, rx * 0.15 * k), 0, Math.PI * 2);
    ctx.fill();
  }

  if (frame === 'worried') {
    ctx.lineWidth = S * 0.024;
    ctx.beginPath();
    ctx.moveTo(ex[0] - rx * 1.3, ey - ry * 1.9);
    ctx.lineTo(ex[0] + rx * 0.7, ey - ry * 2.3);
    ctx.moveTo(ex[1] + rx * 1.3, ey - ry * 1.9);
    ctx.lineTo(ex[1] - rx * 0.7, ey - ry * 2.3);
    ctx.stroke();
  } else if (angry) {
    ctx.lineWidth = S * 0.046;
    ctx.beginPath();
    ctx.moveTo(ex[0] - rx * 1.25, ey - ry * 1.22);
    ctx.lineTo(ex[0] + rx * 1.2, ey - ry * 0.35);
    ctx.moveTo(ex[1] + rx * 1.25, ey - ry * 1.22);
    ctx.lineTo(ex[1] - rx * 1.2, ey - ry * 0.35);
    ctx.stroke();
  }

  // Mouth
  const my = S * 0.62;
  ctx.fillStyle = '#580218';
  if (frame === 'worried') {
    ctx.beginPath();
    ctx.ellipse(S * 0.5, my + S * 0.03, S * 0.045, S * 0.058, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (angry) {
    ctx.lineWidth = S * 0.033;
    ctx.beginPath();
    ctx.moveTo(S * 0.42, my + S * 0.06);
    ctx.quadraticCurveTo(S * 0.5, my - S * 0.03, S * 0.58, my + S * 0.06);
    ctx.stroke();
  } else {
    const w = S * (frame === 'happy' ? 0.115 : 0.095);
    const d = w * (frame === 'happy' ? 1.25 : 1.1);
    ctx.beginPath();
    ctx.moveTo(S * 0.5 - w, my);
    ctx.quadraticCurveTo(S * 0.5, my - w * 0.18, S * 0.5 + w, my);
    ctx.bezierCurveTo(S * 0.5 + w, my + d * 0.9, S * 0.5 - w, my + d * 0.9, S * 0.5 - w, my);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#ff5f7e';
    ctx.beginPath();
    ctx.ellipse(S * 0.5, my + d * 0.78, w * 0.62, d * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

let atlas: THREE.CanvasTexture | null = null;
let faceMaterial: THREE.MeshBasicMaterial | null = null;

function getAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = CELL * FRAMES.length;
  c.height = CELL * VARIANTS.length;
  const ctx = c.getContext('2d')!;
  VARIANTS.forEach((v, row) => FRAMES.forEach((f, col) => drawFace(ctx, col * CELL, row * CELL, v, f)));
  atlas = new THREE.CanvasTexture(c);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 8;
  return atlas;
}

/** Unlit and not tone-mapped so faces stay crisp, saturated and readable. */
export function getFaceMaterial(): THREE.MeshBasicMaterial {
  if (!faceMaterial) {
    faceMaterial = new THREE.MeshBasicMaterial({
      map: getAtlas(),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }
  return faceMaterial;
}

export const FACE_SIZE = 0.88;
const FACE_SEG = 8;

/**
 * Face decal: a small grid lying on the head, always upright on screen (its
 * texture "up" is world -Z). `heightAt` conforms it to the head's rounded top.
 */
export function createFaceGeometry(heightAt: (x: number, z: number) => number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(FACE_SIZE, FACE_SIZE, FACE_SEG, FACE_SEG);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)) + 0.006);
  g.userData.baseUV = Float32Array.from((g.attributes.uv as THREE.BufferAttribute).array as Float32Array);
  return g;
}

export function setFaceFrame(g: THREE.BufferGeometry, variant: number, frame: Expression): void {
  const col = FRAMES.indexOf(frame);
  const cols = FRAMES.length;
  const rows = VARIANTS.length;
  const pad = 1 / CELL;
  const u0 = (col + pad) / cols;
  const du = (1 - 2 * pad) / cols;
  const v0 = 1 - (variant + 1 - pad) / rows; // CanvasTexture is flipped (row 0 at top)
  const dv = (1 - 2 * pad) / rows;
  const base = g.userData.baseUV as Float32Array;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + base[i * 2] * du, v0 + base[i * 2 + 1] * dv);
  uv.needsUpdate = true;
}

// ------------------------------------------------------------------ materials

const bodyMaterials: THREE.MeshBasicMaterial[] = [];

/**
 * Side-wall colour for each palette entry, sampled from the reference art.
 * Real toy plastic shifts hue as it darkens (yellow -> amber, pink -> raspberry),
 * which one darkening formula cannot reproduce.
 */
const SIDE_COLORS = ['#0758CA', '#EB9E00', '#D6366E', '#339802', '#6C27D0', '#E0650A', '#009CC9', '#C21F35'];

/** Per-channel side/top ratio in linear space, so patterned bodies shade correctly too. */
function sideRatio(index: number, top: string = PALETTE[index]): THREE.Vector3 {
  const t = new THREE.Color(top);
  const s = new THREE.Color(SIDE_COLORS[index]);
  const r = (a: number, b: number) => Math.min(1, b / Math.max(a, 0.004));
  return new THREE.Vector3(r(t.r, s.r), r(t.g, s.g), r(t.b, s.b));
}

/**
 * Stylised moulded-toy shading (matches the reference art rather than
 * physically based lighting): the top shows the pure colour, side walls fall
 * off into a deep saturated shade of the same hue, rounded edges facing the
 * upper-left catch a soft highlight, and the base darkens slightly near the
 * board. Object-space normals equal world normals here (creature meshes are
 * only ever translated / scaled vertically).
 */
export function toyMaterial(params: THREE.MeshBasicMaterialParameters, side: THREE.Vector3): THREE.MeshBasicMaterial {
  // Transparent queue (opacity stays 1) so bodies draw after their sticker outlines.
  const m = new THREE.MeshBasicMaterial({ ...params, toneMapped: false, transparent: true });
  m.userData.side = { value: side };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSide = m.userData.side;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vToyN;\nvarying float vToyY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvToyN = normal;\nvToyY = position.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vToyN;\nvarying float vToyY;\nuniform vec3 uSide;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 n = normalize(vToyN);
        vec3 base = diffuseColor.rgb;
        vec3 deep = base * uSide;
        float top = smoothstep(0.2, 0.97, n.y);
        vec3 col = mix(deep, base, top);
        // Upper-left rounded edges catch the light.
        // Single light source: surfaces turned away from it fall into shade,
        // and a glossy highlight sits where the light reflects towards the camera.
        vec3 L = ${LIGHT_GLSL};
        col *= mix(0.78, 1.0, smoothstep(-0.25, L.y, dot(n, L)));
        vec3 H = normalize(L + vec3(0.0, 0.956, 0.292));
        // Soft vinyl sheen: a broad, gentle highlight rather than a hard plastic glint.
        float spec = pow(max(dot(n, H), 0.0), 34.0);
        col = mix(col, vec3(1.0), 0.26 * spec);
        // Gentle occlusion where the body meets the board.
        col *= mix(0.72, 1.0, smoothstep(0.0, 0.14, vToyY));
        diffuseColor.rgb = col;`,
      );
  };
  m.customProgramCacheKey = () => 'toy-basic-4';
  return m;
}

const accentMaterials: THREE.MeshBasicMaterial[] = [];

/** Sticker outline widths (world units): plum ink line, then white die-cut margin. */
export const STICKER = { ink: 0.03, cut: 0.075, inkColor: '#6b4239', cutColor: '#ffffff', edgeColor: '#e2c6aa' };
/**
 * Draw order: shadow (-1) < sticker thickness (0) < die-cut (1) < ink (2) < body (3) < face (5).
 * The thickness shell is the die-cut shifted down-screen, so a thin warm
 * band shows under the white border, as if the sticker were slightly raised.
 */
export const ORDER = { edge: 0, cut: 1, ink: 2, body: 3, face: 5 };

const outlineMaterials = new Map<string, THREE.MeshBasicMaterial>();
/**
 * Sticker outline shell: the mesh inflated along its normals, drawn before the
 * body without writing depth, so only the rim around the silhouette remains
 * visible once the body is painted on top. Works on the open-bottomed body
 * seen from above, where a back-face hull would leave gaps.
 */
/** Ink line in a deeper shade of the creature's own colour (as in the art). */
export function inkFor(colorIndex: number): string {
  const c = new THREE.Color(PALETTE[colorIndex]);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * 0.95), hsl.l * 0.58);
  return `#${c.getHexString()}`;
}

export function getOutlineMaterial(kind: 'ink' | 'cut' | 'edge', inkColor: string = STICKER.inkColor, scale = 1): THREE.MeshBasicMaterial {
  const key = kind === 'ink' ? `ink-${inkColor}-${scale}` : `${kind}-${scale}`;
  let m = outlineMaterials.get(key);
  if (!m) {
    const w = (kind === 'ink' ? STICKER.ink : STICKER.cut) * scale;
    const shift = kind === 'edge' ? `\ntransformed += vec3(0.0, -0.01, ${(0.028 * scale).toFixed(4)});` : '';
    m = new THREE.MeshBasicMaterial({
      color: kind === 'ink' ? inkColor : kind === 'edge' ? STICKER.edgeColor : STICKER.cutColor,
      toneMapped: false,
      transparent: true,
      depthWrite: false,
    });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float zone;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  // Grow only sideways, so the line hugs the silhouette seen from above
  // evenly (sloped parts like a pencil's cone don't get a thick band below).
  vec2 hn = normalize(normal).xz;
  // Thinner ink on a pencil's sharpened wood and lead (zone >= 3), so the
  // tip keeps a clean, even edge instead of a heavy band.
  float zw = ${kind === 'ink' ? 'mix(1.0, 0.35, step(2.5, zone))' : '1.0'};
  transformed.xz += hn / max(length(hn), 0.5) * ${w.toFixed(4)} * zw;
}${shift}`,
      );
    };
    m.customProgramCacheKey = () => `sticker-${kind}-z-${scale}`;
    outlineMaterials.set(key, m);
  }
  return m;
}

function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  if (k >= 0) c.lerp(new THREE.Color('#ffffff'), k);
  else c.multiplyScalar(1 + k);
  return `#${c.getHexString()}`;
}


export function getBodyMaterial(index: number): THREE.MeshBasicMaterial {
  if (!bodyMaterials[index]) {
    bodyMaterials[index] =
      (BODY_STYLE as string) === 'pencil' ? pencilMaterial(index) : toyMaterial({ color: new THREE.Color(PALETTE[index]) }, sideRatio(index));
  }
  return bodyMaterials[index];
}

const PENCIL_COLORS = {
  eraser: new THREE.Color('#f59aa6'),
  ferrule: new THREE.Color('#d7dce3'),
  wood: new THREE.Color('#f4d3a1'),
  graphite: new THREE.Color('#4a332d'),
};

/**
 * Pencil paint: colour comes from the body's `zone` attribute (eraser,
 * ribbed ferrule, painted barrel, bare wood with a scalloped paint edge,
 * lead tip), shaded with the same single-light toy model as before.
 * The material colour stays white and acts as a multiplier (hint glow).
 */
function pencilMaterial(index: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true });
  const paint = new THREE.Color(PALETTE[index]);
  const uniforms = {
    uPaint: { value: paint },
    uSide: { value: sideRatio(index) },
    uEraser: { value: PENCIL_COLORS.eraser },
    uFerrule: { value: PENCIL_COLORS.ferrule },
    uWood: { value: PENCIL_COLORS.wood },
    uLead: { value: paint.clone().multiplyScalar(0.7).lerp(PENCIL_COLORS.graphite, 0.35) },
  };
  m.userData.side = uniforms.uSide;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float zone, tipLight;\nvarying vec3 vToyN;\nvarying float vToyY, vTipLight;\nvarying float vZone;\nvarying vec2 vPU;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvToyN = normal;\nvToyY = position.y;\nvZone = zone;\nvPU = uv;\nvTipLight = tipLight;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vToyN;\nvarying float vToyY, vTipLight;\nvarying float vZone;\nvarying vec2 vPU;\nuniform vec3 uPaint, uSide, uEraser, uFerrule, uWood, uLead;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 n = normalize(vToyN);
        float z = floor(vZone + 0.0005);
        float f = vZone - z;
        vec3 base;
        vec3 sideK = vec3(0.8);
        if (z < 0.5) {
          base = uEraser;
        } else if (z < 1.5) {
          // Ribbed metal band.
          float rib = fract((vPU.x - ${PENCIL.eraserEnd.toFixed(3)}) / ${((PENCIL.ferruleEnd - PENCIL.eraserEnd) / 3).toFixed(4)});
          base = uFerrule * mix(0.78, 1.0, smoothstep(0.0, 0.18, rib) * smoothstep(1.0, 0.82, rib));
          sideK = vec3(0.72);
        } else if (z < 2.5) {
          base = uPaint;
          sideK = uSide;
        } else if (z < 3.5) {
          // Bare wood, with the paint edge scalloped where it was sharpened.
          float edge = 0.12 + 0.1 * abs(sin(vPU.y * 3.14159 * 5.0));
          bool painted = f < edge;
          // Shaved wood: fine grain running toward the point, warmer near the lead.
          float grain = 0.95 + 0.05 * sin(vPU.y * 3.14159 * 14.0 + f * 3.0);
          vec3 wood = uWood * grain * mix(1.0, 0.9, smoothstep(0.5, 1.0, f));
          base = painted ? uPaint : wood;
          sideK = painted ? uSide : vec3(0.86);
        } else {
          // Graphite point: darker toward the very tip.
          base = uLead * mix(1.0, 0.7, f);
          sideK = vec3(0.8);
        }
        float top = smoothstep(0.2, 0.97, n.y);
        vec3 col = mix(base * sideK, base, top);
        vec3 L = ${LIGHT_GLSL};
        col *= mix(0.8, 1.0, smoothstep(-0.25, L.y, dot(n, L)));
        vec3 H = normalize(L + vec3(0.0, 0.956, 0.292));
        float spec = pow(max(dot(n, H), 0.0), 70.0);
        col = mix(col, vec3(1.0), (z > 0.5 && z < 1.5 ? 0.8 : 0.5) * spec);
        col *= mix(0.74, 1.0, smoothstep(0.0, 0.14, vToyY));
        float tipGlow = vTipLight * (z >= 4.0 ? 1.0 : smoothstep(0.15, 0.8, f));
        col = mix(col, vec3(1.0, 0.94, 0.8), 0.26 * tipGlow);
        diffuseColor.rgb = col * diffuseColor.rgb;`,
      );
  };
  m.customProgramCacheKey = () => 'pencil-3';
  return m;
}

function getAccentMaterial(index: number): THREE.MeshBasicMaterial {
  if (!accentMaterials[index]) {
    const e = VARIANTS[index].ears;
    const darker = e === 'floppy' || e === 'tuft';
    const c = shade(PALETTE[index], darker ? -0.25 : 0);
    accentMaterials[index] = toyMaterial({ color: new THREE.Color(c) }, sideRatio(index));
  }
  return accentMaterials[index];
}

// ------------------------------------------------------------------ accessories

const accGeoms: (THREE.BufferGeometry | null | undefined)[] = [];

/** Merged accessories in upright head space (X right, Z screen-down, Y up). */
function buildAccessories(kind: Ears): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  const top = HEAD_TOP;
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ')),
        new THREE.Vector3(sx, sy, sz),
      ),
    );
    g.deleteAttribute('uv');
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  for (const side of [-1, 1]) {
    switch (kind) {
      case 'round':
        add(new THREE.SphereGeometry(0.14, 20, 14), side * 0.27, top + 0.0, -0.3, 0, 0, 0, 1, 0.85, 0.75);
        break;
      case 'pointy':
        add(new THREE.ConeGeometry(0.13, 0.28, 20), side * 0.27, top + 0.04, -0.3, -0.75, 0, -side * 0.35, 1, 1, 0.7);
        break;
      case 'floppy':
        add(new THREE.SphereGeometry(0.14, 20, 14), side * 0.4, top - 0.02, -0.02, 0.25, side * 0.35, side * 0.35, 0.62, 0.42, 1.25);
        break;
      case 'antennae':
        add(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 10), side * 0.13, top + 0.03, -0.3, -0.5, 0, -side * 0.25);
        add(new THREE.SphereGeometry(0.055, 14, 10), side * 0.16, top + 0.1, -0.36);
        break;
      default:
        break;
    }
  }
  if (kind === 'tuft') {
    add(new THREE.ConeGeometry(0.08, 0.24, 14), 0, top + 0.02, -0.36, -0.9, 0, 0);
    add(new THREE.ConeGeometry(0.06, 0.18, 14), 0.09, top, -0.34, -0.8, 0, -0.45);
  }
  if (!parts.length) return null;
  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged; // keeps the primitives' smooth normals
}

export function createAccessories(index: number): THREE.Mesh | null {
  if (accGeoms[index] === undefined) accGeoms[index] = buildAccessories(VARIANTS[index].ears);
  const g = accGeoms[index];
  if (!g) return null;
  const m = new THREE.Mesh(g, getAccentMaterial(index));
  return m;
}
