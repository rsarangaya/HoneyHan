// ============================================================================
//  MAIN: the floor loop, the frame loop, and the glue.
// ============================================================================

const params = new URLSearchParams(location.search);
const runSeed = params.has('seed') ? (parseInt(params.get('seed'), 10) >>> 0) : (Math.random() * 4294967296) >>> 0;

// ---------------------------------------------------------------------------
//  Run shape
// ---------------------------------------------------------------------------
//  A run is four themed stages of five floors each, then a fifth stage that is
//  a single arena. `floorNum` always counts WITHIN the stage, so floor 5 is a
//  boss wherever you are, and floor 1 of stage 2 follows floor 5 of stage 1.
//
//  Stage 1 keeps whatever theme the seed picked, so a given seed always opens
//  the same way. Stages 2 to 4 take three of the others, shuffled from a
//  derived seed, never repeating.
const themesFor = sd => {
  const t0 = makeRng(sd).pick(THEMES);
  return [t0, ...makeRng((sd ^ 0x7e3a11) >>> 0).shuffle(THEMES.filter(t => t !== t0)).slice(0, STAGES - 1)];
};
const stageThemes = themesFor(runSeed);
let stageNum = 1, stageSeed = runSeed, theme = stageThemes[0];

// Each stage generates from its own seed, so the stages of one run are
// independent: re-entering stage 2 rebuilds exactly the stage 2 you left.
const stageSeedOf = s => s === 1 ? runSeed : (runSeed ^ Math.imul(s, 0x9e3779b1)) >>> 0;

// Loot depth. Tiers, gold, potions and shop stock follow THIS, not the floor
// number alone - otherwise floor 1 of stage 4 would drop starting gear.
const effFloor = (n = floorNum) => n + TUNE.stageLootDepth * (stageNum - 1);

// The theme of a stage: stage 5 is the Final Chamber, which is not in the pool.
const themeOfStage = s => s === FINAL_STAGE ? FINAL_THEME : stageThemes[s - 1];

const canvas = el('game');
const stage = new Stage(canvas, settings);
stage.setTheme(theme.key);
const camera = stage.camera;

// The music follows the fight, not the floor: the battle layer builds while
// anyone is actually hunting you and fades a few seconds after the last of
// them gives up. Counting them is the only thing the audio asks of the game.
Sfx.setTheme(theme.key);
Sfx.alertFn = () => {
  let n = 0;
  for (const e of enemies) if (!e.dead && (e.state === 'alert' || e.state === 'investigate')) n++;
  return n;
};

const player = new Player();
const inv = new Inventory();
const squad = new Squad();

// Levels, stat points and skills. `prog` is the state; `PD` is everything it
// adds up to - damage, stamina, attack speed, how much noise you make - kept
// as a plain object and recomputed only when a point is actually spent, so
// the hot path reads a number instead of walking the skill tree every frame.
const prog = new Progress();
const PD = derive(prog, TUNE, {});
const rederive = () => {
  derive(prog, TUNE, PD);
  inv.maxHp = 100 + prog.stat.vig * TUNE.lvVigorHp;
  STAMINA_MAX = PD.stamMax;            // combat.js keeps this as a let for exactly this reason
};
rederive();

// The gameplay RNG for the floor you are on: guard zones, weapon procs,
// respawn timing, which move a boss picks. Separate from the generator's own
// stream so that drawing a different number of random numbers while fighting
// can never change the shape of the next floor.
let gameRng = makeRng(runSeed);

let floor = null, floorNum = 1, world = null, enemies = [], explored = null;
let propObjs = [], state = 'menu';
const BOSS_WALL_H = 10;

// ---------------------------------------------------------------------------
//  Combat state
// ---------------------------------------------------------------------------
const cb = { stamina: STAMINA_MAX, delay: 0, atk: null, press: false, want: false, block: false, blockT: 0, canSprint: true };
let pulse = 0;
const loud = r => { pulse = Math.max(pulse, r); };
const pending = [], rings = [], stonesInFlight = [];
const spend = n => { cb.stamina = Math.max(0, cb.stamina - n); cb.delay = TUNE.staminaDelay; };
const wstats = () => weaponStats(inv.equip.weapon);
const dev = { on: false };

// ---------------------------------------------------------------------------
//  Floor transitions
// ---------------------------------------------------------------------------
let respawnT = Infinity, baseGuards = 0, stairBox = null, viewmodel = null, vmId = null, vmTier = -1;

// Per-stage plan, all seeded: which floor carries the shop, which the armoury,
// and which carry an optional encounter. Never the boss floor, which has no
// ordinary rooms to put them in.
let shopFloor = 0, armoryFloor = 0, questPlan = {};
function planStage(s) {
  stageSeed = stageSeedOf(s);
  shopFloor = makeRng((stageSeed ^ 0x51ed270b) >>> 0).int(1, MAX_FLOOR - 1);
  armoryFloor = makeRng((stageSeed ^ 0x5bd1e995) >>> 0).int(1, MAX_FLOOR - 1);
  questPlan = rollQuests(stageSeed, MAX_FLOOR, shopFloor);
}
planStage(1);

// ---- floor cache -----------------------------------------------------------
// A floor you walk away from is kept whole - its geometry, its guards, the
// chests you opened, the bodies you left, the map you uncovered - so climbing
// back up returns you to the dungeon you remember rather than a fresh one.
//
// Kept per stage, because floor 3 of stage 1 and floor 3 of stage 2 are
// different places that share a number. trimCaches bounds the memory: only the
// current stage and the one either side of it stay resident.
const stageCaches = { 1: {} };
let floorCache = stageCaches[1];
const bossDead = {};

function disposeWorld(w) {
  if (!w) return;
  stage.scene.remove(w.group);
  w.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  if (w.material) w.material.dispose();
  // The light map is a CPU-side sampler that also owns a DataTexture; only the
  // texture is a GPU resource, so only the texture is disposed.
  if (w.lightMap && w.lightMap.tex && w.lightMap.tex.dispose) w.lightMap.tex.dispose();
}
function disposeEnemies(list) {
  for (const e of list) { stage.scene.remove(e.mesh); if (e.mesh.geometry) e.mesh.geometry.dispose(); if (e.mat) e.mat.dispose(); }
}

