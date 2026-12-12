import { describe, expect, it } from 'vitest';
import { CHEER_KEYS, pickCheer } from '../src/ui/cheers';
import { STRINGS } from '../src/i18n/strings';

describe('win card cheers', () => {
  it('never shows the same cheer twice in a row, and uses all twelve', () => {
    let prev = -1;
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const next = pickCheer(prev);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(CHEER_KEYS.length);
      expect(next).not.toBe(prev);
      seen.add(next);
      prev = next;
    }
    expect(seen.size).toBe(12);
    // Edge values of the random source stay in range and still skip the previous one.
    expect(pickCheer(11, () => 0.9999999)).toBe(10);
    expect(pickCheer(0, () => 0)).toBe(1);
    expect(pickCheer(-1, () => 0.9999999)).toBe(11);
  });

  it('has twelve different, short cheers in every language', () => {
    for (const [lang, s] of Object.entries(STRINGS)) {
      const texts = CHEER_KEYS.map((k) => (s as Record<string, string>)[k]);
      for (const text of texts) {
        expect(text, lang).toBeTruthy();
        expect(text.length, `${lang}: ${text}`).toBeLessThanOrEqual(18);
      }
      expect(new Set(texts).size, lang).toBe(12);
    }
  });
});
