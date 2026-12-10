import * as THREE from 'three';
import { Theme } from '../config';
import { BOARD } from './boardRenderer';
import type { CameraController } from './cameraController';

type Kind = Theme['kind'];

/** World units one wood texture tile spans (before the per-screen scale). */
const DESK_TILE = 9;

/** Desk surface height: just below the cutting mat. */
export const DESK_Y = -BOARD.thickness - 0.025;

interface DeskLook {
  /** Light natural wood, warm honey, soft peach. */
  wood: [string, string, string];
}

const LOOKS: Record<Kind, DeskLook> = {
  garden: { wood: ['#f8dcb6', '#f2c48f', '#f4c3a2'] },
  desert: { wood: ['#f8dab0', '#f0c287', '#f3bf98'] },
  lavender: { wood: ['#f5dcc0', '#eec59a', '#f0c2a8'] },
  snow: { wood: ['#f5e2cc', '#ecceaa', '#efcdb6'] },
  autumn: { wood: ['#f6d2a2', '#eeb779', '#f1b88f'] },
  tropical: { wood: ['#f8dcb2', '#f1c58c', '#f3c39c'] },
  underwater: { wood: ['#f3dcc4', '#eac7a2', '#eec4ac'] },
};

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const rgba = (c: THREE.Color, a: number) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${a})`;

const woodTextures = new Map<Kind, THREE.CanvasTexture>();
/**
 * Illustrated wood, generated once per world. Painted like a storybook desk
 * rather than a photo: wide planks in light wood, honey and peach tones;
 * large soft colour clouds; a handful of broad, blurred grain flows (with
 * the occasional cathedral arch) instead of many thin lines; a light
 * stipple for texture. Everything is drawn wrapped so the tile is seamless.
 */
function woodTexture(kind: Kind): THREE.CanvasTexture {
  let t = woodTextures.get(kind);
  if (t) return t;
  const [lightHex, honeyHex, peachHex] = LOOKS[kind].wood;
  const light = new THREE.Color(lightHex);
  const honey = new THREE.Color(honeyHex);
  const peach = new THREE.Color(peachHex);
  const deep = honey.clone().lerp(new THREE.Color('#b9733f'), 0.35);
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const r = rng(kind.length * 977 + 31);
  /** Run `draw` at the tile position and its wrapped copies. */
  const wrapped = (draw: (ox: number, oy: number) => void) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) draw(ox, oy);
  };

  // Planks: four wide boards, each its own gentle tone.
  const boards = 4;
  const bh = S / boards;
  const tones = [light.clone().lerp(honey, 0.35), honey.clone().lerp(light, 0.2), light.clone().lerp(peach, 0.45), honey.clone().lerp(peach, 0.3)];
  for (let i = 0; i < boards; i++) {
    x.fillStyle = `#${tones[i].getHexString()}`;
    x.fillRect(0, i * bh, S, bh);
  }
  // Blend neighbouring planks into each other so no hard tone step crosses
  // the screen (wrapped: the last plank blends into the first).
  const blend = bh * 0.45;
  for (let i = 0; i < boards; i++) {
    const y = i * bh;
    const above = tones[(i + boards - 1) % boards];
    const g = x.createLinearGradient(0, y - blend, 0, y + blend);
    g.addColorStop(0, rgba(above, 0));
    g.addColorStop(0.5, rgba(above, 0.5));
    g.addColorStop(0.5, rgba(tones[i], 0.5));
    g.addColorStop(1, rgba(tones[i], 0));
    x.fillStyle = g;
    for (const oy of i === 0 ? [0, S] : [0]) x.fillRect(0, y + oy - blend, S, blend * 2);
  }

  // Large, soft colour clouds (natural variation across the surface).
  // Each cloud is a radial gradient that fades fully to transparent at its
  // edge, so it is soft in every browser. (No canvas blur: Safari ignores the
  // 2D-context filter property, which left these as hard-edged patches.)
  for (let k = 0; k < 14; k++) {
    const cx = r() * S;
    const cy = r() * S;
    // The old 40px blur spread each ellipse: match that footprint.
    const rx = 120 + r() * 220 + 60;
    const ry = 40 + r() * 70 + 60;
    const col = [light, peach, honey, deep][Math.floor(r() * 4)];
    const a = col === deep ? 0.08 : 0.22;
    wrapped((ox, oy) => {
      x.save();
      x.translate(cx + ox, cy + oy);
      x.scale(rx / ry, 1);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, ry);
      g.addColorStop(0, rgba(col, a));
      g.addColorStop(0.45, rgba(col, a * 0.75));
      g.addColorStop(0.75, rgba(col, a * 0.3));
      g.addColorStop(1, rgba(col, 0));
      x.fillStyle = g;
      x.fillRect(-ry, -ry, ry * 2, ry * 2);
      x.restore();
    });
  }

  // Grain: a few broad, blurred flowing bands per plank.
  const flow = (u: number, y0: number, amp: number, ph: number) =>
    y0 + Math.sin((u / S) * Math.PI * 2 + ph) * amp + Math.sin((u / S) * Math.PI * 6 + ph * 1.3) * amp * 0.25;
  // Soft edges come from three passes per band (wide and faint, then
  // narrower and stronger) instead of a canvas blur.
  const softStroke = (col: THREE.Color, alpha: number, width: number) => {
    for (const [wk, ak] of [
      [1.7, 0.3],
      [1.25, 0.45],
      [0.8, 0.6],
    ]) {
      x.strokeStyle = rgba(col, alpha * ak);
      x.lineWidth = width * wk;
      x.stroke();
    }
  };
  x.save();
  x.lineCap = 'round';
  for (let i = 0; i < boards; i++) {
    const top = i * bh;
    for (let k = 0; k < 5; k++) {
      const y0 = top + bh * (0.15 + r() * 0.7);
      const amp = 4 + r() * 9;
      const ph = r() * Math.PI * 2;
      const dark = r() < 0.55;
      const col = dark ? deep : light.clone().lerp(new THREE.Color('#fff8ee'), 0.6);
      const alpha = dark ? 0.07 + r() * 0.05 : 0.16 + r() * 0.1;
      const width = 5 + r() * 10;
      x.beginPath();
      for (let u = -20; u <= S + 20; u += 12) {
        const yy = Math.min(top + bh - 8, Math.max(top + 8, flow(u, y0, amp, ph)));
        if (u === -20) x.moveTo(u, yy);
        else x.lineTo(u, yy);
      }
      softStroke(col, alpha, width);
    }
    // An occasional cathedral arch: nested soft loops.
    if (r() < 0.7) {
      const ax = r() * S;
      const ay = top + bh * (0.35 + r() * 0.3);
      const len = 140 + r() * 120;
      for (let q = 0; q < 4; q++) {
        const h = 10 + q * 9;
        for (const ox of [-S, 0, S]) {
          x.beginPath();
          x.moveTo(ax + ox - len - q * 30, ay - h);
          x.bezierCurveTo(ax + ox + len * 0.2, ay - h, ax + ox + len * 0.5 + q * 10, ay - h * 0.4, ax + ox + len * 0.5 + q * 10, ay);
          x.bezierCurveTo(ax + ox + len * 0.5 + q * 10, ay + h * 0.4, ax + ox + len * 0.2, ay + h, ax + ox - len - q * 30, ay + h);
          softStroke(deep, 0.06 - q * 0.01, 4);
        }
      }
    }
  }
  x.restore();

  // Plank seams: a soft shade with a light catch on the upper edge.
  for (let i = 0; i < boards; i++) {
    const y = i * bh;
    const sg = x.createLinearGradient(0, y - 5, 0, y + 7);
    sg.addColorStop(0, rgba(deep, 0));
    sg.addColorStop(0.45, rgba(deep, 0.05));
    sg.addColorStop(0.6, 'rgba(255,248,236,0.1)');
    sg.addColorStop(1, 'rgba(255,248,236,0)');
    x.fillStyle = sg;
    x.fillRect(0, y - 5, S, 12);
    if (i === 0) {
      x.fillStyle = sg;
      x.save();
      x.translate(0, S);
      x.fillRect(0, -5, S, 12);
      x.restore();
    }
  }

  // Illustrated stipple: sparse soft dots, light and dark.
  for (let k = 0; k < 2600; k++) {
    const px = r() * S;
    const py = r() * S;
    const dark = r() < 0.5;
    x.fillStyle = dark ? rgba(deep, 0.065 + r() * 0.045) : 'rgba(255,250,240,0.18)';
    x.beginPath();
    x.ellipse(px, py, 1 + r() * 2, 0.8 + r() * 1, 0, 0, Math.PI * 2);
    x.fill();
  }

  // Very fine tooth so flat areas don't look plastic.
  const img = x.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 5;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  x.putImageData(img, 0, 0);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  woodTextures.set(kind, t);
  return t;
}