// Keep the stage you are on and its immediate neighbours; let go of the rest.
// Walking back three stages is not a thing the game lets you do, so anything
// further away is memory held for a journey that cannot happen.
function trimCaches() {
  for (const k of Object.keys(stageCaches)) {
    if (Math.abs(+k - stageNum) <= 1) continue;
    for (const n of Object.keys(stageCaches[k])) {
      disposeWorld(stageCaches[k][n].world);
      disposeEnemies(stageCaches[k][n].enemies);
    }
    delete stageCaches[k];
  }
}

// Park the floor we are standing on, without destroying it.
function saveFloor() {
  if (!floor || !world) return;
  world.group.visible = false;
  for (const e of enemies) e.mesh.visible = false;
  floorCache[floorNum] = { floor, world, enemies, explored, propObjs, stairBox, baseGuards, respawnT };
}

// Put a parked floor back on screen, exactly as it was.
function loadFloor(n, c) {
  floorNum = n;
  floor = c.floor; world = c.world; enemies = c.enemies; explored = c.explored;
  Enemy.all = enemies;
  propObjs = c.propObjs; stairBox = c.stairBox; baseGuards = c.baseGuards; respawnT = c.respawnT;
  WALL_H = floor.boss ? BOSS_WALL_H : 3.8;
  world.group.visible = true;
  for (const e of enemies) e.mesh.visible = !e.gone;
  stage.setLightMap(world.lightMap);
  player.props = world.blockers;
  squad.reset();
  shots.length = 0; if (projectiles) projectiles.clear(); if (bossFx) bossFx.clear();
  window.renderStats = world.stats;
  floorBanner(n);
}

// The arguments that define a floor. One place, so the generator is called
// identically everywhere - which is also what co-op needs to stay in step.
function floorGenArgs(n) {
  const final = stageNum === FINAL_STAGE;
  return [stageSeed, final ? MAX_FLOOR : n, {
    armory: !final && n === armoryFloor,
    boss: final || n === MAX_FLOOR,
    shop: !final && n === shopFloor,
    quest: final ? undefined : questPlan[n],
    themeName: theme.name,
    layoutStyle: theme.layout && theme.layout.style,
    depth: effFloor(0),
  }];
}

// Build floor n of the current stage from scratch and walk onto it.
function generateAndEnter(n, arrive) {
  floorNum = n;
  gameRng = makeRng(((stageSeed ^ 0x6a09e667) >>> 0) + n * 69069);
  const t0 = performance.now();
  const a = floorGenArgs(n);
  floor = generateFloor(a[0], a[1], a[2]);
  const gn = stageNum === FINAL_STAGE ? MAX_FLOOR : n;

  assignEnemyTypes(floor, stageSeed, gn, theme.name);   // natives, packs and their handlers
  spreadEnemies(floor, stageSeed, gn);                  // then spread them over their rooms
  if (floor.boss) {
    const b = floor.enemies.find(e => e.boss);
    if (b) { b.final = stageNum === FINAL_STAGE; b.bossId = b.final ? 'final' : theme.id; }
  }
  floor.stageNum = stageNum;
  floor.depth = effFloor(n);
  WALL_H = floor.boss ? BOSS_WALL_H : 3.8;

  world = buildWorld(stage, floor, theme);
  stage.scene.add(world.group);
  stage.setLightMap(world.lightMap);
  floor.solids = world.solids;
  propObjs = [...world.propObjs, ...world.doorObjs];
  player.props = world.blockers;
  stairBox = world.stairBox;
  window.renderStats = world.stats;

  squad.reset();
  shots.length = 0; if (projectiles) projectiles.clear(); if (bossFx) bossFx.clear();
  enemies = floor.enemies.map(s => new Enemy(s, floor, stage, theme, squad));
  Enemy.all = enemies;      // js/boss.js counts a boss's live minions through this
  for (const e of enemies) stage.scene.add(e.mesh);

  // A stage arena rebuilt after its boss already fell has no boss in it.
  if (floor.boss && stageNum !== FINAL_STAGE && bossDead[stageNum]) {
    const bi = enemies.findIndex(e => e.boss);
    if (bi >= 0) { stage.scene.remove(enemies[bi].mesh); enemies.splice(bi, 1); }
  }

  explored = new Uint8Array(floor.w * floor.h);
  baseGuards = enemies.length;
  respawnT = n >= 3 && !floor.boss ? 40 + Math.random() * 35 : Infinity;

  if (arrive) arriveBy(arrive); else player.place(floor);
  floorBanner(n);
  HUD.setPerf(`${world.stats.draws} draws · ${(world.stats.tris / 1000).toFixed(1)}k tris · build ${(performance.now() - t0) | 0} ms`);
}

// The banner and objective line for the floor you are standing on.
function floorBanner(n) {
  const final = stageNum === FINAL_STAGE;
  el('floor').textContent = final ? 'The Final Chamber' : `Stage ${stageNum} · Floor ${n} of ${MAX_FLOOR}${n === MAX_FLOOR ? ' — the arena' : ''}`;
  el('theme').textContent = theme.name;
  HUD.objective(floor.boss ? 'Kill whatever is in the middle' : 'Find the stairs down');
}

const bossMsg = () => stageNum === FINAL_STAGE
  ? 'The final chamber, open to the night sky. Something huge sleeps on the dais. One healing draught hides along the walls.'
  : 'The boss arena. Something enormous is asleep in the middle. One healing draught is hidden along the walls.';

function floorMsg(n) {
  if (floor.boss) { flash(bossMsg(), 'lore'); return; }
  const locked = floor.doors.map(d => d.room).join(', ');
  flash(`${n === 1 ? `Stage ${stageNum}. ` : `Floor ${n}. `}Find the way down.${locked ? ` Locked here: ${locked}. The keys are in chests.` : ''}`, 'lore');
}

