/**
 * Global, versioned constants. Changing GLOBAL_SEED or GENERATOR_VERSION changes
 * every generated level, so only bump GENERATOR_VERSION deliberately (and update
 * tests/golden.json) when a new set of levels is intended.
 */
// Keeps the game's original working name on purpose: it seeds every level,
// so changing it would change every puzzle.
export const GLOBAL_SEED = 'ArrowOut3D::global::2026';
export const STRATEGY_GENERATOR_VERSION = 5;
export const EARLY_LEVELS_GENERATOR_VERSION = 6;
export const GENERATOR_VERSION = EARLY_LEVELS_GENERATOR_VERSION;
export const SPECIAL_MECHANICS_GENERATOR_VERSION = 4;
/**
 * The classic layouts (generator v3) are frozen: version 4 builds every level
 * on the v3 board and then adds the special mechanics, so seeds, plans and
 * difficulty tiers keep using this version number.
 */
export const CLASSIC_GENERATOR_VERSION = 3;

/**
 * When each special mechanic arrives (generator v4). Change freely: every
 * level number below is read from here, nowhere else.
 * - intro: a hand-made tutorial level for the mechanic.
 * - intro + 1 .. exploreTo: levels featuring that mechanic, except the
 *   `exploreClassicAt`-th one, a classic breather.
 * - From pairsFrom: two mechanics can share a level; from allFrom: all three.
 * - Once they combine, about `classicShare` of levels stay classic.
 */
export const MECHANIC_MILESTONES = {
  double: { intro: 11, exploreTo: 15 },
  rubber: { intro: 16, exploreTo: 20 },
  tape: { intro: 21, exploreTo: 25 },
  pairsFrom: 26,
  allFrom: 36,
  exploreClassicAt: 3,
  classicShare: 0.3,
};

/** How many of each element a level gets, by its pencil count n. */
export const MECHANIC_AMOUNTS = {
  double: (n: number) => Math.max(1, Math.min(3, Math.round(n / 9))),
  rubber: (n: number) => (n >= 22 ? 3 : n >= 12 ? 2 : 1),
  tape: (n: number) => (n >= 16 ? 2 : 1),
};

/**
 * Master switch for ads. When false no commercial or rewarded breaks are
 * shown; rewarded features (extra hint, continue) are granted directly.
 */
export const ADS_ENABLED = true;

export const MAX_HEARTS = 3;

/** Hints a brand-new player starts with. The balance carries over between levels and sessions. */
export const START_HINTS = 5;
/** Hints granted for one completed rewarded ad (only when the balance is 0). */
export const HINTS_PER_REWARD = 5;
export const MAX_LEVEL = 100000;

/** Arrow colour palette (index is stored in level data). */
export const PALETTE: readonly string[] = [
  '#3A8FF2', // blue
  '#FBC935', // yellow
  '#F68BAB', // pink
  '#7FD24B', // green
  '#9A5FE0', // purple
  '#F5923C', // orange
  '#47D3EF', // cyan
  '#EE4A4C', // red
];

/** Illustrated environments; colours for the 2D backdrop behind the board. */
export interface Theme {
  name: string;
  /** Gradient top / bottom. */
  bgTop: string;
  bgBottom: string;
  /** Soft decoration shades (foliage, accents, outlines). */
  deco: [string, string, string];
  kind: 'garden' | 'desert' | 'lavender' | 'snow' | 'autumn' | 'tropical' | 'underwater';
}

