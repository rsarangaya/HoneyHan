// ============================================================================
//  THEME MECHANICS (A): the stealth rules each theme's floor patches and noise rule add. Ported from upgrades' js/main.js (MECH_PATCH, the frame
//  loop's noise block, watchedSearch, updateBrush) with its numbers; the numbers themselves live in each theme's mechanic.TUNE (core/gen.js).
//
//  The patch grid: the generator drops flat floor decals (puddle, moon, shade, glowcap, dark, crowd, ice, brush, bell) as `floor.decor` entries; the grid
//  is their tile -> kind map, built once per floor on first use (or by buildPatches at floor start). patchAt(x, z) reads it in metres.
//  W9 added: tripwire bells (mechNoise, cutBell), the rune circle's flare (updateRunes), the Library's sliding shelves (updateMovers) and the regional light
//  re-bake when a door opens (relight). Their pictures are in the small mechanism / rune / mist meshes world.js builds (world.mech).
//
//  Load order: this file loads BEFORE main.js. Nothing at the top level reads a main.js global; every function reads them when called.
// ============================================================================

const PATCH_KINDS = THEME_DEFS.flatMap(t => t.mechanic.n ? [t.mechanic.kind, ...(t.mechanic.also || []).map(a => a.kind)] : []);   // puddle moon shade glowcap dark crowd bell ice brush

// Mechanic handlers by decal kind: what standing on it does to the player.  slippery: you slide.  slow: you wade (x TUNE.slow).
// seen: multiplier on how far guards see you (folded into player.stealthMul, so PERIPHERAL still catches you up close).  disc: glossary entry.
const MECH_PATCH = {
  puddle:  { slow: true, disc: ['item:puddle', 'Shallow water'] },
  moon:    { seen: () => theme.mechanic.TUNE.moon, disc: ['item:moon', 'Moonlight'] },
  shade:   { seen: () => theme.mechanic.TUNE.shade, disc: ['item:moon', 'Moonlight'] },
  glowcap: { seen: () => { const t = theme.mechanic.TUNE; return t && t.glow || 1.4; }, disc: ['item:glow', 'Glowing spores'] },
  dark:    { seen: () => theme.mechanic.TUNE.dark, disc: ['item:dark', 'Dark pockets'] },
  ice:     { slippery: true, disc: ['item:ice', 'Ice'] },
  crowd:   { seen: () => theme.mechanic.TUNE.blend, disc: ['item:crowd', 'Market crowd'] },
  brush:   { seen: () => { const t = theme.mechanic.TUNE; return player.crouching ? t.stealthCrouch : t.stealth; }, disc: ['item:brush', 'Thick brush'] },   // player-only: enemies see through it as ever
};

// This frame's result, for main.js to read: the decal under the player and the sight multiplier it gives.
// lightMs / relights: how long the last regional light re-bake took (ms) and how many have run (relight, below).
const MECH = { under: undefined, seen: 1, lightMs: 0, relights: 0 };
const BELL_NOISE = 14;                               // upgrades: a tripwire bell rings a flat 14 m alarm

// Co-op sync hook: tell the other player something happened (a bell rang or was cut, a shelf began to slide). Co-op is NOT wired in Reforged (js/net/coop.js
// is the unadapted upgrades copy and `coop.on` stays false), so this does nothing today; the call sites are in place for when it is.
const coopHook = (name, ...args) => { if (typeof coop !== 'undefined' && coop.on && typeof coop[name] === 'function') coop[name](...args); };

// ---- the patch grid -------------------------------------------------------
function buildPatches(f) {
  const th = theme.mechanic;
  f.waterSlow = th.kind === 'puddle' ? th.TUNE.enemySlow : 0;                       // the Tavern's flooded patches slow guards too (Enemy.goTo)
  f.patches = th.n || th.also ? new Map(f.decor.filter(d => PATCH_KINDS.includes(d.kind)).map(d => [d.y * f.w + d.x, d.kind])) : new Map();
  return f.patches;
}
const patchGrid = f => f.patches || buildPatches(f);
const patchTile = (tx, ty, f = floor) => f && patchGrid(f).get(ty * f.w + tx);
const patchAt = (x, z, f = floor) => patchTile(Math.floor(x / TILE), Math.floor(z / TILE), f);   // x, z in metres; undefined off a patch