// Start a brand new floor, discarding any cached copy of it. Used by the run
// start and by dev jumps - never by ordinary stair travel, which caches.
function startFloor(n) {
  if (floorCache[n]) { disposeWorld(floorCache[n].world); disposeEnemies(floorCache[n].enemies); delete floorCache[n]; }
  if (world && !floorCache[floorNum]) { disposeWorld(world); disposeEnemies(enemies); world = null; enemies = []; }
  generateAndEnter(n, n > 1 ? 'down' : null);
  floorMsg(n);
}

// Take the stairs within a stage. The floor you leave is parked; the one you
// arrive on is restored if you have been there, and built if you have not.
// dir: 'down' arrives by the stairs up, 'up' arrives by the stairs down.
function changeFloor(n, dir) {
  if (dir === 'up' && !floorCache[n]) { flash('The way back up has fallen in behind you.'); return; }
  Sfx.play('stairs');
  saveFloor();
  search = null;
  const c = floorCache[n];
  if (c) {
    delete floorCache[n];
    loadFloor(n, c); arriveBy(dir);
    flash(`${dir === 'up' ? 'You climb back up to' : 'Back down on'} floor ${n}.`);
  } else {
    world = null; enemies = [];          // the floor we left is parked: do not dispose it
    generateAndEnter(n, dir);
    floorMsg(n);
  }
}

// Move to the next stage: a new theme, a new plan, and every floor of the old
// stage left behind as it was.
function enterStage(s) {
  Sfx.play('stairs');
  saveFloor();
  stageNum = s;
  theme = themeOfStage(s);
  planStage(s);
  stageCaches[s] = stageCaches[s] || {};
  floorCache = stageCaches[s];
  trimCaches();
  stage.setTheme(theme.key);
  Sfx.setTheme(theme.key);
  world = null; enemies = [];
  generateAndEnter(1, null);
  flash(s === FINAL_STAGE ? 'The stair opens onto the sky.' : `${theme.name}.`, 'lore');
  if (s !== FINAL_STAGE) floorMsg(1);
}

// Where you stand when you arrive on a floor. Coming down, you appear at its
// stairs up; going back up, at its stairs down - so the geography is honest.
function arriveBy(dir) {
  const t = dir === 'up' ? floor.stairs : floor.start;
  if (!t) { player.place(floor); return; }
  player.x = (t.x + 0.5) * TILE; player.z = (t.y + 0.5) * TILE;
  player.vx = player.vz = 0;
}

// ---------------------------------------------------------------------------
//  Interaction
// ---------------------------------------------------------------------------
let search = null;
function lookTarget() {
  const dx = -Math.sin(player.yaw), dz = -Math.cos(player.yaw);
  let best = null, bestD = 1e9;
  for (const o of propObjs) {
    if (o.p.opened) continue;
    const vx = o.x - player.x, vz = o.z - player.z, d = Math.hypot(vx, vz);
    if (d > 2.5 || (vx * dx + vz * dz) / d < 0.78) continue;
    if (d < bestD) { best = o; bestD = d; }
  }
  return best;
}
function targetInfo(o) {
  if (o.p.kind === 'door' && !inv.has('key', o.p.lock)) return { label: `Locked â€” needs the ${o.p.keyLabel}`, time: 0, locked: true };
  return PROP_INFO[o.p.kind] || { label: 'Search', time: 1 };
}

const SEARCH_NOISE = { chest: 3, vaultchest: 3, barrel: 4, rubble: 4, door: 5, sarcophagus: 6, well: 4, cage: 3, anvil: 3, crate: 4 };

function updateSearch(dt) {
  const target = lookTarget();
  const info = target && targetInfo(target);
  const holding = player.keys[KEYS.interact];
  if (target && !info.locked && holding) {
    if (!search || search.o !== target) search = { o: target, t: 0 };
    search.t += dt;
    if (search.t >= info.time) { finishSearch(target); search = null; }
  } else search = null;

  const prompt = el('prompt');
  if (target) {
    prompt.style.display = 'block';
    el('promptKey').textContent = keyName(KEYS.interact);
    el('promptText').textContent = info.locked ? info.label : info.label;
    el('barFill').style.width = (search && info.time ? Math.min(1, search.t / info.time) * 100 : 0) + '%';
  } else if (inv.stones > 0) {
    prompt.style.display = 'block';
    el('promptKey').textContent = keyName(KEYS.interact);
    el('promptText').textContent = `Throw a stone  (${inv.stones})`;
    el('barFill').style.width = '0%';
  } else prompt.style.display = 'none';
  return target;
}

function finishSearch(o) {
  loud(SEARCH_NOISE[o.p.kind] || 3);
  if (o.p.kind === 'door') {
    inv.remove(inv.pack.find(i => i.type === 'key' && i.lock === o.p.lock));
    openDoor(o);
    flash(`The ${o.p.room} is open.`, 'good');
    return;
  }
  const drops = o.p.left || (o.p.fixed ? [{ type: 'potion', kind: o.p.fixed, n: 1 }]
    : [...rollLoot(o.p.kind, effFloor(), makeRng(o.p.seed), o.p.bonus || 0, o.p.gear || []), ...(o.p.extra || [])]);
  Sfx.play(o.p.kind === 'chest' ? 'chest' : 'pickup');
  const got = [], left = [], notes = [];
  for (const d of drops) {
    const text = inv.add(d);
    if (text) got.push(text);
    else if (d.type === 'arrows') notes.push('quiver full');
    else if (d.type === 'stones') notes.push('no room for stones');
    else left.push(d);
  }
  if (left.length) { o.p.left = left; notes.push(`pack full, ${left.length} left`); }
  else {
    o.p.opened = true;
    if (o.bone) world.bones.open(o.bone, o.p.kind === 'sarcophagus' ? 0.7 : 1.7);
    else if (o.bone === 0) { /* no moving part: nothing to animate */ }
  }
  let msg = got.length ? 'Found ' + got.join(', ') : left.length ? '' : 'Nothing worth taking';
  if (notes.length) msg += (msg ? ' ' : '') + `(${notes.join(', ')})`;
  flash(msg, got.length ? 'loot' : 'info');
}