export const THEMES: readonly Theme[] = [
  { name: 'Green Garden', bgTop: '#08a3a0', bgBottom: '#0aa9a1', deco: ['#8ee05e', '#55c96f', '#1d927e'], kind: 'garden' },
  { name: 'Sandy Desert', bgTop: '#f6cf91', bgBottom: '#eab571', deco: ['#79c27a', '#e0a35b', '#c98d48'], kind: 'desert' },
  { name: 'Lavender Meadow', bgTop: '#b9a6ea', bgBottom: '#a28fdd', deco: ['#8a6ad6', '#86c98f', '#8777c9'], kind: 'lavender' },
  { name: 'Snowy Wonderland', bgTop: '#a7d8f3', bgBottom: '#86c3ea', deco: ['#ffffff', '#6fb2b0', '#6fa9d6'], kind: 'snow' },
  { name: 'Autumn Forest', bgTop: '#f3a964', bgBottom: '#e48c4c', deco: ['#d9622b', '#f6c04d', '#c8642c'], kind: 'autumn' },
  { name: 'Tropical Island', bgTop: '#3fcad8', bgBottom: '#28b0c6', deco: ['#4ccb6c', '#f6dd9e', '#1f97ad'], kind: 'tropical' },
  { name: 'Underwater World', bgTop: '#3a8fdc', bgBottom: '#2468b8', deco: ['#3fbf86', '#ff8f8f', '#1f5aa3'], kind: 'underwater' },
];

/** Deterministic: the environment changes every ten levels. */
export function themeIndexForLevel(level: number): number {
  return Math.floor((Math.max(1, level) - 1) / 10) % THEMES.length;
}

// Original working name kept on purpose: renaming the key would lose saved progress.
export const SAVE_KEY = 'arrowout3d.save';
/**
 * 2: adds `legacyUpTo` (levels kept on generator v1 for players who started there).
 * 3: adds `v2UpTo` (levels kept on generator v2 for players who reached them there).
 * 4: adds `v3UpTo` (levels kept on generator v3) and `seenMechanics`.
 * 5: adds `v4UpTo` so already-reached levels retain their v4 layout.
 * 6: adds `v5UpTo` so already-reached levels retain their v5 layout.
 */
export const SAVE_VERSION = 6;

// ------------------------------------------------------------------ level design
// Everything that shapes puzzle difficulty lives here so it can be tuned after
// playtests. Changing any of it changes generated levels: bump
// GENERATOR_VERSION and regenerate tests/golden.json when you do.

export type ProfileName = 'tutorial' | 'easy' | 'medium' | 'hard' | 'expert' | 'master';
export type PuzzleStructure = 'open' | 'single' | 'chain' | 'branching' | 'multi' | 'bottleneck' | 'mixed';

/**
 * Generation targets per difficulty profile. Ranges are soft: the generator
 * aims for them and keeps the closest valid candidate when a board can't
 * reach them. `openings` is either a share of pencils (pct) or an absolute
 * count; `depth` counts dependency levels (0 = everything free at once).
 */
export interface DifficultyProfile {
  openings: { pct?: [number, number]; count?: [number, number] };
  depth: [number, number];
  occupancy: [number, number];
  /** Share of solution steps with exactly one valid move. */
  minForcedShare: number;
  /** How strongly placement closes openings (0 = don't care). */
  closeOpenings: number;
}

export const DIFFICULTY_PROFILES: Record<ProfileName, DifficultyProfile> = {
  tutorial: { openings: { pct: [0.7, 1] }, depth: [0, 1], occupancy: [0.3, 0.6], minForcedShare: 0, closeOpenings: 0 },
  easy: { openings: { pct: [0.4, 0.6] }, depth: [1, 3], occupancy: [0.5, 0.75], minForcedShare: 0, closeOpenings: 0.7 },
  medium: { openings: { pct: [0.2, 0.4] }, depth: [3, 5], occupancy: [0.65, 0.85], minForcedShare: 0.2, closeOpenings: 1.4 },
  hard: { openings: { count: [1, 3] }, depth: [5, 8], occupancy: [0.75, 0.9], minForcedShare: 0.35, closeOpenings: 2.4 },
  expert: { openings: { count: [1, 2] }, depth: [8, 12], occupancy: [0.8, 0.95], minForcedShare: 0.45, closeOpenings: 3.2 },
  // Exactly one opening is the aim (closing passes target 1); about a third of
  // boards reach it, so two is accepted rather than forcing extra attempts.
  master: { openings: { count: [1, 2] }, depth: [12, 20], occupancy: [0.82, 0.98], minForcedShare: 0.5, closeOpenings: 4 },
};

