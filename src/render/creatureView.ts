import * as THREE from 'three';
import { ArrowDef, DX, DY, dirBetween } from '../core/types';
import { TILE_TOP } from './boardRenderer';
import { Expression, ORDER, createAccessories, createFaceGeometry, getBodyMaterial, getFaceMaterial, getOutlineMaterial, inkFor, lookFrame, setFaceFrame } from './characters';
import { BODY_STYLE, CREATURE, CreatureBodyGeometry, Centerline, HEAD_TOP, Sample, headSurfaceHeight } from './creatureGeometry';

export function cellToWorld(x: number, y: number, width: number, height: number): { x: number; z: number } {
  return { x: x - (width - 1) / 2, z: y - (height - 1) / 2 };
}

type Mood = 'idle' | 'happy' | 'worried' | 'angry';

let shadowMaterial: THREE.MeshBasicMaterial | null = null;
function getShadowMaterial(): THREE.MeshBasicMaterial {
  if (!shadowMaterial) {
    shadowMaterial = new THREE.MeshBasicMaterial({
      color: '#6b4239',
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  }
  return shadowMaterial;
}

/**
 * One creature: a single seamless body mesh, a soft contact shadow, and a
 * face riding on the head end. The face is always upright on screen; the
 * direction of travel is shown by where the head is and where the eyes look.
 */
/** Face size on pencils relative to creatures (eyes only, no ears). */
const PENCIL_FACE_SCALE = 0.74;
const TIP_FLASH_SECONDS = 0.24;
export const INACTIVE_GHOST_OPACITY = 0.2;

export class CreatureView {
  readonly group = new THREE.Group();
  readonly line: Centerline;
  readonly body: CreatureBodyGeometry;
  readonly bodyMesh: THREE.Mesh;
  private readonly shadowMesh: THREE.Mesh;
  private readonly bodyRoot = new THREE.Group();
  private readonly face = new THREE.Group();
  private readonly faceGeom: THREE.PlaneGeometry;
  private readonly faceMesh: THREE.Mesh;
  /** Second face, on the back tip of a double-headed pencil. */
  private readonly tailFace: THREE.Group | null = null;
  private readonly tailFaceGeom: THREE.PlaneGeometry | null = null;
  private tailFrame: Expression | null = null;
  private readonly tailLook: Expression | null = null;
  offset = 0;
  private readonly tmp: Sample = { x: 0, z: 0, tx: 0, tz: 0 };
  private highlight: THREE.MeshBasicMaterial | null = null;
  private readonly baseColor = new THREE.Color();
  private tipFlashLeft = 0;
  private readonly barrelWidth: number;
  private readonly barrelHeight: number;

  // Cosmetic idle life; never touches footprint or collisions.
  private mood: Mood = 'idle';
  private moodTimer = 0;
  private frame: Expression | null = null;
  private readonly look: Expression;
  private blinkIn: number;
  private blinkLeft = 0;
  private glanceIn: number;
  private glanceLeft = 0;
  private readonly phase: number;
  /** Extra height squash (bump / crawl ripple). */
  squash = 0;
  /** Jelly spring: + = squashed (lower, wider), - = stretched (taller, narrower). */
  private jelly = 0;
  private jellyV = 0;

  private readonly barrelMaterial: THREE.MeshBasicMaterial;
  private readonly ghostMaterials = new Map<THREE.Material, number>();

  constructor(readonly def: ArrowDef, boardW: number, boardH: number, slender = false) {
    this.barrelWidth = slender ? 0.72 : 1;
    this.barrelHeight = slender ? 0.77 : 1;
    this.bodyRoot.scale.y = this.barrelHeight;
    const pts = def.cells.map((c) => cellToWorld(c.x, c.y, boardW, boardH));
    const double = !!def.double;
    // A double-headed pencil is symmetric: its back tip reaches as far as its nose.
    this.line = new Centerline(pts, double ? CREATURE.noseExt : CREATURE.tailExt);
    this.body = new CreatureBodyGeometry(this.line, double, slender ? 0.62 : 1);
    this.body.widthScale = this.barrelWidth;
    const paint = getBodyMaterial(def.color);
    const mark = def.ghostMark;
    this.barrelMaterial = mark === undefined ? paint : paint.clone();
    if (mark !== undefined) {
      this.barrelMaterial.onBeforeCompile = (shader, renderer) => {
        paint.onBeforeCompile(shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace(
          'diffuseColor.rgb = col * diffuseColor.rgb;',
          `float spacing = 0.34 - 0.04 * float(${mark} - 1);
           vec2 repeatUV = vec2(vPU.x / spacing, (vPU.y - 0.5) / 0.19);
           repeatUV.x += 0.5 * mod(floor(repeatUV.y + 0.5), 2.0);
           vec2 point = abs(fract(repeatUV + 0.5) - 0.5) * vec2(4.4, 3.1);
           float edge = max(point.x, point.y) + 2.4 * min(point.x, point.y);
           float motif = 1.0 - smoothstep(0.84, 1.02, edge);
           if (z > 1.5 && z < 2.5) col = mix(col, vec3(1.0, 0.93, 0.72), motif * 0.94);
           diffuseColor.rgb = col * diffuseColor.rgb;`,
        );
      };
      this.barrelMaterial.customProgramCacheKey = () => `ghost-stars-${mark}`;
      this.barrelMaterial.userData.side = paint.userData.side;
    }
    this.bodyMesh = new THREE.Mesh(this.body.geometry, this.barrelMaterial);
    this.bodyMesh.frustumCulled = false; // deforms while moving
    this.bodyMesh.renderOrder = ORDER.body;
    this.addOutline(this.bodyRoot, this.body.geometry, true);
    this.bodyRoot.add(this.bodyMesh);

    this.shadowMesh = new THREE.Mesh(this.body.shadow, getShadowMaterial());
    this.shadowMesh.frustumCulled = false;
    this.shadowMesh.renderOrder = -1;
    this.group.add(this.shadowMesh);

    // Face conforms to the head's rounded top. In head space the travel
    // direction is (DX, DY); behind the cap centre the head is a straight
    // extrusion, ahead of it a surface of revolution.
    const tx = DX[def.dir];
    const tz = DY[def.dir];
    const pencil = (BODY_STYLE as string) === 'pencil';
    // Pencil faces are smaller (thinner body) and follow the round barrel.
    const fs = pencil ? PENCIL_FACE_SCALE * (slender ? 0.82 : 1) : 1;
    const makeFaceGeom = (fx: number, fz: number) => {
      const g = createFaceGeometry((x, z) => {
        const along = x * fx + z * fz;
        const lateral = Math.abs(-x * fz + z * fx);
        if (pencil) return headSurfaceHeight(lateral * fs / this.barrelWidth);
        const rho = along > 0 ? Math.hypot(along, lateral) : lateral;
        return headSurfaceHeight(rho);
      });
      if (pencil) g.scale(fs, 1, fs);
      return g;
    };
    this.faceGeom = makeFaceGeom(tx, tz);
    this.faceMesh = new THREE.Mesh(this.faceGeom, getFaceMaterial());
    this.faceMesh.renderOrder = ORDER.face;
    this.faceMesh.frustumCulled = false;
    this.face.add(this.faceMesh);
    if (!pencil) {
      const acc = createAccessories(def.color);
      if (acc) {
        acc.frustumCulled = false;
        acc.renderOrder = ORDER.body;
        this.addOutline(this.face, acc.geometry);
        this.face.add(acc);
      }
    }
    this.bodyRoot.add(this.face);
    if (double) {
      // The back tip gets its own face, looking the way that end would go.
      const back = dirBetween(def.cells[1], def.cells[0]);
      this.tailFaceGeom = makeFaceGeom(DX[back], DY[back]);
      const m = new THREE.Mesh(this.tailFaceGeom, getFaceMaterial());
      m.renderOrder = ORDER.face;
      m.frustumCulled = false;
      this.tailFace = new THREE.Group();
      this.tailFace.add(m);
      this.bodyRoot.add(this.tailFace);
      this.tailLook = lookFrame(back);
    }
    this.group.add(this.bodyRoot);
    this.group.position.y = TILE_TOP;
    this.bodyMesh.userData.arrowId = def.id;

    this.look = lookFrame(def.dir);
    this.phase = (def.id * 1.618) % (Math.PI * 2);
    this.blinkIn = 1 + ((def.id * 0.73) % 3.5);
    this.glanceIn = 2.5 + ((def.id * 1.37) % 5);
    this.setFrame(this.look);
    this.setOffset(0);
    this.prepareGhostMaterials();
  }

  /** Sticker look: white die-cut margin and a deeper-shade ink line around the silhouette. */
  private addOutline(parent: THREE.Object3D, geometry: THREE.BufferGeometry, raised = false): void {
    const kinds = raised ? (['edge', 'cut', 'ink'] as const) : (['cut', 'ink'] as const);
    for (const kind of kinds) {
      const shell = new THREE.Mesh(geometry, getOutlineMaterial(kind, inkFor(this.def.color), this.barrelWidth));
      shell.renderOrder = ORDER[kind];
      shell.frustumCulled = false;
      parent.add(shell);
    }
  }

  setOffset(o: number): void {
    this.offset = o;
    this.body.update(o);
    const t = this.line.sample(o + this.body.headCenterU, this.tmp);
    this.face.position.set(t.x, 0, t.z);
    if (this.tailFace) {
      const b = this.line.sample(o + this.body.tailCenterU, this.tmp);
      this.tailFace.position.set(b.x, 0, b.z);
    }
  }

  private setFrame(f: Expression): void {
    if (f !== this.frame) {
      this.frame = f;
      setFaceFrame(this.faceGeom, this.def.color, f);
    }
    if (this.tailFaceGeom) {
      // The back face looks its own way when the front one looks ahead.
      const tf = f === this.look && this.tailLook ? this.tailLook : f;
      if (tf !== this.tailFrame) {
        this.tailFrame = tf;
        setFaceFrame(this.tailFaceGeom, this.def.color, tf);
      }
    }
  }

  setMood(m: Mood, duration = 0): void {
    this.mood = m;
    this.moodTimer = duration;
  }

  /**
   * A gentle jelly wobble: `peak` is roughly the first squash (0.07 = 7%
   * lower). Volume is kept: the body widens a little as it squashes.
   */
  jiggle(peak: number): void {
    this.jellyV += peak * 14;
  }

  flashTip(): void {
    this.tipFlashLeft = TIP_FLASH_SECONDS;
    this.body.setTipLight(1);
  }

  private stepJelly(dt: number): void {
    if (this.jelly === 0 && this.jellyV === 0) return;
    // Damped spring (~2.3 Hz), integrated in small steps for stability.
    const n = Math.ceil(dt / (1 / 120));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.jellyV += (-210 * this.jelly - 13 * this.jellyV) * h;
      this.jelly += this.jellyV * h;
    }
    if (Math.abs(this.jelly) < 1e-4 && Math.abs(this.jellyV) < 1e-3) this.jelly = this.jellyV = 0;
    this.body.widthScale = this.barrelWidth * (1 + this.jelly * 0.55);
    this.body.update(this.offset);
  }

  updateIdle(dt: number, time: number): void {
    this.stepJelly(dt);
    if (this.tipFlashLeft > 0) {
      this.tipFlashLeft = Math.max(0, this.tipFlashLeft - dt);
      this.body.setTipLight(Math.min(1, this.tipFlashLeft / 0.17));
    }
    if (this.moodTimer > 0) {
      this.moodTimer -= dt;
      if (this.moodTimer <= 0) this.mood = 'idle';
    }
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      this.blinkLeft = 0.13;
      this.blinkIn = 2.4 + Math.random() * 3.5;
    }
    if (this.blinkLeft > 0) this.blinkLeft -= dt;
    this.glanceIn -= dt;
    if (this.glanceIn <= 0) {
      this.glanceLeft = 0.7 + Math.random() * 0.7;
      this.glanceIn = 3.5 + Math.random() * 5;
    }
    if (this.glanceLeft > 0) this.glanceLeft -= dt;

    let f: Expression;
    if (this.mood !== 'idle') f = this.mood;
    else if (this.blinkLeft > 0) f = 'blink';
    else if (this.glanceLeft > 0) f = 'center';
    else f = this.look; // eyes look the way the creature will move
    this.setFrame(f);

    const breathe = 1 + 0.03 * Math.sin(time * 2.3 + this.phase);
    this.bodyRoot.scale.y = this.barrelHeight * breathe * (1 - this.squash) * (1 - this.jelly);
  }

  setGhostOpacity(alpha: number): void {
    if (this.def.ghostFrom === undefined) return;
    for (const [material, opacity] of this.ghostMaterials) material.opacity = opacity * alpha;
    if (this.highlight) this.highlight.opacity = this.barrelMaterial.opacity;
  }

  private prepareGhostMaterials(): void {
    if (this.def.ghostFrom === undefined) return;
    this.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
      const original: THREE.Material = object.material;
      const own = original === this.barrelMaterial ? original : original.clone();
      own.onBeforeCompile = original.onBeforeCompile;
      own.customProgramCacheKey = original.customProgramCacheKey;
      own.transparent = true;
      this.ghostMaterials.set(own, own.opacity);
      object.material = own;
    });
    this.setGhostOpacity(INACTIVE_GHOST_OPACITY);
  }

  setHighlight(amount: number): void {
    if (amount <= 0) {
      if (this.highlight) {
        this.bodyMesh.material = this.barrelMaterial;
        this.highlight.dispose();
        this.highlight = null;
      }
      return;
    }
    if (!this.highlight) {
      const base = this.barrelMaterial;
      this.highlight = base.clone();
      this.highlight.onBeforeCompile = base.onBeforeCompile;
      this.highlight.customProgramCacheKey = base.customProgramCacheKey;
      this.highlight.userData.side = base.userData.side;
      this.baseColor.copy(base.color);
      this.bodyMesh.material = this.highlight;
    }
    this.highlight.color.copy(this.baseColor).multiplyScalar(1 + amount * 0.5);
  }

  /** Face point of a tip: 0 = the head, 1 = a double-headed pencil's back tip. */
  tipPoint(end: 0 | 1, out: THREE.Vector3): THREE.Vector3 {
    const f = end === 1 && this.tailFace ? this.tailFace : this.face;
    return out.set(f.position.x, this.group.position.y + HEAD_TOP, f.position.z);
  }

  /**
   * The very point of tip `end` (0 = nose, 1 = a double-headed pencil's back
   * tip), board-local, where the body's swept outline ends.
   */
  pointOf(end: 0 | 1, out: THREE.Vector3): THREE.Vector3 {
    const t = this.line.sample(this.offset + (end === 1 ? 0 : this.body.length), this.tmp);
    return out.set(t.x + this.group.position.x, this.group.position.y + CREATURE.height * this.bodyHeightScale * 0.5, t.z + this.group.position.z);
  }

  /** A point on the body at arc fraction `f` (0 = back end, 1 = nose), board-local. */
  bodyPoint(f: number, out: THREE.Vector3): THREE.Vector3 {
    const t = this.line.sample(this.offset + this.body.length * f, this.tmp);
    return out.set(t.x + this.group.position.x, this.group.position.y + CREATURE.height, t.z + this.group.position.z);
  }

  get bodyHeightScale(): number {
    return this.group.scale.y * this.bodyRoot.scale.y;
  }

  midpoint(out: THREE.Vector3): THREE.Vector3 {
    const t = this.line.sample(this.offset + this.body.length * 0.5, this.tmp);
    return out.set(t.x, this.group.position.y + CREATURE.height, t.z);
  }

  dispose(): void {
    this.setHighlight(0);
    for (const material of this.ghostMaterials.keys()) if (material !== this.barrelMaterial) material.dispose();
    if (this.barrelMaterial !== getBodyMaterial(this.def.color)) this.barrelMaterial.dispose();
    this.body.dispose();
    this.faceGeom.dispose();
    this.tailFaceGeom?.dispose();
    this.group.removeFromParent();
  }
}