// A guard's speed multiplier where it stands (Tavern water). Called from Enemy.goTo.
function wadeMul(f, x, z) {
  if (!f.patches) buildPatches(f);
  return f.waterSlow && f.patches.get(Math.floor(z / TILE) * f.w + Math.floor(x / TILE)) === 'puddle' ? f.waterSlow : 1;
}

const hushMul = () => theme.mechanic.hush || 1;                                    // the Library's dead silence: every sound you make carries farther

// ---- the player's side, once a frame (main.js updateCombat, after speedMul is set) -------------
// Ice: you slide, and the slide carries on a moment after you leave it. Water: you wade. Everything else sets the sight multiplier MECH.seen.
function mechStep(dt) {
  const patch = patchAt(player.x, player.z), mech = patch && MECH_PATCH[patch], mt = theme.mechanic.TUNE;
  MECH.under = patch; MECH.seen = 1;
  if (mech && mech.slippery) player.slipT = mt && mt.carry || 0.6; else if (player.slipT > 0) player.slipT -= dt;
  if (mech && mech.slow && mt) player.speedMul *= mt.slow;
  if (mt && mt.slip) player.slipRate = mt.slip;
  if (mech) { if (mech.seen) MECH.seen = mech.seen(); discover(mech.disc[0], mech.disc[1]); }
  if (floor.runes) { const k = updateRunes(); if (k > 1) { MECH.seen *= k; if (discover('item:runes', 'Rune circle')) flash('The runes flare: they show you up!'); } }   // the Final Chamber: inside a flaring circle guards see you farther
  if (floor.prints) discover('item:prints', 'Footprints and wind');       // (upgrades never unlocks these two cards; Reforged does, on first use)
  else if (theme.mechanic.hush) discover('item:hush', 'The Library hush');
}

// ---- the player's noise (main.js frameBody) ----------------------------------------------
// `pulse` is the loudest one-off sound this frame (a door, a blow). Steps: brush rustles (+rustle m), a dark pocket muffles (x darkFoot), the Market din
// muffles (x din), the Chapel's wind muffles a crouching player (x wind), the Library's hush carries everything farther. Water splashes on top of a
// walking step (not crouched). Reforged's noiseRadius already carries PD.noiseMul and the crouch factor, so the rustle gets the same two.
function mechNoise(events, pulse) {
  const mt = theme.mechanic.TUNE, under = patchAt(player.x, player.z), x = player.x, z = player.z;
  const hush = hushMul() * (player.crouching && mt && mt.wind ? mt.wind : 1);
  if (pulse > 0) { const r = pulse * hush * player.noiseMul; events.push({ x, z, r, src: null }); rings.push({ x, z, r, t: 0 }); }
  if (under === 'bell') {                                                           // a tripwire bell: one loud alarm (a flat 14 m, as upgrades: no hush, no din), then it is spent
    const i = player.tileY * floor.w + player.tileX;
    floor.patches.delete(i); hideBell(i); coopHook('bell', i, 1);
    events.push({ x, z, r: BELL_NOISE, src: null }); rings.push({ x, z, r: BELL_NOISE, t: 0 });
    Sfx.play('bell');
    discover('item:bell', 'Tripwire bells'); flash('DING! A tripwire bell rings.');
  }
  const nr = player.noiseRadius;
  if (nr <= 0) return;
  const rustle = under === 'brush' ? mt.rustle * player.noiseMul * (player.crouching ? player.crouchNoise : 1) : 0;
  events.push({ x, z, r: (nr + rustle) * hush * (under === 'dark' ? mt.darkFoot : 1) * (under === 'crowd' ? mt.din : 1), src: null });
  if (under === 'puddle' && !player.crouching) {                                    // a walking step splashes, a sprinting one more; creeping through is silent
    const r = player.sprinting ? mt.splashRun : mt.splash;
    events.push({ x, z, r, src: null }); rings.push({ x, z, r, t: 0 });
    if (discover('item:puddle', 'Shallow water')) flash('Splash! Shallow water carries sound.');
  }
}

