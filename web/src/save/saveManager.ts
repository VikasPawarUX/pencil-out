import type { TutorialMechanic } from '../core/types';
import { GENERATOR_VERSION, MAX_HEARTS, MAX_LEVEL, SAVE_KEY, SAVE_VERSION, START_HINTS } from '../config';

/** Best results for one completed level (kept independently of each other). */
export interface LevelRecord {
  /** Highest star rating achieved (1..3; 0 for levels cleared before stars existed). */
  stars: number;
  /** Fastest successful completion, in seconds (null if unknown). Shown nowhere but tracked; never part of the stars. */
  best: number | null;
}

export interface RecordResult extends LevelRecord {
  prevStars: number;
  prevBest: number | null;
  firstClear: boolean;
  newBestStars: boolean;
  newBestTime: boolean;
  /** Stars added to the player's total by this run. */
  gained: number;
}

export interface SaveData {
  version: number;
  currentLevel: number;
  highestCompleted: number;
  sound: boolean;
  music: boolean;
  tutorialDone: boolean;
  /** Per-level records, keyed by level number. A record means "completed". */
  levels: Record<string, LevelRecord>;
  /**
   * Levels up to this number keep their generator-v1 layout. Set once, when a
   * save from before generator v2 is first loaded, to the furthest level that
   * player had reached, so nothing they played (or are in the middle of)
   * changes under them. 0 for players who started on v2.
   */
  legacyUpTo: number;
  /**
   * Levels above legacyUpTo and up to this number keep their generator-v2
   * layout: set once, when a v2-era save is first loaded, to the furthest
   * level reached. 0 for players who never played on v2.
   */
  v2UpTo: number;
  /**
   * Levels above v2UpTo and up to this number keep their generator-v3
   * (classic, no special mechanics) layout: set once, when a v3-era save is
   * first loaded, to the furthest level reached.
   */
  v3UpTo: number;
  /** Levels already reached on the v4 puzzle set keep those layouts. */
  v4UpTo: number;
  /** Levels already reached on the v5 puzzle set keep those layouts. */
  v5UpTo: number;
  /** Levels above v5UpTo and up to this number keep their generator-v6 layout. */
  v6UpTo: number;
  /**
   * Special mechanics this player has been shown the tip for. A player whose
   * early levels stay classic still gets each tip the first time a mechanic
   * appears, wherever that is.
   */
  seenMechanics: TutorialMechanic[];
  /** The "each hole works once" tip has been shown (it appears once per player). */
  holeTipSeen: boolean;
  /** Hint balance; never refilled automatically (only by a rewarded ad). */
  hints: number;
  /** Chosen UI language code ('' = not chosen yet: follow the browser). */
  language: string;
}

const DEFAULTS: SaveData = {
  version: SAVE_VERSION,
  currentLevel: 1,
  highestCompleted: 0,
  sound: true,
  music: true,
  tutorialDone: false,
  levels: {},
  legacyUpTo: 0,
  v2UpTo: 0,
  v3UpTo: 0,
  v4UpTo: 0,
  v5UpTo: 0,
  v6UpTo: 0,
  seenMechanics: [],
  holeTipSeen: false,
  language: '',
  hints: START_HINTS,
};

/** LocalStorage persistence; tolerant of missing/blocked storage and old data. */
export class SaveManager {
  data: SaveData;

