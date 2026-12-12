import { PALETTE } from '../config';

/**
 * Full-screen win confetti made of mini stickers (hearts, stars, dots, squares
 * and squiggles in the creature colours, each with the plum ink line and a
 * white die-cut edge) that appear scattered across the upper part of the
 * screen, so the celebration is visible straight away, then drift down like
 * light leaves: each fades in at its own moment, falls slowly while it swings
 * side to side, rocks with the swing and turns over, then fades out. Sprites are pre-rendered once; the canvas only runs while pieces
 * are alive.
 *
 * After the burst, a light drizzle keeps falling from the top edge for as
 * long as the win card stays open (startDrizzle / stopDrizzle), so a player
 * who lingers never looks at an empty screen.
 */

type Shape = 'heart' | 'star' | 'dot' | 'square' | 'squiggle' | 'tri';
const SHAPES: Shape[] = ['heart', 'star', 'dot', 'square', 'squiggle', 'tri', 'heart', 'star'];
const INK = '#6b4239';
const SPRITE = 40; // CSS px of the sprite canvas (art is ~26px)

interface Piece {
  img: HTMLCanvasElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  flip: number;
  vflip: number;
  sway: number;
  size: number;
  delay: number;
  /** Settled falling speed (px/s). */
  fall: number;
  /** Swing amplitude (px) and frequency (rad/s). */
  swayAmp: number;
  swayFreq: number;
  /** Seconds since it appeared, and how long it lives before fading out. */
  age: number;
  life: number;
  /** Part of the steady drizzle (fades away quickly when it stops). */
  drizzle?: boolean;
}

/** Drizzle: pieces per second per 1000 px of screen width (about 0.8/s on a phone, 2/s on a wide desktop): a handful on screen at once. */
const DRIZZLE_PER_1000PX = 1.4;
/** Seconds after the burst before the drizzle takes over. */
const DRIZZLE_DELAY = 1.6;

function path(c: CanvasRenderingContext2D, shape: Shape): void {
  c.beginPath();
  switch (shape) {
    case 'heart':
      c.moveTo(0, 9);
      c.bezierCurveTo(-13, 1, -11, -11, 0, -5);
      c.bezierCurveTo(11, -11, 13, 1, 0, 9);
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 ? 5 : 11;
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.closePath();
      break;
    case 'dot':
      c.arc(0, 0, 8, 0, Math.PI * 2);
      break;
    case 'square':
      c.roundRect(-8, -8, 16, 16, 4);
      break;
    case 'tri':
      c.moveTo(0, -10);
      c.lineTo(10, 8);
      c.lineTo(-10, 8);
      c.closePath();
      break;
    case 'squiggle':
      c.moveTo(-12, 2);
      c.bezierCurveTo(-8, -8, -2, -8, 0, 0);
      c.bezierCurveTo(2, 8, 8, 8, 12, -2);
      break;
  }
}

function makeSprite(shape: Shape, color: string, dpr: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = Math.ceil(SPRITE * dpr);
  const c = cv.getContext('2d')!;
  c.setTransform(dpr, 0, 0, dpr, (SPRITE / 2) * dpr, (SPRITE / 2) * dpr);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  path(c, shape);
  if (shape === 'squiggle') {
    c.strokeStyle = '#ffffff';
    c.lineWidth = 13;
    c.stroke();
    c.strokeStyle = INK;
    c.lineWidth = 9;
    c.stroke();
    c.strokeStyle = color;
    c.lineWidth = 5;
    c.stroke();
    return cv;
  }
  c.strokeStyle = '#ffffff';
  c.lineWidth = 8;
  c.stroke();
  c.strokeStyle = INK;
  c.lineWidth = 3.4;
  c.stroke();
  c.fillStyle = color;
  c.fill();
  // Little gloss, like the HUD stickers.
  c.fillStyle = 'rgba(255,255,255,0.45)';
  c.beginPath();
  c.ellipse(-3, -4, 3, 1.8, -0.6, 0, Math.PI * 2);
  c.fill();
  return cv;
}