// ---- Jungle brush: an enemy standing in brush is drawn faint (Enemy.hide) and left off the minimap (Enemy.inBrush) -------------
function updateBrush() {
  if (theme.mechanic.kind !== 'brush') return;
  const fade = theme.mechanic.TUNE.fade;
  for (const e of enemies) {
    const inB = !e.dead && patchAt(e.x, e.z) === 'brush';                          // (a body is never faint)
    e.inBrush = inB; e.hide = inB ? fade : 1;
  }
}

// ---- Goblin Market: a guard that sees you rifle a chest or barrel is put on notice and goes to look where you were --------------
const WATCHED_KINDS = new Set(['chest', 'vaultchest', 'barrel', 'rubble', 'pantry']);   // upgrades' SEARCH_NOISE kinds (not doors)
function watchedSearch(o) {
  if (theme.mechanic.kind !== 'crowd' || !WATCHED_KINDS.has(o.p.kind)) return 0;
  const T = theme.mechanic.TUNE; let n = 0;
  for (const e of enemies) {
    if (e.dead || e.dormant || e.state === 'alert' || e.sleepT > 0 || Math.hypot(e.x - player.x, e.z - player.z) > T.watchR || !hasLOS(floor, e.x, e.z, player.x, player.z)) continue;
    e.aware = Math.max(e.aware, T.watchAware); e.belief = { x: player.x, z: player.z }; n++;   // (the patrol brain turns aware >= 0.3 with a belief into 'suspect')
  }
  if (n) { flash('A stallkeeper saw that!', 'bad'); addLog('A stallkeeper saw you rifle that and is coming to look.', 'bad'); discover('item:crowd', 'Market crowd'); }
  return n;
}

// Floor-1 hint: the theme's one-line rule, logged when its stage begins (the Final Chamber's too, on arrival: changeStage).
function mechHint(n) {
  if (n === 1 && theme.mechanic.hint) addLog(theme.mechanic.hint, 'lore');
}

// ---- Goblin Market tripwire bells (W9) --------------------------------------------------------------------------------------------------
// A bell is a decal in the patch grid ('bell') drawn on a bone of the mechanism mesh (world.js). Stepping on it rings it once (mechNoise); a melee swing
// at nothing that lands on one cuts it (arms.js playerHit -> cutBell): no ring, and the swing makes no noise. Either way the patch is deleted and the
// bell's bone is scaled to nothing. A decal in `floor.decor` stays; only the patch and the picture go.
function hideBell(i) {
  const o = world.decorObjs.find(d => d.kind === 'bell' && d.src.y * floor.w + d.src.x === i);
  if (o && o.bone && world.mech && world.mech.bones) world.mech.bones[o.bone].makeScale(0, 0, 0);
}
function cutBell(w) {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), reach = w.reach + 0.5;
  for (const o of world.decorObjs) {
    if (o.kind !== 'bell') continue;
    const i = o.src.y * floor.w + o.src.x;
    if (floor.patches.get(i) !== 'bell') continue;
    const bx = (o.src.x + 0.5) * TILE, bz = (o.src.y + 0.5) * TILE, dx = bx - player.x, dz = bz - player.z, d = Math.hypot(dx, dz);
    if (d > reach || (dx * fx + dz * fz) / (d || 1) < 0.6 || !hasLOS(floor, player.x, player.z, bx, bz)) continue;
    floor.patches.delete(i); hideBell(i); coopHook('bell', i, 0);
    discover('item:bell', 'Tripwire bells'); flash('You cut the tripwire. No sound.');
    return true;
  }
  return false;
}

