// SPDX-License-Identifier: MIT
// Injected into the production page (opened with ?audio-proof=1) by run.mjs.
// Renders listening examples with the exact production graph + MusicEngine on
// an OfflineAudioContext and PUTs them as 16-bit mono WAV to /upload/<name>.
(async () => {
  const A = window.__PIP_AUDIO__;
  const LIB = window.__PIP_AUDIO_LIB__;
  const sfxDemo = ['click', 'drag', 'send', 'capture', 'capture', 'tierUp', 'clash', 'bridge', 'tunnel', 'liftoff', 'landing', 'lost', 'win', 'lose']
    .map((name, i) => ({ name, at: 1 + i * 1.6, opts: name === 'capture' ? { streak: i < 4 ? 1 : 4 } : {} }));
  const SR = 16000; // small files; the score has almost no energy above 6 kHz
  const scenarios = [
    { name: 'glowup-music-menu', opts: { theme: 'menu', mood: 'menu', seed: 3, intensity: 0.3 } },
    { name: 'glowup-music-meadow-adaptive-build', opts: { theme: 'meadow', mood: 'battle', seed: 11, intensity: 0.15, intensityTo: 1 } },
    { name: 'glowup-music-snow', opts: { theme: 'snow', mood: 'battle', seed: 5, intensity: 0.45 } },
    { name: 'glowup-music-desert', opts: { theme: 'desert', mood: 'battle', seed: 8, intensity: 0.6 } },
    { name: 'glowup-music-volcano-boss', opts: { theme: 'volcano', mood: 'battle', seed: 2, intensity: 0.9 } },
    { name: 'glowup-music-night-gentle-tension', opts: { theme: 'night', mood: 'battle', seed: 4, intensity: 0.35, tension: 0.9 } },
    { name: 'glowup-sfx-over-meadow', opts: { theme: 'meadow', mood: 'battle', seed: 6, intensity: 0.4, seconds: 26, sfx: sfxDemo } },
  ];
  const only = window.__RENDER_ONLY__;
  const out = [];
  for (const s of scenarios) {
    if (only && !only.includes(s.name)) continue;
    const r = await A.renderOffline({ seconds: 30, sampleRate: SR, ...s.opts });
    const wav = LIB.encodeWav({ sampleRate: r.sampleRate, channels: r.channels });
    const res = await fetch('/upload/' + encodeURIComponent(s.name + '.wav'), { method: 'PUT', body: new Blob([wav], { type: 'audio/wav' }) });
    out.push({ name: s.name, theme: r.theme, peak: r.stats.peak, rms: r.stats.rms, seconds: r.seconds, uploaded: res.ok, engine: r.engine });
  }
  return out;
})();
