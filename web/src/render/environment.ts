import { THEMES, Theme } from '../config';

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Ctx = CanvasRenderingContext2D;

interface Desk {
  /** Wood tones: light, base. */
  wood: [string, string];
  /** Accent used on a book spine, to vary each world a little. */
  accent: string;
}

/** Each world is the same cozy desk with a slightly different wood and accent. */
const DESKS: Record<Theme['kind'], Desk> = {
  garden: { wood: ['#f6cfa6', '#efbf92'], accent: '#7cc3b8' },
  desert: { wood: ['#f8d6ae', '#f1c696'], accent: '#e8795f' },
  lavender: { wood: ['#f3d2b4', '#eac09f'], accent: '#9b88dc' },
  snow: { wood: ['#f1dccb', '#e7cbb4'], accent: '#5f9be0' },
  autumn: { wood: ['#f2c393', '#e8ae78'], accent: '#e2a43f' },
  tropical: { wood: ['#f7d8b0', '#efc797'], accent: '#45c08a' },
  underwater: { wood: ['#eed3bd', '#e3bfa4'], accent: '#3a6fb8' },
};

/**
 * Plain wood behind the transparent WebGL canvas. The real desk (surface and
 * modelled props with shadows) is 3D, in DeskScene; this only fills the
 * screen while loading and between frames. Two canvases cross-fade.
 */
export class Environment {
  private readonly canvases: HTMLCanvasElement[];
  private front = 0;
  private index = -1;
  private rect: Rect | null = null;

  constructor(a: HTMLCanvasElement, b: HTMLCanvasElement) {
    this.canvases = [a, b];
  }

  get theme(): Theme {
    return THEMES[Math.max(0, this.index)];
  }

  show(index: number, immediate: boolean): void {
    if (index === this.index) return;
    this.index = index;
    if (immediate) {
      this.draw(this.canvases[this.front]);
      this.canvases[this.front].style.opacity = '1';
      this.canvases[1 - this.front].style.opacity = '0';
      return;
    }
    const next = 1 - this.front;
    this.draw(this.canvases[next]);
    this.canvases[next].style.opacity = '1';
    this.canvases[this.front].style.opacity = '0';
    this.front = next;
  }

  /** Called whenever the board's screen rectangle changes. */
  layout(rect: Rect): void {
    const r = this.rect;
    if (r && Math.abs(r.left - rect.left) < 1 && Math.abs(r.top - rect.top) < 1 && Math.abs(r.right - rect.right) < 1 && Math.abs(r.bottom - rect.bottom) < 1) return;
    this.rect = rect;
    if (this.index >= 0) this.draw(this.canvases[this.front]);
  }

  private draw(c: HTMLCanvasElement): void {
    const desk = DESKS[this.theme.kind];
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth;
    const H = window.innerHeight;
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    drawWood(ctx, W, H, desk);

    // Warm light from the top-left, gentle darkening towards the edges.
    const light = ctx.createRadialGradient(W * 0.3, H * 0.15, 0, W * 0.3, H * 0.15, Math.max(W, H) * 0.9);
    light.addColorStop(0, 'rgba(255,240,220,0.18)');
    light.addColorStop(1, 'rgba(90,50,30,0.14)');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, W, H);
  }
}

// ---------------------------------------------------------------- desk

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function drawWood(ctx: Ctx, W: number, H: number, desk: Desk): void {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, desk.wood[0]);
  g.addColorStop(1, desk.wood[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const r = rng(7);
  // Planks: long horizontal boards with faint seams.
  const plank = Math.max(90, H / 6);
  for (let y = plank * 0.6; y < H; y += plank) {
    ctx.fillStyle = 'rgba(120,70,40,0.07)';
    ctx.fillRect(0, y, W, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(0, y + 2, W, 1.5);
  }
  // Grain: soft wavy streaks.
  ctx.lineCap = 'round';
  for (let i = 0; i < Math.round(H / 9); i++) {
    const y = r() * H;
    const x0 = r() * W * 0.8 - W * 0.1;
    const len = W * (0.2 + r() * 0.5);
    ctx.strokeStyle = r() < 0.5 ? `rgba(160,95,55,${0.05 + r() * 0.06})` : `rgba(255,245,230,${0.08 + r() * 0.08})`;
    ctx.lineWidth = 1 + r() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    const a = 2 + r() * 4;
    ctx.bezierCurveTo(x0 + len * 0.3, y - a, x0 + len * 0.6, y + a, x0 + len, y);
    ctx.stroke();
  }
}