// ---- Final Chamber rune circle (W9) -----------------------------------------------------------------------------------------------------
// floor.runes = the circle's centre. It swells for flareWarn s, then flares for flareLen s, once every flareEvery s (a phase of gameT). The runes' opacity
// idles at 0.5 + 0.08 sin, builds 0.55 -> 0.95 through the warning and is 1 in the flare; the mist breathes at 0.5 + 0.2 sin (upgrades' numbers, written
// to the two meshes' uOpacity, which the shader dithers). Returns the multiplier on how far guards see you: flareSeen while you stand within flareR m
// of the centre during a flare, else 1.
function updateRunes() {
  const T = theme.mechanic.TUNE, ph = gameT % T.flareEvery, on = ph >= T.flareEvery - T.flareLen, t0 = T.flareEvery - T.flareLen - T.flareWarn, M = world.mech;
  if (M && M.runeMat) {
    M.runeMat.uniforms.uOpacity.value = on ? 1 : ph >= t0 ? 0.55 + 0.4 * (ph - t0) / T.flareWarn : 0.5 + 0.08 * Math.sin(gameT * 1.4);
    M.mistMat.uniforms.uOpacity.value = 0.5 + 0.2 * Math.sin(gameT * 0.6);
  }
  return on && Math.hypot(player.x - floor.runes.x, player.z - floor.runes.z) < T.flareR ? T.flareSeen : 1;
}

// ---- Regional light re-bake (W9, PORT-PLAN defect 8) ---------------------------------------------------------------------------
// The baked light map stops at a shut door (world.js bakes T_DOOR as solid). When a door opens (interact.js openDoor / openSafeDoor) the part of the map
// its light can reach is re-baked. MECH.lightMs is how long the last one took.
function relight(tx, ty) {
  if (!world || !world.lightMap) return 0;
  const ms = world.lightMap.rebake((tx + 0.5) * TILE, (ty + 0.5) * TILE);
  MECH.lightMs = ms; MECH.relights++;
  return ms;
}

