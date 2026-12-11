import { StickerConfetti } from './stickerConfetti';
import { MAX_HEARTS } from '../config';
import { formatTime } from '../game/rating';
import { CHEER_KEYS, pickCheer } from './cheers';
import { LANGUAGES, language, onLanguageChange, t, type LangCode } from '../i18n';

/** Toast text: a fixed string, or a function so it can follow language changes. */
type Text = string | (() => string);

/** Everything the win card shows about a finished run. */
export interface LevelResult {
  level: number;
  stars: number;
  hearts: number;
  /** Seconds of play: shown on the win card, never part of the rating. */
  time: number;
  /** More stars than this level's previous best (not on a first clear). */
  newBest: boolean;
}

const STAR_PATH = 'M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z';
/** Star sticker: white die-cut margin, ink-outlined gold fill, shine. */
const STAR_SVG = `<svg viewBox="0 0 24 24"><path class="cut" d="${STAR_PATH}"/><path class="fill" d="${STAR_PATH}"/><ellipse class="shine" cx="9.4" cy="9.6" rx="1.7" ry="1" transform="rotate(-35 9.4 9.6)"/></svg>`;

const HEART_PATH = 'M12 21.2s-9-5.6-9-12.2A5.1 5.1 0 0 1 12 5.6 5.1 5.1 0 0 1 21 9c0 6.6-9 12.2-9 12.2Z';
/** Heart sticker: white die-cut margin, ink-outlined red fill, printed shine. */
const HEART_SVG = `<svg viewBox="0 0 24 24"><path class="cut" d="${HEART_PATH}"/><path class="fill" d="${HEART_PATH}"/><ellipse class="shine" cx="7.8" cy="8.8" rx="2.1" ry="1.3" transform="rotate(-35 7.8 8.8)"/></svg>`;
const AD_ICON = '<svg viewBox="0 0 24 24"><path d="M7 5.5v13l11-6.5z"/></svg>';

export interface UICallbacks {
  pause(): void;
  resume(): void;
  restart(): void;
  hint(): void;
  next(): void;
  replay(): void;
  retry(): void;
  /** One-use holes: undo the move that spent a needed hole (costs a heart). */
  toggleSound(): void;
  toggleMusic(): void;
  setLanguage(code: LangCode): void;
  panelSound(open: boolean): void;
  selectionSound(): void;
  anyInput(): void;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Length of the win card's exit animation (matches .overlay.closing in style.css). */
export const WIN_CLOSE_MS = 200;

/** Minimal DOM interface: HUD, overlays, toast, tutorial hand, confetti. */
export class UIManager {
  private hearts: HTMLElement[] = [];
  private toastTimer = 0;
  private readonly confetti = new StickerConfetti($('confetti') as HTMLCanvasElement);
  private readonly hand = $('hand');
  private readonly toast = $('toast');
  private toastText: Text = '';
  /** Remembered so text can be re-rendered when the language changes. */
  private level = 1;
  private resultLevel = 1;
  /** Win card title: index of the last cheer shown (-1: none yet), and whether it was the final level's title. */
  private cheer = -1;
  private finalTitle: number | null = null;
  private stars = 0;
  private hintCount = 0;
  /** The settings button whose card currently shows the settings panel. */
  private settingsOwner: HTMLElement | null = null;
  private settingsResize: { card: HTMLElement; animation: Animation } | null = null;

