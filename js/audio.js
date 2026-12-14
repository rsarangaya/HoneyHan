// Sound: every sound is a ZzFX sample (ZzFX by Frank Force, MIT), no audio files. One global, Sfx = makeAudio(AudioContext).
// Without an AudioContext (Node tests, old browsers) every call is a silent no-op. The context is created on the first user gesture.
// Layers: ambient (a long drone sample and a long filtered-noise "wind" sample, each re-triggered before the last ends so they overlap,
// plus sparse bell/drip/pluck chimes), battle (a drum on the beat + a rising low drone, built only while a fight lasts) and one-shot SFX
// (Sfx.play('hit')). ZzFX only makes one-shots, so the music is scheduled ZzFX calls from update(dt), checked about 4 times a second;
// nothing runs while muted or while the tab is hidden. One-shot voices are capped at VOICE_CAP.
// Audio randomness uses Math.random on purpose: it never feeds gameplay or generation, so seeded runs still repeat.
const AUDIO = {
  voiceCap: 16,       // concurrent one-shot voices (music is exempt: a handful of sources)
  tick: 0.25,         // s between music-state checks (4 Hz)
  calm: 4,            // s with no alerted enemy before the battle layer fades back to ambient
  beat: 0.55,         // s per drum beat in battle
  sfxVol: 0.9, musicVol: 0.45,
  musicRate: 11025,   // long music samples are low-passed content only, so they are generated at a low rate (cheap) and resampled by WebAudio
  store: 'honeyhan-audio',
};
// Per-theme flavour: root note (Hz), scale (semitones above the root), wind band (Hz) and level, chime kind, mean seconds between chimes.
const AUDIO_THEMES = {
  tavern:  { root: 55.0, sc: [0, 3, 5, 7, 10], wind: 300,  wg: 0.5, chime: 'drip',  gap: 7 },
  orchard: { root: 61.7, sc: [0, 2, 3, 7, 8],  wind: 700,  wg: 0.8, chime: 'bell',  gap: 9 },
  library: { root: 49.0, sc: [0, 1, 5, 7],     wind: 260,  wg: 0.3, chime: 'pluck', gap: 8 },
  cellar:  { root: 46.2, sc: [0, 1, 6, 8],     wind: 220,  wg: 0.4, chime: 'drip',  gap: 5 },
  market:  { root: 58.3, sc: [0, 3, 7, 10],    wind: 500,  wg: 0.4, chime: 'pluck', gap: 6 },
  chapel:  { root: 55.0, sc: [0, 3, 7, 12],    wind: 900,  wg: 1.0, chime: 'bell',  gap: 10 },
  jungle:  { root: 51.9, sc: [0, 2, 3, 5, 7],  wind: 450,  wg: 0.6, chime: 'drip',  gap: 6 },
  final:   { root: 41.2, sc: [0, 1, 3, 6],     wind: 180,  wg: 0.7, chime: 'bell',  gap: 12 },
};

