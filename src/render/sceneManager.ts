import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LIGHT_DIR } from './light';

/**
 * Renderer, soft studio lighting and adaptive quality. The desk backdrop is baked by DeskScene.
 * Quality changes only affect pixel ratio and shadow resolution, never layout.
 */
export class SceneManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly key: THREE.DirectionalLight;
  private qualityLevel: number;
  private readonly maxDpr: number;
  private frameTimes: number[] = [];
  private lastQualityChange = 0;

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

    const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
    this.maxDpr = Math.min(window.devicePixelRatio || 1, coarse ? 2 : 2);
    // 2 = high, 1 = medium, 0 = low
    this.qualityLevel = coarse && (navigator.hardwareConcurrency || 4) <= 4 ? 1 : 2;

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



    this.applyQuality();
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
  }

  private applyQuality(): void {
    const dpr = [1, Math.min(this.maxDpr, 1.5), this.maxDpr][this.qualityLevel];
    this.renderer.setPixelRatio(dpr);
    const size = [512, 1024, 2048][this.qualityLevel];
    if (this.key.shadow.mapSize.x !== size) {
      this.key.shadow.mapSize.set(size, size);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null as unknown as THREE.WebGLRenderTarget;
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  /** Tracks frame times while animating; steps quality down if consistently slow. */
  trackFrame(dt: number, now: number): boolean {
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return false;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes.length = 0;
    if (avg > 1 / 45 && this.qualityLevel > 0 && now - this.lastQualityChange > 3) {
      this.qualityLevel--;
      this.lastQualityChange = now;
      this.applyQuality();
      return true;
    }
    return false;
  }

  /** Static backdrop behind everything (the baked desk). */
  setBackdrop(tex: THREE.Texture): void {
    this.scene.background = tex;
  }

  render(camera: THREE.Camera): void {
    this.renderer.render(this.scene, camera);
  }
}
