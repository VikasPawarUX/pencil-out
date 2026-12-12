import { MAX_HEARTS } from '../config';

/**
 * Star rating: only accuracy counts. Players take as long as they like and
 * may use hints freely; the stars are the hearts still left at the end
 * (3 hearts: 3 stars, 2: 2, 1: 1). Losing the last heart fails the level.
 */
export function starsFor(hearts: number): number {
  if (hearts <= 0) return 0;
  return Math.min(MAX_HEARTS, Math.floor(hearts));
}

/** MM:SS (minutes keep counting past 59), for the completion time on the win card. */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
