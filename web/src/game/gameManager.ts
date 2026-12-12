import { ghostLayoutErrors } from '../core/ghostLayout';
import * as THREE from 'three';
import { MAX_HEARTS, LEVEL_COUNT, PALETTE, THEMES, HINTS_PER_REWARD, HINT_IDLE_SECONDS } from '../config';
import { AudioManager } from '../audio/audioManager';
import { generateLevel } from '../core/generator';
import { solve } from '../core/solver';
import { boardPlacementErrors, tapedPortalConflicts } from '../core/boardLayout';
import { Cell, Dir, DX, DY, End, LevelData, TutorialMechanic } from '../core/types';
import { Move, groupOf, isRubberId, memberCheck, moveRoute, oriented, endsOf, tipDir } from '../core/moves';
import { PopInAnim, RubberBumpAnim, RubberView, TapePulseAnim, TapeView, tapePairs } from '../render/specialViews';
import { Platform } from '../platform/poki';
import {
  AnimationController,
  BumpAnim,
  DropInAnim,
  EscapeAnim,
  HoleEscapeAnim,
  ImpactAnim,
  HintPulseAnim,
  LevelTransitionAnim,
  ContactDentAnim,
  PencilTrailAnim,
} from '../render/animationController';
import { CreatureView, INACTIVE_GHOST_OPACITY, cellToWorld } from '../render/creatureView';
import { CREATURE } from '../render/creatureGeometry';
import { exitCells, PencilHoleView } from '../render/pencilHoles';
import { detectLanguage, isLangCode, setLanguage, t } from '../i18n';
import { inkFor } from '../render/characters';
import { Environment } from '../render/environment';
import { DeskScene } from '../render/deskScene';
import { BOARD, BoardRenderer, NOTEBOOK_COVER_COLORS } from '../render/boardRenderer';
import { CameraController } from '../render/cameraController';
import { SceneManager } from '../render/sceneManager';
import { SaveManager } from '../save/saveManager';
import { UIManager } from '../ui/uiManager';
import { InputManager } from './inputManager';
import { PuzzleState } from './puzzleState';
import { starsFor } from './rating';

/** Matches the boot fade of the desk canvases in index.html. */
const DESK_FADE_MS = 300;
/** Board rotation on the desk, in radians (~2°, counter-clockwise on screen). */
const BOARD_TWIST = 0.035;

const GUIDE_TEXT = { double: 'tipDouble', rubber: 'tipRubber', tape: 'tipTape', hole: 'tipHole', ghost: 'tipGhost' } as const;

type Phase = 'loading' | 'intro' | 'playing' | 'paused' | 'complete' | 'failed' | 'transition';


export class GameManager {
  readonly sceneMgr: SceneManager;
  readonly cam = new CameraController();
  readonly board = new BoardRenderer();
  readonly anim = new AnimationController();
  readonly audio = new AudioManager();
  readonly save: SaveManager;
  readonly platform = new Platform();
  readonly ui: UIManager;
  readonly env: Environment;
  private desk!: DeskScene;
  readonly input: InputManager;

  /** Holds board + arrows; scaled during level transitions. */
  readonly root = new THREE.Group();
  private readonly arrowLayer = new THREE.Group();
  views = new Map<number, CreatureView>();
  state: PuzzleState | null = null;
  /** The first level's data while the splash is up (before it is built). */
  private bootLevel: LevelData | null = null;
  level = 1;
  phase: Phase = 'loading';
  private pausedFrom: Phase = 'playing';

  private readonly levelCache = new Map<number, LevelData>();
  /** Arrows currently animating (ignore taps on them). */
  private readonly busy = new Set<number>();
  /** Cells swept by in-flight animations, so concurrent arrows never visually overlap. */
  private readonly reserved = new Map<number, number>();
  private pendingTap: { id: number; end: End } | null = null;
  private hint: { id: number; anims: HintPulseAnim[]; tape: TapePulseAnim | null } | null = null;
  /** Rubbers on the board, by id. */
  private readonly rubberViews = new Map<number, RubberView>();
  /** Masking tape on taped pairs. */
  private tapes: TapeView[] = [];
  /** Double-headed pencils whose view is currently built back to front (their last move led with the back tip). */
  private readonly flipped = new Set<number>();
  /** End the tutorial hand points at (double-headed pencils). */
  private handEnd: End = 0;
  /** End the hint hand points at. */
  private hintHandEnd: End = 0;
  /** A mechanic being introduced: its tip and hand stay until its pencils have left. */
  /** `told`: the guide's tip text has been shown (once per level; later steps only move the hand). */
  private guide: { mech: TutorialMechanic; ids: number[]; told?: boolean } | null = null;
  /** A rewarded ad for hints is in flight (blocks repeat presses). */
  private hintAdPending = false;
  /**
   * Seconds of actual play, tracked in the background: never shown during
   * play, shown as the completion time on the win card, kept as the save's
   * fastest clear, and never part of the stars. Runs only while the level is
   * interactive (not during intro/outro animations, pause, ads, open
   * overlays or a hidden tab) and stops when the last pencil escapes.
   */
  private playTime = 0;
  /** Seconds of play since the player last did anything (drives the hint badge reminder). */
  private idleTime = 0;
  private combo = 0;
  private bumpedThisLevel = false;
  private needsRender = true;
  private lastTime = 0;
  private elapsed = 0;
  private handArrow = -1;
  /** Pencil the hint hand is pointing at (-1 = none). */
  private hintHandArrow = -1;
  /** Level 2: the blocked pencil the "bump" tip points at (-1 = none). */
  private tipArrow = -1;
  private idleFrame = false;
  /** Dev-only: a hand-authored level (visual test scene) that restarts replay. */
  private holeViews: PencilHoleView[] = [];
  private customLevel: LevelData | null = null;
  /** The maze playtest's look (slim pencils, no trails). Not for the one-use holes playtest. */
  private readonly mazeStyle: boolean;
  /** One-use holes: the "each hole works once" tip shows once per level. */