// ---- ZzFX sample generator (ZzFX by Frank Force, MIT; written out here, not downloaded) ----
// Params: volume, randomness, frequency, attack, sustain, release, shape (0 sine, 1 triangle, 2 saw, 3 tan, 4 noise), shapeCurve, slide,
// deltaSlide, pitchJump, pitchJumpTime, repeatTime, noise, modulation, bitCrush, delay, sustainVolume, decay, tremolo.
let zzfxR = 44100;                                   // sample rate used by zzfxG (set by the caller around each call)
function zzfxG(volume = 1, randomness = 0.05, frequency = 220, attack = 0, sustain = 0, release = 0.1, shape = 0, shapeCurve = 1, slide = 0,
  deltaSlide = 0, pitchJump = 0, pitchJumpTime = 0, repeatTime = 0, noise = 0, modulation = 0, bitCrush = 0, delay = 0, sustainVolume = 1,
  decay = 0, tremolo = 0) {
  const PI2 = Math.PI * 2, sign = v => (v > 0 ? 1 : -1), R = zzfxR;
  const startSlide = slide *= 500 * PI2 / R / R;
  let startFrequency = frequency *= (1 + randomness * 2 * Math.random() - randomness) * PI2 / R;
  const b = [];
  let t = 0, tm = 0, i = 0, j = 1, r = 0, c = 0, s = 0, f, length;
  attack = attack * R + 9; decay *= R; sustain *= R; release *= R; delay *= R;
  deltaSlide *= 500 * PI2 / R ** 3; modulation *= PI2 / R; pitchJump *= PI2 / R; pitchJumpTime *= R; repeatTime = repeatTime * R | 0;
  for (length = attack + decay + sustain + release + delay | 0; i < length; b[i++] = s * volume) {
    if (!(++c % (bitCrush * 100 | 0))) {
      s = shape ? shape > 1 ? shape > 2 ? shape > 3 ? Math.sin((t % PI2) ** 3) : Math.max(Math.min(Math.tan(t), 1), -1)
        : 1 - (2 * t / PI2 % 2 + 2) % 2 : 1 - 4 * Math.abs(Math.round(t / PI2) - t / PI2) : Math.sin(t);
      s = (repeatTime ? 1 - tremolo + tremolo * Math.sin(PI2 * i / repeatTime) : 1) * sign(s) * Math.abs(s) ** shapeCurve;
      s *= i < attack ? i / attack : i < attack + decay ? 1 - (i - attack) / decay * (1 - sustainVolume)
        : i < attack + decay + sustain ? sustainVolume : i < length - delay ? (length - i - delay) / release * sustainVolume : 0;
      s = delay ? s / 2 + (delay > i ? 0 : (i < length - delay ? 1 : (length - i) / delay) * (volume ? b[i - delay | 0] / volume : 0) / 2) : s;
    }
    f = (frequency += slide += deltaSlide) * Math.cos(modulation * tm++);
    t += f - f * noise * (1 - (Math.sin(i) + 1) * 1e9 % 2);
    if (j && ++j > pitchJumpTime) { frequency += pitchJump; startFrequency += pitchJump; j = 0; }
    if (repeatTime && !(++r % repeatTime)) { frequency = startFrequency; slide = startSlide; j = j || 1; }
  }
  return b;
}
// Mix layers [[delaySeconds, params], ...] into one Float32Array at `rate` (volume scale v multiplies each layer's volume).
function zzfxMix(layers, v, rate) {
  const keep = zzfxR; zzfxR = rate;
  try {
    const parts = layers.map(L => { const p = L[1].slice(); p[0] = (p[0] === undefined ? 1 : p[0]) * v; return [Math.round(L[0] * rate), zzfxG(...p)]; });
    let n = 0; for (const x of parts) n = Math.max(n, x[0] + x[1].length);
    const out = new Float32Array(Math.max(1, n));
    for (const x of parts) { const o = x[0], d = x[1]; for (let i = 0; i < d.length; i++) out[o + i] += d[i]; }
    return out;
  } finally { zzfxR = keep; }
}