function openDoor(o) {
  Sfx.play('door');
  floor.tiles[o.p.y * floor.w + o.p.x] = T_FLOOR;
  o.p.opened = true;
  for (const n of [o.bone, ...(o.extra || [])]) world.bones.open(n, 0.6);
}

// ---------------------------------------------------------------------------
//  Things in flight
// ---------------------------------------------------------------------------
//  One pool, built once and reused for every floor of the run. The flight
//  maths is stepArrow() in core/ranged.js, which is pure and knows nothing
//  about the renderer; everything here is the bookkeeping that joins it to the
//  pool and to the damage rules.
let projectiles = null;
const shots = [];

function fireShot(from, kind, speed, tx, ty, tz, owner, dmg) {
  if (!projectiles) projectiles = buildProjectiles(stage);
  const K = PROJ_KINDS[kind] || PROJ_KINDS.arrow;
  const sy = from.y !== undefined ? from.y : 1.25;
  let vx = tx - from.x, vy = ty - sy, vz = tz - from.z;
  const d = Math.hypot(vx, vy, vz) || 1;
  // Lead the drop: a shot aimed straight at you lands at your feet, so the
  // launch is lifted by roughly what gravity will take back over the flight.
  const tof = d / speed;
  vy += 0.5 * K.grav * tof * tof;
  const n = Math.hypot(vx, vy, vz) || 1;
  const slot = projectiles.take(kind);
  shots.push({
    slot, kind, x: from.x, y: sy, z: from.z,
    vx: vx / n * speed, vy: vy / n * speed, vz: vz / n * speed,
    gravity: K.grav, owner, dmg, life: 4,
  });
  Sfx.play(kind === 'arrow' || kind === 'bolt' ? 'bow' : 'wand_' + (kind === 'hex' ? 'sleep' : kind === 'spore' ? 'frost' : kind), 0.8);
  loud(4);
}

function updateShots(dt) {
  if (!projectiles) return;
  for (let i = shots.length - 1; i >= 0; i--) {
    const a = shots[i];
    a.life -= dt;
    const hit = stepArrow(a, dt, floor, enemies, a.owner === 'player' ? null : player, null);
    if (hit) {
      if (hit.type === 'player') {
        damage(a.dmg * ZONE_MUL.body * (1 - inv.armorRed('body')), { x: a.x, z: a.z });
      } else if (hit.type === 'hit') {
        const killed = hit.e.hurt(a.dmg * (ZONE_MUL[hit.zone] || 1) * (hit.e.resist[hit.zone] || 1), player);
        Sfx.play(killed ? 'edie' : 'ehurt');
        if (killed) { if (hit.e.boss) bossDefeated(hit.e); else makeCorpse(hit.e, false); }
      }
      pending.push({ x: a.x, z: a.z, r: BOW.impactNoise, src: null });
      projectiles.free(a.slot); shots.splice(i, 1); continue;
    }
    if (a.life <= 0) { projectiles.free(a.slot); shots.splice(i, 1); continue; }
    projectiles.place(a.slot, a.x, a.y, a.z, a.vx, a.vy, a.vz);
  }
  projectiles.flush();
}

// ---- throwing stones: the stealth verb the old build was missing ---------
function throwStone() {
  if (inv.stones <= 0) return;
  inv.stones--;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  let d = 0.6;
  const maxD = 16;
  while (d < maxD) {
    const px = player.x + fx * d, pz = player.z + fz * d;
    if (wallAt(floor, Math.floor(px / TILE), Math.floor(pz / TILE))) break;
    d += 0.3;
  }
  d = Math.max(1.5, d - 0.4);
  Sfx.play('swing', 0.5);
  stonesInFlight.push({ x: player.x + fx * d, z: player.z + fz * d, t: d / 18 });
  HUD.addLog('You throw a stone.', 'info');
}
function updateStones(dt) {
  for (let i = stonesInFlight.length - 1; i >= 0; i--) {
    const s = stonesInFlight[i];
    s.t -= dt;
    if (s.t > 0) continue;
    stonesInFlight.splice(i, 1);
    pending.push({ x: s.x, z: s.z, r: 10, src: null });
    rings.push({ x: s.x, z: s.z, r: 10, t: 0 });
  }
}

// ---------------------------------------------------------------------------
//  Combat
// ---------------------------------------------------------------------------
function startAttack() {
  const w = wstats();
  if (w.ranged) { flash('The bow is not usable yet.'); return; }
  if (cb.atk || cb.block || inv.swapT > 0 || (cb.stamina < w.stam && !dev.on)) return;
  spend(w.stam);
  Sfx.play('swing');
  cb.atk = { t: 0, hit: false };
}

function playerHit() {
  const w = wstats();
  const t = findMeleeTarget(player, eyeY(), enemies, floor, w.reach);
  if (!t) { loud(2); return; }
  if (!t.zone) { loud(2); HUD.mark('aim off', '#aaa'); return; }
  const e = t.e;
  const sneak = !e.boss && e.state !== 'alert' && !e.seen;
  // A big or alert creature caps how much a sneak attack is worth: a dagger
  // in the back of a brute hurts it badly, but it does not drop it.
  const sneakMul = sneak ? Math.min(w.sneak, e.sneakCap) : 1;
  const dmg = w.dmg * Math.min(TUNE.damageCap, ZONE_MUL[t.zone]) * sneakMul
    * (inv.buffs.might > 0 ? 1.4 : 1) * (e.resist[t.zone] || 1);
  const killed = e.hurt(dmg, player);
  // A silent kill is silent: the whole point of creeping up is that nothing is
  // heard, so the blow that lands it gets no impact sound of its own.
  if (!(killed && sneak)) Sfx.play('hit');
  Sfx.play(killed ? 'edie' : 'ehurt', killed && sneak ? 0.25 : 1);
  loud(sneak && killed ? 2 : w.noise);
  if (killed) {
    if (e.boss) bossDefeated(e); else makeCorpse(e, sneak);
    HUD.mark(sneak ? 'SILENT KILL' : 'KILLED', '#ffd23a');
    HUD.addLog(sneak ? 'A guard dies without a sound.' : 'A guard falls.', sneak ? 'good' : 'info');
  } else {
    HUD.mark(`${t.zone.toUpperCase()}${sneak ? ' Â· SNEAK' : ''}  ${Math.round(dmg)}`, t.zone === 'head' ? '#ff9a3a' : '#fff');
  }
}

