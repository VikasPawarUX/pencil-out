/**
 * Synthesised sound for the stationery desk (Web Audio API, no audio files).
 *
 * Everything shares one palette so it feels like a single world:
 *  - wood:    pencil taps and knocks (spawn, bumps, UI clicks);
 *  - graphite: pencil scribbles and paper swishes (escapes, page moves);
 *  - marimba: warm mallet notes, always in C major pentatonic, so every
 *             melodic sound fits the music playing underneath.
 *
 * The music is a light, swung marimba tune over felt-piano chords, a round
 * bass, pencil-tap percussion and a soft shaker, with a little room echo.
 * The context is created lazily on the first user gesture.
 */
const C5 = 523.25;
const C3 = 130.81;
const semi = (n: number) => Math.pow(2, n / 12);
/** C major pentatonic, in semitones from C. */
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

/** 96 bpm, swung eighths. */
const EIGHTH = 60 / 96 / 2;
const SWING = 0.16;
/** Four-bar progression: C – Am – F – G (root in semitones from C, chord tones from C3). */
const CHORDS: { root: number; tones: number[] }[] = [
  { root: 0, tones: [12, 16, 19, 23] },
  { root: -3, tones: [9, 12, 16, 19] },
  { root: 5, tones: [9, 12, 16, 17] },
  { root: 7, tones: [11, 14, 17, 19] },
];
const R = -99; // rest
/** Melody, eight eighths per bar, semitones from C5. Sections A B A B'. */
const TUNE: number[][] = [
  // A
  [7, R, 4, 7, 9, R, 7, R],
  [4, R, 2, 4, 0, R, R, R],
  [9, R, 7, 9, 12, R, 9, R],
  [7, R, 4, 2, 2, R, R, R],
  // B
  [12, R, 9, R, 7, 9, 12, R],
  [9, R, 7, 4, 7, R, R, R],
  [4, R, 5, 7, 9, R, 7, 5],
  [4, R, 2, R, 2, 4, 7, R],
  // A
  [7, R, 4, 7, 9, R, 7, R],
  [4, R, 2, 4, 0, R, R, R],
  [9, R, 7, 9, 12, R, 9, R],
  [7, R, 4, 2, 2, R, R, R],
  // B'
  [12, R, 9, R, 7, 9, 12, 14],
  [16, R, 14, 12, 9, R, R, R],
  [9, R, 7, 5, 4, R, 5, R],
  [2, R, R, 4, 2, R, R, R],
];

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private music: GainNode | null = null;
  private musicIn: GainNode | null = null;
  private duck: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private musicTimer = 0;
  private nextNoteTime = 0;
  private step = 0;
  private suspendedByAd = false;
  private hidden = false;
  soundOn = true;
  musicOn = true;

  /** Call from a user gesture. */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      // Gentle bus compression keeps stacked sounds from clipping.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 3;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      comp.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.connect(comp);
      this.sfx = ctx.createGain();
      this.sfx.connect(this.master);

      // Music bus: in -> warm lowpass -> (dry + small echo) -> duck -> volume.
      this.music = ctx.createGain();
      this.duck = ctx.createGain();
      this.duck.connect(this.music).connect(this.master);
      this.musicIn = ctx.createGain();
      const warm = ctx.createBiquadFilter();
      warm.type = 'lowpass';
      warm.frequency.value = 4200;
      warm.Q.value = 0.4;
      this.musicIn.connect(warm).connect(this.duck);
      const delay = ctx.createDelay(1);
      delay.delayTime.value = EIGHTH * 3;
      const fb = ctx.createGain();
      fb.gain.value = 0.22;
      const wet = ctx.createGain();
      wet.gain.value = 0.16;
      const dark = ctx.createBiquadFilter();
      dark.type = 'lowpass';
      dark.frequency.value = 2200;
      warm.connect(delay);
      delay.connect(dark).connect(fb).connect(delay);
      dark.connect(wet).connect(this.duck);

      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.applyGains();
      this.startMusic();
    }
    if (this.ctx.state === 'suspended' && !this.suspendedByAd && !this.hidden) void this.ctx.resume();
  }

  setSound(on: boolean): void {
    this.soundOn = on;
    this.applyGains();
  }
  setMusic(on: boolean): void {
    this.musicOn = on;
    this.applyGains();
  }
  private applyGains(): void {
    if (!this.ctx || !this.sfx || !this.music) return;
    const t = this.ctx.currentTime;
    this.sfx.gain.setTargetAtTime(this.soundOn ? 0.9 : 0, t, 0.02);
    this.music.gain.setTargetAtTime(this.musicOn ? 0.55 : 0, t, 0.2);
  }

  /** Muted during ads (Poki requirement) and while the tab is hidden. */
  setAdPlaying(playing: boolean): void {
    this.suspendedByAd = playing;
    this.refreshSuspend();
  }
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.refreshSuspend();
  }
  private refreshSuspend(): void {
    if (!this.ctx) return;
    if (this.suspendedByAd || this.hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  /** Dip the music under a big moment (win / fail jingle). */
  private duckMusic(depth: number, hold: number): void {
    if (!this.ctx || !this.duck) return;
    const t = this.ctx.currentTime;
    const g = this.duck.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(depth, t + 0.08);
    g.setValueAtTime(depth, t + hold);
    g.linearRampToValueAtTime(1, t + hold + 1.2);
  }

  // ---------------------------------------------------------------- voices

  private get sfxOk(): boolean {
    return !!(this.ctx && this.sfx && this.soundOn);
  }

  private tone(
    freq: number,
    dur: number,
    opts: { type?: OscillatorType; gain?: number; to?: number; delay?: number; attack?: number; vib?: [number, number]; lowpass?: number; dest?: AudioNode } = {},
  ): void {
    if (!this.ctx || !this.sfx) return;
    if (!opts.dest && !this.soundOn) return;
    const t0 = this.ctx.currentTime + (opts.delay ?? 0);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t0 + dur);
    if (opts.vib) {
      const lfo = this.ctx.createOscillator();
      const lg = this.ctx.createGain();
      lfo.frequency.value = opts.vib[0];
      lg.gain.value = opts.vib[1];
      lfo.connect(lg).connect(o.frequency);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.05);
    }
    const peak = opts.gain ?? 0.2;
    const a = opts.attack ?? 0.006;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node: AudioNode = o;
    if (opts.lowpass) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opts.lowpass;
      node = o.connect(f);
    }
    node.connect(g).connect(opts.dest ?? this.sfx);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  private noiseBurst(
    dur: number,
    freq: number,
    q: number,
    gain: number,
    toFreq?: number,
    delay = 0,
    opts: { type?: BiquadFilterType; at?: number; dest?: AudioNode; wobble?: [number, number] } = {},
  ): void {
    if (!this.ctx || !this.sfx || !this.noise) return;
    if (!opts.dest && !this.soundOn) return;
    const t0 = opts.at ?? this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loopStart = 0;
    src.loop = dur > 0.9;
    const f = this.ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.setValueAtTime(freq, t0);
    if (toFreq) f.frequency.exponentialRampToValueAtTime(toFreq, t0 + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.015, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    if (opts.wobble) {
      // Back-and-forth strokes: the level pulses like a pencil scribbling.
      const lfo = this.ctx.createOscillator();
      const lg = this.ctx.createGain();
      const am = this.ctx.createGain();
      lfo.type = 'triangle';
      lfo.frequency.value = opts.wobble[0];
      lg.gain.value = opts.wobble[1];
      am.gain.value = 1 - opts.wobble[1];
      lfo.connect(lg).connect(am.gain);
      src.connect(f).connect(am).connect(g);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.05);
    } else {
      src.connect(f).connect(g);
    }
    g.connect(opts.dest ?? this.sfx);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.05);
  }

  /**
   * Marimba note: a warm fundamental, a quickly fading bright overtone (the
   * wooden bar's ~4x partial) and a soft mallet click.
   */
  private marimba(freq: number, gain: number, opts: { at?: number; delay?: number; dur?: number; dest?: AudioNode } = {}): void {
    if (!this.ctx || !this.sfx) return;
    if (!opts.dest && !this.soundOn) return;
    const ctx = this.ctx;
    const t = opts.at ?? ctx.currentTime + (opts.delay ?? 0);
    const dur = opts.dur ?? 0.7;
    const dest = opts.dest ?? this.sfx;
    const out = ctx.createGain();
    out.connect(dest);
    const part = (mult: number, g: number, d: number) => {
      const o = ctx.createOscillator();
      const e = ctx.createGain();
      o.frequency.value = freq * mult;
      e.gain.setValueAtTime(0.0001, t);
      e.gain.exponentialRampToValueAtTime(g, t + 0.004);
      e.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(e).connect(out);
      o.start(t);
      o.stop(t + d + 0.05);
    };
    part(1, gain, dur);
    part(3.93, gain * 0.32, dur * 0.18);
    part(9.2, gain * 0.08, 0.04);
    out.gain.value = 1;
  }

  /** Soft felt-piano chord: lowpassed triangles with a slow fade. */
  private felt(freqs: number[], gain: number, at: number, dur: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, at);
    lp.frequency.exponentialRampToValueAtTime(700, at + dur);
    lp.connect(dest);
    for (const f of freqs) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      o.detune.value = (Math.random() - 0.5) * 8;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(gain, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g).connect(lp);
      o.start(at);
      o.stop(at + dur + 0.05);
    }
  }

  /** A short wooden "tok", like a pencil tapped on a desk. */
  private knock(freq: number, gain: number, delay = 0): void {
    this.tone(freq, 0.06, { type: 'triangle', gain, to: freq * 0.72, delay });
    this.tone(freq * 2.7, 0.025, { type: 'sine', gain: gain * 0.35, delay });
    this.noiseBurst(0.03, freq * 3.2, 4, gain * 0.45, undefined, delay);
  }

  /** Pencil scribble: graphite on paper, stroked back and forth. */
  private scribble(dur: number, gain: number, delay = 0, bright = 1): void {
    this.noiseBurst(dur, 2600 * bright, 0.9, gain, 4800 * bright, delay, { wobble: [13 + Math.random() * 4, 0.7] });
    this.noiseBurst(dur * 0.8, 7000, 0.7, gain * 0.25, undefined, delay);
  }

  /** Note `idx` steps up the pentatonic scale from `base` semitones. */
  private penta(idx: number, base = 0): number {
    const i = Math.max(0, Math.min(PENTA.length - 1, idx));
    return C5 * semi(base + PENTA[i]);
  }

  /** Each pencil colour starts its notes on its own scale step. */
  private voiceStep(color: number): number {
    return [0, 2, 1, 3, 4, 2, 3, 1][color % 8] ?? 0;
  }

  // ---------------------------------------------------------------- effects

  tap(): void {
    this.knock(900, 0.08);
  }

  /** Entry: pencils tapping down onto the page, climbing the scale. */
  spawn(i: number, n: number): void {
    const step = Math.floor((i / Math.max(1, n - 1)) * 6);
    this.knock(700, 0.07);
    this.marimba(this.penta(step, -12), 0.09, { dur: 0.35 });
  }

  /**
   * Exit: a quick pencil scribble as it slides off, and a marimba note that
   * climbs the scale with each pencil cleared in a row.
   */
  escape(combo = 0, color = 0): void {
    const c = Math.min(combo, 6);
    this.knock(620, 0.07);
    this.scribble(0.28, 0.1, 0.03, 1 + c * 0.04);
    const idx = this.voiceStep(color) + c;
    this.marimba(this.penta(idx), 0.14, { delay: 0.02 });
    this.marimba(this.penta(idx + 2), 0.07, { delay: 0.1, dur: 0.5 });
  }

  /** Hopping over the page edge: a light paper flick. */
  poof(): void {
    this.noiseBurst(0.09, 3200, 1.2, 0.05, 1600);
    this.knock(1050, 0.04);
  }

  ghostActivate(): void {
    this.tone(480, 0.14, { gain: 0.045, to: 660, attack: 0.02 });
    this.tone(740, 0.18, { gain: 0.032, delay: 0.065 });
  }

  portalIn(): void {
    this.noiseBurst(0.17, 2300, 2.2, 0.13, 460);
    this.tone(620, 0.16, { gain: 0.095, to: 210, attack: 0.035 });
  }

  portalOut(): void {
    this.tone(270, 0.095, { gain: 0.13, to: 530 });
    this.tone(820, 0.11, { gain: 0.055, to: 1120, delay: 0.016 });
    this.noiseBurst(0.065, 1350, 2, 0.065, 2900);
  }

  /** Bump: a hollow wood-on-wood "tok-tok" with a soft thud. */
  bump(color = 0): void {
    const v = semi([0, 3, 5, -2, -4, 2, 7, -5][color % 8] ?? 0);
    this.knock(300 * v, 0.26);
    this.knock(235 * v, 0.16, 0.075);
    this.tone(105, 0.14, { type: 'sine', gain: 0.2, to: 62 });
  }

  /** The pencil that was hit rattles on the desk. */
  wobble(): void {
    for (let i = 0; i < 3; i++) this.knock(820 - i * 70, 0.05 - i * 0.01, 0.04 + i * 0.05);
  }

  /** Losing a heart: an eraser squeak and a little drooping note. */
  heartLost(): void {
    this.tone(1250, 0.13, { type: 'sine', gain: 0.035, to: 1700, delay: 0.08, vib: [38, 90] });
    this.noiseBurst(0.12, 1400, 2.5, 0.05, 900, 0.08, { wobble: [30, 0.6] });
    this.marimba(C5 * semi(-1), 0.08, { delay: 0.2, dur: 0.4 });
    this.marimba(C5 * semi(-5), 0.08, { delay: 0.32, dur: 0.6 });
  }

  /** UI buttons: a crisp wooden tap with a paper tick. */
  click(): void {
    this.knock(760, 0.11);
    this.noiseBurst(0.025, 5200, 1.5, 0.04);
  }

  /** A short paper flick as a panel opens or folds away. */
  uiPanel(open: boolean): void {
    this.noiseBurst(0.075, 2800, 1.2, 0.028);
    this.tone(open ? 420 : 530, 0.085, { type: 'sine', gain: 0.055, to: open ? 590 : 350 });
  }

  /** A soft confirmation for a language choice or a toggle. */
  uiSelect(on = true): void {
    this.knock(720, 0.065);
    this.tone(on ? 610 : 490, 0.1, { type: 'sine', gain: 0.065, to: on ? 790 : 385, delay: 0.02 });
  }

  /** Hint: a music-box twinkle up the scale. */
  hint(): void {
    [7, 9, 12, 16, 19].forEach((n, i) => this.tone(C5 * semi(n + 12), 0.35, { type: 'sine', gain: 0.05, delay: i * 0.065 }));
    this.noiseBurst(0.3, 8000, 1, 0.02, 11000, 0.05);
  }

  /** The board sliding away before the win card: a page swish. */
  boardAway(): void {
    this.noiseBurst(0.42, 600, 0.8, 0.09, 3800, 0, { type: 'bandpass' });
    this.noiseBurst(0.3, 6000, 0.6, 0.025, 9000, 0.1);
  }

  /** Win: a bright marimba run up into a chord, with sparkles. */
  complete(): void {
    if (!this.sfxOk) return;
    this.duckMusic(0.25, 1.6);
    const run = [0, 4, 7, 9, 12, 16];
    run.forEach((n, i) => this.marimba(C5 * semi(n), 0.14, { delay: i * 0.075, dur: 0.6 }));
    const t = this.ctx!.currentTime + run.length * 0.075 + 0.02;
    for (const n of [12, 16, 19, 24]) this.marimba(C5 * semi(n), 0.08, { at: t, dur: 1.4 });
    this.felt([C3 * semi(12), C3 * semi(16), C3 * semi(19), C3 * semi(23)], 0.06, t, 1.8, this.sfx!);
    this.tone(C5 * semi(31), 0.8, { type: 'sine', gain: 0.03, delay: 0.6, vib: [6, 6] });
    this.noiseBurst(0.6, 7000, 0.7, 0.03, 10000, 0.5);
  }

  /** Confetti: a soft rustle of paper pieces drifting down. */
  popper(): void {
    this.noiseBurst(1.6, 5200, 0.6, 0.025, 3400, 0.1, { wobble: [5, 0.6] });
    for (let i = 0; i < 6; i++) this.noiseBurst(0.05, 4000 + Math.random() * 3000, 2, 0.02, undefined, 0.2 + Math.random() * 1.2);
  }

  /** Win-card hearts landing: a rubber-stamp thunk on an ascending note. */
  heartStamp(i: number): void {
    this.tone(150, 0.1, { type: 'sine', gain: 0.18, to: 80 });
    this.noiseBurst(0.04, 900, 1, 0.08);
    this.marimba(C5 * semi([7, 12, 16][i % 3] ?? 7), 0.12, { delay: 0.01, dur: 0.55 });
  }

  /** Fail: a gentle descending marimba phrase, more "oops" than "game over". */
  fail(): void {
    if (!this.sfxOk) return;
    this.duckMusic(0.2, 1.8);
    [7, 4, 2, -1].forEach((n, i) => this.marimba(C5 * semi(n), 0.12, { delay: i * 0.22, dur: i === 3 ? 1.2 : 0.5 }));
    const t = this.ctx!.currentTime + 0.66;
    this.felt([C3 * semi(7), C3 * semi(11), C3 * semi(14), C3 * semi(17)], 0.05, t, 1.6, this.sfx!);
  }

  // ---------------------------------------------------------------- music

  /** The loop is scheduled a little ahead, one eighth note at a time. */
  private startMusic(): void {
    if (!this.ctx) return;
    this.nextNoteTime = this.ctx.currentTime + 0.4;
    const schedule = () => {
      if (!this.ctx || !this.musicIn) return;
      while (this.nextNoteTime < this.ctx.currentTime + 0.5) {
        this.playStep(this.step, this.nextNoteTime);
        this.step++;
        // Swing: long-short eighths.
        this.nextNoteTime += EIGHTH * (this.step % 2 === 1 ? 1 + SWING : 1 - SWING);
      }
    };
    this.musicTimer = window.setInterval(schedule, 150);
    schedule();
  }

  private playStep(step: number, t: number): void {
    const dest = this.musicIn!;
    const bar = Math.floor(step / 8);
    const beat = step % 8;
    const chord = CHORDS[bar % 4];
    const section = Math.floor(bar / 4) % 4;
    const loop = Math.floor(bar / 16);

    // Melody (the first time round the opening section is left out, so the
    // tune eases in over the groove).
    const note = TUNE[bar % 16][beat];
    if (note !== R && !(loop === 0 && bar < 4)) {
      this.marimba(C5 * semi(note), beat % 2 ? 0.05 : 0.065, { at: t, dur: 0.6, dest });
      // A music-box echo an octave up in the B sections.
      if (section % 2 === 1 && beat % 4 === 0) this.tone(C5 * semi(note + 12), 0.4, { type: 'sine', gain: 0.012, delay: t - this.ctx!.currentTime + 0.01, dest });
    }

    // Felt-piano chords on 1 and the "and" of 2.
    if (beat === 0 || beat === 3) {
      this.felt(chord.tones.map((n) => C3 * semi(n)), beat === 0 ? 0.022 : 0.016, t, beat === 0 ? 1.0 : 0.7, dest);
    }

    // Round bass: root on 1, fifth on 3, a passing note into the next bar.
    const bassNote = beat === 0 ? chord.root : beat === 4 ? chord.root + 7 : beat === 7 ? CHORDS[(bar + 1) % 4].root - 1 : null;
    if (bassNote !== null) {
      this.tone(C3 * semi(bassNote > 6 ? bassNote - 12 : bassNote), beat === 7 ? 0.2 : 0.45, {
        type: 'triangle',
        gain: beat === 7 ? 0.05 : 0.09,
        lowpass: 600,
        delay: t - this.ctx!.currentTime,
        dest,
      });
    }

    // Percussion: pencil taps on the beat, a rim "tick" on 2 and 4, shaker on the offbeats.
    if (beat === 0 || beat === 4) this.tone(120, 0.1, { type: 'sine', gain: 0.07, to: 70, delay: t - this.ctx!.currentTime, dest });
    if (beat === 2 || beat === 6) this.noiseBurst(0.045, 1900, 3, 0.05, undefined, 0, { at: t, dest });
    if (beat % 2 === 1) this.noiseBurst(0.05, 8500, 1.2, 0.018, undefined, 0, { at: t, dest, type: 'highpass' });
  }

  dispose(): void {
    clearInterval(this.musicTimer);
    void this.ctx?.close();
  }
}