// ---- Clockwork Library sliding shelves (W9) --------------------------------------------------------------------------------------------
// floor.movers (laid out by core/gen.js): a strip of 4 tiles along (dx, dy) from (x, y); a 2 tile shelf block sits on half of it (k = 0 or 1) and slides to
// the other. Each cycle (TUNE.shelfEvery s) it rests, then slides for TUNE.shelfSlide s. While it slides the whole strip is wall (T_WALL): it blocks sight,
// movement and guards' paths, which all read floor.tiles live (guards re-plan the moment a strip flips: Enemy.rp = 0). A grinding noise (TUNE.shelfRing m)
// goes out when it starts, and anyone standing where it is heading is shoved clear (TUNE.shelfPush m past the shelf's edge). The block is geometry on one bone
// of the mechanism mesh (world.mech.bones[shelf[j]]): sliding is writing that bone's matrix, nothing is allocated per frame. The baked light ignores shelves.
const moverTile = (m, i) => (m.y + m.dy * i) * floor.w + m.x + m.dx * i;
function posMover(m, j, e) {                       // e: 0 to 1, how far the shelf is from its state k toward the other half
  const M = world.mech; if (!M || !M.bones) return;
  const off = (m.k + (m.k === 0 ? 1 : -1) * e) * 2 * TILE;   // metres along the strip from the block's drawn spot (half 0)
  M.bones[M.shelf[j]].makeTranslation(m.dx * off, 0, m.dy * off);
}
// Move something whose collider circle touches half `half` of the strip (not just its centre tile) clear of it: to the side, else past an end.
// Returns 0 (not touching), 1 (moved) or -1 (nowhere free). `half` defaults to the half the shelf is heading for.
function shoveOut(o, r, m, half = 1 - m.k) {
  const push = theme.mechanic.TUNE.shelfPush;
  let inside = false;
  for (let i = 2 * half; i < 2 * half + 2 && !inside; i++) {
    const tx = m.x + m.dx * i, ty = m.y + m.dy * i, qx = Math.max(tx * TILE, Math.min(o.x, (tx + 1) * TILE)), qz = Math.max(ty * TILE, Math.min(o.z, (ty + 1) * TILE));
    inside = (o.x - qx) ** 2 + (o.z - qz) ** 2 < r * r;
  }
  if (!inside) return 0;
  const cx = (m.x + 0.5) * TILE, cz = (m.y + 0.5) * TILE, px = m.dy, pz = m.dx, u = (o.x - cx) * px + (o.z - cz) * pz, v = (o.x - cx) * m.dx + (o.z - cz) * m.dy, side = u >= 0 ? 1 : -1;
  for (let c = 0; c < 4; c++) {                    // the near side, the far side, then the strip's two ends
    const d = c < 2 ? (c ? -side : side) * (TILE / 2 + r + push) - u : 0, e = c < 2 ? 0 : (c === 2 ? -(TILE / 2 + r + push) : 3 * TILE + TILE / 2 + r + push) - v;
    const nx = o.x + px * d + m.dx * e, nz = o.z + pz * d + m.dy * e;
    if (!Player.wallHit(floor, nx, nz, r)) { o.x = nx; o.z = nz; return 1; }   // (wallHit sees every other wall too: never pushed into one)
  }
  return -1;
}
// Guards re-plan on the next tick, and so does the ally: a flipped strip changes what is a wall.
function replanAll() {
  for (const e of enemies) e.rp = 0;
  if (typeof allyRun !== 'undefined' && allyRun && allyRun.ptile !== undefined) allyRun.ptile = -1;
}
// A guard that spawned on a strip (the generator frees the strips before enemies are placed) stands inside the block that sits there at the start: move it out.
function settleMovers() {
  for (const m of floor.movers || []) for (const e of enemies) if (!e.dead) shoveOut(e, e.r || 0.4, m, m.k);
}
function updateMovers(dt) {
  const ms = floor.movers; if (!ms || !world.mech || !world.mech.bones) return;
  const T = theme.mechanic.TUNE, every = T.shelfEvery, slide = T.shelfSlide, guest = typeof coop !== 'undefined' && coop.on && coop.guest;
  let flipped = false;
  for (let j = 0; j < ms.length; j++) {
    const m = ms[j]; m.t += dt;
    if (!m.sliding) {
      if (guest ? !m.go : m.t < every - slide) continue;                             // co-op guest (not wired): the shelf slides when the host's does
      for (let i = 0; i < 4; i++) floor.tiles[moverTile(m, i)] = T_WALL;           // the strip turns solid; the shelf grinds
      let stuck = false;
      const sp = shoveOut(player, player.radius, m); if (sp === 1) { player.vx = player.vz = 0; flash('A shelf shoves you aside.'); } else if (sp < 0) stuck = true;
      for (const e of enemies) if (!e.dead && shoveOut(e, e.r || 0.4, m) < 0) stuck = true;
      const al = Enemy.ally; if (al && !al.dead && al.floor === floor && shoveOut(al, al.r || 0.4, m) < 0) stuck = true;
      if (stuck) { for (let i = 2 * (1 - m.k); i < 2 * (1 - m.k) + 2; i++) floor.tiles[moverTile(m, i)] = T_FLOOR; continue; }   // someone cannot be moved clear: the shelf waits a tick and tries again
      m.sliding = true; m.go = 0; flipped = true; coopHook('mover', j, m.k);
      const x = (m.x + m.dx * 1.5 + 0.5) * TILE, z = (m.y + m.dy * 1.5 + 0.5) * TILE;
      pending.push({ x, z, r: T.shelfRing, src: null }); rings.push({ x, z, r: T.shelfRing, t: 0 });   // (a ring on the map: Reforged draws only the player's own and `src` noises from the queue)
      Sfx.play('grind');
      if (discover('item:shelf', 'Moving shelves')) flash('Stone grinds on stone: a whole shelf is moving.');
    }
    const q = Math.min(1, (m.t - (every - slide)) / slide);
    posMover(m, j, q * q * (3 - 2 * q));
    if (q >= 1) {                                // arrived: the half it left opens again
      for (let i = 2 * m.k; i < 2 * m.k + 2; i++) floor.tiles[moverTile(m, i)] = T_FLOOR;
      m.k ^= 1; m.sliding = false; m.t = Math.max(0, m.t - every); flipped = true;
      posMover(m, j, 0);
    }
  }
  if (flipped) replanAll();
}