function bossDefeated(e) {
  bossDead[stageNum] = true;
  Sfx.play('levelup');
  const rng = makeRng((e.seed ^ 0xb055) >>> 0);
  const epic = rollEquipment(effFloor(), rng, {});
  epic.tier = rng() < TUNE.bossLegendary ? 4 : 3;
  const extra = rollEquipment(effFloor(), rng, { boost: 1, minTier: 2 });
  propObjs.push({
    p: { kind: 'corpse', x: Math.floor(e.x / TILE), y: Math.floor(e.z / TILE), opened: false, seed: e.seed,
         left: [epic, extra, { type: 'gold', n: rng.int(120, 200) }] },
    x: e.x, z: e.z, r: 0, bone: 0,
  });
  flash('The warlord falls. Loot it. The way down is open.', 'good');
  HUD.objective('Take the stairs down');
}

function makeCorpse(e, sneak) {
  squad.corpses.push({ x: e.x, z: e.z });
  const bonus = sneak ? 0.15 : 0;
  if (!rollLoot('corpse', effFloor(), makeRng(e.seed), bonus, e.gear).length) return;
  propObjs.push({
    p: { kind: 'corpse', x: Math.floor(e.x / TILE), y: Math.floor(e.z / TILE), opened: false, seed: e.seed, bonus, gear: e.gear },
    x: e.x, z: e.z, r: 0, bone: 0,
  });
}

function resolveEnemyAttack(e, zone) {
  const w = wstats();
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz) || 1;
  const facing = (dx * fx + dz * fz) / d > 0.2;
  const full = TUNE.enemyDmg * e.dmgMul * (e.boss ? TUNE.bossDmgMul : 1) * ZONE_MUL[zone] * (1 - inv.armorRed(zone));
  if (cb.block && facing && !w.ranged) {
    if (zone === 'legs') HUD.mark('LEG SWEEP', '#ff6a4a');
    else if (cb.blockT <= w.parryWin) {
      e.stun = 1.0; e.winding = false; e.atkCd = 0.6;
      HUD.mark('PARRY', '#7fe8ff'); loud(5); return;
    } else if (w.blockCost > 0) {
      if (cb.stamina >= w.blockCost || dev.on) { spend(w.blockCost); HUD.mark('BLOCKED', '#cfe'); loud(5); return; }
      cb.stamina = 0; HUD.mark('GUARD BROKEN', '#ff6a4a'); damage(full * 0.5, e); return;
    }
  }
  cb.atk = null;
  damage(full, e);
}

function updateCombat(dt) {
  player.speedMul = (dev.on ? 5 : 1) * (inv.buffs.swift > 0 ? 1.35 : 1);
  player.noiseBonus = inv.armorNoise();
  player.stealthMul = inv.buffs.shadow > 0 ? 0.5 : 1;
  if (inv.refillStamina) { cb.stamina = STAMINA_MAX; inv.refillStamina = false; }

  if (player.sprinting) spend(TUNE.sprintDrain * dt);
  else if (cb.delay > 0) cb.delay -= dt;
  else cb.stamina = Math.min(STAMINA_MAX, cb.stamina + TUNE.staminaRegen * (inv.buffs.vigor > 0 ? 2 : 1) * dt);
  if (dev.on) cb.stamina = STAMINA_MAX;
  if (cb.stamina <= 1) cb.canSprint = false; else if (cb.stamina > 25) cb.canSprint = true;
  player.canSprint = cb.canSprint;

  if (cb.press) { startAttack(); cb.press = false; }
  if (cb.atk) {
    const w = wstats();
    cb.atk.t += dt;
    if (!cb.atk.hit && cb.atk.t >= w.dur * w.hitAt) { cb.atk.hit = true; playerHit(); }
    if (cb.atk.t >= w.dur) cb.atk = null;
  }
  const canBlock = cb.want && !cb.atk && inv.swapT <= 0 && !wstats().ranged && (cb.stamina > 0 || dev.on);
  if (canBlock) { if (!cb.block) { cb.block = true; cb.blockT = 0; } else cb.blockT += dt; } else cb.block = false;
}

// ---------------------------------------------------------------------------
//  Damage and death
// ---------------------------------------------------------------------------
const shake = { t: 0, dur: 0.32, mag: 0 };
function damage(n, from) {
  if (settings.shake) { shake.mag = Math.min(0.055, 0.012 + n * 0.0012); shake.t = shake.dur; }
  Sfx.play('phurt', Math.min(1.4, 0.5 + n / 30));   // a heavier blow sounds heavier
  HUD.damageFrom(player.x, player.z, player.yaw, from ? from.x : player.x, from ? from.z : player.z, n);
  if (dev.on) return;
  inv.hp = Math.max(0, inv.hp - n);
  if (inv.hp <= 0) endRun(false);
}

function endRun(won) {
  state = won ? 'won' : 'dead';
  document.exitPointerLock();
  const p = el('pause');
  p.innerHTML = `<div class="win" style="text-align:center;max-width:520px">
    <h1>${won ? 'The warlord is dead' : `You died on stage ${stageNum}, floor ${floorNum}`}</h1>
    <h2>${won ? 'End of this build' : 'The dungeon keeps what it takes'}</h2>
    <p class="dim" style="font-size:13px">Seed ${runSeed} Â· ${theme.name}</p>
    <p><button class="primary" id="againBtn">New run</button></p></div>`;
  p.classList.add('on');
  el('againBtn').addEventListener('click', () => { location.search = '?seed=' + ((Math.random() * 4294967296) >>> 0); });
}