  constructor(canvas: HTMLCanvasElement, private readonly mazeLevels?: readonly LevelData[], private readonly interactions = false, saveKey?: string) {
    this.mazeStyle = !!mazeLevels && !interactions && !mazeLevels.some((l) => l.oneUseHoles);
    this.save = new SaveManager(saveKey ?? (interactions ? 'pencilout.interactions-v8' : mazeLevels ? 'pencilout.maze-playtest' : undefined));
    this.sceneMgr = new SceneManager(canvas);
    this.sceneMgr.scene.add(this.root);
    // A subtle twist so the board sits casually on the desk, like the stickers.
    this.root.rotation.y = BOARD_TWIST;
    this.desk = new DeskScene();
    this.root.add(this.board.group, this.arrowLayer);

    this.env = new Environment(document.getElementById('env-a') as HTMLCanvasElement, document.getElementById('env-b') as HTMLCanvasElement);

    // The saved language, else the browser's (English when unsupported).
    const saved = this.save.data.language;
    setLanguage(isLangCode(saved) ? saved : detectLanguage());
    this.ui = new UIManager({
      pause: () => this.pause(),
      resume: () => this.resume(),
      restart: () => this.restart(),
      hint: () => void this.useHint(),
      next: () => void this.nextLevel(),
      replay: () => this.replay(),
      retry: () => void this.retryAfterFail(),
      toggleSound: () => this.toggleSound(),
      toggleMusic: () => this.toggleMusic(),
      panelSound: (open) => this.audio.uiPanel(open),
      selectionSound: () => this.audio.uiSelect(),
      setLanguage: (code) => {
        this.save.update({ language: code });
        setLanguage(code);
      },
      anyInput: () => this.onAnyInput(),
    });

    this.input = new InputManager(
      canvas,
      this.cam.camera,
      () => this.state?.grid ?? null,
      (id, at) => this.handleTap(id, at),
      () => this.onAnyInput(),
      (p) => this.root.worldToLocal(p),
    );

    this.platform.onAdStart = () => {
      this.audio.setAdPlaying(true);
      if (!this.platform.available) this.ui.setAdOverlay(true);
    };
    this.platform.onAdEnd = () => {
      this.audio.setAdPlaying(false);
      this.ui.setAdOverlay(false);
    };

    this.audio.setSound(this.save.data.sound);
    this.audio.setMusic(this.save.data.music);
    this.ui.setToggles(this.save.data.sound, this.save.data.music);

    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => {
      this.audio.setHidden(document.hidden);
      if (!document.hidden) this.lastTime = performance.now();
    });
    window.addEventListener('keydown', (e) => {
      // Poki: prevent page scrolling from game keys.
      if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
      if (e.key === 'Escape' || e.key === 'p') {
        if (this.phase === 'paused') this.resume();
        else this.pause();
      }
    });
  }

  private get lastLevel(): number {
    return this.mazeLevels?.length ?? LEVEL_COUNT;
  }

  async start(startLevel = this.save.data.currentLevel): Promise<void> {
    const sdkReady = this.platform.init();
    this.level = Math.min(this.lastLevel, Math.max(1, startLevel));
    // Do the real work while the splash is up: generate the level and lay out
    // the desk for it, so the desk the splash fades into is the level's own.
    const data = this.getLevel(this.level);
    this.bootLevel = data;
    const world = THEMES[data.themeIndex].kind;
    this.env.show(data.themeIndex, true);
    this.desk.setTheme(world);
    this.ui.setTheme(this.env.theme.bgBottom, NOTEBOOK_COVER_COLORS[world]);
    this.onResize();
    // The wood is drawn now: fade it in under the splash logo.
    this.ui.deskReady();
    const deskShown = performance.now();
    requestAnimationFrame(this.frame);
    // The first frame bakes and draws the scene; once it is on screen and the
    // desk has finished fading in, hand over from the splash, so the
    // background is settled before anything moves. The SDK keeps loading.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const wait = Math.max(0, DESK_FADE_MS - (performance.now() - deskShown));
        window.setTimeout(() => this.revealFirstLevel(), wait);
      }),
    );
    await sdkReady;
    this.platform.loadingFinished();
  }

  /** Splash -> level: the desk shows, the logo fades, the board animates in. */
  private revealFirstLevel(): void {
    // Strictly in sequence: the logo and loader fade out over the plain desk,
    // and only once the splash is gone do the board and HUD come in.
    this.ui.hideSplash(() => {
      if (!this.state) this.loadLevel(this.level, 'initial');
    });
  }

  // ---------------------------------------------------------------- levels

  getLevel(n: number): LevelData {
    if (this.mazeLevels) return this.mazeLevels[n - 1];
    let l = this.levelCache.get(n);
    if (!l) {
      // Players who started before generator v2 keep the layouts they knew.
      l = generateLevel(n, this.save.generatorVersionFor(n));
      this.levelCache.set(n, l);
      // Keep the cache small.
      for (const k of this.levelCache.keys()) if (Math.abs(k - n) > 2) this.levelCache.delete(k);
    }
    return l;
  }

  /** Generates the next puzzle in idle time so "Next Level" is instant. */
  private pregenerate(n: number): void {
    const run = () => {
      if (n <= this.lastLevel) this.getLevel(n);
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: object) => void }).requestIdleCallback;
    if (ric) ric(run, { timeout: 2000 });
    else setTimeout(run, 400);
  }

  /**
   * Swaps in a level: the current board animates out (if it is still on
   * screen), the new level is built with its HUD values set while the HUD is
   * hidden, then the board comes in and the HUD stickers pop in with it.
   * `freshHud`: pop the HUD in even on a restart (it was hidden by the win card).
   */
  loadLevel(level: number, mode: 'initial' | 'next' | 'restart', custom?: LevelData, freshHud = false): void {
    this.phase = 'transition';
    this.clearHint();
    this.ui.hideHand();
    this.ui.hideToast();
    // After a win the old board has already shrunk away to nothing.
    const fromNothing = mode === 'initial' || !this.root.visible;
    const build = () => {
      this.anim.clear();
      this.root.visible = true;
      this.bootLevel = null;
      this.ui.endBoot();
      this.buildLevel(level, mode === 'initial', custom ?? this.customLevel ?? undefined);
      this.root.scale.setScalar(0.001);
      this.anim.add(new LevelTransitionAnim(this.root, 'grow', mode === 'initial' ? 0.6 : 0.45, () => {}));
      // A fresh level: the HUD stickers pop back onto the desk, together with
      // the board (their new values were set while they were hidden).
      if (mode !== 'restart' || freshHud) this.ui.playHudIntro();
    };
    // After a win the old board has already gone away: no need to wait for it.
    if (fromNothing) build();
    else this.anim.add(new LevelTransitionAnim(this.root, 'out', 0.2, build));
    this.needsRender = true;
  }

  private buildLevel(level: number, immediateTheme: boolean, custom?: LevelData): void {
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    this.busy.clear();
    this.handEnd = 0;
    this.hintHandEnd = 0;
    this.reserved.clear();
    this.pendingTap = null;
    for (const r of this.rubberViews.values()) r.dispose();
    this.rubberViews.clear();
    for (const hole of this.holeViews) hole.dispose();
    this.holeViews = [];
    for (const tp of this.tapes) tp.dispose();
    this.tapes = [];
    this.flipped.clear();
    this.guide = null;
    // A guide left unfinished (restart, level jump) must not carry its hand over.
    this.handArrow = -1;
    this.combo = 0;
    this.bumpedThisLevel = false;
    this.playTime = 0;
    this.noteActivity();
    this.ui.nudgeRestart(false);

    this.level = level;
    const data = custom ?? this.getLevel(level);
    const world = THEMES[data.themeIndex].kind;
    this.state = new PuzzleState(data);
    this.board.build(data.width, data.height, world, data.boardMask);
    this.holeViews = (data.holes ?? []).map((hole, index) => {
      const view = new PencilHoleView(hole, data.width, data.height, index);
      this.arrowLayer.add(view.group);
      return view;
    });
    // Reframe while the old board is gone and the new board is still hidden.
    this.fitCamera(true);
    this.env.show(data.themeIndex, immediateTheme);
    this.desk.setTheme(world);
    this.ui.setTheme(this.env.theme.bgBottom, NOTEBOOK_COVER_COLORS[world]);

    // Creatures pop in as a ripple from the board centre outwards.
    const cx = (data.width - 1) / 2;
    const cy = (data.height - 1) / 2;
    const dist = (a: (typeof data.arrows)[number]) => {
      const n = a.cells.length;
      const mx = a.cells.reduce((t, c) => t + c.x, 0) / n;
      const my = a.cells.reduce((t, c) => t + c.y, 0) / n;
      return Math.hypot(mx - cx, my - cy);
    };
    const order = data.arrows.slice().sort((a, b) => dist(a) - dist(b) || a.id - b.id);
    const gap = Math.min(0.06, 0.75 / order.length);
    order.forEach((a, i) => {
      const v = new CreatureView(a, data.width, data.height, this.mazeStyle);
      this.views.set(a.id, v);
      this.arrowLayer.add(v.group);
      this.anim.add(new DropInAnim(v, 0.12 + i * gap, () => this.audio.spawn(i, order.length)));
    });
    // Rubbers pop onto the page with the first pencils; tape is laid once both of its pencils are in.
    (data.rubbers ?? []).forEach((r, i) => {
      const rv = new RubberView(r, data.width, data.height);
      this.rubberViews.set(r.id, rv);
      this.arrowLayer.add(rv.group);
      this.anim.add(new PopInAnim(rv.group, 0.08 + i * 0.05));
    });
    for (const [ia, ib] of tapePairs(data.arrows)) {
      const tp = new TapeView(this.views.get(ia)!, this.views.get(ib)!, data.width, data.height);
      this.tapes.push(tp);
      this.arrowLayer.add(tp.mesh);
    }

    this.ui.setLevel(level);
    this.ui.setHearts(MAX_HEARTS);
    this.ui.setHintBadge(this.save.data.hints);
    this.ui.hideOverlays();
    this.save.update({ currentLevel: level });
    this.phase = 'intro';
    const introTime = 0.55 + order.length * gap;
    window.setTimeout(() => {
      if (this.phase === 'intro' && this.level === level) {
        this.phase = 'playing';
        this.showTutorial();
      }
    }, introTime * 1000);
    this.pregenerate(level + 1);
    this.needsRender = true;
  }

  private showTutorial(): void {
    if (this.startGuide()) return;
    if (this.level === 1 && this.state) {
      const free = this.state.freeArrowIds();
      this.handArrow = free.length ? free[0] : -1;
      // Use the end that is actually free (never one left over from an earlier guide).
      this.handEnd = this.handArrow >= 0 ? this.state.endFor(this.handArrow) : 0;
      // The rule, pinned right above the pencil to tap first.
      if (this.handArrow >= 0) this.ui.showTip(() => t('tipSlide'));
      this.updateHand();
    } else if (this.level === 2 && this.state) {
      // Level 2 is the first board where a pencil waits for another one: warn
      // right above a blocked pencil, the one a player would lose a heart on.
      const free = new Set(this.state.freeArrowIds());
      const blocked = this.state.level.arrows.map((a) => a.id).filter((id) => !free.has(id));
      this.tipArrow = blocked.length ? blocked[0] : -1;
      if (this.tipArrow >= 0) {
        this.ui.showTip(() => t('tipBump'));
        this.updateBumpTip();
      }
    }
  }

  /**
   * Introduces a special mechanic the first time this player meets it (on
   * its tutorial level, or wherever it first shows up for players whose
   * earlier levels stay classic): a one-line tip and the hand on the move
   * that shows it off. Returns true when a guide started.
   */
  private startGuide(): boolean {
    const st = this.state;
    if (!st) return false;
    const mech = this.guideMech();
    if (!mech) return false;
    if (!this.interactions && !this.save.data.seenMechanics.includes(mech)) this.save.update({ seenMechanics: [...this.save.data.seenMechanics, mech] });
    const arrows = [...st.arrows.values()];
    let ids: number[] = [];
    if (mech === 'ghost') ids = arrows.flatMap((a) => a.ghostFrom === undefined ? [] : [a.ghostFrom]);
    else if (mech === 'tape') ids = arrows.filter((a) => a.tape !== undefined).slice(0, 2).map((a) => a.id);
    else if (mech === 'double') ids = arrows.filter((a) => a.double).slice(0, 1).map((a) => a.id);
    else if (mech === 'hole') {
      ids = arrows.filter((a) => endsOf(a).some((end) => moveRoute(st.grid.width, st.grid.height, a, end, st.routeHoles).transit)).map((a) => a.id);
    } else {
      // The double-headed pencil a rubber holds back.
      const d = arrows.find((a) => a.double && [0, 1].some((e) => isRubberId(memberCheck(st.grid.width, st.grid.height, st.grid.occ, a, e as End).blockerId)));
      ids = d ? [d.id] : [];
    }
    this.guide = { mech, ids, told: true };
    const key = GUIDE_TEXT[mech];
    this.ui.showTip(() => t(key));
    this.showGuide();
    return true;
  }

  /** The mechanic this level's guide introduces, if any (no side effects). */
  private guideMech(): TutorialMechanic | undefined {
    const st = this.state;
    if (!st) return undefined;
    const on: TutorialMechanic[] = [...(st.level.mechanics ?? [])];
    if (st.level.holes?.length) on.push('hole');
    if (st.level.arrows.some((a) => a.ghostFrom !== undefined)) on.push('ghost');
    // Replay authored tutorials on every visit so testers can check the guide.
    // Reinforcement levels leave the opening move for the player to work out.
    // Newest first: a level that introduces a mechanic leads with it, and any
    // older one this player missed gets its tip on a later level.
    const newestFirst = ['ghost', 'hole', 'tape', 'rubber', 'double'] as const;
    return this.interactions
      ? (st.level.profile === 'tutorial' ? on[on.length - 1] : undefined)
      // A teaching level always teaches its mechanic, even on a replay or when
      // the player met it earlier (a level jump, an older save).
      : st.level.profile === 'tutorial'
        ? newestFirst.find((m) => on.includes(m))
        : newestFirst.find((m) => on.includes(m) && !this.save.data.seenMechanics.includes(m));
  }

  /** Puts the hand on the guide's next move: the featured pencil's clear tip if it has one, else the best hint move. */
  private showGuide(): void {
    const st = this.state;
    const g = this.guide;
    if (!st || !g) return;
    const available = g.mech === 'ghost' ? st.safeMoves() : st.freeMoves();
    const featured = available.find((m) => {
      const pencil = st.arrows.get(m.id)!;
      if (g.mech === 'hole') return !!moveRoute(st.grid.width, st.grid.height, pencil, m.end, st.routeHoles).transit;
      return g.ids.includes(m.id) || g.ids.includes(pencil.tape ?? -1);
    });
    const move = featured ?? this.findHintMove();
    if (!move) return;
    this.handArrow = move.id;
    this.handEnd = move.end;
    if (!this.ui.tipShown && !g.told) {
      g.told = true;
      const key = GUIDE_TEXT[g.mech];
      this.ui.showTip(() => t(key));
    }
    this.updateHand();
  }

  private updateBumpTip(): void {
    const v = this.views.get(this.tipArrow);
    if (!v || this.phase !== 'playing') return;
    this.placeTipOver(v, true);
  }

  private updateHand(): void {
    if (this.hintHandArrow >= 0) {
      this.updateHintHand();
      return;
    }
    const v = this.views.get(this.handArrow);
    if (!v || this.phase !== 'playing') {
      this.ui.hideHand();
      return;
    }
    // Tutorials use the same gesture as a hint: the hand taps with a ripple
    // ring, then chevrons run out of the tip the pencil will leave by.
    if (!this.drawGuideHand(this.handArrow, this.handEnd)) return;
    if (this.guide?.mech === 'rubber') this.placeTipOverRubber();
    else if (this.guide?.mech === 'tape') this.placeTipOverTape(this.handArrow) || this.placeTipOver(v);
    else if (this.guide?.mech === 'hole' && this.state) {
      const { width, height } = this.state.level;
      const transit = moveRoute(width, height, v.def, this.handEnd, this.state.routeHoles).transit;
      if (transit) {
        const { x, z } = cellToWorld(transit.entrance.x, transit.entrance.y, width, height);
        const anchor = this.cam.project(this.root.localToWorld(new THREE.Vector3(x, 0.3, z)));
        this.ui.placeTip(anchor.x, anchor.y - 16);
      } else this.placeTipOver(v);
    }
    else this.placeTipOver(v);
  }

  /** Anchors the tip bubble above the rubbers. */
  private placeTipOverRubber(): void {
    let top = Infinity;
    let x = 0;
    for (const r of this.rubberViews.values()) {
      const p = this.cam.project(this.root.localToWorld(new THREE.Vector3(r.center.x, 0.6, r.center.z - 0.5 * r.def.h)));
      if (p.y < top) {
        top = p.y;
        x = p.x;
      }
    }
    if (top < Infinity) this.ui.placeTip(x, top - 16);
  }

  /** Anchors the tip bubble above the tape of a taped pencil. */
  private placeTipOverTape(id: number): boolean {
    const tape = this.tapes.find((tp) => tp.a.def.id === id || tp.b.def.id === id);
    if (!tape) return false;
    let top = Infinity;
    let left = Infinity;
    let right = -Infinity;
    for (const v of [tape.a, tape.b]) {
      for (let i = 0; i <= 8; i++) {
        const p = this.cam.project(this.root.localToWorld(v.bodyPoint(i / 8, new THREE.Vector3())));
        top = Math.min(top, p.y);
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
      }
    }
    this.ui.placeTip((left + right) / 2, top - 16);
    return true;
  }

  /** Hint guide: hand taps the pencil's middle; chevrons show its way out. */
  private updateHintHand(): void {
    const v = this.views.get(this.hintHandArrow);
    if (!v || this.phase !== 'playing') {
      this.ui.hideHand();
      return;
    }
    this.drawGuideHand(this.hintHandArrow, this.hintHandEnd);
  }

  /** The hand-tap-and-chevrons gesture on pencil `id` leaving by `end` (hints and tutorials). */
  private drawGuideHand(id: number, end: End): boolean {
    const def = this.state?.arrows.get(id);
    const tapLocal = this.tapPoint(id, end, new THREE.Vector3());
    // Chevrons start at the sharp point itself, not at the face.
    const headLocal = this.pointOf(id, end, new THREE.Vector3());
    if (!def || !tapLocal || !headLocal) return false;
    // A double-headed pencil: the hand taps the half with the clear tip, and
    // the chevrons run out of that tip.
    const tap = this.cam.project(this.root.localToWorld(tapLocal));
    const out = this.exitCue(id, end);
    if (!out) return false;
    // Taped pencils leave together: chevrons run out of both tips.
    const partner = def.tape !== undefined && this.state?.arrows.has(def.tape)
      ? this.exitCue(def.tape, this.state.endFor(def.tape))
      : undefined;
    this.ui.showHintHand(tap.x, tap.y, out.x, out.y, out.angle, partner ?? undefined);
    return true;
  }

  /** Where a pencil's exit chevrons start (its sharp point, on screen) and their screen angle. */
  private exitCue(id: number, end: End): { x: number; y: number; angle: number } | null {
    const def = this.state?.arrows.get(id);
    const headLocal = this.pointOf(id, end, new THREE.Vector3());
    if (!def || !headLocal) return null;
    const dir = tipDir(def, end);
    const head = this.cam.project(this.root.localToWorld(headLocal.clone()));
    const ahead = this.cam.project(this.root.localToWorld(headLocal.add(new THREE.Vector3(DX[dir], 0, DY[dir]))));
    return { x: head.x, y: head.y, angle: (Math.atan2(ahead.y - head.y, ahead.x - head.x) * 180) / Math.PI };
  }

  /** Place the bubble above the sticker silhouettes, including neighbouring pencils. */
  private placeTipOver(v: CreatureView, atTop = false): void {
    let top = Infinity;
    let targetTop = Infinity;
    let topX = 0;
    let left = Infinity;
    let right = -Infinity;
    const point = new THREE.Vector3();
    const sample = { x: 0, z: 0, tx: 0, tz: 0 };
    const height = CREATURE.height * CREATURE.headHeightBulge;
    const stickerHalfWidth = CREATURE.width * CREATURE.headBulge / 2 + CREATURE.shadowGrow;
    for (const other of this.views.values()) {
      for (let i = 0; i <= 12; i++) {
        const s = other.line.sample(other.offset + (other.body.length * i) / 12, sample);
        const p = this.cam.project(this.root.localToWorld(point.set(s.x, height, s.z - stickerHalfWidth)));
        top = Math.min(top, p.y);
        if (other !== v) continue;
        if (p.y < targetTop) {
          targetTop = p.y;
          topX = p.x;
        }
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
      }
    }
    this.ui.placeTip(atTop ? topX : (left + right) / 2, top - 22);
  }

  // ---------------------------------------------------------------- gameplay

  private onAnyInput(): void {
    this.audio.unlock();
    // Any touch on the board counts as activity for the hint reminder.
    this.noteActivity();
  }

  /**
   * A tap on a pencil (or a rubber). `at` is the tap position in board cells,
   * used to pick which tip of a double-headed pencil leads; `end` forces it.
   */
  handleTap(id: number, at?: { x: number; y: number }, endArg?: End): void {
    if (this.phase !== 'playing' || !this.state) return;
    this.noteActivity();
    if (isRubberId(id)) {
      this.pokeRubber(id);
      return;
    }
    const a = this.state.arrows.get(id);
    if (!a) return;
    if (a.ghostFrom !== undefined && (this.state.arrows.has(a.ghostFrom) || this.busy.has(a.ghostFrom))) {
      this.views.get(id)?.jiggle(0.045);
      return;
    }
    const group = groupOf(this.state.arrows, a);
    if (group.some((g) => this.busy.has(g.id))) return;
    const end = endArg ?? this.state.endFor(id, at);
    const swept = this.state.sweptCells(id, end);
    if (swept.some((c) => this.reserved.has(this.key(c)))) {
      // Another pencil is still moving through this path: run the tap once it clears.
      this.pendingTap = { id, end };
      return;
    }
    this.platform.gameplayStart();
    if (this.hint) this.clearHint();
    if (this.handArrow >= 0) {
      this.handArrow = -1;
      this.ui.hideHand();
      this.ui.hideTip();
    }
    if (this.tipArrow >= 0) {
      this.tipArrow = -1;
      this.ui.hideTip();
    }

    for (const g of group) this.views.get(g.id)?.jiggle(0.07); // a soft squish under the finger
    const res = this.state.tap(id, end);
    if (res.kind === 'ignored') return;
    if (res.kind === 'escape' && this.interactions && this.guide?.mech === 'tape') {
      this.guide = null;
    }
    // A double-headed pencil leaving by its back tip: rebuild its (symmetric)
    // view back to front, so the usual slide animations run that way.
    for (const mc of res.move.members) this.orientView(mc.id, mc.end);
    const members = res.move.members.map((mc) => ({ mc, view: this.views.get(mc.id) }));
    if (members.some((m) => !m.view)) return;
    this.views.get(id)?.flashTip();
    for (const g of group) this.busy.add(g.id);
    this.reserve(swept, 1);
    let released = false;
    const release = () => {
      if (!released) this.reserve(swept, -1);
      released = true;
    };

    if (res.kind === 'escape') {
      const combo = this.combo++;
      if (!members.some(({ mc }) => mc.transit)) this.audio.escape(combo, members[0].view!.def.color);
      const lvl = this.state.level;
      const closing = res.closedHoles.map((h) => this.holeViews[(lvl.holes ?? []).indexOf(h)]).filter((v) => v);
      let left = 0;
      for (const { mc, view } of members) {
        const v = view!;
        const leave = v.line.sHead + mc.distanceToEdge + 0.5 + BOARD.padding + 0.1;
        // The pencil draws its way off the page.
        if (!this.mazeStyle) {
          this.anim.add(new PencilTrailAnim(this.arrowLayer, v, PALETTE[v.def.color], lvl.width / 2 + BOARD.padding - 0.04, lvl.height / 2 + BOARD.padding - 0.04));
        }
        let gone = false;
        const leftBoard = () => {
          if (gone) return;
          gone = true;
          // Once it has left the board it no longer counts as moving, so
          // the win starts right away instead of after the fly-off.
          this.busy.delete(mc.id);
          for (const ghost of this.views.values()) {
            if (ghost.def.ghostFrom !== mc.id) continue;
            this.audio.ghostActivate();
            ghost.jiggle(0.13);
            let fade = 0;
            this.anim.add({ update: (dt) => {
              fade = Math.min(1, fade + dt / 0.35);
              ghost.setGhostOpacity(1 - (1 - INACTIVE_GHOST_OPACITY) * (1 - fade) ** 2);
              return fade >= 1;
            } });
          }
          if (++left === members.length) {
            release();
            this.afterMove();
            this.checkStuck();
          }
          this.checkWin();
        };
        if (mc.transit) {
          const transit = mc.transit;
          const cells = exitCells(v.def.cells.length, transit, transit.exitDir);
          const exit = new CreatureView({ ...v.def, dir: transit.exitDir, cells }, lvl.width, lvl.height);
          exit.setGhostOpacity(1);
          this.arrowLayer.add(exit.group);
          this.anim.add(new HoleEscapeAnim(
            v, exit, transit.entranceSteps - CREATURE.noseExt, transit.exitSteps,
            () => this.audio.portalIn(),
            () => {
              this.audio.portalOut();
              exit.updateIdle(1 / 60, this.elapsed);
              this.closeHoles(closing, transit.exit);
            },
            () => {
              v.dispose();
              this.views.delete(mc.id);
              leftBoard();
            },
          ));
          continue;
        }
        this.anim.add(
          new EscapeAnim(
            v,
            leave,
            leftBoard,
            () => {
              leftBoard();
              v.dispose();
              this.views.delete(mc.id);
              this.checkWin();
            },
            () => this.audio.poof(),
            (p, dx, dz) => this.anim.add(new ImpactAnim(this.arrowLayer, p, dx, dz, inkFor(v.def.color))),
          ),
        );
      }
      if (this.state.won) this.platform.gameplayStop();
    } else {
      this.combo = 0;
      const lostNow = this.state.lost;
      // A taped pair moves as one: both stop where the first of them meets something.
      const reach = Math.min(...res.move.members.filter((m) => !m.free).map((m) => m.freeSteps));
      const contacts = members.filter(({ mc }) => !mc.free && mc.freeSteps === reach).map(({ mc, view }) => ({
        mc,
        ...this.findContact(view!, mc.blockerId, mc.dir, reach),
      }));
      const target = Math.min(...contacts.map((contact) => contact.travel));
      const impacts = contacts.filter((contact) => contact.travel <= target + 0.025);
      const impactPoint = impacts[0].point;
      let done = 0;
      members.forEach(({ mc, view }, i) => {
        const v = view!;
        this.anim.add(
          new BumpAnim(
            v,
            target,
            impacts.some((contact) => contact.mc.id === mc.id),
            () => {
              if (i !== 0) return;
              // One failed move, one heart, however many pencils moved.
              this.audio.bump(v.def.color);
              this.audio.heartLost();
              if (navigator.vibrate) navigator.vibrate(25);
              this.ui.setHearts(this.state?.hearts ?? 0, 'lose');
              for (const { mc, point } of impacts) {
                if (mc.transit?.blockedAtExit && mc.blockerCell) {
                  const { x, z } = cellToWorld(mc.blockerCell.x, mc.blockerCell.y, this.state!.level.width, this.state!.level.height);
                  const direction = mc.transit.exitDir;
                  this.hitBlocker(mc.blockerId, direction, new THREE.Vector3(x - DX[direction] * 0.3, point.y, z - DY[direction] * 0.3));
                  const anchor = this.cam.project(this.root.localToWorld(new THREE.Vector3(x, 0.55, z)));
                  this.ui.showTipAt(() => t('tipHoleBlocked'), anchor.x, anchor.y - 12, 1800);
                } else this.hitBlocker(mc.blockerId, mc.dir, point);
              }
              if (!this.bumpedThisLevel && this.level <= 6 && !lostNow) {
                // Pin the bubble right over the collision: the nose touching the blocker.
                const hit = this.cam.project(this.root.localToWorld(impactPoint.clone()));
                this.ui.showTipAt(() => t('oops'), hit.x, hit.y - 22, 2200);
              }
              this.bumpedThisLevel = true;
            },
            () => {
              if (++done < members.length) return;
              release();
              for (const g of group) this.busy.delete(g.id);
              if (lostNow) this.fail();
              else this.afterMove();
            },
          ),
        );
      });
      if (lostNow) this.phase = 'failed';
    }
    this.needsRender = true;
  }

  /** Find the visible surface in the blocked ray so the tip stops against it. */
  private findContact(mover: CreatureView, blockerId: number, dir: Dir, reach: number): { travel: number; point: THREE.Vector3 } {
    const tip = mover.pointOf(0, new THREE.Vector3());
    const direction = new THREE.Vector3(DX[dir], 0, DY[dir]);
    let travel = reach + 0.26;
    const mesh = this.rubberViews.get(blockerId)?.bodyMesh ?? this.views.get(blockerId)?.bodyMesh;
    if (mesh) {
      mesh.geometry.computeBoundingSphere();
      mesh.updateWorldMatrix(true, false);
      const origin = this.root.localToWorld(tip.clone().addScaledVector(direction, -0.08));
      const ahead = this.root.localToWorld(tip.clone().add(direction));
      const ray = new THREE.Raycaster(origin, ahead.sub(origin).normalize());
      const surface = ray.intersectObject(mesh, false)[0];
      if (surface) {
        const distance = this.root.worldToLocal(surface.point).sub(tip).dot(direction);
        if (Math.abs(distance - travel) < 0.65) travel = Math.max(0, distance);
      }
    }
    return { travel, point: tip.addScaledVector(direction, travel) };
  }

  /** React at the contact instead of shifting the whole pencil. */
  private hitBlocker(blockerId: number, dir: Dir, point: THREE.Vector3): void {
    const rv = this.rubberViews.get(blockerId);
    if (rv) {
      this.anim.add(new RubberBumpAnim(rv, DX[dir], DY[dir]));
      this.audio.wobble();
      return;
    }
    const blocker = this.views.get(blockerId);
    if (blocker && !this.busy.has(blockerId)) {
      blocker.setMood('angry', 0.7);
      this.anim.add(new ContactDentAnim(blocker, dir, point));
      this.audio.wobble();
    }
  }

  /** A direct tap on a rubber: it just squishes a little (no heart lost). */
  private pokeRubber(id: number): void {
    const rv = this.rubberViews.get(id);
    if (!rv) return;
    this.anim.add(new RubberBumpAnim(rv, 0, 0, true));
    this.audio.click();
    this.needsRender = true;
  }

  /** Points a double-headed pencil's view the way it is about to move. */
  private orientView(id: number, end: End): void {
    const def = this.state?.level.arrows.find((x) => x.id === id);
    const old = this.views.get(id);
    if (!def?.double || !old || this.flipped.has(id) === (end === 1)) return;
    const lv = this.state!.level;
    const v = new CreatureView(end === 1 ? oriented(def, 1) : def, lv.width, lv.height);
    if (end === 1) this.flipped.add(id);
    else this.flipped.delete(id);
    old.dispose();
    this.views.set(id, v);
    this.arrowLayer.add(v.group);
  }

  /** The sharp point of pencil `id`'s tip `end` (board-local), where its way out begins. */
  private pointOf(id: number, end: End, out: THREE.Vector3): THREE.Vector3 | null {
    const v = this.views.get(id);
    if (!v) return null;
    const e = (this.flipped.has(id) ? 1 - end : end) as End;
    return v.pointOf(e, out);
  }

  /** Where to tap to move pencil `id` by `end`: near that tip, or the middle of a taped pair's tape. */
  private tapPoint(id: number, end: End, out: THREE.Vector3): THREE.Vector3 | null {
    const tape = this.tapes.find((tp) => tp.a.def.id === id || tp.b.def.id === id);
    if (tape?.mesh.visible) return out.copy(tape.mesh.position);
    const v = this.views.get(id);
    if (!v) return null;
    const def = this.state?.arrows.get(id);
    if (!def?.double) return v.midpoint(out);
    // On the half of the body nearest the tip that should lead.
    const e = this.flipped.has(id) ? 1 - end : end;
    return v.bodyPoint(e === 0 ? 0.74 : 0.26, out);
  }

  /** One-use holes: tape spent holes shut as the pencil pops out (the first time this player sees it, with a tip). */
  private closeHoles(views: PencilHoleView[], at: Cell): void {
    if (!views.length || !this.state) return;
    for (const v of views) this.anim.add(v.setClosed(true));
    if (this.save.data.holeTipSeen) return;
    this.save.update({ holeTipSeen: true });
    const { width, height } = this.state.level;
    const { x, z } = cellToWorld(at.x, at.y, width, height);
    const anchor = this.cam.project(this.root.localToWorld(new THREE.Vector3(x, 0.3, z)));
    this.ui.showTipAt(() => t('tipHoleClosed'), anchor.x, anchor.y - 16, 2600);
  }

  /**
   * One-use holes. A move that spends a needed hole does not end the level:
   * the player keeps going, and may notice the mistake on their own. At a
   * real dead end (pencils left, none can move) there is no screen: the
   * restart button wiggles, and the player restarts.
   */
  private checkStuck(): void {
    const st = this.state;
    if (!st || this.phase !== 'playing' || this.busy.size > 0 || !st.stuck || st.freeMoves().length > 0) return;
    this.clearHint();
    this.audio.fail();
    this.ui.nudgeRestart();
  }

  /** After a move has played out: keep a mechanic introduction going, and its hand. */
  private afterMove(): void {
    if (!this.guide || !this.state || this.phase !== 'playing') return;
    if (!this.guide.ids.length || this.guide.ids.every((id) => !this.state!.arrows.has(id))) {
      this.guide = null;
      this.ui.hideTip();
      return;
    }
    this.showGuide();
  }

  private key(c: Cell): number {
    return c.y * 1000 + c.x;
  }

  private reserve(cells: Cell[], delta: number): void {
    for (const c of cells) {
      const k = this.key(c);
      const v = (this.reserved.get(k) ?? 0) + delta;
      if (v <= 0) this.reserved.delete(k);
      else this.reserved.set(k, v);
    }
    if (delta < 0 && this.pendingTap) {
      const { id, end } = this.pendingTap;
      this.pendingTap = null;
      this.handleTap(id, undefined, end);
    }
  }

  private trackPlayTime(dt: number): void {
    if (this.phase !== 'playing' || !this.state || this.state.won || this.platform.adPlaying || this.ui.overlayOpen) return;
    this.playTime += dt;
    // Still thinking after a while: the hint badge gives a gentle reminder. Not
    // while a hint or guide hand is already showing, or once the board is stuck
    // (the restart button has the player's attention then).
    this.idleTime += dt;
    const quiet = this.idleTime >= HINT_IDLE_SECONDS && !this.hint && this.handArrow < 0 && !this.state.stuck && this.busy.size === 0;
    this.ui.nudgeHint(quiet);
  }

  /** The player did something: the idle reminder stops and its clock starts again. */
  private noteActivity(): void {
    this.idleTime = 0;
    this.ui.nudgeHint(false);
  }

  private checkWin(): void {
    if (!this.state?.won || this.busy.size > 0 || this.phase !== 'playing') return;
    this.phase = 'complete';
    this.platform.gameplayStop();
    const completed = this.level;
    this.save.update({
      highestCompleted: Math.max(this.save.data.highestCompleted, completed),
      currentLevel: Math.min(this.lastLevel, completed + 1),
      tutorialDone: this.save.data.tutorialDone || completed >= 3,
    });
    // Stars are the hearts left: thinking well counts, not speed (hints are free to use).
    const hearts = this.state.hearts;
    const stars = starsFor(hearts);
    // A replay never lowers a level's best stars. The time is shown, never rated.
    const time = this.playTime;
    const rec = this.save.recordResult(completed, stars, time);
    const result = {
      level: completed,
      stars,
      hearts,
      time,
      newBest: !rec.firstClear && rec.newBestStars,
    };
    const clearedState = this.state;
    this.audio.boardAway();
    this.anim.add(new LevelTransitionAnim(this.root, 'away', 0.3, () => {
      if (this.phase !== 'complete' || this.state !== clearedState) return;
      this.audio.complete();
      this.audio.popper();
      this.ui.showComplete(result, completed < this.lastLevel, this.mazeLevels ? undefined : this.lastLevel);
    }));
  }

  private fail(): void {
    this.phase = 'failed';
    this.platform.gameplayStop();
    this.audio.fail();
    this.clearHint();
    window.setTimeout(() => this.ui.showFail(), 300);
  }

  async nextLevel(): Promise<void> {
    if (this.phase !== 'complete' || this.level >= this.lastLevel) return;
    this.audio.click();
    this.phase = 'transition';
    // No ads between levels: rewarded ads are only ever offered for hints.
    // Card out first, then the new board and its HUD come in together.
    const next = Math.min(this.lastLevel, this.level + 1);
    this.ui.closeComplete(() => this.loadLevel(next, 'next'));
  }

  /** Play the level just completed again, to improve its stars or time. */
  replay(): void {
    if (this.phase !== 'complete') return;
    this.audio.click();
    this.phase = 'transition';
    this.ui.closeComplete(() => this.loadLevel(this.level, 'restart', undefined, true));
  }

  restart(): void {
    if (this.phase === 'transition' || this.phase === 'loading') return;
    this.audio.click();
    this.ui.hideOverlays();
    this.loadLevel(this.level, 'restart');
  }

  async retryAfterFail(): Promise<void> {
    if (this.phase !== 'failed') return;
    this.audio.click();
    this.ui.hideOverlays();
    this.phase = 'transition';
    this.loadLevel(this.level, 'restart');
  }

  async useHint(): Promise<void> {
    this.noteActivity();
    // One hint at a time: while one is showing (or an ad is loading), extra
    // presses do nothing, so a hint can never be charged twice.
    if (this.phase !== 'playing' || !this.state || this.hint || this.hintAdPending) return;
    if (this.save.data.hints <= 0) {
      this.audio.click();
      await this.refillHints();
      return;
    }
    if (this.state.stuck) {
      // No move can win any more: the honest hint is "restart". Free of charge.
      this.audio.click();
      this.ui.nudgeRestart();
      return;
    }
    const move = this.findHintMove();
    if (!move) return; // nothing to show right now: no charge
    const group = groupOf(this.state.arrows, this.state.arrows.get(move.id)!);
    if (group.some((g) => !this.views.get(g.id))) return;
    // Charged only now that a hint is actually being shown.
    this.save.update({ hints: this.save.data.hints - 1 });
    this.ui.setHintBadge(this.save.data.hints);
    this.audio.hint();
    // Both pencils of a taped pair glow, and their tape with them.
    const anims = group.map((g) => this.anim.add(new HintPulseAnim(this.views.get(g.id)!)) as HintPulseAnim);
    const tape = this.tapes.find((tp) => group.some((g) => tp.a.def.id === g.id));
    const tapeAnim = tape ? (this.anim.add(new TapePulseAnim(tape)) as TapePulseAnim) : null;
    this.hint = { id: move.id, anims, tape: tapeAnim };
    this.hintHandArrow = move.id;
    this.hintHandEnd = move.end;
    this.updateHintHand();
    this.needsRender = true;
  }

  /**
   * Balance is 0 and the player tapped the hint button (never automatic):
   * offer a rewarded ad. Exactly HINTS_PER_REWARD hints, only when the SDK
   * confirms the ad was watched; nothing is consumed afterwards.
   */
  private async refillHints(): Promise<void> {
    this.hintAdPending = true;
    // The board waits while the ad plays.
    this.phase = 'paused';
    this.pausedFrom = 'playing';
    const level = this.level;
    const res = await this.platform.rewardedBreak();
    this.hintAdPending = false;
    if (this.phase === 'paused' && this.level === level) this.phase = 'playing';
    if (res === 'rewarded') {
      this.save.update({ hints: this.save.data.hints + HINTS_PER_REWARD });
      this.ui.setHintBadge(this.save.data.hints, true);
      this.audio.hint();
    } else if (res === 'unavailable') {
      this.ui.showNoAds();
    }
  }

  /**
   * The hint: a move that is clear right now (same rules as a tap, from
   * core/moves), so it never collides; and since every successful move only
   * frees space, it can never lead into a dead end. For a double-headed
   * pencil it names the tip with the clear path. Prefers the move that
   * unblocks the most other pencils. Never a rubber.
   */
  findHintMove(): Move | null {
    if (!this.state) return null;
    const st = this.state;
    // safeMoves = every clear move, except on one-use-hole levels: there only moves that keep the board finishable.
    const moves = st.safeMoves().filter((m) => groupOf(st.arrows, st.arrows.get(m.id)!).every((g) => !this.busy.has(g.id) && (g.ghostFrom === undefined || !this.busy.has(g.ghostFrom))));
    if (!moves.length) return null;
    const res = solve(st.grid.width, st.grid.height, [...st.arrows.values()], st.rubbers, st.routeHoles);
    let best = moves[0];
    let bestN = -1;
    for (const m of moves) {
      const ids = groupOf(st.arrows, st.arrows.get(m.id)!).map((g) => g.id);
      let n = 0;
      for (const [, list] of res.blockers) if (list.some((b) => ids.includes(b))) n++;
      if (n > bestN) {
        bestN = n;
        best = m;
      }
    }
    return best;
  }

  /** Kept for tools: the pencil of the hint move, or -1. */
  findHintArrow(): number {
    return this.findHintMove()?.id ?? -1;
  }

  private clearHint(): void {
    if (!this.hint) return;
    for (const a of this.hint.anims) a.stopped = true;
    if (this.hint.tape) this.hint.tape.stopped = true;
    this.hint = null;
    if (this.hintHandArrow >= 0) {
      this.hintHandArrow = -1;
      this.ui.hideHand();
    }
  }

  pause(): void {
    if (this.phase !== 'playing' && this.phase !== 'intro') return;
    this.audio.click();
    this.pausedFrom = this.phase;
    this.phase = 'paused';
    this.platform.gameplayStop();
    this.ui.showPause(true);
    this.ui.hideHand();
  }

  resume(): void {
    if (this.phase !== 'paused') return;
    this.audio.click();
    this.ui.showPause(false);
    this.phase = this.pausedFrom === 'intro' ? 'playing' : this.pausedFrom;
    this.lastTime = performance.now();
    this.updateHand();
  }

  private toggleSound(): void {
    const on = !this.save.data.sound;
    this.save.update({ sound: on });
    this.audio.setSound(on);
    this.ui.setToggles(on, this.save.data.music);
    if (on) this.audio.uiSelect();
  }

  private toggleMusic(): void {
    const on = !this.save.data.music;
    this.save.update({ music: on });
    this.audio.setMusic(on);
    this.ui.setToggles(this.save.data.sound, on);
    this.audio.uiSelect(on);
  }

  // ---------------------------------------------------------------- frame

  private fitCamera(immediate: boolean): void {
    const lv = this.state?.level ?? this.bootLevel;
    if (!lv) return;
    const ins = this.ui.insets();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const { width, height } = lv;
    // Keep room between the HUD and the pencil-anchored introduction.
    if (lv.profile === 'tutorial' && (lv.level === 2 || lv.mechanics?.[lv.mechanics.length - 1] === 'double')) {
      ins.top += 68;
    }
    this.cam.fit(width, height, w, h, ins, immediate, {
      pencils: lv.arrows.length,
      compact: this.interactions,
      rotation: BOARD_TWIST,
    });
    const rect = this.cam.boardRect(width, height);
    this.env.layout(rect);
    this.desk.layout(this.cam, w, h);
    this.needsRender = true;
  }

  private onResize(): void {
    this.sceneMgr.resize(window.innerWidth, window.innerHeight);
    this.fitCamera(true);
    this.updateHand();
    this.needsRender = true;
  }

  private frame = (now: number) => {
    requestAnimationFrame(this.frame);
    const raw = this.lastTime ? (now - this.lastTime) / 1000 : 0;
    const dt = Math.min(0.1, raw);
    this.lastTime = now;
    this.elapsed += dt;
    if (document.hidden) return;
    this.trackPlayTime(Math.min(1, raw));

    const animating = this.anim.active && this.phase !== 'paused' && !this.platform.adPlaying;
    if (animating) this.anim.update(dt);
    if (this.tapes.length) {
      // Tape follows its two pencils wherever they are (bumps, escapes, pop-in).
      this.tapes = this.tapes.filter((tp) => {
        if (tp.alive) {
          tp.update();
          return true;
        }
        tp.dispose();
        return false;
      });
    }
    const camMoving = this.cam.update(dt);
    const qualityChanged = this.sceneMgr.updateQuality(animating || camMoving, dt, this.elapsed);
    if (this.handArrow >= 0 || this.hintHandArrow >= 0) this.updateHand();
    if (this.tipArrow >= 0) this.updateBumpTip();

    // Idle life (blinks, glances, breathing) is cosmetic; it is rendered at a
    // reduced ~30 fps when nothing else is moving, to save battery.
    const idle = this.phase !== 'paused' && !this.platform.adPlaying && this.root.visible &&
      this.views.size > 0;
    if (idle) for (const v of this.views.values()) v.updateIdle(dt, this.elapsed);
    this.idleFrame = !this.idleFrame;
    if (qualityChanged || animating || camMoving || this.needsRender || (idle && this.idleFrame)) {
      const backdrop = this.desk.bakeIfDirty(this.sceneMgr.renderer);
      if (backdrop) this.sceneMgr.setBackdrop(backdrop);
      this.sceneMgr.render(this.cam.camera);
      this.needsRender = false;
    }
  };

  // ---------------------------------------------------------------- debug hooks

  /** Debug helper: jump to a level (dev builds only call this). */
  jumpTo(level: number): void {
    this.customLevel = null;
    this.ui.hideOverlays();
    this.loadLevel(Math.max(1, Math.min(this.lastLevel, Math.floor(level))), 'next');
  }

  /** Dev-only: drop cached levels and rebuild the current one (debug mechanic switches). */
  regenerate(): void {
    this.levelCache.clear();
    this.jumpTo(this.level);
  }

  /** Dev-only: load a hand-authored level (e.g. the visual test scene). */
  loadCustom(data: LevelData): void {
    const errors = [...boardPlacementErrors(data), ...ghostLayoutErrors(data.arrows)];
    for (const hit of tapedPortalConflicts(data)) {
      errors.push(`Pencil ${hit.pencil} (taped to ${hit.partner}) crosses portal ${hit.portal + 1} ${hit.end}`);
    }
    if (errors.length) throw new Error(errors.join(', '));
    this.customLevel = data;
    this.ui.hideOverlays();
    this.loadLevel(data.level, 'next', data);
  }
}
