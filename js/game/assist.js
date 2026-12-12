// ============================================================================
//  ASSISTS AND ADAPTIVE QUALITY, the game-side glue (W11, W12)
//  W11 (upgrades' js/main.js updateNoiseHud / updateAssist, enemy.js cone): the HUD noise symbol (every mode), and in Easy mode the vision fans over
//  living guards within 25 m and the hearing ring round the player. The drawing is gfx/assistfx.js (one mesh, no new program).
//  W12 (upgrades' js/perf.js): feeds frame times to the pure controller in core/perf.js and applies its level through settings.autoLevel -> stage.applyQuality.
//  Load order: before main.js; nothing here reads a main.js global at the top level.
// ============================================================================

let assistFx = null;                                       // built on first use, only when an Easy aid is switched on
const assistFxGet = () => assistFx || (assistFx = typeof stage !== 'undefined' ? buildAssistFx(stage) : null);

// ---- noise symbol: 0 to 3 arcs from how far your sound carries right now; a level holds 0.4 s so a one-frame clang stays visible ----
const NOISE = { lvl: 0, hold: 0, r: 0 };
function updateNoiseHud(r, dt) {
  NOISE.r = r;
  const l = r < 3 ? 0 : r < 9 ? 1 : r < 16 ? 2 : 3;        // crouch-creeping (1.5 m) counts as silent; walking 6 m, sprinting 13 m
  NOISE.hold -= dt;
  if (l >= NOISE.lvl || NOISE.hold <= 0) { if (l >= NOISE.lvl) NOISE.hold = 0.4; NOISE.lvl = l; }
  const n = NOISE.el || (NOISE.el = el('noise')); if (n && n.dataset.l !== '' + NOISE.lvl) n.dataset.l = NOISE.lvl;
}

// ---- the Easy-mode hearing ring: how far a normal walking step (not crouched) is heard. As upgrades: (6 + armour noise + brush rustle) x hush x dark x din ----
const HEAR = { r: 0 };
function hearingRadius() {
  const mt = theme.mechanic.TUNE, under = patchAt(player.x, player.z);
  return (6 + player.noiseBonus + (under === 'brush' ? mt.rustle : 0)) * hushMul() * (under === 'dark' ? mt.darkFoot : 1) * (under === 'crowd' ? mt.din : 1);
}

const FAN_COLORS = { calm: 0xffd23a, wary: 0xff9a30, alert: 0xff4030 };   // upgrades: unaware yellow, in between orange, alerted red
const FAN_SHOW_R2 = 625;                                                  // 25 m, upgrades' range for showing a guard's fan

// Once a frame (main.js frameBody, with the player's noise): `pulse` is this frame's loudest one-off sound, dt the clamped step.
function updateAssist(pulse, dt) {
  const mt = theme.mechanic.TUNE, hush = hushMul() * (player.crouching && mt && mt.wind ? mt.wind : 1);
  updateNoiseHud(Math.max(player.noiseRadius, pulse * player.noiseMul) * hush, dt);   // (Reforged's noiseRadius already carries noiseMul and the crouch factor)
  const wantFans = assist.showVision, wantRing = assist.showHearing;
  if (!assistFx && !wantFans && !wantRing) return;
  const fx = assistFxGet(); if (!fx) return;
  if (wantRing) { HEAR.r = hearingRadius(); fx.showRing(player.x, player.z, HEAR.r); } else fx.hideRing();
  let used = 0;
  if (wantFans) {
    const near = [];
    for (const e of enemies) {
      if (e.dead || e.dormant || e.escaped) continue;       // (a dormant ambusher or mimic is not watching, and a fan would give it away)
      const d2 = (player.x - e.x) ** 2 + (player.z - e.z) ** 2;
      if (d2 < FAN_SHOW_R2) near.push([d2, e]);
    }
    if (near.length > fx.fans.length) near.sort((a, b) => a[0] - b[0]);
    for (const [, e] of near) {
      if (used >= fx.fans.length) break;
      const s = fx.fans[used++];
      s.enemy = e;
      fx.fan(s, e.x, e.z, e.yaw, FOV_HALF * Math.PI / 180, e.sightRange(player), e.state === 'alert' ? FAN_COLORS.alert : e.state === 'patrol' || e.state === 'post' ? FAN_COLORS.calm : FAN_COLORS.wary);
    }
  }
  for (let i = used; i < fx.fans.length; i++) { fx.fans[i].enemy = null; fx.hideFan(fx.fans[i]); }
  fx.flush();
}

// ---- adaptive quality (W12) ----
const qctl = makeQualityCtl(2); let qFloor = null;
// Where the controller stands against the settings: it may go down at most to 'low' from the chosen preset, and starts at the level it last settled on.
function qualitySync(reset) {
  qctl.on = !!settings.autoQuality;
  qctl.setMax(qualityIndex(settings.quality));
  if (reset) { settings.autoLevel = 0; qctl.reset(0); }
  else { settings.autoLevel = Math.min(settings.autoLevel | 0, qctl.maxLevel); qctl.reset(settings.autoLevel); }
}
qualitySync(false);
// gap: the real frame time in seconds (NOT the clamped step: a 0.3 s hitch must read as a spike). Returns 'down', 'up' or null.
function qualityTick(gap) {
  if (floor !== qFloor) { qFloor = floor; qctl.settle(); }   // a floor change (a build, a cached restore) is not a measurement
  const r = qctl.on ? qctl.feed(gap) : null;
  if (r) { settings.autoLevel = qctl.level; saveSettings(); stage.applyQuality(); }
  return r;
}
