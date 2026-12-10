import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The board is a spiral notebook lying on the table:
 *  - a sheet of graph paper whose grid lines fall on the cell edges, with a
 *    punched holes and a slight page-block thickness,
 *  - silver spiral rings along the top edge,
 *  - a coloured notebook cover behind the page (its colour changes per world),
 *  - and, like the pencils, a sticker edge: deeper-shade ink line, white
 *    die-cut margin and a hard printed shadow on the table.
 * Paint is unlit so colours land exactly on the chosen values.
 */
export const BOARD = {
  /** Board cell area to outer frame edge. */
  padding: 0.34,
  /** Width of the recessed groove between tiles and the lip. */
  groove: 0.13,
  radius: 0.5,
  thickness: 0.06,
  lipHeight: 0.07,
  tileSize: 0.955,
  tileHeight: 0.025,
};
/** Height of the tile tops, where creatures rest. */
export const TILE_TOP = BOARD.tileHeight;

type Kind = 'garden' | 'desert' | 'lavender' | 'snow' | 'autumn' | 'tropical' | 'underwater';

/** Notebook cover colour per world. */
export const NOTEBOOK_COVER_COLORS: Readonly<Record<Kind, string>> = {
  garden: '#3db6ab',
  desert: '#ec7f63',
  lavender: '#8f7bd8',
  snow: '#4f90d8',
  autumn: '#e3a33c',
  tropical: '#3fbf8e',
  underwater: '#3a6fb8',
};

const PAPER = { top: '#fffdf7', side: '#ebe1d2', ink: '#bba78f', margin: '#f2848a' };

/** Cover reaches this far past the page (world units); extra room at the top for the spiral. */
const COVER = { x: 0.28, top: 0.3, bottom: 0.3, radius: 0.32, thick: 0.05 };
const PAGE = { radius: 0.12, thick: 0.045 };
/** Sticker edges: deeper-shade ink line, white die-cut margin, hard printed shadow. */
const STICK = { ink: 0.065, cut: 0.16, shadowZ: 0.19 };
/** How far the whole notebook sticker reaches past the page, for camera framing. */
export const MAT_EXTENT = {
  x: COVER.x + STICK.cut,
  z: Math.max(COVER.top, COVER.bottom) + STICK.cut,
  shadowZ: STICK.shadowZ,
};

let paperTex: THREE.CanvasTexture | null = null;
/** One graph-paper cell per texture tile: fine quarter lines, a stronger line on the cell edge. */
function paperTexture(): THREE.CanvasTexture {
  if (paperTex) return paperTex;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  x.fillStyle = PAPER.top;
  x.fillRect(0, 0, S, S);
  const r = (n: number) => (((Math.sin(n * 12.9898) * 43758.5453) % 1) + 1) % 1;
  for (let i = 0; i < 180; i++) {
    x.fillStyle = r(i) < 0.5 ? 'rgba(200,180,150,0.07)' : 'rgba(255,255,255,0.6)';
    x.fillRect(r(i + 0.3) * S, r(i + 0.7) * S, 1.5, 1.5);
  }
  x.strokeStyle = 'rgba(110,165,220,0.13)';
  x.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = (i * S) / 4 + 0.5;
    x.beginPath();
    x.moveTo(p, 0);
    x.lineTo(p, S);
    x.moveTo(0, p);
    x.lineTo(S, p);
    x.stroke();
  }
  x.strokeStyle = 'rgba(90,150,215,0.38)';
  x.lineWidth = 2.5;
  x.strokeRect(0, 0, S, S);
  paperTex = new THREE.CanvasTexture(c);
  paperTex.colorSpace = THREE.SRGBColorSpace;
  paperTex.wrapS = paperTex.wrapT = THREE.RepeatWrapping;
  paperTex.anisotropy = 4;
  return paperTex;
}

function roundedRectPath(path: THREE.Path, w: number, h: number, r: number): void {
  const x = -w / 2;
  const y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y);
  path.quadraticCurveTo(x + w, y, x + w, y + r);
  path.lineTo(x + w, y + h - r);
  path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  path.lineTo(x + r, y + h);
  path.quadraticCurveTo(x, y + h, x, y + h - r);
  path.lineTo(x, y + r);
  path.quadraticCurveTo(x, y, x + r, y);
}

