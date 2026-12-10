import type { Mechanic, PuzzleStructure } from './types';

interface StrategyLevel {
  seedOffset: number;
  mechanics?: readonly Mechanic[];
  buildStructure?: PuzzleStructure;
  tighten?: number;
}

/** Screened layouts that introduce decisions before the strategy progression. */
export const EARLY_LEVELS: Readonly<Partial<Record<number, StrategyLevel>>> = {
  5: { seedOffset: 19200, buildStructure: 'branching', tighten: 1.25 },
  6: { seedOffset: 10500, buildStructure: 'multi', tighten: 1.25 },
  7: { seedOffset: 10100, buildStructure: 'open', tighten: 1.25 },
  8: { seedOffset: 17800, buildStructure: 'single', tighten: 1.25 },
  9: { seedOffset: 19200, buildStructure: 'branching' },
  10: { seedOffset: 10200, buildStructure: 'multi' },
  12: { seedOffset: 13900, buildStructure: 'branching' },
  13: { seedOffset: 19600, buildStructure: 'multi' },
  14: { seedOffset: 10300, buildStructure: 'branching' },
  15: { seedOffset: 12400, buildStructure: 'chain' },
};

/**
 * Generator v5's first strategy progression, after all three mechanics have
 * been taught. Each group alternates a single opening, several dependencies
 * to resolve, and one move that unlocks a group. Fixed seeds keep these
 * screened boards deterministic without a larger search during play.
 */
export const STRATEGY_LEVELS: Readonly<Partial<Record<number, StrategyLevel>>> = {
  31: { seedOffset: 1700, mechanics: [], buildStructure: 'single' },
  32: { seedOffset: 5400, mechanics: ['double', 'tape'] },
  33: { seedOffset: 5500 },
  34: { seedOffset: 1400 },
  35: { seedOffset: 4000 },
  36: { seedOffset: 1100 },
  37: { seedOffset: 3900 },
  38: { seedOffset: 400 },
  39: { seedOffset: 7000, mechanics: ['double', 'tape'], buildStructure: 'branching' },
  40: { seedOffset: 2200, mechanics: ['double', 'rubber'], buildStructure: 'single' },
  41: { seedOffset: 2500 },
  42: { seedOffset: 2200 },
};