/**
 * Level plan: which profile and puzzle structures each range uses. Ranges are
 * inclusive; the last entry covers everything after it. Levels 1-3 are the
 * hand-made tutorials. `breather` levels (see core/difficulty) drop one
 * profile for a moment of recovery.
 */
export const LEVEL_PLAN: {
  from: number;
  to: number;
  profile: ProfileName;
  structures: PuzzleStructure[];
  /** Optional extra pressure within a profile (more closing, more forced moves). */
  tighten?: number;
}[] = [
  { from: 1, to: 5, profile: 'tutorial', structures: ['open'] },
  { from: 6, to: 10, profile: 'easy', structures: ['open', 'chain'] },
  { from: 11, to: 20, profile: 'medium', structures: ['chain', 'chain', 'open'] },
  { from: 21, to: 30, profile: 'medium', structures: ['single', 'chain', 'open'] },
  { from: 31, to: 50, profile: 'hard', structures: ['branching', 'multi', 'single', 'chain'] },
  { from: 51, to: 75, profile: 'hard', structures: ['bottleneck', 'branching', 'multi', 'chain', 'single'], tighten: 1 },
  { from: 76, to: 100, profile: 'expert', structures: ['mixed', 'mixed', 'bottleneck', 'branching', 'multi', 'chain'] },
  { from: 101, to: Infinity, profile: 'master', structures: ['mixed', 'mixed', 'bottleneck', 'branching', 'multi', 'chain', 'single'] },
];

/** Every few levels past 100 the master profile eases to expert for variety. */
export const MASTER_EASE_EVERY = 4;

/**
 * The first levels of a range whose profile is harder than the range before
 * keep the previous profile with extra pressure, so a new profile never
 * arrives as a sudden spike.
 */
export const RAMP_IN_LEVELS = 2;

/**
 * Placement preferences per structure (scaled by the profile's closeOpenings
 * for the `open` term):
 *  open:   block a pencil that is currently free (fewer openings)
 *  chain:  extend the longest dependency chain
 *  multi:  add a second blocker to an already blocked pencil
 *  branch: unblock several pencils at once when removed
 *  bottle: block as many pencils as possible with one pencil
 */
export const STRUCTURE_WEIGHTS: Record<PuzzleStructure, { open: number; chain: number; multi: number; branch: number; bottle: number }> = {
  open: { open: 0.4, chain: 0.6, multi: 0.3, branch: 0.2, bottle: 0.2 },
  single: { open: 1.6, chain: 1.6, multi: 0.6, branch: 0.6, bottle: 0.4 },
  chain: { open: 1.2, chain: 3.2, multi: 0.3, branch: 0, bottle: 0 },
  branching: { open: 1.2, chain: 1.4, multi: 0.5, branch: 2.8, bottle: 0.4 },
  multi: { open: 1.2, chain: 1.4, multi: 2.6, branch: 0.6, bottle: 0.4 },
  bottleneck: { open: 1.2, chain: 1.4, multi: 0.8, branch: 1, bottle: 2.4 },
  mixed: { open: 1.3, chain: 2, multi: 1.2, branch: 1.2, bottle: 1 },
};

// ------------------------------------------------------------------ composition (generator v3)

/** Curved pencil families the v3 generator can aim for (see core/shapes). */
export type CurvedShape = 'L' | 'J' | 'U' | 'S' | 'zigzag' | 'multi';

/**
 * Pencil shapes per difficulty profile (generator v3). Curved pencils are the
 * game's signature, straight ones a supporting cast.
 *  curvedPct  share of pencils that must be curved (rounded to whole pencils)
 *  minTypes   distinct shape families required (straight counts as one; small
 *             boards need fewer: at most one family per three pencils)
 *  weights    how often each curved family is aimed for (absent = not used yet)
 *  lenBonus   extra cells allowed over the board tier's pencil length
 *  turnBoost  extra bend chance for free-growing pencils
 *  snug       preference for pencils that nestle against their neighbours
 */
