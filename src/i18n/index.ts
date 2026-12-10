import { STRINGS, type StringKey } from './strings';

export type { StringKey };
export type LangCode = keyof typeof STRINGS;

/**
 * Flags are small inline SVGs (3:2), not emoji: Windows has no flag emoji,
 * and SVGs look the same everywhere.
 */
const flag = (body: string) => `<svg class="flag" viewBox="0 0 30 20" aria-hidden="true">${body}</svg>`;
const hStripes = (...c: string[]) =>
  c.map((col, i) => `<rect y="${(20 / c.length) * i}" width="30" height="${20 / c.length + 0.05}" fill="${col}"/>`).join('');
const vStripes = (...c: string[]) =>
  c.map((col, i) => `<rect x="${(30 / c.length) * i}" width="${30 / c.length + 0.05}" height="20" fill="${col}"/>`).join('');
/** Nordic cross: background, outer cross, optional inner cross. */
const nordic = (bg: string, cross: string, inner?: string) =>
  `<rect width="30" height="20" fill="${bg}"/><rect x="8" width="5" height="20" fill="${cross}"/><rect y="7.5" width="30" height="5" fill="${cross}"/>` +
  (inner ? `<rect x="9.4" width="2.2" height="20" fill="${inner}"/><rect y="8.9" width="30" height="2.2" fill="${inner}"/>` : '');

const malaysiaStripes = Array.from({ length: 14 }, (_, i) =>
  `<rect y="${(20 / 14) * i}" width="30" height="${20 / 14 + 0.05}" fill="${i % 2 ? '#fff' : '#cc0001'}"/>`,
).join('');

const FLAGS: Record<LangCode, string> = {
  en: flag(
    '<rect width="30" height="20" fill="#012169"/>' +
      '<path d="M0 0 30 20M30 0 0 20" stroke="#fff" stroke-width="4"/>' +
      '<path d="M0 0 30 20M30 0 0 20" stroke="#c8102e" stroke-width="1.5"/>' +
      '<path d="M15 0v20M0 10h30" stroke="#fff" stroke-width="6"/>' +
      '<path d="M15 0v20M0 10h30" stroke="#c8102e" stroke-width="3.4"/>',
  ),
  fr: flag(vStripes('#0055a4', '#fff', '#ef4135')),
  de: flag(hStripes('#000', '#dd0000', '#ffce00')),
  es: flag('<rect width="30" height="20" fill="#aa151b"/><rect y="5" width="30" height="10" fill="#f1bf00"/>'),
  pt: flag(
    '<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.6 27.2 10 15 17.4 2.8 10Z" fill="#ffdf00"/>' +
      '<circle cx="15" cy="10" r="4.4" fill="#002776"/><path d="M10.8 9.1q4.4-1 8.3 1.7" stroke="#fff" stroke-width="0.9" fill="none"/>',
  ),
  it: flag(vStripes('#009246', '#fff', '#ce2b37')),
  nl: flag(hStripes('#ae1c28', '#fff', '#21468b')),
  id: flag(hStripes('#ff0000', '#fff')),
  ms: flag(
    malaysiaStripes +
      '<rect width="15" height="11.43" fill="#010066"/>' +
      '<circle cx="6.2" cy="5.7" r="3.6" fill="#fc0"/><circle cx="7.3" cy="5.7" r="3" fill="#010066"/>' +
      '<path d="m11.4 3.2.6 1.6 1.7-.4-.9 1.5 1.4 1-1.7.2.2 1.7-1.3-1.1-1.3 1.1.2-1.7-1.7-.2 1.4-1-.9-1.5 1.7.4Z" fill="#fc0"/>',
  ),
  sv: flag(nordic('#006aa7', '#fecc00')),
  no: flag(nordic('#ba0c2f', '#fff', '#00205b')),
  da: flag(nordic('#c8102e', '#fff')),
  fi: flag(nordic('#fff', '#002f6c')),
  tr: flag(
    '<rect width="30" height="20" fill="#e30a17"/><circle cx="11" cy="10" r="5" fill="#fff"/>' +
      '<circle cx="12.4" cy="10" r="4" fill="#e30a17"/><path d="m15.8 10 5.4-1.8-3.3 4.6V7.2l3.3 4.6Z" fill="#fff"/>',
  ),
  pl: flag(hStripes('#fff', '#dc143c')),
  vi: flag('<rect width="30" height="20" fill="#da251d"/><path d="m15 4 1.4 4.3h4.5l-3.6 2.6 1.4 4.3-3.7-2.6-3.7 2.6 1.4-4.3-3.6-2.6h4.5Z" fill="#ff0"/>'),
  fil: flag(
    hStripes('#0038a8', '#ce1126') +
      '<path d="M0 0 17.3 10 0 20Z" fill="#fff"/>' +
      '<circle cx="5.8" cy="10" r="1.7" fill="#fcd116"/>' +
      '<path d="M5.8 7v6M2.8 10h6M3.7 7.9l4.2 4.2m0-4.2-4.2 4.2" stroke="#fcd116" stroke-width=".65"/>' +
      '<path d="m2 3 .3 1h1l-.8.6.3 1-.8-.6-.8.6.3-1-.8-.6h1Zm0 11.5.3 1h1l-.8.6.3 1-.8-.6-.8.6.3-1-.8-.6h1ZM14 8.8l.3 1h1l-.8.6.3 1-.8-.6-.8.6.3-1-.8-.6h1Z" fill="#fcd116"/>',
  ),
  ro: flag(vStripes('#002b7f', '#fcd116', '#ce1126')),
  cs: flag(hStripes('#fff', '#d7141a') + '<path d="M0 0 15 10 0 20Z" fill="#11457e"/>'),
  hu: flag(hStripes('#ce2939', '#fff', '#477050')),
};