// ---------------------------------------------------------------------------
//  Viewmodel
// ---------------------------------------------------------------------------
function freeAhead() {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
  let free = 2;
  for (const off of [-0.4, 0, 0.45]) for (let d = 0.1; d < free; d += 0.12) {
    const px = player.x + fx * d + rx * off, pz = player.z + fz * d + rz * off;
    if (wallAt(floor, Math.floor(px / TILE), Math.floor(pz / TILE))
      || floor.solids.some(s => s.r > 0.3 && (px - s.x) ** 2 + (pz - s.z) ** 2 < s.r * s.r)) { free = d; break; }
  }
  return free;
}

const vmGroup = new THREE.Group();
camera.add(vmGroup);
function updateViewmodel(dt) {
  const w = inv.equip.weapon;
  if (vmId !== w.base || vmTier !== w.tier) {
    if (viewmodel) { vmGroup.remove(viewmodel); viewmodel.geometry.dispose(); viewmodel.material.dispose(); }
    viewmodel = buildViewModel(stage, w.base, w.tier);
    vmGroup.add(viewmodel); vmId = w.base; vmTier = w.tier;
  }
  // Rest pose: carried low and angled across the body, so the blade frames the
  // view from the lower right instead of standing up the middle of the screen.
  let x = 0.27, y = -0.42, z = -0.78, rx = -0.10, ry = -0.38, rz = 0.44;
  if (cb.block) { x = 0.06; y = -0.26; z = -0.70; rx = -0.04; ry = -0.10; rz = 0.08; }
  if (inv.swapT > 0) y -= 0.5 * Math.sin(inv.swapT / SWAP_TIME * Math.PI);
  let k = 1 - Math.exp(-16 * dt);
  if (cb.atk) {
    const ws = wstats(), p = Math.min(1, cb.atk.t / ws.dur), s = Math.sin(p * Math.PI);
    x -= 0.6 * s; z -= 0.25 * s; rx -= 1.3 * s; ry += 0.30 * s; rz += 0.50 * s;
    k = 1;
  }
  // sway with movement so the hand is not welded to the screen
  if (settings.headbob) {
    const b = player.bobAmt;
    x += Math.sin(player.bob) * 0.022 * b;
    y += Math.abs(Math.cos(player.bob)) * -0.018 * b;
  }
  const pull = Math.max(0, Math.min(1.3, (cb.atk ? 1.9 : 0.95) - freeAhead()));
  z += pull; y -= pull * 0.15; rx += pull * 0.5;
  const g = vmGroup;
  g.position.x += (x - g.position.x) * k; g.position.y += (y - g.position.y) * k; g.position.z += (z - g.position.z) * k;
  g.rotation.x += (rx - g.rotation.x) * k; g.rotation.y += (ry - g.rotation.y) * k;
  g.rotation.z += (rz - g.rotation.z) * k;
}

// ---------------------------------------------------------------------------
//  Stairs and exploration
// ---------------------------------------------------------------------------
const STAIR_DEPTH = 1.6;
function stairProgress() {
  const b = stairBox;
  if (!b || player.x < b.x0 || player.x > b.x1 || player.z < b.z0 || player.z > b.z1) return 0;
  return Math.max(0.02, (player.z - b.z0) / (b.z1 - b.z0));
}
function eyeY() { return player.eye - stairProgress() * STAIR_DEPTH; }

let sealedMsgT = 0;
function checkStairs() {
  if (floor.boss && enemies.some(e => e.boss && !e.dead) && stairProgress() > 0.25) {
    player.z = stairBox.z0 - 0.45; player.vz = 0;
    if (performance.now() - sealedMsgT > 2500) { sealedMsgT = performance.now(); flash('Sealed until the warlord falls.', 'bad'); }
    return;
  }
  if (stairProgress() < 0.85) return;
  // Floor 5 of a stage is its boss arena. Its stairs lead OUT of the stage, so
  // taking them is a stage change, not a floor change - and the last stage's
  // stairs are the end of the run.
  if (floorNum < MAX_FLOOR) changeFloor(floorNum + 1, 'down');
  else if (stageNum < FINAL_STAGE) enterStage(stageNum + 1);
  else endRun(true);
}

function reveal() {
  const R = 6, px = player.tileX, py = player.tileY;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const x = px + dx, y = py + dy;
    if (x < 0 || y < 0 || x >= floor.w || y >= floor.h || dx * dx + dy * dy > R * R) continue;
    if (explored[y * floor.w + x]) continue;
    if (hasLOS(floor, player.x, player.z, (x + 0.5) * TILE, (y + 0.5) * TILE)) explored[y * floor.w + x] = 1;
  }
}

function discoverEnemiesInView() {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  for (const e of enemies) {
    const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz);
    if (d > 16 || (dx * fx + dz * fz) / (d || 1) < 0.5 || !hasLOS(floor, player.x, player.z, e.x, e.z)) continue;
    discover(e.boss ? 'enemy:boss' : 'enemy:goblin', e.boss ? 'Cave Warlord' : 'Goblin Guard');
  }
}

function updateRespawn(dt) {
  if (floorNum < 3 || floor.boss) return;
  respawnT -= dt;
  if (respawnT > 0) return;
  respawnT = 40 + Math.random() * 35;
  if (enemies.filter(e => !e.dead).length >= Math.ceil(baseGuards * 1.4)) return;
  const open = floor.rooms.filter(r => !r.locked);
  const homes = open.filter(r => r !== floor.rooms[0]
    && Math.hypot((r.cx + 0.5) * TILE - player.x, (r.cy + 0.5) * TILE - player.z) > 26
    && !hasLOS(floor, player.x, player.z, (r.cx + 0.5) * TILE, (r.cy + 0.5) * TILE));
  if (!homes.length) { respawnT = 8; return; }
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const a = roomPoint(floor, pick(homes), Math.floor(Math.random() * 8));
  const b = roomPoint(floor, pick(open), Math.floor(Math.random() * 8));
  const e = new Enemy({ x: a.x, y: a.y, route: [a, b], seed: (Math.random() * 4294967296) >>> 0, home: 0 }, floor, stage, theme, squad);
  stage.scene.add(e.mesh);
  enemies.push(e);
}