export interface ShapeProfile {
  curvedPct: number;
  minTypes: number;
  weights: Partial<Record<CurvedShape, number>>;
  lenBonus: number;
  turnBoost: number;
  snug: number;
}

export const SHAPE_PROFILES: Record<ProfileName, ShapeProfile> = {
  tutorial: { curvedPct: 40, minTypes: 2, weights: { L: 1 }, lenBonus: 0, turnBoost: 0.1, snug: 0.4 },
  easy: { curvedPct: 60, minTypes: 3, weights: { L: 3, J: 2, U: 1.2 }, lenBonus: 2, turnBoost: 0.15, snug: 0.6 },
  medium: { curvedPct: 70, minTypes: 4, weights: { L: 1.6, J: 1.4, U: 2.2, S: 2.2 }, lenBonus: 2, turnBoost: 0.2, snug: 0.8 },
  hard: { curvedPct: 80, minTypes: 4, weights: { L: 1.2, J: 1.3, U: 1.6, S: 1.6, zigzag: 1, multi: 2.2 }, lenBonus: 0, turnBoost: 0.2, snug: 1 },
  expert: { curvedPct: 85, minTypes: 5, weights: { L: 1, J: 1.2, U: 1.5, S: 1.5, zigzag: 1.6, multi: 2.8 }, lenBonus: 0, turnBoost: 0.25, snug: 1.2 },
  master: { curvedPct: 90, minTypes: 5, weights: { L: 0.9, J: 1.1, U: 1.4, S: 1.5, zigzag: 1.7, multi: 3.2 }, lenBonus: 0, turnBoost: 0.25, snug: 1.3 },
};

/**
 * Escape-direction rules (generator v3). Boards of `largeFrom` or more pencils
 * need `minDirsLarge` directions and no direction above `maxDominantPct`;
 * smaller boards need `minDirsSmall`.
 */
export const DIRECTION_RULES = { largeFrom: 6, minDirsLarge: 3, minDirsSmall: 2, maxDominantPct: 50 };

/**
 * Star-rating target time, worked out from the generated puzzle itself (no
 * per-difficulty fixed times). Every term counts one thing once:
 *   base observation
 * + perMove      x required successful moves (a taped pair is one move)
 * + perForced    x steps with exactly one possible move (finding it)
 * + perDepth     x dependency layers (chains to plan through)
 * + perMissingOpening x openings short of `openingsAtEase` at the start
 * + perDouble / perRubber / perTape x special elements
 * + the unavoidable animation wait (see ESCAPE_ANIM): once per dependency
 *   layer the next pencil must wait for its blocker to slide out of its path.
 * Rounded up to whole seconds, at least `min`. Same level + generator version
 * = same target for everyone. Tutorial levels have no target. All values are
 * starting points for play-test tuning.
 */
export const TARGET_TIME = {
  base: 3,
  perMove: 1.5,
  perForced: 0.5,
  perDepth: 0.75,
  perMissingOpening: 0.5,
  openingsAtEase: 3,
  perDouble: 1,
  perRubber: 0.5,
  perTape: 1.5,
  /** Typical distance from a pencil's head to the board edge, in cells (for the wait). */
  waitEdgeDistance: 2.5,
  min: 6,
};

/**
 * The escape slide (render/animationController EscapeAnim uses these): a
 * short wind-up, then it launches at `v0` cells/s and speeds up by `accel`
 * to `vMax`. Its path is reserved until its tail has left the board, so a
 * pencil it was blocking can only start then.
 */
export const ESCAPE_ANIM = { wind: 0.14, v0: 10, accel: 85, vMax: 34, exitMargin: 0.95 };