/**
 * A rounded rectangle with a real-paper edge: the outline is sampled densely
 * and nudged in and out by a few overlapping gentle waves (deterministic per
 * seed), so it reads as cut paper without looking ragged. `grow` offsets the
 * whole outline outward, so an ink line can follow the same wobble.
 */
function paperPath(path: THREE.Path, w: number, h: number, r: number, seed: number, grow = 0): void {
  const base = new THREE.Shape();
  roundedRectPath(base, w, h, r);
  const per = 2 * (w + h);
  const n = Math.max(64, Math.round(per / 0.05));
  const pts = base.getSpacedPoints(n);
  pts.pop(); // closed: last equals first
  const m = pts.length;
  for (let i = 0; i < m; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % m];
    const o = pts[(i - 1 + m) % m];
    // Outward normal of a counter-clockwise outline.
    let nx = q.y - o.y;
    let ny = -(q.x - o.x);
    const l = Math.hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    const t = (i / m) * per;
    const off =
      grow +
      0.007 * Math.sin(t * 2.1 + seed) +
      0.005 * Math.sin(t * 6.7 + seed * 1.7) +
      0.0025 * Math.sin(t * 19.3 + seed * 2.9);
    const x = p.x + nx * off;
    const y = p.y + ny * off;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.closePath();
}

function extrudeUp(shape: THREE.Shape, height: number, bevel: number, curveSegments: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, height - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  g.dispose();
  return m;
}

