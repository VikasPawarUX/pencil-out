import type { Mechanic, PuzzleStructure } from './types';

interface StrategyLevel {
  seedOffset: number;
  mechanics?: readonly Mechanic[];
  buildStructure?: PuzzleStructure;
}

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
