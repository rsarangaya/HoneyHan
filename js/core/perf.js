// ============================================================================
//  ADAPTIVE QUALITY (W12): a pure controller, no DOM, no THREE, no clock of its own (the caller feeds it frame times, so Node can test it
//  with a fake clock). Ported from upgrades' js/perf.js adaptQuality with its numbers; the glue that applies a level is js/game/assist.js.
//
//  It watches the frame time over about a second (one "window") and trades detail for frame rate, one level per window. Judged against the
//  display's own rate: the baseline is the best window average of the last 10 windows (clamped 4 to 34 ms). A window averaging over QUAL.slow
//  (21 ms) steps DOWN one level (upgrades' code tests only that; its 1.6x-baseline and 38 ms ideas in the comment never made it into the code, and its
//  QABS = 38 constant is dead, so neither is ported). A window within 1.15x of the baseline (+0.5 ms) twice in a row steps back UP one level
//  (hysteresis); a step up that fails within 6 windows locks stepping up for 12. A frame over 0.1 s (pause, tab away, floor build) is a spike and
//  is left out, as is the window right after a change or a floor change (settle). Level 0 is the best, maxLevel the cheapest.
//  Upgrades' fourth stage (the pixel ratio) does not exist here: Reforged's levels are its low / medium / high presets (js/gfx/stage.js).
// ============================================================================

const QUAL = { slow: 21, win: 1, spike: 0.1, ring: 10, minBase: 4, maxBase: 34, near: 1.15, nearAdd: 0.5, fastNeeded: 2, failWithin: 6, lockout: 12 };

function makeQualityCtl(maxLevel = 2) {
  const ring = new Float64Array(QUAL.ring);
  const c = { maxLevel, level: 0, on: true, acc: 0, n: 0, t: 0, fast: 0, skip: 0, bn: 0, bi: 0, hold: 0, sinceUp: 99, base: 16.7, last: 0 };
  c.settle = () => { c.acc = c.n = c.t = c.fast = 0; c.skip = 1; };                       // a floor change: the next window is not a measurement
  c.reset = (level = 0) => { c.level = Math.max(0, Math.min(c.maxLevel, level | 0)); c.settle(); c.bn = c.bi = c.hold = 0; c.sinceUp = 99; };
  c.setMax = m => { c.maxLevel = Math.max(0, m | 0); if (c.level > c.maxLevel) c.level = c.maxLevel; };
  // dt: one frame in seconds. Returns 'down' (cheaper level), 'up' (better level) or null.
  c.feed = dt => {
    if (dt > QUAL.spike || !c.on) return null;
    c.acc += dt; c.n++; c.t += dt;
    if (c.t < QUAL.win) return null;
    const avg = c.last = c.acc / c.n * 1000; c.acc = 0; c.n = 0; c.t = 0;
    ring[c.bi] = avg; c.bi = (c.bi + 1) % QUAL.ring; if (c.bn < QUAL.ring) c.bn++;
    let base = 1e9; for (let i = 0; i < c.bn; i++) if (ring[i] < base) base = ring[i];
    base = c.base = Math.min(QUAL.maxBase, Math.max(QUAL.minBase, base));
    c.sinceUp++;
    if (c.skip) { c.skip = 0; return null; }                  // the window right after a change is still settling
    if (c.hold > 0) c.hold--;
    if (avg > QUAL.slow) {
      c.fast = 0;
      if (c.sinceUp < QUAL.failWithin) c.hold = QUAL.lockout;  // we stepped up and it was too much: stay down a while
      if (c.level < c.maxLevel) { c.level++; c.skip = 1; return 'down'; }
    } else if (avg <= base * QUAL.near + QUAL.nearAdd) {
      if (++c.fast < QUAL.fastNeeded || c.hold > 0) return null;   // hysteresis: two windows near the baseline in a row
      c.fast = 0;
      if (c.level > 0) { c.level--; c.skip = 1; c.sinceUp = 0; return 'up'; }
    } else c.fast = 0;
    return null;
  };
  return c;
}

// The preset a level stands for: Auto never goes above the preset the player chose, and each level is one preset lower (never below 'low').
const QUALITY_ORDER = ['low', 'medium', 'high'];
const qualityIndex = key => Math.max(0, QUALITY_ORDER.indexOf(key));
const qualityKey = s => s.autoQuality ? QUALITY_ORDER[Math.max(0, qualityIndex(s.quality) - Math.min(s.autoLevel | 0, qualityIndex(s.quality)))] : s.quality;
