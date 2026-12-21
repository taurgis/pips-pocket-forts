/**
 * @file Pre-recorded voice read-aloud guide player (NL / FR / DE / EN).
 *
 * Uses bundled MP3 files precached by VitePWA so narration works offline
 * without relying on inconsistent browser SpeechSynthesis voices.
 */

import { getLocale } from '../ui/i18n.js';

/** Plays localized MP3 narration with optional routing through the WebAudio bus. */
export class SpeechGuide {
  constructor() {
    this.audio = null;
    this.source = null;
  }

  /**
   * Play the guide audio for the active locale, stopping any previous narration.
   *
   * @param {((audio: HTMLAudioElement) => void)|null} [beforePlay] - Hook to attach WebAudio routing/ducking.
   * @returns {Promise<boolean>} Resolves `true` if playback started cleanly.
   */
  async play(beforePlay = null) {
    this.cancel();
    const locale = getLocale();
    const audio = new Audio(new URL(`audio/guide-${locale}.mp3`, document.baseURI).href);
    audio.preload = 'auto';
    this.audio = audio;

    const cleanup = () => {
      this.source?.disconnect();
      this.source = null;
    };
    audio.addEventListener('ended', cleanup, { once: true });
    audio.addEventListener('pause', cleanup, { once: true });
    audio.addEventListener('error', cleanup, { once: true });

    try {
      beforePlay?.(audio);
      await audio.play();
      return true;
    } catch {
      cleanup();
      if (this.audio === audio) this.audio = null;
      return false;
    }
  }

  /** Stop active narration and release any connected audio node. */
  cancel() {
    if (this.audio) {
      this.audio.pause();
      try {
        this.audio.currentTime = 0;
      } catch {
        // Metadata may not be loaded yet.
      }
    }
    this.source?.disconnect();
    this.source = null;
    this.audio = null;
  }
}