/** Language names are shown in their own language, in this order. */
export const LANGUAGES: { code: LangCode; name: string; flag: string }[] = (
  [
    ['en', 'English'],
    ['fr', 'Français'],
    ['de', 'Deutsch'],
    ['es', 'Español'],
    ['pt', 'Português'],
    ['it', 'Italiano'],
    ['nl', 'Nederlands'],
    ['id', 'Bahasa Indonesia'],
    ['ms', 'Bahasa Melayu'],
    ['sv', 'Svenska'],
    ['no', 'Norsk'],
    ['da', 'Dansk'],
    ['fi', 'Suomi'],
    ['tr', 'Türkçe'],
    ['pl', 'Polski'],
    ['vi', 'Tiếng Việt'],
    ['fil', 'Filipino'],
    ['ro', 'Română'],
    ['cs', 'Čeština'],
    ['hu', 'Magyar'],
  ] as [LangCode, string][]
).map(([code, name]) => ({ code, name, flag: FLAGS[code] }));

export function isLangCode(v: unknown): v is LangCode {
  return typeof v === 'string' && v in STRINGS;
}

/** Best match for the browser's languages; English when nothing matches. */
export function detectLanguage(): LangCode {
  const prefs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  for (const p of prefs) {
    const base = (p || '').toLowerCase().split('-')[0];
    const code = base === 'nb' || base === 'nn' ? 'no' : base === 'in' ? 'id' : base === 'tl' ? 'fil' : base;
    if (isLangCode(code)) return code;
  }
  return 'en';
}

let current: LangCode = 'en';
const listeners = new Set<() => void>();

export function language(): LangCode {
  return current;
}

/** Switch language now: every listener re-renders its text immediately. */
export function setLanguage(code: LangCode): void {
  current = code;
  if (typeof document !== 'undefined') document.documentElement.lang = code;
  for (const fn of listeners) fn();
}

export function onLanguageChange(fn: () => void): void {
  listeners.add(fn);
}

/** Translated text for a key, with {n}/{t} placeholders filled in. */
export function t(key: StringKey, params: Record<string, string | number> = {}): string {
  const s = STRINGS[current][key] ?? STRINGS.en[key];
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}