  constructor(private readonly storageKey = SAVE_KEY) {
    this.data = { ...DEFAULTS, levels: {}, seenMechanics: [] };
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) this.data = SaveManager.migrate(JSON.parse(raw));
    } catch {
      /* storage unavailable or corrupt: start fresh */
    }
  }

  static migrate(input: unknown): SaveData {
    const d: SaveData = { ...DEFAULTS, levels: {}, seenMechanics: [] };
    if (!input || typeof input !== 'object') return d;
    const o = input as Partial<SaveData>;
    const lvl = (v: unknown, min: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(MAX_LEVEL, Math.max(min, Math.floor(v))) : undefined);
    d.currentLevel = lvl(o.currentLevel, 1) ?? d.currentLevel;
    d.highestCompleted = lvl(o.highestCompleted, 0) ?? d.highestCompleted;
    if (typeof o.sound === 'boolean') d.sound = o.sound;
    if (typeof o.music === 'boolean') d.music = o.music;
    if (typeof o.tutorialDone === 'boolean') d.tutorialDone = o.tutorialDone;
    if (typeof o.language === 'string') d.language = o.language;
    // Saves from before the hint balance existed start with the full 5.
    if (typeof o.hints === 'number' && Number.isFinite(o.hints)) d.hints = Math.max(0, Math.floor(o.hints));
    if (o.levels && typeof o.levels === 'object') {
      for (const [k, v] of Object.entries(o.levels as Record<string, unknown>)) {
        const n = Number(k);
        if (!Number.isInteger(n) || n < 1 || n > MAX_LEVEL || !v || typeof v !== 'object') continue;
        const r = v as Partial<LevelRecord>;
        const stars = typeof r.stars === 'number' && Number.isFinite(r.stars) ? Math.min(MAX_HEARTS, Math.max(0, Math.floor(r.stars))) : 0;
        const best = typeof r.best === 'number' && Number.isFinite(r.best) && r.best > 0 ? r.best : null;
        d.levels[String(n)] = { stars, best };
      }
    }
    const prevVersion = typeof o.version === 'number' ? o.version : 1;
    // Furthest level this player has reached (played, completed or is on).
    let reached = Math.max(d.highestCompleted, o.currentLevel !== undefined ? d.currentLevel : 0);
    for (const k of Object.keys(d.levels)) reached = Math.max(reached, Number(k));
    if (prevVersion < 2) {
      // Pre-v2 save: pin everything this player has reached to the v1 layouts.
      d.legacyUpTo = reached;
    } else {
      d.legacyUpTo = lvl(o.legacyUpTo, 0) ?? 0;
    }
    if (prevVersion === 2) {
      // v2-era save: what they reached beyond the v1 pin keeps its v2 layout.
      d.v2UpTo = Math.max(d.legacyUpTo, reached);
    } else if (prevVersion > 2) {
      d.v2UpTo = lvl(o.v2UpTo, 0) ?? 0;
    }
    if (prevVersion === 3) {
      // v3-era save: everything reached so far keeps its classic layout.
      d.v3UpTo = Math.max(d.v2UpTo, reached);
    } else if (prevVersion > 3) {
      d.v3UpTo = lvl(o.v3UpTo, 0) ?? 0;
    }
    if (prevVersion === 4) {
      d.v4UpTo = Math.max(d.v3UpTo, reached);
    } else if (prevVersion > 4) {
      d.v4UpTo = lvl(o.v4UpTo, 0) ?? 0;
    }
    if (prevVersion === 5) {
      d.v5UpTo = Math.max(d.v4UpTo, reached);
    } else if (prevVersion > 5) {
      d.v5UpTo = lvl(o.v5UpTo, 0) ?? 0;
    }
    if (prevVersion === 6) {
      d.v6UpTo = Math.max(d.v5UpTo, reached);
    } else if (prevVersion > 6) {
      d.v6UpTo = lvl(o.v6UpTo, 0) ?? 0;
    }
    if (Array.isArray(o.seenMechanics)) {
      d.seenMechanics = o.seenMechanics.filter((m) => m === 'double' || m === 'rubber' || m === 'tape' || m === 'hole' || m === 'ghost');
    }
    d.holeTipSeen = o.holeTipSeen === true;
    d.version = SAVE_VERSION;
    return d;
  }

  save(): void {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.data));
    } catch {
      /* ignore quota / privacy-mode errors */
    }
  }

  /**
   * Store a successful run. Stars only ever improve: a replay with fewer
   * hearts left never lowers a level's best. The fastest time is kept separately
   * (it plays no part in stars).
   */
  recordResult(level: number, stars: number, seconds: number): RecordResult {
    const key = String(level);
    const prev = this.data.levels[key];
    const prevStars = prev?.stars ?? 0;
    const prevBest = prev?.best ?? null;
    const newBestStars = stars > prevStars;
    const newBestTime = prevBest === null || seconds < prevBest;
    const rec: LevelRecord = { stars: Math.max(prevStars, stars), best: newBestTime ? seconds : prevBest };
    this.data.levels[key] = rec;
    this.save();
    return { ...rec, prevStars, prevBest, firstClear: !prev, newBestStars, newBestTime, gained: rec.stars - prevStars };
  }

  /** Generator version a level is built with for this player. */
  generatorVersionFor(level: number): number {
    if (level <= this.data.legacyUpTo) return 1;
    if (level <= this.data.v2UpTo) return 2;
    if (level <= this.data.v3UpTo) return 3;
    if (level <= this.data.v4UpTo) return 4;
    if (level <= this.data.v5UpTo) return 5;
    if (level <= this.data.v6UpTo) return 6;
    return GENERATOR_VERSION;
  }

  starsFor(level: number): number {
    return this.data.levels[String(level)]?.stars ?? 0;
  }

  totalStars(): number {
    let t = 0;
    for (const r of Object.values(this.data.levels)) t += r.stars;
    return t;
  }

  update(patch: Partial<SaveData>): void {
    Object.assign(this.data, patch);
    this.save();
  }
}
