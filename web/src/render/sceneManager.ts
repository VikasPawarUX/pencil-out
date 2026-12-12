import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LIGHT_DIR } from './light';

const PIXEL_BUDGET = 3_500_000;
const QUALITY_SAMPLE_FRAMES = 40;
const QUALITY_SETTLE_SECONDS = 0.6;

/**
 * Renderer, soft studio lighting and adaptive quality. The desk backdrop is baked by DeskScene.
 * The drawing buffer is independent of the board's CSS size and layout.
 */
export class SceneManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly key: THREE.DirectionalLight;
  private targetDpr = 1;
  private motionFloorDpr = 1;
  private frameCount = 0;
  private frameTimeSum = 0;
  private lastMotionAt = -Infinity;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: true });
    // Transparent: the illustrated environment canvas shows through.
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Neutral tone mapping keeps the toy colours saturated while taming highlights.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    // Creatures use crisp analytic drop shadows; no shadow map needed.
    this.renderer.shadowMap.enabled = false;
    // PCF with a small radius: soft edge, but defined shape (PCFSoft was too blurry).
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Studio look: a soft procedural room environment for gentle reflections
    // and clearcoat sheen, a key light from the upper-left with soft shadows,
    // a cool fill from the opposite side and a little sky/ground bounce.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    this.scene.environmentIntensity = 0.25;
    room.dispose();
    pmrem.dispose();

    // Warm, soft illustration lighting: sky/desk bounce plus a gentle fill.
    const hemi = new THREE.HemisphereLight(0xfff6ea, 0xe6c3a0, 0.4);
    this.scene.add(hemi);
    this.scene.add(new THREE.AmbientLight(0xfff1e2, 0.06));

    this.key = new THREE.DirectionalLight(0xfff0dc, 0.8);
    this.key.position.copy(LIGHT_DIR).multiplyScalar(12);
    // Map shadows only exist in the baked desk backdrop (DeskScene).
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 4;
    this.key.shadow.intensity = 0.34;
    this.key.userData.dir = LIGHT_DIR.clone();
    this.scene.add(this.key);
    this.scene.add(this.key.target);

    const fill = new THREE.DirectionalLight(0xe8f4ff, 0.22);
    fill.position.set(6, 6, 8);
    this.scene.add(fill);
  }

  resize(w: number, h: number): void {
    // Phones can afford a higher density than larger viewports. Cap the
    // backing buffer by total pixels so landscape and tablets stay bounded.
    const compact = Math.min(w, h) <= 600 || matchMedia('(pointer: coarse)').matches;
    const budgetDpr = Math.sqrt(PIXEL_BUDGET / Math.max(1, w * h));
    const nativeDpr = window.devicePixelRatio || 1;
    // Give compact embedded views clean edges even if they report a 1× DPR.
    const preferredDpr = compact ? Math.max(1.5, nativeDpr) : nativeDpr;
    this.targetDpr = Math.min(preferredDpr, compact ? 3 : 2, Math.max(1, budgetDpr));
    this.motionFloorDpr = Math.min(this.targetDpr, compact ? 2 : 1);
    this.frameCount = 0;
    this.frameTimeSum = 0;
    this.renderer.setDrawingBufferSize(w, h, this.targetDpr);
  }

  /** Scale down only for sustained motion, then restore detail on the settled board. */
  updateQuality(moving: boolean, dt: number, now: number): boolean {
    const current = this.renderer.getPixelRatio();
    if (!moving) {
      if (now - this.lastMotionAt < QUALITY_SETTLE_SECONDS) return false;
      this.frameCount = 0;
      this.frameTimeSum = 0;
      if (current === this.targetDpr) return false;
      this.renderer.setPixelRatio(this.targetDpr);
      return true;
    }

    this.lastMotionAt = now;
    if (current <= this.motionFloorDpr || dt <= 0) return false;
    this.frameTimeSum += dt;
    this.frameCount++;
    if (this.frameCount < QUALITY_SAMPLE_FRAMES) return false;
    const average = this.frameTimeSum / this.frameCount;
    this.frameTimeSum = 0;
    this.frameCount = 0;
    if (average <= 1 / 42) return false;
    this.renderer.setPixelRatio(Math.max(this.motionFloorDpr, current - 0.5));
    return true;
  }

  /** Static backdrop behind everything (the baked desk). */
  setBackdrop(tex: THREE.Texture): void {
    this.scene.background = tex;
  }

  render(camera: THREE.Camera): void {
    this.renderer.render(this.scene, camera);
  }
}