export class StickerConfetti {
  private readonly ctx: CanvasRenderingContext2D;
  private sprites: HTMLCanvasElement[] = [];
  private pieces: Piece[] = [];
  private raf = 0;
  private last = 0;
  private t = 0;
  private dpr = 1;
  private drizzling = false;
  /** Countdown to the next drizzle piece (negative values carry over). */
  private drizzleIn = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  private ensureSprites(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.sprites.length && dpr === this.dpr) return;
    this.dpr = dpr;
    this.sprites = [];
    const colors = [...PALETTE, '#ffffff'];
    for (const shape of SHAPES) for (const col of colors) this.sprites.push(makeSprite(shape, col, dpr));
  }

  private resize(): { W: number; H: number } {
    const W = window.innerWidth;
    const H = window.innerHeight;
    this.canvas.width = Math.round(W * this.dpr);
    this.canvas.height = Math.round(H * this.dpr);
    return { W, H };
  }

  /** intensity 0..1 (e.g. hearts kept / max). */
  burst(intensity = 1): void {
    this.ensureSprites();
    const { W, H } = this.resize();
    const area = Math.min(1.6, Math.max(0.6, (W * H) / (900 * 700)));
    // Build It Up's range: ~24 on phones up to ~38 on big screens.
    const n = Math.round((18 + 12 * intensity) * Math.min(1.25, area));
    const pick = () => this.sprites[(Math.random() * this.sprites.length) | 0];
    // Scattered over the screen (top 3%..70%), each piece fading in at its
    // own moment within the first ~0.7 s.
    const count = n;
    for (let i = 0; i < count; i++) {
      // Stratified x so the whole width is covered without clumps.
      const x = W * (0.03 + 0.94 * ((i + Math.random()) / count));
      const y = H * (0.03 + Math.random() * 0.67);
      const p = this.piece(pick(), x, y, (Math.random() - 0.5) * 30, 15 + Math.random() * 30, Math.random() * 0.75);
      p.fall = (55 + Math.random() * 55) * Math.max(0.8, H / 800);
      p.life = 2.1 + Math.random() * 0.9;
      this.pieces.push(p);
    }
    // Shuffle so neighbours in x don't start in sequence.
    for (let i = this.pieces.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [this.pieces[i], this.pieces[j]] = [this.pieces[j], this.pieces[i]];
    }
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  /**
   * Keep a few stickers falling from the top until stopDrizzle(). Skipped
   * for players who prefer reduced motion (the burst stays as it was).
   */
  startDrizzle(): void {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    this.ensureSprites();
    this.drizzling = true;
    this.drizzleIn = DRIZZLE_DELAY;
    if (!this.raf) {
      this.resize();
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  /** The win card is closing: no new pieces, and the drizzle on screen fades out quickly. */
  stopDrizzle(): void {
    this.drizzling = false;
    for (const p of this.pieces) if (p.drizzle) p.life = Math.min(p.life, p.age + 0.35);
  }

  private spawnDrizzle(W: number, H: number): void {
    const p = this.piece(this.sprites[(Math.random() * this.sprites.length) | 0], W * (0.02 + Math.random() * 0.96), -24, (Math.random() - 0.5) * 20, 30, 0);
    // A touch slower and smaller than the burst: background, not a second celebration.
    p.fall = (45 + Math.random() * 40) * Math.max(0.8, H / 800);
    p.size = 0.8 + Math.random() * 0.45;
    p.life = 60;
    p.drizzle = true;
    this.pieces.push(p);
  }

  private piece(img: HTMLCanvasElement, x: number, y: number, vx: number, vy: number, delay: number): Piece {
    return {
      img,
      x,
      y,
      vx,
      vy,
      rot: (Math.random() - 0.5) * 1.2,
      vr: (Math.random() - 0.5) * 0.6,
      flip: Math.random() * Math.PI * 2,
      vflip: 1.4 + Math.random() * 2.2,
      sway: Math.random() * Math.PI * 2,
      size: 0.9 + Math.random() * 0.6,
      delay,
      fall: 110,
      swayAmp: 25 + Math.random() * 45,
      swayFreq: 1.3 + Math.random() * 1.1,
      age: 0,
      life: 2.5,
    };
  }

  private readonly tick = (now: number): void => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.t += dt;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (this.canvas.width !== Math.round(W * this.dpr) || this.canvas.height !== Math.round(H * this.dpr)) this.resize();
    if (this.drizzling) {
      this.drizzleIn -= dt;
      while (this.drizzleIn <= 0) {
        this.spawnDrizzle(W, H);
        // Irregular gaps around the average rate, so it never looks metronomic.
        this.drizzleIn += (0.5 + Math.random()) * (1000 / Math.max(320, W)) / DRIZZLE_PER_1000PX;
      }
    }
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const keep: Piece[] = [];
    for (const p of this.pieces) {
      if (p.delay > 0) {
        p.delay -= dt;
        keep.push(p);
        continue;
      }
      // Leaf fall: ease toward a slow falling speed; swing side to side like
      // a pendulum, dipping faster through the middle of each swing and
      // rocking in the direction it swings, while slowly turning over.
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy += (p.fall - p.vy) * Math.min(1, dt * 1.5);
      p.vx *= Math.exp(-dt * 1.2);
      p.sway += dt * p.swayFreq;
      const swing = Math.cos(p.sway);
      p.x += (p.vx + swing * p.swayAmp * p.swayFreq) * dt;
      p.y += p.vy * (0.65 + 0.6 * Math.abs(swing)) * dt;
      p.rot += p.vr * dt;
      p.flip += p.vflip * dt;
      const rock = Math.sin(p.sway) * 0.55;
      if (p.y > H + 50 && p.vy > 0) continue;
      if (p.x < -80 || p.x > W + 80) continue;
      keep.push(p);
      const s = p.size * this.dpr;
      // Flutter: squash one axis as the sticker turns over.
      const f = Math.abs(Math.cos(p.flip)) * 0.85 + 0.15;
      // Fade in quickly, fade out over the last half second (drizzle: over its last 0.35 s once stopped).
      c.globalAlpha = Math.max(0, Math.min(1, p.age / 0.22, (p.life - p.age) / (p.drizzle ? 0.35 : 0.5)));
      // Pop in slightly small, settling to full size.
      const pop = 0.6 + 0.4 * Math.min(1, p.age / 0.25);
      c.setTransform(pop, 0, 0, pop, p.x * this.dpr, p.y * this.dpr);
      c.rotate(p.rot + rock);
      c.scale(s * f, s);
      c.drawImage(p.img, -SPRITE / 2, -SPRITE / 2, SPRITE, SPRITE);
    }
    c.globalAlpha = 1;
    this.pieces = keep;
    if (keep.length || this.drizzling) this.raf = requestAnimationFrame(this.tick);
    else this.clear();
  };

  clear(): void {
    this.drizzling = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.pieces = [];
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}
