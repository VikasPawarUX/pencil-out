import * as THREE from '@three';
import { TILE_TOP } from '@original/render/boardRenderer';
import { ORDER, getOutlineMaterial } from '@original/render/characters';
import { cellToWorld } from '@original/render/creatureView';
import { LIGHT_DIR, SHADOW_OFFSET } from '@original/render/light';

/**
 * The wooden block obstacle: a plain, warm block of light wood with a soft
 * grain, slightly rounded corners and bevelled edges. Same footprint and
 * height as the source's RubberView (which stays untouched in the source for
 * the coming Bouncy Rubber), and the same sticker language as the pencils:
 * baked soft shading, white die-cut border with a deeper-shade ink line, and
 * a soft contact shadow. No face, arrows or symbols: it is scenery.
 */

/** Obstacle footprint as the level data gives it (`rubbers` / `woodBlocks`). */
export interface WoodBlockDef {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** RubberView's dimensions (height, inset, bevel); a tighter corner radius. */
const WOOD = {
  base: '#EDC793',
  grain: '#C9935B',
  ink: '#8E6038',
  height: 0.31,
  inset: 0.1,
  radius: 0.075,
  bevel: 0.04,
};

/** A rounded-rectangle block standing on the board (shape only). */
function woodBlock(len: number, d: number): THREE.BufferGeometry {
  const r = Math.min(WOOD.radius, d / 2 - 0.01, len / 2 - 0.01);
  const hx = len / 2;
  const hz = d / 2;
  const s = new THREE.Shape();
  s.moveTo(-hx + r, -hz);
  s.lineTo(hx - r, -hz);
  s.quadraticCurveTo(hx, -hz, hx, -hz + r);
  s.lineTo(hx, hz - r);
  s.quadraticCurveTo(hx, hz, hx - r, hz);
  s.lineTo(-hx + r, hz);
  s.quadraticCurveTo(-hx, hz, -hx, hz - r);
  s.lineTo(-hx, -hz + r);
  s.quadraticCurveTo(-hx, -hz, -hx + r, -hz);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: WOOD.height - WOOD.bevel * 2,
    bevelEnabled: true,
    bevelThickness: WOOD.bevel,
    bevelSize: WOOD.bevel * 0.8,
    bevelSegments: 3,
    curveSegments: 5,
  });
  // Shape lies in XY, extruded along +Z: turn it so the block stands up.
  g.rotateX(-Math.PI / 2);
  g.translate(0, WOOD.bevel, 0);
  g.computeVertexNormals();
  return g;
}

/** The outline's base: normals straight out, for an even sticker band. */
function woodShell(len: number, d: number): THREE.BufferGeometry {
  const g = woodBlock(len, d);
  const r = Math.min(WOOD.radius, d / 2 - 0.01, len / 2 - 0.01);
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

/**
 * The block with its light baked into vertex colours, lit like the rubber:
 * a flat, slightly lifted top, a rim catching the light, darker low sides
 * with a warm paper bounce. `wseed` shifts each block's grain.
 */
function woodBody(len: number, d: number, seed: number): THREE.BufferGeometry {
  const g = woodBlock(len, d);
  const top = WOOD.height;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const seeds = new Float32Array(pos.count).fill(seed);
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  const warm = new THREE.Color('#f0d2b4');
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nrm, i);
    const lit = Math.max(0, n.dot(LIGHT_DIR));
    const y = Math.max(0, Math.min(1, pos.getY(i) / top));
    let k: number;
    if (n.y > 0.97) k = 1.04;
    else if (n.y > 0.25) k = 0.96 + 0.16 * lit;
    else k = 0.63 + 0.19 * lit + 0.16 * y;
    c.setRGB(k, k, k);
    if (y < 0.35 && n.y <= 0.97) c.lerp(warm, 0.1 * (1 - y / 0.35));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('wseed', new THREE.BufferAttribute(seeds, 1));
  return g;
}

let woodMat: THREE.MeshBasicMaterial | null = null;

/**
 * Unlit, like the pencils: baked light times the wood colour, with a soft
 * grain running along the block's length (gentle waves, faint lines and a
 * slow tone drift) and quieter end grain on the short faces.
 */
function woodMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true });
  const base = new THREE.Color(WOOD.base);
  const grain = new THREE.Color(WOOD.grain);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWood = { value: base };
    sh.uniforms.uGrain = { value: grain };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wseed;\nvarying float vSeed;\nvarying vec3 vWoodPos, vWoodN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeed = wseed;\nvWoodPos = position;\nvWoodN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uWood;\nuniform vec3 uGrain;\nvarying float vSeed;\nvarying vec3 vWoodPos, vWoodN;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 p = vWoodPos;
float s = vSeed;
// Across-grain coordinate: z on the top, height on the long sides.
float across = abs(vWoodN.y) > 0.5 ? p.z : p.z + p.y * 0.6;
float wave = 0.03 * sin(p.x * 3.3 + s * 1.7) + 0.016 * sin(p.x * 8.1 + s * 4.3);
float g = (across + wave + s * 0.11) / 0.105;
float gw = max(fwidth(g), 0.001);
float line = 1.0 - smoothstep(0.04, 0.04 + 0.14 + gw, abs(fract(g) - 0.5));
float band = 0.5 + 0.5 * sin(g * 0.9 + s);
float drift = 0.5 + 0.5 * sin(p.x * 1.4 + p.z * 5.0 + s * 2.3);
float lineFade = 1.0 - smoothstep(0.25, 0.6, gw);
float amount = (0.26 * line * lineFade + 0.1 * band + 0.08 * drift);
// End grain on the short faces: quieter rings, a little darker.
float endFace = smoothstep(0.6, 0.9, abs(vWoodN.x));
float rings = 0.5 + 0.5 * sin(length(p.yz - vec2(-0.25, 0.0)) * 70.0 + s);
amount = mix(amount, 0.18 + 0.14 * rings, endFace);
vec3 wood = mix(uWood, uGrain, clamp(amount, 0.0, 1.0)) * mix(1.0, 0.94, endFace);
diffuseColor.rgb *= wood;`,
      );
  };
  m.customProgramCacheKey = () => 'wood-block-grain';
  return m;
}

let shadowMat: THREE.MeshBasicMaterial | null = null;

/** A fixed wooden block on the board. */
export class WoodBlockView {
  readonly group = new THREE.Group();
  private readonly block = new THREE.Group();
  private readonly geoms: THREE.BufferGeometry[] = [];
  readonly center: { x: number; z: number };
  private readonly alongX: boolean;

  constructor(readonly def: WoodBlockDef, boardW: number, boardH: number) {
    const c0 = cellToWorld(def.x, def.y, boardW, boardH);
    this.center = { x: c0.x + (def.w - 1) / 2, z: c0.z + (def.h - 1) / 2 };
    this.alongX = def.w >= def.h;
    const len = (this.alongX ? def.w : def.h) - WOOD.inset * 2;
    const dep = (this.alongX ? def.h : def.w) - WOOD.inset * 2;
    woodMat ??= woodMaterial();
    const seed = ((def.id * 2.399 + def.x * 1.7 + def.y * 0.9) % 6.283);
    const body = woodBody(len, dep, seed);
    const outline = woodShell(len, dep);
    this.geoms.push(outline, body);
    for (const kind of ['edge', 'cut', 'ink'] as const) {
      const shell = new THREE.Mesh(outline, getOutlineMaterial(kind, WOOD.ink));
      shell.renderOrder = ORDER[kind];
      this.block.add(shell);
    }
    const mesh = new THREE.Mesh(body, woodMat);
    mesh.renderOrder = ORDER.body;
    this.block.add(mesh);
    if (!this.alongX) this.block.rotation.y = Math.PI / 2;

    // The rubber's close contact shadow, so it rests on the paper the same way.
    shadowMat ??= new THREE.MeshBasicMaterial({ color: '#594341', transparent: true, opacity: 0.38, depthWrite: false, toneMapped: false });
    const sw = (this.alongX ? len : dep) + 0.1;
    const sd = (this.alongX ? dep : len) + 0.1;
    const sh = new THREE.Shape();
    const r = WOOD.radius + 0.04;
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
  }

  dispose(): void {
    for (const g of this.geoms) g.dispose();
    this.group.removeFromParent();
  }
}
