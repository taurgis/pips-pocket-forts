// Browser audio proof for Pip's Pocket Forts — runs inside the production page
// (opened with ?audio-proof=1&pip-proof=1 so src/audio/AudioManager.js exposes
// window.__PIP_AUDIO__ / window.__PIP_AUDIO_LIB__ and src/main.js exposes the
// full mutable window.__PIP__ proof API; default production exposes read-only
// diagnostics only). Injected with: cat tools/audio-proof/proof.js | agent-browser eval --stdin
//
// Proves, on the immutable production dist:
//  1. env: browser/GPU/audio environment for the record;
//  2. offline renders (OfflineAudioContext, same graph+scheduler code path as
//     live) of every mood produce non-silent samples and are uploaded as WAV
//     for ffmpeg ebur128 loudness/true-peak measurement;
//  3. a 45 s render crosses the A->B phrase boundary (horizontal variation);
//  4. routing: solo music / solo SFX / solo voice buses are each non-silent,
//     and the full mix contains them;
//  5. duck / pause / mute change the music bus by the documented amounts
//     (measured as RMS ratios) and mute silences the master;
//  6. read-aloud scenario: voice bus + ducked music;
//  7. live proof on the real-time graph: analyser taps on music/master/voice
//     buses plus the record() hook (window.__PIP__.recordAudio) -> WebM upload.
// Returns a JSON-serializable summary; artifacts are PUT to /upload/<name>.
(async () => {
  const out = { startedAt: new Date().toISOString(), env: {}, scenarios: [], live: null, variation: null, errors: [] };
  const A = window.__PIP_AUDIO__;
  const LIB = window.__PIP_AUDIO_LIB__;
  const PIP = window.__PIP__;
  const upload = async (name, blob) => {
    const res = await fetch('/upload/' + encodeURIComponent(name), { method: 'PUT', body: blob });
    if (!res.ok) throw new Error('upload failed: ' + res.status);
    return res.json();
  };
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
    out.env = {
      url: location.href,
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      hardwareConcurrency: navigator.hardwareConcurrency,
      devicePixelRatio: window.devicePixelRatio,
      webglRenderer: gl ? (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'no-webgl',
      webglVendor: gl && dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
      liveAudioState: PIP ? PIP.getAudioStats().state : 'no __PIP__',
      liveSampleRate: A && A.context ? A.context.sampleRate : null,
      hasPipAudioHook: !!A,
      hasLibHook: !!LIB,
      hasRecordHook: !!(PIP && typeof PIP.recordAudio === 'function'),
      offlineAudioContext: typeof OfflineAudioContext !== 'undefined',
      mediaRecorder: typeof MediaRecorder !== 'undefined',
    };
  } catch (e) { out.errors.push('env: ' + (e && e.message ? e.message : String(e))); }
  if (!A || !LIB) {
    out.errors.push('proof hooks missing — open the page with ?audio-proof=1&pip-proof=1');
    return out;
  }
  if (!PIP || PIP.mode !== 'proof' || typeof PIP.recordAudio !== 'function') {
    out.errors.push('window.__PIP__ proof API missing — open the page with ?pip-proof=1 (default production exposes read-only diagnostics only)');
    return out;
  }
  // Record the tuned mix constants (2026-12-20 gain tuning) for the metrics doc.
  out.mixGains = {
    musicLevels: LIB.MUSIC_LEVELS, duckRatio: LIB.DUCK_RATIO, pauseRatio: LIB.PAUSE_RATIO,
    sfxBusGain: LIB.SFX_BUS_GAIN, masterGain: LIB.MASTER_GAIN, voiceGain: LIB.VOICE_GAIN,
    menu: LIB.musicGainFor({ mood: 'menu' }),
    menuDucked: LIB.musicGainFor({ mood: 'menu', ducked: true }),
    menuPaused: LIB.musicGainFor({ mood: 'menu', paused: true }),
    menuMuted: LIB.musicGainFor({ mood: 'menu', muted: true }),
  };

  const sfxList = ['click', 'drag', 'capture', 'tierUp', 'win'].map((name, i) => ({ name, at: 0.5 + i * 1.2 }));
  const wavBlob = (r) => new Blob([LIB.encodeWav({ sampleRate: r.sampleRate, channels: r.channels })], { type: 'audio/wav' });
  const run = async (name, opts, saveWav) => {
    try {
      const r = await A.renderOffline(opts);
      const rec = {
        name,
        opts: {
          seconds: opts.seconds, mood: opts.mood, solo: opts.solo || null, sfx: !!opts.sfx,
          ducked: !!opts.ducked, paused: !!opts.paused, muted: !!opts.muted,
          voice: !!opts.voiceUrl, sampleRate: opts.sampleRate,
        },
        stats: r.stats,
        renderSeconds: r.seconds,
      };
      if (saveWav) rec.upload = await upload(name + '.wav', wavBlob(r));
      out.scenarios.push(rec);
      return r;
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      out.errors.push(name + ': ' + msg);
      out.scenarios.push({ name, error: msg });
      return null;
    }
  };

  // 1) Full-phrase mood renders (20 s + 0.5 s tail) — uploaded for ffmpeg ebur128.
  for (const mood of ['menu', 'battle', 'celebrate']) {
    await run('mood-' + mood, { seconds: 20, mood, sampleRate: 22050 }, true);
  }
  // 2) Horizontal variation: 45 s render crosses the A->B phrase boundary at 20 s.
  await run('variation-45s', { seconds: 45, mood: 'menu', sampleRate: 22050 }, true);
  // Different seeds give different songs; both renders reach phrase 1 (a new section) within 45 s.
  const seedA = await run('variation-seed-1', { seconds: 45, mood: 'menu', seed: 1, sampleRate: 22050 }, false);
  const seedB = await run('variation-seed-2', { seconds: 45, mood: 'menu', seed: 2, sampleRate: 22050 }, false);
  out.variation = {
    engineSeed1: seedA && seedA.engine, engineSeed2: seedB && seedB.engine,
    rmsDiffers: !!(seedA && seedB && seedA.stats.rms !== seedB.stats.rms),
  };
  // 3) Routing: each solo bus must be non-silent; the full mix contains them.
  await run('solo-music', { seconds: 6, mood: 'battle', solo: 'music', sampleRate: 22050 }, true);
  await run('solo-sfx', { seconds: 6, mood: 'menu', solo: 'sfx', sfx: sfxList, sampleRate: 22050 }, true);
  await run('solo-voice', { seconds: 6, mood: 'menu', solo: 'voice', voiceUrl: '/dist/audio/guide-nl.mp3', sampleRate: 22050 }, true);
  await run('mix-music-sfx', { seconds: 6, mood: 'battle', sfx: sfxList, sampleRate: 22050 }, false);
  // Worst-case true-peak check: loudest mood + SFX + voice together.
  await run('mix-full', { seconds: 8, mood: 'celebrate', sfx: sfxList, voiceUrl: '/dist/audio/guide-nl.mp3', sampleRate: 22050 }, true);
  // 4) Duck / pause / mute on the music bus (solo music for exact RMS ratios).
  const base = await run('gain-base', { seconds: 6, mood: 'menu', solo: 'music', sampleRate: 22050 }, false);
  const duck = await run('gain-ducked', { seconds: 6, mood: 'menu', solo: 'music', ducked: true, sampleRate: 22050 }, false);
  const paused = await run('gain-paused', { seconds: 6, mood: 'menu', solo: 'music', paused: true, sampleRate: 22050 }, false);
  const muted = await run('gain-muted', { seconds: 6, mood: 'menu', solo: 'music', muted: true, sampleRate: 22050 }, false);
  if (base && duck && base.stats.rms > 0) out.duckDb = 20 * Math.log10(duck.stats.rms / base.stats.rms);
  if (base && paused && base.stats.rms > 0) out.pauseDb = 20 * Math.log10(paused.stats.rms / base.stats.rms);
  if (muted) out.mutedPeak = muted.stats.peak;
  // 5) Read-aloud scenario: voice bus + music, ducked vs not.
  await run('voice-with-music', { seconds: 8, mood: 'menu', voiceUrl: '/dist/audio/guide-nl.mp3', sampleRate: 22050 }, false);
  await run('voice-with-ducked-music', { seconds: 8, mood: 'menu', sfx: sfxList, voiceUrl: '/dist/audio/guide-nl.mp3', ducked: true, sampleRate: 22050 }, true);
  // 6) Live proof on the real-time graph: analyser taps + the record() hook.
  try {
    if (A.context && A.context.state !== 'running') { try { await A.context.resume(); } catch (e) { /* gesture may be required */ } }
    A.setMood('battle');
    const tap = async (node, ms) => {
      const an = A.context.createAnalyser();
      an.fftSize = 2048;
      node.connect(an);
      const buf = new Float32Array(an.fftSize);
      let peakRms = 0;
      const t0 = performance.now();
      while (performance.now() - t0 < ms) {
        await new Promise((r) => setTimeout(r, 100));
        an.getFloatTimeDomainData(buf);
        let s = 0;
        for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        peakRms = Math.max(peakRms, Math.sqrt(s / buf.length));
      }
      try { node.disconnect(an); } catch (e) { /* already disconnected */ }
      return peakRms;
    };
    const live = { stateBefore: PIP.getAudioStats() };
    live.musicRmsLive = await tap(A._graph.music, 1500);
    live.masterRmsLive = await tap(A._graph.master, 1500);
    const el = new Audio('/dist/audio/guide-nl.mp3');
    const src = A.connectVoice(el);
    live.voiceSourceConnected = !!src;
    try { await el.play(); } catch (e) { live.voicePlayError = String((e && e.message) || e); }
    live.voiceRmsLive = await tap(A._graph.voiceGain, 1500);
    try { el.pause(); } catch (e) { /* ignore */ }
    const blob = await PIP.recordAudio(6);
    live.recordBytes = blob.size;
    live.recordUpload = await upload('live-record.webm', blob);
    live.stateAfter = PIP.getAudioStats();
    out.live = live;
  } catch (e) {
    out.errors.push('live: ' + (e && e.message ? e.message : String(e)));
  }
  out.finishedAt = new Date().toISOString();
  return out;
})()