/** Unlit board paint: top colour on up-facing surfaces, wall colour on sides, light rim towards the light. */
function boardMaterial(top: string, wall: string, instanced = false): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: instanced ? 0xffffff : top, toneMapped: false });
  const wallColor = new THREE.Color(wall);
  const topColor = new THREE.Color(top);
  // Walls use a per-channel ratio of the top colour (instanced tiles carry their top colour per instance).
  const ratio = new THREE.Vector3(wallColor.r / topColor.r, wallColor.g / topColor.g, wallColor.b / topColor.b);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWall = { value: ratio };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBN = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBN;\nuniform vec3 uWall;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 n = normalize(vBN);
        float up = smoothstep(0.35, 0.95, n.y);
        vec3 c = mix(diffuseColor.rgb * uWall, diffuseColor.rgb, up);
        // Walls facing the camera (front) stay lighter than walls facing away.
        c = mix(c, diffuseColor.rgb, (1.0 - up) * smoothstep(0.2, 0.9, n.z) * 0.55);
        // Bevelled edges facing the upper-left catch a white rim.
        float rim = smoothstep(0.55, 0.85, dot(n, normalize(vec3(-0.45, 0.75, -0.45)))) * (1.0 - smoothstep(0.96, 1.0, n.y));
        c = mix(c, vec3(1.0), rim * 0.6);
        diffuseColor.rgb = c;`,
      );
  };
  m.customProgramCacheKey = () => `board-${top}-${wall}`;
  return m;
}


export class BoardRenderer {
  readonly group = new THREE.Group();
  private readonly flat = (color: string, opacity = 1) =>
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false });
  private readonly shadowMat = this.flat('#50342f', 0.42);
  private readonly cutMat = this.flat('#ffffff');
  private readonly pageInkMat = this.flat(PAPER.ink);
  private readonly pageMat = boardMaterial(PAPER.top, PAPER.side);
  private readonly pageTopMat = new THREE.MeshBasicMaterial({ map: paperTexture(), toneMapped: false });
  private readonly coverMats = new Map<Kind, { cover: THREE.Material; ink: THREE.Material }>();
  private meshes: THREE.Mesh[] = [];
  width = 0;
  height = 0;

  private cover(kind: Kind) {
    let m = this.coverMats.get(kind);
    if (!m) {
      const coverColor = NOTEBOOK_COVER_COLORS[kind];
      const c = new THREE.Color(coverColor);
      m = {
        cover: boardMaterial(coverColor, `#${c.clone().multiplyScalar(0.8).getHexString()}`),
        ink: this.flat(`#${c.clone().multiplyScalar(0.6).getHexString()}`),
      };
      this.coverMats.set(kind, m);
    }
    return m;
  }

  /** Flat rounded rectangle (or ring, when `hole` is given) lying at height y. */
  private flatRect(w: number, d: number, r: number, y: number, mat: THREE.Material, order: number, dx = 0, dz = 0): void {
    const s = new THREE.Shape();
    roundedRectPath(s, w, d, r);
    const g = new THREE.ShapeGeometry(s, 16);
    g.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(dx, y, dz);
    mesh.renderOrder = order;
    this.meshes.push(mesh);
    this.group.add(mesh);
  }

  build(width: number, height: number, kind: Kind = 'garden'): void {
    this.clear();
    this.width = width;
    this.height = height;
    const W = width + BOARD.padding * 2;
    const D = height + BOARD.padding * 2;
    const cm = this.cover(kind);

    // Cover: a coloured board behind the page, offset upward for the spiral.
    const cw = W + COVER.x * 2;
    const cd = D + COVER.top + COVER.bottom;
    const cz = (COVER.bottom - COVER.top) / 2;
    const cy = -PAGE.thick - 0.004;
    const cs = new THREE.Shape();
    roundedRectPath(cs, cw, cd, COVER.radius);
    const coverGeom = extrudeUp(cs, COVER.thick, 0.02, 10);
    coverGeom.translate(0, cy - COVER.thick, cz);
    this.add(coverGeom, cm.cover);
    // Sticker edge around the whole notebook.
    const by = cy - COVER.thick - 0.002;
    const c2 = STICK.cut * 2;
    this.flatRect(cw + c2, cd + c2, COVER.radius + STICK.cut, by - 0.003, this.shadowMat, -7, 0, cz + STICK.shadowZ);
    this.flatRect(cw + c2, cd + c2, COVER.radius + STICK.cut, by - 0.002, this.cutMat, -6.8, 0, cz);
    this.flatRect(cw + STICK.ink * 2, cd + STICK.ink * 2, COVER.radius + STICK.ink, by - 0.001, cm.ink, -6.5, 0, cz);

    // Page block: paper with a little thickness, a warm ink line where it meets the cover.
    const seed = (width * 7.13 + height * 3.71) % 6.28;
    const inkShape = new THREE.Shape();
    paperPath(inkShape, W, D, PAGE.radius, seed, 0.025);
    const ink = new THREE.ShapeGeometry(inkShape).rotateX(-Math.PI / 2);
    const inkMesh = new THREE.Mesh(ink, this.pageInkMat);
    inkMesh.position.set(0, cy + 0.001, 0.012);
    inkMesh.renderOrder = -5;
    this.meshes.push(inkMesh);
    this.group.add(inkMesh);
    const ps = new THREE.Shape();
    paperPath(ps, W, D, PAGE.radius, seed);
    const pageGeom = extrudeUp(ps, PAGE.thick, 0.012, 6);
    pageGeom.translate(0, -PAGE.thick, 0);
    this.add(pageGeom, this.pageMat);

    // Printed top: graph grid aligned to the cells.
    const tg = new THREE.ShapeGeometry(ps, 6);
    const uv = tg.attributes.uv as THREE.BufferAttribute;
    const tp = tg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, tp.getX(i) + 0.5 + (width % 2) * 0.5, tp.getY(i) + 0.5 + (height % 2) * 0.5);
    tg.rotateX(-Math.PI / 2);
    const top = new THREE.Mesh(tg, this.pageTopMat);
    top.position.y = 0.001;
    this.meshes.push(top);
    this.group.add(top);

  }

  private add(g: THREE.BufferGeometry, mat: THREE.Material): void {
    const mesh = new THREE.Mesh(g, mat);
    this.meshes.push(mesh);
    this.group.add(mesh);
  }

  clear(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      this.group.remove(m);
    }
    this.meshes = [];
  }
}
