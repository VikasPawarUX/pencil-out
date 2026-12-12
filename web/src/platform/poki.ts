/**
 * Poki SDK v2 integration with a development fallback. The SDK script is
 * injected at runtime; if it cannot load (offline, local dev, ad blockers) the
 * game stays fully playable with no-op stubs.
 */
interface PokiSDKType {
  init(): Promise<void>;
  setDebug?(on: boolean): void;
  gameLoadingFinished(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  rewardedBreak(onStart?: () => void): Promise<boolean>;
}

declare global {
  interface Window {
    PokiSDK?: PokiSDKType;
  }
}

import { ADS_ENABLED } from '../config';

/**
 * How a rewarded ad ended. 'declined': it started but was skipped/closed
 * (or another ad was already running); 'unavailable': no ad could be shown.
 */
export type RewardResult = 'rewarded' | 'declined' | 'unavailable';

const SDK_URL = 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js';

export class Platform {
  private sdk: PokiSDKType | null = null;
  private playing = false;
  private adActive = false;
  onAdStart: () => void = () => {};
  onAdEnd: () => void = () => {};

  get available(): boolean {
    return this.sdk !== null;
  }
  get adPlaying(): boolean {
    return this.adActive;
  }

  async init(): Promise<void> {
    try {
      await this.loadScript(3500);
      if (window.PokiSDK) {
        await window.PokiSDK.init();
        this.sdk = window.PokiSDK;
        if (import.meta.env.DEV) this.sdk.setDebug?.(true);
      }
    } catch {
      // Ad blockers reject init(); Poki asks games to keep working regardless.
      this.sdk = window.PokiSDK ?? null;
    }
  }

  private loadScript(timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (window.PokiSDK) return resolve();
      const s = document.createElement('script');
      s.src = SDK_URL;
      s.async = true;
      const timer = window.setTimeout(() => reject(new Error('timeout')), timeoutMs);
      s.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      s.onerror = () => {
        clearTimeout(timer);
        reject(new Error('load failed'));
      };
      document.head.appendChild(s);
    });
  }

  loadingFinished(): void {
    this.sdk?.gameLoadingFinished();
  }

  gameplayStart(): void {
    if (this.playing) return;
    this.playing = true;
    this.sdk?.gameplayStart();
  }

  gameplayStop(): void {
    if (!this.playing) return;
    this.playing = false;
    this.sdk?.gameplayStop();
  }

  /** 'rewarded' only once the SDK confirms the player watched the full ad. */
  async rewardedBreak(): Promise<RewardResult> {
    if (!ADS_ENABLED) return 'rewarded'; // ads off: grant the reward directly
    if (this.adActive) return 'declined'; // never two ad requests at once
    if (!this.sdk) {
      // No SDK (ad blocker, offline): in production there is simply no ad.
      if (!import.meta.env.DEV) return 'unavailable';
      // Development fallback: simulate a short ad and grant the reward.
      this.adActive = true;
      this.onAdStart();
      await new Promise((r) => setTimeout(r, 700));
      this.adActive = false;
      this.onAdEnd();
      return 'rewarded';
    }
    this.gameplayStop();
    this.adActive = true;
    // Poki resolves false both for "no ad to show" and "skipped": whether the
    // ad ever started tells the two apart.
    let started = false;
    try {
      const ok = await this.sdk.rewardedBreak(() => {
        started = true;
        this.onAdStart();
      });
      return ok ? 'rewarded' : started ? 'declined' : 'unavailable';
    } catch {
      return started ? 'declined' : 'unavailable';
    } finally {
      this.adActive = false;
      this.onAdEnd();
    }
  }
}