// ---- codex cards (js/ui/screens.js itemCards), upgrades' words --------------------------------
const MECH_CARDS = [
  ['item:puddle', 'Shallow water', '#5a8ac8', ['In the Sunken Tavern, flooded patches of shallow water slow you (to about 75%) and splash when you walk through them: 6 m of noise, 10 m when sprinting. Creeping through is silent. Guards wade slowly too (about 70% speed), so a flooded cellar is a good place to fight or to run from.']],
  ['item:moon', 'Moonlight and shade', '#a8c0ff', ['In the Moonlit Orchard, pale moonlit patches show you up: guards see you about 30% farther while you stand in one. The shade under the trees does the opposite: guards see you only about 60% as far. There is no rustle: move as you like, but mind the light.']],
  ['item:glow', 'Glowing spores', '#6affc0', ['In the Mushroom Cellar, glowing mushrooms light you up: while you stand in their glow, guards see you about 40% farther.']],
  ['item:crowd', 'Market crowd and stallkeepers', '#e8a050', ['In the Goblin Market, busy patches of trampled straw are thick with crowd: guards see you only about 80% as far there, and the din covers your footsteps (60% as loud). Thief goblins work the crowd, and there are more of them than anywhere else.', 'Stallkeepers keep an eye on their goods: a guard within 10 m with a clear view of you that sees you rifle a chest or barrel is put on notice and comes to look. Search out of sight, or from a crowd patch. Locked rooms are shuttered stalls, opened with a Stall Key.']],
  ['item:ice', 'Ice', '#bfe6ff', ['In the Frozen Chapel, patches of ice make you slide: you barely steer or stop. Do not slide into an enemy, or off a plan.']],
  ['item:brush', 'Thick brush', '#4a9a3a', ['In the Overgrown Ruin, patches of thick brush hide you: guards see you only about half as far in it (about a third as far if you crouch). It is a hiding place for you alone: enemies still see through it as ever.', 'Moving through brush rustles: +3 m on every step. Enemies standing in brush are drawn faint and vanish from the dev minimap.']],
  ['item:prints', 'Footprints and wind', '#bfe6ff', ['In the Frozen Chapel, you leave footprints in the snow: the last 8 steps show for 10 s, and a guard that spots one goes to look. Ice also carries your slide for a moment after you step off it. The wind muffles a crouching player: your noise is 20% smaller.']],
  ['item:dark', 'Dark pockets', '#8a7ac8', ['In the Mushroom Cellar, patches of darkness hide you: guards see you only about 70% as far in them and your footsteps are 20% quieter. Glowing spores do the opposite.', 'A spore puffer that bursts leaves a cloud that lingers for 6 s and dazes (halves the sight of) any enemy standing in it. A spore seal puffs a cloud of its own when it opens: stand back.']],
  ['item:bell', 'Tripwire bells', '#d8a030', ['In the Goblin Market, tripwires with little bells ring a loud 14 m alarm when you step on one, once. Look at the floor and step over them, or swing at one to cut it: it never rings and the swing makes no noise.']],
  ['item:runes', 'Rune circle', '#b070ff', ['In the Final Chamber, the glowing rune circle round the boss swells, then flares for a moment every 9 s. While it flares, anything standing inside the circle (about 21 m from the middle) sees you about 40% farther. Fight at the edge, or wait the flare out.']],
  ['item:shelf', 'Moving shelves', '#c8b080', ['In the Clockwork Library, some shelf blocks slide two tiles every 6 s. A grinding noise (6 m) warns you a second before. A moving shelf blocks sight and movement, shoves you aside if it comes down on you, and guards path around it as if it were a wall.']],
  ['item:hush', 'The Library hush', '#c8b080', ['In the Clockwork Library the silence is so deep that every sound you make carries 40% farther. Creep, and keep fights short.']],
];
