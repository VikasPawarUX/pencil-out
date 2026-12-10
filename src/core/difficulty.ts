import { CLASSIC_GENERATOR_VERSION, GLOBAL_SEED } from '../config';
import { Rng, hashString } from './rng';

export interface DifficultyParams {
  tier: string;
  width: number;
  height: number;
  minArrows: number;
  maxArrows: number;
  minLen: number;
  maxLen: number;
  /** Probability of turning at each growth step. */
  turnChance: number;
  /** Fraction of cells the generator tries to fill. */
  targetOccupancy: number;
  /** Puzzles below this fill are rejected. */
  minOccupancy: number;
  /** How strongly placements that block existing arrows are preferred. */
  blockWeight: number;
  /** Max share of arrows removable at the start. */
  maxFreeRatio: number;
  /** Min number of removal waves (dependency chain depth). */
  minDepth: number;
  /** Candidate placements evaluated per arrow. */
  candidates: number;
  breather: boolean;
}

interface Tier {
  from: number;
  to: number;
  size: number;
  name: string;
  arrows: [number, number];
  len: [number, number];
  turn: [number, number];
  occ: number;
  minOcc: number;
  block: [number, number];
  free: [number, number];
  depth: [number, number];
}

/** Initial balancing targets (see README); interpolated within each tier. */
const TIERS: Tier[] = [
  { from: 4, to: 10, size: 5, name: 'Very easy', arrows: [5, 8], len: [2, 4], turn: [0.25, 0.35], occ: 0.8, minOcc: 0.56, block: [1.5, 2.5], free: [0.6, 0.5], depth: [2, 3] },
  { from: 11, to: 20, size: 6, name: 'Easy', arrows: [7, 12], len: [2, 5], turn: [0.3, 0.4], occ: 0.82, minOcc: 0.6, block: [2.5, 3.5], free: [0.5, 0.42], depth: [3, 3] },
  { from: 21, to: 35, size: 7, name: 'Moderate', arrows: [10, 16], len: [2, 5], turn: [0.35, 0.45], occ: 0.84, minOcc: 0.62, block: [3, 4], free: [0.45, 0.36], depth: [3, 4] },
  { from: 36, to: 50, size: 8, name: 'Moderate+', arrows: [12, 20], len: [2, 6], turn: [0.38, 0.45], occ: 0.84, minOcc: 0.64, block: [3.5, 4.5], free: [0.4, 0.33], depth: [4, 5] },
  { from: 51, to: 75, size: 9, name: 'Challenging', arrows: [16, 25], len: [2, 6], turn: [0.4, 0.5], occ: 0.85, minOcc: 0.65, block: [4, 5], free: [0.36, 0.3], depth: [4, 5] },
  { from: 76, to: 100, size: 10, name: 'Hard', arrows: [20, 30], len: [2, 7], turn: [0.42, 0.5], occ: 0.86, minOcc: 0.66, block: [4.5, 5.5], free: [0.32, 0.27], depth: [5, 6] },
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Every ninth level from 13 on is a deliberately gentler "breather". */
export function isBreather(level: number): boolean {
  return level >= 13 && level % 9 === 4;
}

export function getDifficulty(level: number, version: number = CLASSIC_GENERATOR_VERSION): DifficultyParams {
  const breather = isBreather(level);
  let p: DifficultyParams;
  const tier = TIERS.find((t) => level >= t.from && level <= t.to);
  if (tier) {
    const t = tier.to === tier.from ? 1 : (level - tier.from) / (tier.to - tier.from);
    p = {
      tier: tier.name,
      width: tier.size,
      height: tier.size,
      minArrows: tier.arrows[0],
      maxArrows: tier.arrows[1],
      minLen: tier.len[0],
      maxLen: tier.len[1],
      turnChance: lerp(tier.turn[0], tier.turn[1], t),
      targetOccupancy: tier.occ,
      minOccupancy: tier.minOcc,
      blockWeight: lerp(tier.block[0], tier.block[1], t),
      maxFreeRatio: lerp(tier.free[0], tier.free[1], t),
      minDepth: Math.round(lerp(tier.depth[0], tier.depth[1], t)),
      candidates: 14 + tier.size * 2,
      breather,
    };
  } else {
    // 101+: deterministic board size per level, 8x8 .. 12x12, comfortable on mobile.
    const rng = new Rng(hashString(`${GLOBAL_SEED}|v${version}|size|${level}`));
    const roll = rng.next();
    const w = roll < 0.15 ? 8 : roll < 0.4 ? 9 : roll < 0.7 ? 10 : roll < 0.9 ? 11 : 12;
    let h = w + rng.pick([-1, 0, 0, 0, 1]);
    h = Math.min(12, Math.max(8, h));
    const area = w * h;
    // Triangle wave (12-level period) so later levels vary rather than plateau.
    // Only + - * / are used: transcendental Math functions are not guaranteed
    // bit-identical across engines, and generation must be.
    const k = (level - 101) % 12;
    const wave = (k <= 6 ? k : 12 - k) / 6;
    p = {
      tier: 'Advanced',
      width: w,
      height: h,
      minArrows: Math.round(area * 0.18),
      maxArrows: Math.round(area * 0.3),
      minLen: 2,
      maxLen: w >= 11 ? 8 : 7,
      turnChance: 0.45 + wave * 0.08,
      targetOccupancy: 0.86,
      minOccupancy: 0.66,
      blockWeight: 5 + wave,
      maxFreeRatio: 0.3 - wave * 0.04,
      minDepth: 5 + (wave > 0.6 ? 1 : 0),
      candidates: 36,
      breather,
    };
  }
  if (breather) {
    p.blockWeight *= 0.5;
    p.maxFreeRatio = Math.min(0.7, p.maxFreeRatio + 0.15);
    p.minDepth = Math.max(2, p.minDepth - 2);
    p.tier += ' (breather)';
  }
  return p;
}