/**
 * Ambient light over the whole desk, in screen space: a warm glow from the
 * upper-left, easing to a slightly deeper tone in the lower-right. Kept soft
 * so it reads as light, not as a gradient.
 */
function lightOverlay(): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        vec2 p = vUv;
        // distance from the upper-left light, with an elliptical falloff
        float d = length((p - vec2(-0.05, 1.08)) * vec2(0.9, 1.15));
        float glow = 1.0 - smoothstep(0.0, 1.25, d);
        float shade = smoothstep(0.75, 1.6, d);
        vec3 warm = vec3(1.0, 0.97, 0.9);
        vec3 deep = vec3(0.62, 0.38, 0.24);
        float a = glow * glow * 0.3 + shade * 0.12;
        vec3 col = mix(deep, warm, glow * glow * 0.3 / max(a, 1e-4));
        gl_FragColor = vec4(col, a);
      }`,
  });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  q.frustumCulled = false;
  q.renderOrder = 10;
  return q;
}

// ---------------------------------------------------------------- scene

/**
 * The table the board sits on: a plain illustrated wooden surface, nothing
 * else on it. Rendered once per layout or world change into a backdrop
 * texture, so it costs nothing per frame.
 */
export class DeskScene {
  readonly scene = new THREE.Scene();
  private readonly deskMat: THREE.MeshBasicMaterial;
  private readonly bakeCam = new THREE.OrthographicCamera();
  private target: THREE.WebGLRenderTarget | null = null;
  private dirty = true;
  private view = { w: 1, h: 1 };
  private readonly desk: THREE.Mesh;

  constructor() {
    this.deskMat = new THREE.MeshBasicMaterial({ map: woodTexture('garden') });
    const plane = new THREE.PlaneGeometry(80, 80);
    const uv = plane.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (80 / DESK_TILE), uv.getY(i) * (80 / DESK_TILE));
    const desk = new THREE.Mesh(plane, this.deskMat);
    desk.rotation.x = -Math.PI / 2;
    desk.position.y = DESK_Y;
    this.desk = desk;
    this.scene.add(desk);
    this.scene.add(lightOverlay());
  }

  setTheme(kind: Kind): void {
    this.deskMat.map = woodTexture(kind);
    this.deskMat.needsUpdate = true;
    this.dirty = true;
  }

  layout(cam: CameraController, W: number, H: number): void {
    this.view = { w: W, h: H };
    cam.targetCamera(this.bakeCam);
    // Keep the wood the same size relative to the screen whatever the board
    // zoom: one texture tile spans about the screen's long side (within
    // limits), so planks and grain look alike on every level and device.
    const tilePx = Math.min(1500, Math.max(760, Math.max(W, H) * 0.95));
    const s = (tilePx * cam.worldPerPixel()) / DESK_TILE;
    this.desk.scale.set(s, s, 1);
    this.dirty = true;
  }

  /** Re-renders the backdrop texture if layout or theme changed. Returns it when updated. */
  bakeIfDirty(renderer: THREE.WebGLRenderer): THREE.Texture | null {
    if (!this.dirty) return null;
    this.dirty = false;
    const dpr = Math.min(renderer.getPixelRatio(), 2);
    const w = Math.max(2, Math.round(this.view.w * dpr));
    const h = Math.max(2, Math.round(this.view.h * dpr));
    if (!this.target || this.target.width !== w || this.target.height !== h) {
      this.target?.dispose();
      this.target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace });
    }
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.bakeCam);
    renderer.setRenderTarget(prev);
    return this.target.texture;
  }
}