// One-shot recipes: name -> layers [[delay s, [volume, randomness, freq, attack, sustain, release, shape, curve, slide, dSlide, jump, jumpTime,
// repeat, noise, mod, crush, delay, susVol, decay, tremolo]], ...]. slide 1 = 500 Hz per second. Tuned by arithmetic, never by ear.
const SFX = {
  swing:  [[0, [0.3, 0.1, 420, 0.07, 0.02, 0.14, 4, 1, 3, 0, 0, 0, 0, 0.3]]],
  hit:    [[0, [0.35, 0.1, 200, 0.001, 0.02, 0.1, 4, 1.5, -2, 0, 0, 0, 0, 0.5]], [0, [0.5, 0.05, 150, 0.001, 0.02, 0.12, 0, 1, -1.35]]],
  block:  [[0, [0.35, 0.02, 820, 0.002, 0.05, 0.3, 1]], [0, [0.22, 0.02, 1250, 0.002, 0.03, 0.22, 1]], [0, [0.2, 0, 3000, 0, 0, 0.04, 4, 1, 0, 0, 0, 0, 0, 0.5]]],
  parry:  [[0, [0.35, 0.02, 1100, 0.001, 0.05, 0.45, 1]], [0, [0.22, 0.02, 1780, 0.001, 0.03, 0.35, 1]], [0, [0.1, 0.02, 2650, 0.001, 0.02, 0.25, 0]],
    [0, [0.2, 0, 4000, 0, 0, 0.04, 4, 1, 0, 0, 0, 0, 0, 0.5]]],
  ehurt:  [[0, [0.22, 0.1, 260, 0.005, 0.04, 0.15, 2, 1, -1.2]], [0, [0.12, 0.1, 600, 0.002, 0.02, 0.08, 4, 1, -1, 0, 0, 0, 0, 0.4]]],
  edie:   [[0, [0.28, 0.1, 210, 0.005, 0.1, 0.45, 2, 1, -0.7]], [0.05, [0.22, 0.1, 300, 0.02, 0.1, 0.25, 4, 1, -0.5, 0, 0, 0, 0, 0.6]]],
  phurt:  [[0, [0.6, 0.05, 95, 0.003, 0.08, 0.2, 0, 1, -0.34]], [0, [0.3, 0.1, 200, 0.003, 0.05, 0.15, 4, 1, -0.5, 0, 0, 0, 0, 0.4]]],
  step:   [[0, [0.2, 0.2, 160, 0.002, 0.01, 0.06, 4, 1, -0.3, 0, 0, 0, 0, 0.4]]],
  dash:   [[0, [0.35, 0.1, 300, 0.08, 0.02, 0.2, 4, 1, 6, 0, 0, 0, 0, 0.4]]],
  wand_fire:      [[0, [0.35, 0.1, 260, 0.1, 0.1, 0.3, 4, 1, -0.8, 0, 0, 0, 0, 0.4]], [0, [0.16, 0.05, 140, 0.03, 0.1, 0.17, 2, 1, 1.2]]],
  wand_frost:     [[0, [0.22, 0.03, 1800, 0.01, 0.1, 0.24, 0, 1, 5]], [0.05, [0.14, 0.03, 2400, 0.01, 0.06, 0.18, 0, 1, 4.4]], [0, [0.12, 0, 5000, 0.02, 0.05, 0.25, 4, 1, 0, 0, 0, 0, 0, 0.3]]],
  wand_lightning: [[0, [0.4, 0.05, 1500, 0.001, 0.05, 0.2, 4, 1, 5, 0, 0, 0, 0, 1.2]], [0, [0.22, 0.05, 70, 0.001, 0.08, 0.16, 2, 1, -0.4]]],
  wand_force:     [[0, [0.6, 0.03, 220, 0.002, 0.1, 0.3, 0, 1, -0.9]], [0, [0.28, 0.1, 300, 0.005, 0.05, 0.2, 4, 1, -0.6, 0, 0, 0, 0, 0.6]]],
  wand_sleep:     [[0, [0.28, 0.02, 440, 0.1, 0.2, 0.4, 0, 1, -0.3]], [0.1, [0.2, 0.02, 554, 0.1, 0.2, 0.4, 0, 1, -0.4]]],
  bow:    [[0, [0.45, 0.05, 320, 0.001, 0.01, 0.08, 1, 1, -4.6]], [0, [0.25, 0.1, 2000, 0.001, 0.02, 0.05, 4, 1, -1, 0, 0, 0, 0, 0.5]]],
  door:   [[0, [0.4, 0.1, 150, 0.1, 0.1, 0.3, 4, 1.5, -0.2, 0, 0, 0, 0, 0.7]], [0, [0.18, 0.03, 72, 0.05, 0.1, 0.3, 2, 1, -0.1]]],
  chest:  [[0, [0.1, 0.05, 120, 0.01, 0.05, 0.2, 2, 1, 0.8]], [0.2, [0.2, 0.02, 1500, 0.003, 0.05, 0.3, 0]], [0.26, [0.12, 0.02, 2250, 0.003, 0.04, 0.25, 0]]],
  pickup: [[0, [0.3, 0.02, 880, 0.002, 0.03, 0.13, 0]], [0.07, [0.3, 0.02, 1320, 0.002, 0.05, 0.17, 0]]],
  stairs: [[0, [0.35, 0.1, 130, 0.005, 0.02, 0.14, 4, 1, -0.2, 0, 0, 0, 0, 0.4]], [0.2, [0.3, 0.1, 130, 0.005, 0.02, 0.14, 4, 1, -0.2, 0, 0, 0, 0, 0.4]],
    [0.4, [0.27, 0.1, 130, 0.005, 0.02, 0.14, 4, 1, -0.2, 0, 0, 0, 0, 0.4]]],
  levelup: [[0, [0.25, 0.01, 523, 0.005, 0.1, 0.4, 0]], [0.12, [0.25, 0.01, 659, 0.005, 0.1, 0.4, 0]], [0.24, [0.25, 0.01, 784, 0.005, 0.1, 0.4, 0]],
    [0.36, [0.27, 0.01, 1047, 0.005, 0.15, 0.55, 0]]],
  alert:  [[0, [0.14, 0.02, 440, 0.01, 0.1, 0.4, 2, 1, 0.1]], [0, [0.14, 0.02, 311, 0.01, 0.1, 0.4, 2, 1, 0.1]], [0, [0.14, 0.02, 1250, 0.01, 0.05, 0.24, 0, 1, -2.3]]],
  bell:   [[0, [0.3, 0.01, 988, 0.002, 0.1, 1.3, 0]], [0, [0.1, 0.01, 2727, 0.002, 0.05, 0.6, 0]], [0.03, [0.12, 0.01, 1480, 0.002, 0.05, 0.8, 0]]],
  grind:  [[0, [0.4, 0.1, 120, 0.25, 0.3, 0.35, 4, 1.5, -0.1, 0, 0, 0, 0, 0.6]], [0, [0.1, 0.05, 64, 0.2, 0.3, 0.3, 2, 1, -0.05]]],
  boom:   [[0, [0.4, 0.05, 120, 0.001, 0.15, 0.7, 4, 1.5, -0.2, 0, 0, 0, 0, 0.8]], [0, [0.5, 0.03, 70, 0.001, 0.1, 0.6, 0, 1, -0.15]]],
};
const SFX_GAP = { step: 0.12, hit: 0.05, swing: 0.1, ehurt: 0.08, block: 0.1, parry: 0.1 };   // per-sound minimum seconds between plays
const SFX_DEFAULT_GAP = 0.03;

