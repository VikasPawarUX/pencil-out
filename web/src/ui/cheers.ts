/**
 * Win card titles: a short cheer instead of "Level N Complete" (the level
 * badge stays visible behind the card, so the number is still there).
 * Each one is translated in i18n/strings (cheer1..cheer12).
 */
export const CHEER_KEYS = [
  'cheer1', 'cheer2', 'cheer3', 'cheer4', 'cheer5', 'cheer6',
  'cheer7', 'cheer8', 'cheer9', 'cheer10', 'cheer11', 'cheer12',
] as const;

/** A random cheer index, never the same as `prev` (the last one shown; -1 for none). */
export function pickCheer(prev: number, rand: () => number = Math.random): number {
  const n = CHEER_KEYS.length;
  if (prev < 0 || prev >= n) return Math.min(n - 1, Math.floor(rand() * n));
  // Pick among the other n - 1 and step over the previous one.
  const i = Math.min(n - 2, Math.floor(rand() * (n - 1)));
  return i >= prev ? i + 1 : i;
}