// ---------------------------------------------------------------------------
//  Input
// ---------------------------------------------------------------------------
function begin() {
  if (state === 'won' || state === 'dead') { location.search = '?seed=' + ((Math.random() * 4294967296) >>> 0); return; }
  state = 'play'; session.started = true;
  el('start').classList.remove('on');
  el('pause').classList.remove('on');
  canvas.requestPointerLock();
}
canvas.addEventListener('click', () => { if (state === 'play' && document.pointerLockElement !== canvas) canvas.requestPointerLock(); });
document.addEventListener('pointerlockchange', () => {
  if (state === 'play' && document.pointerLockElement !== canvas) Screens.openPause('settings');
});
addEventListener('mousemove', e => { if (document.pointerLockElement === canvas) player.look(e.movementX, e.movementY); });

function pressAction(code) {
  if (code === KEYS.attack) cb.press = true;
  if (code === KEYS.block) cb.want = true;
}
addEventListener('keydown', e => {
  if (!e.repeat && e.code === 'Backquote') setDev(!dev.on);
  if (dev.on && !e.repeat && state === 'play') {
    if (e.code === 'KeyN') { if (floorNum < MAX_FLOOR) changeFloor(floorNum + 1, 'down'); else if (stageNum < FINAL_STAGE) enterStage(stageNum + 1); else endRun(true); }
    if (e.code === 'KeyJ') explored.fill(1);
  }
  const slot = [KEYS.slot1, KEYS.slot2, KEYS.slot3, KEYS.slot4].indexOf(e.code);
  if (state === 'play' && !e.repeat && slot >= 0) {
    const msg = inv.use(slot);
    if (msg) flash(msg, 'good');
    if (inv.swapT > 0) cb.atk = null;
  }
  if (state === 'play' && !e.repeat) {
    pressAction(e.code);
    if (e.code === KEYS.interact && !lookTarget()) throwStone();
  }
  player.keys[e.code] = true;
  if (e.code === 'ControlLeft') e.preventDefault();
});
addEventListener('keyup', e => { player.keys[e.code] = false; if (e.code === KEYS.block) cb.want = false; });
addEventListener('blur', () => { player.keys = {}; cb.want = false; });
addEventListener('beforeunload', e => { if (state === 'play' && !dev.on) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('mousedown', e => {
  if (state !== 'play' || document.pointerLockElement !== canvas) return;
  player.keys['Mouse' + e.button] = true;
  pressAction('Mouse' + e.button);
});
addEventListener('mouseup', e => { player.keys['Mouse' + e.button] = false; if ('Mouse' + e.button === KEYS.block) cb.want = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('resize', () => stage.resize());

function setDev(on) {
  dev.on = on;
  el('dev').style.display = on ? 'block' : 'none';
  if (on) inv.hp = inv.maxHp;
}

// ---------------------------------------------------------------------------
//  Frame
// ---------------------------------------------------------------------------
startFloor(1);
Screens.init();
if (params.has('dev')) setDev(true);

let last = performance.now(), frameNo = 0, fpsAcc = 0, fpsN = 0, fps = 0;
// The loop is wrapped so that one bad frame cannot end the game. An exception
// thrown inside a requestAnimationFrame callback skips the reschedule at the
// bottom, so before this the first error anywhere in the simulation froze the
// picture permanently with no message - the screen simply stopped. Now the
// frame is abandoned, the fault is reported once, and the next frame is tried.
let frameFaults = 0;
function frame(now) {
  try { frameBody(now); }
  catch (err) {
    if (frameFaults++ === 0) {
      console.error('frame fault', err);
      if (typeof flash === 'function') flash('Something went wrong in the last frame. The game is still running.', 'bad');
    }
    (window.__errs = window.__errs || []).push('frame: ' + (err && err.message) + ' | ' + ((err && err.stack || '').split('\n')[1] || '').trim());
  }
  requestAnimationFrame(frame);
}

function frameBody(now) {
  // Two clamps, and both matter.
  //
  // A tab that has been in the background for half a minute hands back a gap
  // of thirty seconds. Unclamped, the player would be moved thirty seconds'
  // worth in a single step - straight through whatever wall was in the way,
  // because the collision test only looks at the two points, not the line
  // between them. The simulation gets `dt` and never sees the real gap.
  //
  // `dtRaw` used to go to player.update unclamped for the sake of smooth
  // mouse-look at any frame rate, which is exactly the path that let it
  // happen. It is clamped a little more loosely, and never below zero: a
  // clock that appears to run backwards must not run the world backwards,
  // which would wind cooldowns up instead of down and quietly freeze every
  // creature on the floor.
  const gap = Math.max(0, (now - last) / 1000); last = now;
  const dtRaw = Math.min(gap, 0.1);
  const dt = Math.min(dtRaw, 0.05);
  const t = now / 1000;

  Sfx.update(dt);                 // music state: cheap every frame, real work 4x a second

  if (state === 'play') {
    player.update(dtRaw, floor);
    // Footsteps are driven by distance walked, not by a timer, so they stay in
    // step with the legs at any speed and stop dead when you do.
    Sfx.walk(dt, Math.hypot(player.vx || 0, player.vz || 0), player.sprinting, player.crouching);
    inv.update(dt);
    updateSearch(dt);
    updateCombat(dt);
    updateRespawn(dt);
    updateStones(dt);
    updateShots(dt);
    if (bossFx) bossFx.update(dt);
    world.bones.update(dt);

    const events = pending.splice(0);
    for (const n of events) if (n.src) rings.push({ x: n.x, z: n.z, r: n.r, t: 0 });
    if (pulse > 0) { events.push({ x: player.x, z: player.z, r: pulse, src: null }); rings.push({ x: player.x, z: player.z, r: pulse, t: 0 }); }
    if (player.noiseRadius > 0) events.push({ x: player.x, z: player.z, r: player.noiseRadius, src: null });
    pulse = 0;
    // `noise` is how the brains talk back to the world: a sound they made, or
    // a projectile they loosed. Both are things the simulation does on their
    // behalf, so neither brain ever touches the renderer directly.
    const noise = {
      events,
      emit: (x, z, r, src) => pending.push({ x, z, r, src }),
      shoot: o => {
        if (!o || !o.from) return false;
        const e = o.from;
        const sx = o.x !== undefined ? o.x : e.x, sz = o.z !== undefined ? o.z : e.z;
        const sy = o.y !== undefined ? o.y : 1.25;
        // Where this one is aimed. A lobbed shot has its own landing spot;
        // everything else goes where the creature is facing, turned by `fan`
        // - which is what makes a ring of shots a ring and an arc an arc
        // rather than every shot in a volley travelling the same line.
        let tx, tz;
        if (o.tx !== undefined) { tx = o.tx; tz = o.tz; }
        else {
          const a = e.yaw + (o.fan || 0), d = 14;
          tx = e.x - Math.sin(a) * d; tz = e.z - Math.cos(a) * d;
        }
        fireShot({ x: sx, y: sy, z: sz },
                 PROJ_KINDS[o.kind] ? o.kind : 'hex', o.speed || 14,
                 tx, sy - 0.1, tz, e,
                 TUNE.enemyDmg * (e.dmgMul || 1) * (o.dmg || 1));
        return true;
      },
    };

    squad.assign(enemies, player.x, player.z);
    let anyAlert = false;
    for (const e of enemies) {
      const zone = e.update(dt, player, noise, enemies, world.lightMap);
      if (zone) resolveEnemyAttack(e, zone);
      // A shot the brain decided on last tick becomes a real projectile here,
      // aimed at where you are now rather than where you were when it started
      // drawing - so stepping aside during the wind-up actually works.
      if (e.shoot) {
        fireShot({ x: e.x, y: 1.0 * e.scale + 0.25, z: e.z }, e.shoot.kind, e.shoot.speed,
                 player.x, player.eye - 0.25, player.z, e, TUNE.enemyDmg * e.dmgMul * 0.75);
        e.shoot = null;
      }
      if (!e.dead && e.state === 'alert') anyAlert = true;
    }
    squad.update(dt, anyAlert);

    reveal();
    if ((frameNo = (frameNo + 1) % 15) === 0) discoverEnemiesInView();
    checkStairs();
  }

  // ---- camera ----------------------------------------------------------
  let camX = player.x, camZ = player.z, camY = eyeY();
  if (player.lean) {
    camX += Math.cos(player.yaw) * player.lean * 0.5;
    camZ += -Math.sin(player.yaw) * player.lean * 0.5;
  }
  if (settings.headbob) {
    camY += Math.sin(player.bob * 2) * 0.022 * player.bobAmt;
    camX += Math.cos(player.yaw) * Math.sin(player.bob) * 0.02 * player.bobAmt;
    camZ += -Math.sin(player.yaw) * Math.sin(player.bob) * 0.02 * player.bobAmt;
  }
  camera.position.set(camX, camY, camZ);
  camera.rotation.set(player.pitch, player.yaw, player.roll);
  if (shake.t > 0) {
    shake.t = Math.max(0, shake.t - dt);
    const s = shake.mag * (shake.t / shake.dur) ** 1.5;
    camera.rotation.x += (Math.random() - 0.5) * 2 * s;
    camera.rotation.y += (Math.random() - 0.5) * 2 * s;
    camera.rotation.z += (Math.random() - 0.5) * 3 * s;
    camera.position.y -= s * 2;
  }
  camera.updateMatrixWorld();

  // enemy bones need the camera to aim their markers
  for (const e of enemies) e.sync(0.0001, camera);

  updateViewmodel(dt);

  // ---- lights ----------------------------------------------------------
  // The player carries a small, warm, almost-spent light. It is deliberately
  // weak: it keeps your feet visible and nothing else, so the floor's own
  // torches do the describing and the dark stays dark.
  const lanternPower = 0.80 + (cb.atk ? 0.25 : 0);
  stage.updateLights(world.emitters, camera.position.x, camera.position.y, camera.position.z,
                     0xffd2a0, lanternPower, t);

  // ---- hud -------------------------------------------------------------
  const boss = enemies.find(e => e.boss);
  if (boss && boss.justWoke) { boss.justWoke = false; flash('It wakes.', 'bad'); }
  const maxAware = enemies.reduce((m, e) => e.dead ? m : Math.max(m, e.aware), 0);
  const spotted = enemies.some(e => !e.dead && e.state === 'alert');
  HUD.vitals(inv, cb.stamina, cb.canSprint, boss, squad);
  HUD.stealth(player.lit, spotted, maxAware);
  HUD.reticle(cb.atk ? Math.sin(Math.min(1, cb.atk.t / wstats().dur) * Math.PI) : (player.sprinting ? 0.5 : 0.1), spotted);
  HUD.drawMap(floor, explored, player, propObjs, enemies, squad, dev.on, rings, player.keys[KEYS.map]);
  HUD.tick(dt);

  fpsAcc += dtRaw; fpsN++;
  if (fpsAcc > 0.5) { fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0;
    HUD.setPerf(`${fps} fps Â· ${world.stats.draws + enemies.length + 1} draws Â· 2 shaders Â· 2 textures`); }

  stage.render(t);
}
requestAnimationFrame(frame);

// A small, honest hook for debugging and automated checks: `state` is a real
// accessor onto the loop's own variable, not a copy, so setting it actually
// starts the simulation.
window.game = { player, inv, startFloor, stage, get floor() { return floor; }, get enemies() { return enemies; },
                get world() { return world; }, squad, setDev, begin,
                get state() { return state; }, set state(v) { state = v; } };