function makeAudio(Ctor, opts) {
  opts = opts || {};
  const store = opts.store !== undefined ? opts.store : (typeof localStorage !== 'undefined' ? localStorage : null);
  let ctx = null, master = null, sfxBus = null, musBus = null, ambBus = null, batBus = null;
  let muted = false, vol = 0.7, hidden = false, voices = 0, musicSrc = 0;
  let th = AUDIO_THEMES.tavern, mode = 'ambient';
  let accT = 0, calmT = 0, batT = 0, lastAlerts = 0, nextChime = 0, nextBeat = 0, beatNo = 0, nextDrone = 0, nextWind = 0, nextBatDrone = 0;
  let stepD = 0;
  const cache = Object.create(null);                 // per-theme long samples (drone, wind), generated once on first use
  const last = Object.create(null);                  // per-sound time of the last play (throttle)
  const noop = () => {};

  try { const s = store && JSON.parse(store.getItem(AUDIO.store) || 'null'); if (s) { muted = !!s.muted; if (s.vol >= 0 && s.vol <= 1) vol = s.vol; } } catch (e) { /* no storage */ }
  const save = () => { try { if (store) store.setItem(AUDIO.store, JSON.stringify({ muted, vol })); } catch (e) { /* ignore */ } };
  const on = () => !!ctx && !muted && !hidden;
  const rate = () => ctx.sampleRate || 44100;
  const lowRate = () => Math.min(rate(), AUDIO.musicRate);

  // ---- engine ----
  function build() {
    master = ctx.createGain(); master.gain.value = muted ? 0 : vol; master.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = AUDIO.sfxVol; sfxBus.connect(master);
    musBus = ctx.createGain(); musBus.gain.value = AUDIO.musicVol; musBus.connect(master);
    ambBus = ctx.createGain(); ambBus.gain.value = 1; ambBus.connect(musBus);
    batBus = ctx.createGain(); batBus.gain.value = 0; batBus.connect(musBus);
  }
  function syncRun() {
    if (!ctx) return;
    if (master) master.gain.value = muted ? 0 : vol;
    const want = on();
    try {
      if (want && ctx.state !== 'running') { const p = ctx.resume(); if (p && p.catch) p.catch(noop); }
      else if (!want && ctx.state === 'running') { const p = ctx.suspend(); if (p && p.catch) p.catch(noop); }
    } catch (e) { /* ignore */ }
  }

  // ---- playing a ZzFX buffer ----
  // zzfx(): the mixed samples go into one AudioBuffer and play through one AudioBufferSourceNode.
  function shoot(samples, sr, bus, at, onend) {
    const n = samples.length, buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) { const x = samples[i]; d[i] = x > 1 ? 1 : x < -1 ? -1 : x; }   // hard limit: never past full scale
    const s = ctx.createBufferSource(); s.buffer = buf; s.connect(bus); s.onended = onend;
    s.start(at || 0); return s;
  }
  function endVoice() { voices--; try { this.disconnect(); } catch (e) { /* already gone */ } }
  function endMusic() { musicSrc--; try { this.disconnect(); } catch (e) { /* already gone */ } }
  function music(samples, sr, bus, at) { if (musicSrc >= 12) return; musicSrc++; shoot(samples, sr, bus, at, endMusic); }

  // ---- one-shots ----
  function play(name, v) {
    if (!on()) return;
    const L = SFX[name]; if (!L) return;
    const t = ctx.currentTime, g = SFX_GAP[name] === undefined ? SFX_DEFAULT_GAP : SFX_GAP[name];
    if (t - (last[name] === undefined ? -9 : last[name]) < g) return;
    if (voices >= AUDIO.voiceCap) return;
    last[name] = t; voices++;
    try { shoot(zzfxMix(L, v === undefined ? 1 : v, rate()), rate(), sfxBus, 0, endVoice); } catch (e) { voices--; }
  }

  // ---- music ----
  // Long loops-by-overlap: each sample fades in and out, and the next copy starts before the last ends.
  function ambientSamples() {
    const key = th === AUDIO_THEMES.tavern ? 'tavern' : Object.keys(AUDIO_THEMES).find(k => AUDIO_THEMES[k] === th);
    if (cache[key]) return cache[key];
    const r = th.root, sr = lowRate(), o = [3, 3, 3];   // attack, sustain, release (seconds): 9 s, retriggered every 6 s
    const drone = zzfxMix([
      [0, [0.07, 0, r, o[0], o[1], o[2], 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0]],
      [0, [0.04, 0, r * 1.5 * 1.004, o[0], o[1], o[2], 2, 1, 0, 0, 0, 0, 0.0, 0, 0, 0, 0, 1, 0]],
      [0, [0.05, 0, r * 2 * 0.994, o[0], o[1], o[2], 1, 1, 0, 0, 0, 0, 16, 0, 0, 0, 0, 1, 0, 0.35]],   // this one breathes: slow tremolo
      [0, [0.04, 0, r * 0.998, o[0], o[1], o[2], 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0]],
    ], 1, sr);
    // Wind: ZzFX noise (shape 4), then a one-pole band-pass (low-pass at 1.4x, high-pass at 0.6x the theme's band) done in plain JS.
    const raw = zzfxMix([[0, [1, 0, 200, 2.5, 3, 2.5, 4, 1, 0, 0, 0, 0, 0, 1]]], 1, sr);
    const aL = 1 - Math.exp(-2 * Math.PI * th.wind * 1.4 / sr), aH = 1 - Math.exp(-2 * Math.PI * th.wind * 0.6 / sr);
    let lp = 0, hp = 0, pk = 1e-6;
    for (let i = 0; i < raw.length; i++) { lp += aL * (raw[i] - lp); hp += aH * (lp - hp); raw[i] = lp - hp; if (Math.abs(raw[i]) > pk) pk = Math.abs(raw[i]); }
    const k = 0.5 * th.wg * 0.1 / pk;                // the old pad sat near 0.16, the wind near 0.05 x its level
    for (let i = 0; i < raw.length; i++) raw[i] *= k * (0.8 + 0.2 * Math.sin(i / sr * 2 * Math.PI * 0.08));   // slow swell
    return (cache[key] = { drone, wind: raw, sr });
  }
  function ambient(t) {
    if (t >= nextDrone || t >= nextWind) {
      const s = ambientSamples();
      if (t >= nextDrone) { music(s.drone, s.sr, ambBus, 0); nextDrone = t + 6; }
      if (t >= nextWind) { music(s.wind, s.sr, ambBus, 0); nextWind = t + 5.5; }
    }
  }
  function chime() {                                 // one sparse tone from the theme's scale, bell / drip / pluck, with ZzFX's own echo
    const deg = th.sc[(Math.random() * th.sc.length) | 0], oct = 3 + ((Math.random() * 3) | 0), f = th.root * Math.pow(2, oct + deg / 12);
    const L = th.chime === 'bell' ? [[0, [0.1, 0.01, f, 0.003, 0.2, 3, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0.18, 1, 0]], [0, [0.04, 0.01, f * 2.76, 0.003, 0.05, 1.4, 0]]]
      : th.chime === 'drip' ? [[0, [0.12, 0.02, f * 2, 0.002, 0.01, 0.1, 0, 1, -f / 50, 0, 0, 0, 0, 0, 0, 0, 0.2]]]
      : [[0, [0.1, 0.02, f, 0.003, 0.03, 0.55, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0.2]]];
    music(zzfxMix(L, 1, rate()), rate(), ambBus, 0);
  }
  function drum(at, accent) {                        // a low thud (voice counted but exempt from the cap: two or three a second at most)
    if (voices >= AUDIO.voiceCap + 4) return;
    voices++;
    try {
      shoot(zzfxMix([[0, [accent ? 0.8 : 0.5, 0.02, accent ? 110 : 85, 0.002, 0.03, 0.18, 0, 1, accent ? -0.95 : -0.7]]], 1, rate()), rate(), batBus, at, endVoice);
    } catch (e) { voices--; }
  }
  function batDrone(k) {                             // a tritone over a low saw: dissonant, trembling, higher the longer the fight goes
    const r = th.root * 2 * (1 + 0.25 * k), sr = lowRate();
    music(zzfxMix([
      [0, [0.07, 0, r, 0.8, 1.2, 1.2, 1, 1, 0, 0, 0, 0, 0.18, 0, 0, 0, 0, 1, 0, 0.3]],
      [0, [0.06, 0, r * 1.414, 0.8, 1.2, 1.2, 1, 1, 0, 0, 0, 0, 0.18, 0, 0, 0, 0, 1, 0, 0.3]],
      [0, [0.05, 0, r * 0.5, 0.8, 1.2, 1.2, 2, 1, 0, 0, 0, 0, 0.18, 0, 0, 0, 0, 1, 0, 0.3]],
    ], 1, sr), sr, batBus, 0);
  }
  function setMode(m) {
    if (m === mode) return;
    mode = m; const t = ctx.currentTime;
    if (m === 'battle') {
      nextBeat = t + 0.1; beatNo = 0; batT = 0; nextBatDrone = 0;
      batBus.gain.setTargetAtTime(1, t, 0.7); ambBus.gain.setTargetAtTime(0.15, t, 0.9);
    } else {
      batBus.gain.setTargetAtTime(0, t, 1.0); ambBus.gain.setTargetAtTime(1, t, 1.4);
    }
  }
  // The 4 Hz step: alertCount = enemies hunting you right now.
  function step4(alerts) {
    const t = ctx.currentTime;
    if (alerts > lastAlerts && !(mode === 'battle' && alerts > 1 && lastAlerts > 0)) play('alert', 1);   // a guard just noticed you (a sting)
    lastAlerts = alerts;
    if (alerts > 0) { calmT = 0; if (mode !== 'battle') setMode('battle'); }
    else if (mode === 'battle' && (calmT += AUDIO.tick) >= AUDIO.calm) setMode('ambient');
    ambient(t);                                      // the pad and wind carry on under a fight (ducked) and fade back up after
    if (mode === 'battle') {
      batT += AUDIO.tick;
      const k = Math.min(batT, 40) / 40;               // the drone climbs over the fight
      if (t >= nextBatDrone) { batDrone(k); nextBatDrone = t + 2.2; }
      while (nextBeat < t + 0.5) { drum(nextBeat, beatNo % 4 === 0); if (beatNo % 4 === 1) drum(nextBeat + AUDIO.beat * 0.5, false); beatNo++; nextBeat += AUDIO.beat * (1 - 0.25 * k); }
    } else if (t >= nextChime) { if (nextChime > 0) chime(); nextChime = t + th.gap * (0.5 + Math.random()); }
  }

  const api = {
    play,
    get mode() { return mode; }, get voices() { return voices; }, get muted() { return muted; }, get volume() { return vol; }, get started() { return !!ctx; },
    get names() { return Object.keys(SFX); },
    // The raw mixed samples for a one-shot (no context needed): used by the tests to check peak and length.
    render(name, v, sr) { return SFX[name] ? zzfxMix(SFX[name], v === undefined ? 1 : v, sr || 44100) : null; },
    alertFn: null,                                   // set by the game: () => number of enemies hunting the player
    unlock() {                                       // first user gesture: create (or resume) the context
      if (!Ctor) return false;
      if (!ctx) { try { ctx = new Ctor(); build(); } catch (e) { ctx = null; Ctor = null; return false; } }
      syncRun(); return true;
    },
    setMuted(m) { muted = !!m; save(); syncRun(); },
    setVolume(v) { vol = Math.max(0, Math.min(1, v)); save(); syncRun(); },
    setHidden(h) { hidden = !!h; syncRun(); },
    setTheme(id) {
      const n = AUDIO_THEMES[id] || AUDIO_THEMES.tavern;
      if (n === th) return; th = n; nextDrone = 0; nextWind = 0;   // the new key's drone starts on the next check and overlaps the old one's tail
    },
    update(dt) {                                     // every frame: one add and a compare; the work runs 4 times a second
      if (!on()) return;
      accT += dt > 0.5 ? 0.5 : dt;
      if (accT < AUDIO.tick) return;
      accT %= AUDIO.tick;
      step4(api.alertFn ? api.alertFn() : 0);
    },
    walk(dt, speed, running, crouching) {            // footsteps by distance walked: quiet crouched, louder running, none standing still
      if (!ctx || !on() || speed < 0.4) { stepD = 0; return; }
      stepD += speed * dt;
      const stride = running ? 1.9 : crouching ? 1.2 : 1.45;
      if (stepD >= stride) { stepD -= stride; play('step', running ? 1.7 : crouching ? 0.35 : 1); }
    },
    mark(text) {                                     // the combat text decides block / parry sounds
      if (text.charCodeAt(0) === 80 && text.startsWith('PARRY')) play('parry', 1);
      else if (text.includes('BLOCK') || text.startsWith('GUARD BROKEN')) play('block', 1);
    },
    nextMusicAt() { return nextChime; },
  };
  return api;
}

const Sfx = makeAudio(typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null);
if (typeof window !== 'undefined' && window.addEventListener) {
  const gesture = () => { if (Sfx.unlock()) { removeEventListener('pointerdown', gesture, true); removeEventListener('keydown', gesture, true); } };
  addEventListener('pointerdown', gesture, true); addEventListener('keydown', gesture, true);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => Sfx.setHidden(document.hidden));
}