  constructor(private readonly cb: UICallbacks) {
    for (const button of document.querySelectorAll('.round-btn')) {
      const dots = document.createElement('span');
      dots.className = 'button-dots';
      dots.setAttribute('aria-hidden', 'true');
      button.prepend(dots);
    }
    const heartsEl = $('hearts');
    for (let i = 0; i < MAX_HEARTS; i++) {
      const h = document.createElement('div');
      h.className = 'heart';
      h.innerHTML = HEART_SVG;
      heartsEl.appendChild(h);
      this.hearts.push(h);
    }
    const bind = (id: string, fn: () => void) => {
      $(id).addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.anyInput();
        fn();
      });
    };
    bind('btn-pause', () => this.cb.pause());
    bind('btn-resume', () => this.cb.resume());
    bind('btn-pause-restart', () => this.cb.restart());
    bind('btn-restart', () => this.cb.restart());
    bind('btn-hint', () => this.cb.hint());
    bind('btn-next', () => this.cb.next());
    bind('btn-replay', () => this.cb.replay());
    const settings = (id: string) => bind(id, () => {
      const button = $(id);
      const open = this.settingsOwner !== button;
      this.cb.panelSound(open);
      this.toggleSettings(button, open, true);
    });
    const languages = (open: boolean) => {
      this.cb.panelSound(open);
      this.showLanguages(open);
    };
    const dismissNoAds = () => {
      this.cb.panelSound(false);
      this.hideNoAds();
    };
    settings('btn-win-settings');
    settings('btn-pause-settings');
    bind('btn-language', () => languages(true));
    bind('btn-lang-close', () => languages(false));
    bind('btn-noads-ok', dismissNoAds);
    $('overlay-noads').addEventListener('click', (e) => {
      if (e.target === $('overlay-noads')) dismissNoAds();
    });
    $('overlay-lang').addEventListener('click', (e) => {
      if (e.target === $('overlay-lang')) languages(false);
    });
    this.buildLanguageList();
    $('app-version').textContent = `v${__APP_VERSION__}`;
    bind('btn-retry', () => this.cb.retry());
    // The fail card shows the same heart sticker as the HUD, lost.
    $('fail-heart').innerHTML = `<div class="heart empty">${HEART_SVG}</div>`;
    bind('btn-sound', () => this.cb.toggleSound());
    bind('btn-music', () => this.cb.toggleMusic());
    this.applyLanguage();
    onLanguageChange(() => this.applyLanguage());
    // Keep pointer events on overlays from reaching the board.
    for (const el of document.querySelectorAll('.overlay, .round-btn')) {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
    }
  }

  /** HUD heights in CSS px, used for camera framing. */
  insets(): { top: number; bottom: number; sides: number } {
    const top = document.querySelector('.hud-top') as HTMLElement;
    const bottom = document.querySelector('.hud-bottom') as HTMLElement;
    const tr = top.getBoundingClientRect();
    const br = bottom.getBoundingClientRect();
    const hearts = $('hearts').getBoundingClientRect();
    const style = getComputedStyle(document.documentElement);
    const safeLeft = parseFloat(style.getPropertyValue('--safe-left')) || 0;
    const safeRight = parseFloat(style.getPropertyValue('--safe-right')) || 0;
    return {
      top: Math.max(tr.bottom, hearts.bottom) + 10,
      bottom: window.innerHeight - br.top + 10,
      sides: Math.max(safeLeft, safeRight),
    };
  }

  setLevel(level: number): void {
    this.level = Math.floor(level);
    const el = $('level-label');
    // Sticky note: a small printed label above a big marker-written number.
    el.setAttribute('aria-label', t('levelAria', { n: this.level }));
    el.innerHTML = `<span class="lvl-k">${t('level')}</span><span class="lvl-n">${this.level}</span>`;
  }

  /** Re-render every piece of text in the current language (no restart needed). */
  private applyLanguage(): void {
    for (const el of document.querySelectorAll<HTMLElement>('[data-i18n]')) el.textContent = t(el.dataset.i18n as never);
    for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria as never));
    for (const el of document.querySelectorAll<HTMLElement>('[data-i18n-title]')) el.setAttribute('title', t(el.dataset.i18nTitle as never));
    for (const b of document.querySelectorAll<HTMLElement>('.settings-btn')) {
      b.setAttribute('aria-label', t(b.getAttribute('aria-expanded') === 'true' ? 'closeSettings' : 'settings'));
    }
    this.setLevel(this.level);
    this.setHintBadge(this.hintCount);
    this.renderResultTitle();
    $('complete-stars').setAttribute('aria-label', t('starsEarned', { n: this.stars }));
    // The current language on the settings chip, and in the list.
    const cur = LANGUAGES.find((l) => l.code === language()) ?? LANGUAGES[0];
    $('btn-language').querySelector('.lang-flag')!.innerHTML = cur.flag;
    $('btn-language').querySelector('.lang-name')!.textContent = cur.name;
    for (const b of $('lang-list').querySelectorAll<HTMLElement>('.lang-item')) {
      b.setAttribute('aria-selected', String(b.dataset.lang === cur.code));
    }
    if (!this.toast.classList.contains('hidden')) this.renderToastText();
  }

  private buildLanguageList(): void {
    const list = $('lang-list');
    for (const l of LANGUAGES) {
      const b = document.createElement('button');
      b.className = 'lang-item';
      b.dataset.lang = l.code;
      b.setAttribute('role', 'option');
      b.lang = l.code;
      b.innerHTML = `<span class="lang-flag">${l.flag}</span><span class="lang-name">${l.name}</span>`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.anyInput();
        this.cb.selectionSound();
        this.cb.setLanguage(l.code);
        // A beat to see the tick land, then back to settings.
        window.setTimeout(() => this.showLanguages(false), 180);
      });
      list.appendChild(b);
    }
  }

  private showLanguages(show: boolean): void {
    $('overlay-lang').classList.toggle('hidden', !show);
    if (show) ($('lang-list').querySelector('[aria-selected="true"]') as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
  }

  setHearts(n: number, change: 'lose' | 'gain' | null = null): void {
    this.hearts.forEach((h, i) => {
      h.classList.toggle('empty', i >= n);
      h.classList.remove('lose', 'gain');
    });
    if (change === 'lose' && this.hearts[n]) {
      void this.hearts[n].offsetWidth;
      this.hearts[n].classList.add('lose');
    }
    if (change === 'gain' && this.hearts[n - 1]) {
      void this.hearts[n - 1].offsetWidth;
      this.hearts[n - 1].classList.add('gain');
    }
  }

  /**
   * The red badge shows the hint balance; at 0 it shows a small play icon
   * (tap = watch an ad for more). `refilled` plays a little bounce.
   */
  setHintBadge(hints: number, refilled = false): void {
    this.hintCount = hints;
    const b = $('hint-badge');
    b.classList.remove('hidden');
    b.classList.toggle('ad', hints <= 0);
    if (hints > 0) b.textContent = String(hints);
    else b.innerHTML = AD_ICON;
    $('btn-hint').setAttribute('aria-label', hints > 0 ? `${t('hint')} (${hints})` : t('hintAd'));
    if (refilled) {
      b.classList.remove('refill');
      void b.offsetWidth;
      b.classList.add('refill');
      window.setTimeout(() => b.classList.remove('refill'), 900);
    }
  }

  /** Friendly note when no rewarded ad could be shown; the game carries on. */
  showNoAds(): void {
    $('overlay-noads').classList.remove('hidden');
  }

  private hideNoAds(): void {
    $('overlay-noads').classList.add('hidden');
  }

  setTheme(bgCss: string, notebookCover: string): void {
    document.documentElement.style.setProperty('--bg', bgCss);
    $('hud').style.setProperty('--notebook-cover', notebookCover);
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', bgCss);
  }

  setToggles(sound: boolean, music: boolean): void {
    $('btn-sound').setAttribute('aria-pressed', String(sound));
    $('btn-music').setAttribute('aria-pressed', String(music));
  }

  showPause(show: boolean): void {
    this.closeSettings();
    $('overlay-pause').classList.toggle('hidden', !show);
  }

  private hudIntroTimer = 0;
  /**
   * Level start: the HUD stickers pop in one after another (scale up with a
   * slight overshoot, then settle). About 0.7 s in all.
   */
  playHudIntro(): void {
    const hud = $('hud');
    clearTimeout(this.hudIntroTimer);
    hud.classList.remove('hud-intro');
    void hud.offsetWidth; // restart the animations
    hud.classList.add('hud-intro');
    this.hudIntroTimer = window.setTimeout(() => hud.classList.remove('hud-intro'), 1200);
  }

  /**
   * A settings button (pause card or win card) opens the shared settings
   * panel inside its own card, and turns into a close (×) button.
   */
  private toggleSettings(btn: HTMLElement, open: boolean, animate = false): void {
    const panel = $('settings-panel');
    const card = btn.closest<HTMLElement>('.card')!;
    const bounce = animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const before = bounce ? { width: card.offsetWidth, height: card.offsetHeight } : null;
    this.stopSettingsResize();
    if (this.settingsOwner && this.settingsOwner !== btn) this.setSettingsButton(this.settingsOwner, false);
    if (open) {
      card.appendChild(panel);
      panel.classList.remove('hidden');
      this.settingsOwner = btn;
    } else {
      panel.classList.add('hidden');
      this.settingsOwner = null;
    }
    this.setSettingsButton(btn, open);
    if (before) this.bounceSettingsCard(card, before, open);
  }

  private bounceSettingsCard(card: HTMLElement, before: { width: number; height: number }, open: boolean): void {
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const overshoot = Math.min(12, Math.abs(height - before.height) * 0.09) * (open ? 1 : -1);
    card.classList.add('settings-resizing');
    const animation = card.animate([
      { width: `${before.width}px`, height: `${before.height}px`, easing: 'cubic-bezier(0.2, 0.8, 0.35, 1)' },
      { width: `${width}px`, height: `${height + overshoot}px`, offset: 0.72, easing: 'ease-out' },
      { width: `${width}px`, height: `${height}px` },
    ], { duration: 330 });
    this.settingsResize = { card, animation };
    animation.onfinish = () => {
      if (this.settingsResize?.animation === animation) this.stopSettingsResize();
    };
  }

  private stopSettingsResize(): void {
    if (!this.settingsResize) return;
    const { card, animation } = this.settingsResize;
    this.settingsResize = null;
    animation.cancel();
    card.classList.remove('settings-resizing');
  }

  private setSettingsButton(btn: HTMLElement, open: boolean): void {
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', t(open ? 'closeSettings' : 'settings'));
  }

  private closeSettings(): void {
    this.stopSettingsResize();
    if (this.settingsOwner) this.toggleSettings(this.settingsOwner, false);
    this.showLanguages(false);
  }

  /** `finalOf`: set on the game's last level, to celebrate finishing all of them. */
  showComplete(r: LevelResult, hasNext = true, finalOf?: number): void {
    // A perfect run gets a sparkle burst. Unearned stars appear as outlines.
    const row = $('complete-stars');
    row.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const s = document.createElement('div');
      const earned = i < r.stars;
      s.className = earned ? 'star earned' : 'star empty';
      s.style.setProperty('--d', `${0.14 + i * 0.16}s`);
      s.innerHTML = STAR_SVG;
      row.appendChild(s);
    }
    this.stars = r.stars;
    row.setAttribute('aria-label', t('starsEarned', { n: r.stars }));
    const perfect = r.stars >= 3;
    row.classList.toggle('perfect', perfect);
    $('overlay-complete').classList.toggle('perfect', perfect);
    $('stat-time').textContent = formatTime(r.time);
    $('stat-hearts').textContent = `${r.hearts}/${MAX_HEARTS}`;
    $('new-best').classList.toggle('hidden', !r.newBest);
    this.resultLevel = r.level;
    // A random cheer (never the same twice in a row); the last level keeps its own title.
    this.finalTitle = !hasNext && finalOf ? finalOf : null;
    if (this.finalTitle === null) this.cheer = pickCheer(this.cheer);
    this.renderResultTitle();
    this.closeSettings();
    // The hearts step aside while the win card is up; the level badge stays, behind it.
    $('hud').classList.add('win-open');
    $('btn-next').classList.toggle('hidden', !hasNext);
    $('overlay-complete').classList.remove('hidden');
    this.confetti.burst(r.stars / 3);
    // A light drizzle keeps going while the card stays up.
    this.confetti.startDrizzle();
  }

  /** The win card title in the current language; screen readers also hear which level it was. */
  private renderResultTitle(): void {
    const el = $('result-title');
    const cheer = this.cheer >= 0 ? t(CHEER_KEYS[this.cheer]) : t('levelComplete', { n: this.resultLevel });
    el.textContent = this.finalTitle !== null ? t('allLevelsComplete', { n: this.finalTitle }) : cheer;
    el.setAttribute('aria-label', this.finalTitle !== null ? el.textContent : `${cheer} ${t('levelComplete', { n: this.resultLevel })}`);
  }

  showFail(): void {
    $('overlay-fail').classList.remove('hidden');
  }

  /** The player has been still for a while: the hint badge gives a gentle, repeating wiggle. */
  nudgeHint(on: boolean): void {
    $('hint-badge').classList.toggle('nudge', on);
  }

  /** One-use holes: the board can't be finished. No screen: the restart button keeps popping (off: the level reloads). */
  nudgeRestart(on = true): void {
    $('btn-restart').classList.toggle('nudge', on);
  }

  /**
   * Win card exit: the card tucks away and the dimmed backdrop fades
   * (WIN_CLOSE_MS), then `onDone` runs. The level note and hearts stay hidden
   * (win-open) so the old level's numbers never show again; the next level's
   * HUD only appears with its board.
   */
  closeComplete(onDone: () => void): void {
    const ov = $('overlay-complete');
    this.closeSettings();
    if (ov.classList.contains('hidden')) {
      onDone();
      return;
    }
    ov.classList.add('closing');
    this.confetti.stopDrizzle();
    // The finished level's badge leaves with the card, so the next number only appears with its board.
    $('hud').classList.add('win-closing');
    window.setTimeout(() => {
      ov.classList.add('hidden');
      ov.classList.remove('closing');
      onDone();
    }, WIN_CLOSE_MS);
  }

  hideOverlays(): void {
    this.closeSettings();
    this.confetti.stopDrizzle();
    $('hud').classList.remove('win-open', 'win-closing');
    for (const id of ['overlay-pause', 'overlay-complete', 'overlay-fail', 'overlay-noads']) $(id).classList.add('hidden');
  }

  get overlayOpen(): boolean {
    return ['overlay-pause', 'overlay-complete', 'overlay-fail', 'overlay-lang', 'overlay-noads'].some((id) => !$(id).classList.contains('hidden'));
  }

  showToast(text: Text, ms = 2600): void {
    clearTimeout(this.toastTimer);
    this.toast.classList.remove('anchored', 'banner');
    this.toast.style.left = this.toast.style.top = '';
    this.toastText = text;
    this.toast.classList.remove('hidden');
    this.renderToastText();
    // Restart the entry animation.
    this.toast.style.animation = 'none';
    void this.toast.offsetWidth;
    this.toast.style.animation = '';
    if (ms > 0) this.toastTimer = window.setTimeout(() => this.hideToast(), ms);
  }

  private renderToastText(): void {
    this.toast.textContent = typeof this.toastText === 'function' ? this.toastText() : this.toastText;
    this.fitToast();
  }

  /**
   * Hug wrapped text. A wrapping box keeps its full max-width even when its
   * (balanced) lines end well short of it, leaving an empty strip on the
   * right; CSS can't shrink it, so measure the longest line and narrow the
   * box to it. Re-run whenever the text, the tip style or the screen width changes.
   */
  private fitKey = '';
  private fitToast(force = false): void {
    const t = this.toast;
    const key = `${t.textContent}|${t.className}|${window.innerWidth}`;
    if (!force && key === this.fitKey) return;
    this.fitKey = key;
    t.style.width = t.style.textWrap = '';
    if (t.classList.contains('hidden') || !t.textContent) return;
    const range = document.createRange();
    range.selectNodeContents(t);
    const lines = [...range.getClientRects()];
    if (lines.length < 2) return; // one line already hugs its text
    const textRight = Math.max(...lines.map((l) => l.right));
    const box = t.getBoundingClientRect();
    // Measured on screen, where the entry animation may still be scaling
    // the bubble: convert back to layout pixels.
    const scale = box.width / t.offsetWidth || 1;
    const cs = getComputedStyle(t);
    const slack = (box.right - textRight) / scale - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
    if (slack < 2) return;
    t.style.boxSizing = 'border-box';
    // Keep the balanced line breaks just measured: re-balancing at the
    // narrower width would shorten the lines and open the gap again.
    t.style.textWrap = 'wrap';
    t.style.width = `${Math.ceil(t.offsetWidth - slack) + 1}px`;
  }

  /** A short-lived speech bubble whose pointer touches (x, y). */
  showTipAt(text: Text, x: number, y: number, ms: number): void {
    this.showToast(text, ms);
    this.toast.classList.add('anchored');
    this.fitToast();
    this.placeTip(x, y);
  }

  /**
   * A teaching tip: a banner pinned under the level badge and the hearts
   * below it. The guide hand still points at the pencil to tap.
   */
  showTip(text: Text): void {
    this.showToast(text, 0);
    this.toast.classList.add('anchored', 'banner');
    this.fitToast();
    this.placeBanner();
  }

  /** Centre the teaching banner under the level badge and hearts. */
  private placeBanner(): void {
    this.fitToast();
    const r = $('level-label').getBoundingClientRect();
    const hearts = $('hearts').getBoundingClientRect();
    const m = 12;
    const w = this.toast.offsetWidth;
    const cx = Math.max(m + w / 2, Math.min(window.innerWidth - m - w / 2, r.left + r.width / 2));
    this.toast.style.left = `${cx}px`;
    this.toast.style.top = `${Math.max(r.bottom, hearts.bottom) + 12}px`;
  }

  /** Place the anchored bubble so its pointer touches (x, y), kept on screen (a teaching banner stays under the badge). */
  placeTip(x: number, y: number): void {
    if (!this.toast.classList.contains('anchored')) return;
    if (this.toast.classList.contains('banner')) {
      this.placeBanner();
      return;
    }
    this.fitToast();
    const w = this.toast.offsetWidth;
    const m = 12;
    const cx = Math.max(m + w / 2, Math.min(window.innerWidth - m - w / 2, x));
    this.toast.style.left = `${cx}px`;
    this.toast.style.top = `${Math.max(m + this.toast.offsetHeight, y)}px`;
    // Keep the pointer over the pencil even when the bubble is clamped.
    this.toast.style.setProperty('--tip-x', `${Math.max(24, Math.min(w - 24, w / 2 + (x - cx)))}px`);
  }

  /** An anchored tutorial bubble is on screen. */
  get tipShown(): boolean {
    return this.toast.classList.contains('anchored');
  }

  hideTip(): void {
    if (!this.toast.classList.contains('anchored')) return;
    this.hideToast();
    this.toast.classList.remove('anchored', 'banner');
    this.toast.style.left = this.toast.style.top = '';
  }

  hideToast(): void {
    clearTimeout(this.toastTimer);
    this.toast.classList.add('hidden');
  }

  showHand(x: number, y: number): void {
    this.hand.classList.remove('hidden', 'hint');
    this.hand.style.left = `${x}px`;
    this.hand.style.top = `${y}px`;
    $('hint-cue').classList.add('hidden');
  }

  /**
   * Hint guide: the hand glides in and taps the pencil at (x, y) with a
   * ripple, then chevrons run out from its tip (hx, hy) along `angle`
   * (screen degrees), the way the pencil will slide out. `partner`: a taped
   * pencil's partner, whose tip gets its own chevrons (the pair leaves together).
   */
  showHintHand(x: number, y: number, hx: number, hy: number, angle: number, partner?: { x: number; y: number; angle: number }): void {
    const restart = this.hand.classList.contains('hidden') || !this.hand.classList.contains('hint');
    this.hand.classList.remove('hidden');
    this.hand.classList.add('hint');
    this.hand.style.left = `${x}px`;
    this.hand.style.top = `${y}px`;
    const cue = $('hint-cue');
    cue.classList.remove('hidden');
    cue.style.setProperty('--tx', `${x}px`);
    cue.style.setProperty('--ty', `${y}px`);
    cue.style.setProperty('--hx', `${hx}px`);
    cue.style.setProperty('--hy', `${hy}px`);
    cue.style.setProperty('--ang', `${angle}deg`);
    cue.classList.toggle('pair', !!partner);
    if (partner) {
      cue.style.setProperty('--hx2', `${partner.x}px`);
      cue.style.setProperty('--hy2', `${partner.y}px`);
      cue.style.setProperty('--ang2', `${partner.angle}deg`);
    }
    if (restart) {
      // Start every hint from the beginning of the gesture, in step with the cue.
      for (const el of [this.hand, cue]) {
        el.style.animation = 'none';
        void el.offsetWidth;
        el.style.animation = '';
      }
    }
  }

  hideHand(): void {
    this.hand.classList.add('hidden');
    this.hand.classList.remove('hint');
    $('hint-cue').classList.add('hidden');
  }

  get handVisible(): boolean {
    return !this.hand.classList.contains('hidden');
  }

  setAdOverlay(show: boolean): void {
    $('ad-overlay').classList.toggle('hidden', !show);
  }

  /** The desk has been rendered: fade it in under the splash. */
  deskReady(): void {
    // Show the canvases (they fade in via CSS); the HUD stays hidden until the level starts.
    document.getElementById('app')?.classList.add('desk-ready');
  }

  /** Fades the splash logo and loader away, then removes the splash. */
  hideSplash(onGone: () => void = () => {}): void {
    const s = document.getElementById('splash');
    if (!s || s.classList.contains('leaving')) {
      onGone();
      return;
    }
    s.classList.add('leaving');
    // The exit animation runs 0.5 s; a short beat of bare desk follows.
    window.setTimeout(() => {
      s.remove();
      onGone();
    }, 560);
  }

  /** The first level is starting: the HUD may appear (it pops in with the level). */
  endBoot(): void {
    document.getElementById('app')?.classList.remove('booting', 'desk-ready');
  }

}
