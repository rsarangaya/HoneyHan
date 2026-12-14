// ============================================================================
//  MAIN: the floor loop, the frame loop, and the glue.
// ============================================================================

const params = new URLSearchParams(location.search);
// ?norender=1: no WebGL, no draw calls, simulation unchanged. The rAF loop is also left off (drive it with HH.step in
// js/game/testhooks.js) so real and synthetic clocks never interleave; add &raf=1 to keep the loop running anyway.
const NORENDER = params.has('norender') && params.get('norender') !== '0';
let runSeed = params.has('seed') ? (parseInt(params.get('seed'), 10) >>> 0) : (Math.random() * 4294967296) >>> 0;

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
let stageThemes = themesFor(runSeed);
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
const stage = new Stage(canvas, settings, { headless: NORENDER });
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
STAMINA_MAX = PD.stamMax;              // combat.js keeps this as a let for exactly this reason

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
const cb = { stamina: STAMINA_MAX, delay: 0, atk: null, press: false, want: false, block: false, blockT: 0, canSprint: true,
             draw: null, eat: null, zap: null, bashCd: 0, bash: 0, bashSlow: false, rageCd: 0, limpMsg: 0, exhT: 0, dashReq: false, dashCd: 0, iframe: 0,
             dash: { n: PD.dashMax, t: 0 } };
let inSafe = false;               // inside the opened safe room: nothing hurts, nothing drains
let pulse = 0;
const loud = r => { pulse = Math.max(pulse, r); };
const pending = [], rings = [];
const spend = n => { cb.stamina = Math.max(0, cb.stamina - n); cb.delay = PD.stamDelay; };
const wstats = () => weaponStats(inv.equip.weapon);
const dev = { on: false };
let projectiles = null;           // everything in flight: built on first use (js/game/arms.js)
const shots = [];
const prisonerRuns = {};          // the prisoner you freed, remembered per stage

// ---------------------------------------------------------------------------
//  Floor transitions
// ---------------------------------------------------------------------------
let respawnQ = [], baseGuards = 0, stairBox = null, upBox = null;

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
  w.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.userData.ownMat && o.material) o.material.dispose(); });   // (the footprints own a material)
  if (w.material) w.material.dispose();
  for (const n of w.npcs || []) if (n.mat) n.mat.dispose();
  // The light map is a CPU-side sampler that also owns a DataTexture; only the
  // texture is a GPU resource, so only the texture is disposed.
  if (w.lightMap && w.lightMap.tex && w.lightMap.tex.dispose) w.lightMap.tex.dispose();
}
function disposeEnemies(list) {
  for (const e of list) { stage.scene.remove(e.mesh); if (e.mesh.geometry) e.mesh.geometry.dispose(); if (e.mat) e.mat.dispose(); }
}

// Memory (upgrades' rule): going down into stage cur keeps only the previous stage's boss floor (its safe room, the way back up from floor 1);
// climbing keeps the stage you left on its floor 1 (the way back down). Everything further away goes.
function disposeCache(c, keep) {
  for (const k of Object.keys(c)) if (!keep || !keep(+k)) { disposeWorld(c[k].world); disposeEnemies(c[k].enemies); delete c[k]; }
}
function trimCaches(cur, dir) {
  for (const k of Object.keys(stageCaches)) {
    const t = +k; if (t === cur) continue;
    if (t === cur - 1 && dir === 'down') disposeCache(stageCaches[t], n => n === MAX_FLOOR);
    else if (t === cur + 1 && dir === 'up') disposeCache(stageCaches[t], n => n === 1);
    else { disposeCache(stageCaches[t]); delete stageCaches[t]; }
  }
}
// Park the floor we are standing on, without destroying it.
function saveFloor() {
  if (!floor || !world) return;
  world.group.visible = false;
  for (const e of enemies) e.mesh.visible = false;
  floorCache[floorNum] = { floor, world, enemies, explored, propObjs, stairBox, upBox, baseGuards, respawnQ, items: floor.items };   // items: the loot on the floor (js/game/drops.js), also reachable as floor.items
}

// Put a parked floor back on screen, exactly as it was.
function loadFloor(n, c) {
  floorNum = n;
  floor = c.floor; world = c.world; enemies = c.enemies; explored = c.explored;
  Enemy.all = enemies;
  propObjs = c.propObjs; stairBox = c.stairBox; upBox = c.upBox; baseGuards = c.baseGuards; respawnQ = c.respawnQ || [];
  WALL_H = floor.boss ? BOSS_WALL_H : 3.8;
  world.group.visible = true;
  for (const e of enemies) e.mesh.visible = !e.gone;
  stage.setLightMap(world.lightMap);
  player.props = world.blockers;
  squad.reset();
  for (const e of enemies) if (e.corpseEv && e.dead) squad.corpses.push(e.corpseEv);   // the bodies still lying here are evidence again
  if (c.items) floor.items = c.items;
  dropSync();                                                                            // the loot you left on this floor is drawn again
  prisonerWalk = null;
  shots.length = 0; if (projectiles) projectiles.clear(); clearHazards();
  window.renderStats = world.stats;
  floorBanner(n);
}

// Nothing left burning, spilt or frozen follows you to another floor.
function clearHazards() { if (bossFx) bossFx.clear(); bossLanesClear(); bossPuddlesClear(); clearBombs(); player.slipT = 0; knock.m = 0; }

const bossFloorAt = n => stageNum === FINAL_STAGE || n === MAX_FLOOR;

// The arguments that define a floor. One place, so the generator is called
// identically everywhere - which is also what co-op needs to stay in step.
function floorGenArgs(n) {
  const final = stageNum === FINAL_STAGE;
  return [stageSeed, final ? MAX_FLOOR : n, {
    armory: !final && n === armoryFloor,
    boss: bossFloorAt(n),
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

  // natives, packs and their handlers; spread over their rooms; this floor's mini-boss, thief or prisoner key; then every new spec gets its gid
  // (core/enemytypes.js populateFloor), so what travels over the wire in co-op is a generator id, never an array index.
  populateFloor(floor, stageSeed, gn, theme.name, questSpawn);
  if (floor.boss) {
    const b = floor.enemies.find(e => e.boss);
    if (b) { b.final = stageNum === FINAL_STAGE; b.bossId = b.final ? 'final' : theme.id; }
  }
  floor.stageNum = stageNum; floor.floorNum = n;   // what enemy scaling reads (core/combat.js enemyMaxHp)
  floor.depth = effFloor(n);
  WALL_H = floor.boss ? BOSS_WALL_H : 3.8;
  // The shrine quest's altar is flagged so it is drawn violet (model/props.js) and is not also a plain prayer spot (game/interact.js). upgrades' startFloor.
  for (const d of floor.decor || []) d.shrine = !!(d.kind === 'altar' && floor.quest && floor.quest.type === 'shrine' && floor.quest.altar.x === d.x && floor.quest.altar.y === d.y);

  world = buildWorld(stage, floor, theme);
  stage.scene.add(world.group);
  stage.setLightMap(world.lightMap);
  floor.solids = world.solids;
  propObjs = [...world.propObjs, ...world.doorObjs];
  player.props = world.blockers;
  stairBox = world.stairBox; upBox = world.upBox;
  window.renderStats = world.stats;

  squad.reset();
  dropSync();                                                                            // a new floor holds no loot yet (the pool is emptied)
  prisonerWalk = null;
  shots.length = 0; if (projectiles) projectiles.clear(); clearHazards();
  enemies = floor.enemies.map(s => new Enemy(s, floor, stage, theme, squad));
  Enemy.all = enemies;      // js/boss.js counts a boss's live minions through this
  linkHandlers(enemies);    // each wolf's spec.handler (an index into floor.enemies) becomes handlerRef: it follows that goblin and copies its alert
  for (const e of enemies) stage.scene.add(e.mesh);
  for (const o of world.propObjs) if (o.p.mimic) {          // a flagged chest is a dormant mimic, standing where the chest would
    const p = o.p, e = new Enemy({ x: p.x, y: p.y, route: [{ x: p.x, y: p.y }], seed: p.seed, type: 'mimic', tier: p.tier | 0, gid: p.mgid }, floor, stage, theme, squad);
    e.x = e.post.x = o.x; e.z = e.post.z = o.z; e.yaw = e.post.yaw = o.yaw + Math.PI;
    e.route = [{ x: o.x, z: o.z }]; e.ri = 0; e.propObj = o; o.mimic = e;
    enemies.push(e); stage.scene.add(e.mesh); e.sync(0);
  }

  // A stage arena rebuilt after its boss already fell has no boss in it.
  if (floor.boss && stageNum !== FINAL_STAGE && bossDead[stageNum]) {
    const bi = enemies.findIndex(e => e.boss);
    if (bi >= 0) { stage.scene.remove(enemies[bi].mesh); enemies.splice(bi, 1); }
    openSafeDoor();
  }
  questBuild(floor, { enemies, propObjs, decorObjs: world.decorObjs });
  for (const e of enemies) nameTagOf(e);       // a boss and a named mini-boss carry a floating name
  floor.prints = theme.mechanic.prints && !floor.boss ? buildPrints() : null;
  buildPatches(floor);
  settleMovers();                              // nobody starts inside a Library shelf
  setupShop();

  explored = new Uint8Array(floor.w * floor.h);
  baseGuards = enemies.filter(e => !e.T.mimic).length;
  respawnQ = [];

  if (arrive) arriveBy(arrive); else player.place(floor);
  floorBanner(n);
  HUD.setPerf(`${world.stats.draws} draws · ${(world.stats.tris / 1000).toFixed(1)}k tris · build ${(performance.now() - t0) | 0} ms`);
}

// The banner and objective line for the floor you are standing on.
function floorBanner(n) {
  const final = stageNum === FINAL_STAGE;
  el('floor').textContent = final ? 'The Final Chamber' : `Stage ${stageNum} · Floor ${n} of ${MAX_FLOOR}${n === MAX_FLOOR ? ' — the arena' : ''}`;
  el('theme').textContent = theme.name;
  el('seed').textContent = `seed ${runSeed}`;
  HUD.objective(floor.boss ? 'Kill whatever is in the middle' : 'Find the stairs down');
}

const bossMsg = () => stageNum === FINAL_STAGE
  ? 'The final chamber, open to the night sky. Something huge sleeps on the dais. One healing draught hides along the walls.'
  : 'The boss arena. Something enormous is asleep in the middle. One healing draught is hidden along the walls.';

function floorMsg(n) {
  mechHint(n);
  if (floor.boss) { flash(bossMsg(), 'lore'); return; }
  const locked = floor.doors.map(d => d.room).join(', ');
  flash(`${n === 1 ? `Stage ${stageNum}. ` : `Floor ${n}. `}Find the way down.${locked ? ` Locked here: ${locked}. The keys are in chests.` : ''}`, 'lore');
}

// Start a brand new floor, discarding any cached copy of it. Used by the run
// start and by dev jumps - never by ordinary stair travel, which caches.
function startFloor(n) {
  clearTimeout(winTimer);
  if (floorCache[n]) { disposeWorld(floorCache[n].world); disposeEnemies(floorCache[n].enemies); delete floorCache[n]; }
  if (world && !floorCache[floorNum]) { disposeWorld(world); disposeEnemies(enemies); world = null; enemies = []; }
  allyReset();                       // a fresh floor starts without an ally
  generateAndEnter(n, n > 1 ? 'down' : null);
  floorMsg(n);
}

// Take the stairs within a stage. The floor you leave is parked; the one you
// arrive on is restored if you have been there, and built if you have not.
// dir: 'down' arrives by the stairs up, 'up' arrives by the stairs down.
function changeFloor(n, dir) {
  if (dir === 'up' && !floorCache[n]) { sealedUp(); return; }   // never rebuild a floor you already left
  Sfx.play('stairs');
  allyDepart();                      // a following ally close by comes too
  saveFloor();
  search = null; cb.draw = null; cb.eat = null;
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
  allyArrive();
  hunger.fight = 0;
}

// The stairs between stages. dir 'down': into stage s floor 1 (from the previous stage's safe room); 'up': into stage s's boss floor, its safe
// room, from the stage after it - only if that floor is still cached (never rebuilds one you left). A cached floor comes back exactly as it was.
function changeStage(s, dir) {
  if (dir === 'up' && !(stageCaches[s] && stageCaches[s][MAX_FLOOR])) { sealedUp(); return; }
  Sfx.play('stairs');
  allyDepart();
  saveFloor();
  search = null; cb.draw = null; cb.eat = null;
  prisonerRuns[stageNum] = prisonerRun;
  prisonerRun = prisonerRuns[s] || null;
  stageNum = s;
  theme = themeOfStage(s);
  planStage(s);
  stageCaches[s] = stageCaches[s] || {};
  floorCache = stageCaches[s];
  trimCaches(s, dir);
  stage.setTheme(theme.key);
  Sfx.setTheme(theme.key);
  const n = dir === 'up' ? MAX_FLOOR : 1, c = floorCache[n];
  if (c) { delete floorCache[n]; loadFloor(n, c); arriveBy(dir); }
  else { world = null; enemies = []; generateAndEnter(n, dir === 'up' ? 'up' : (s === 1 ? null : 'down')); }
  flash(dir === 'up' ? `You climb back up to stage ${s}: ${theme.name}, the safe room.` : s === FINAL_STAGE ? 'The stair opens onto the sky.' : `${theme.name}.`, 'lore');
  if (dir !== 'up' && s !== FINAL_STAGE && !c) floorMsg(1);
  else if (dir !== 'up' && !c) mechHint(1);                    // the Final Chamber: its rune-circle rule, logged on arrival
  allyArrive();
  hunger.fight = 0;
}
// A brand new stage s floor 1 (dev jumps, tests): a cached copy of that floor is thrown away first.
function enterStage(s) {
  const c = stageCaches[s] && stageCaches[s][1];
  if (c && s !== stageNum) { disposeWorld(c.world); disposeEnemies(c.enemies); delete stageCaches[s][1]; }
  changeStage(s, 'down');
}
// Co-op guest (js/net/coop.js, on the host's 'hello', in the lobby before any run has begun): play the host's run. Everything a seed decides is rebuilt from it
// (stage themes, the stage plan, the gameplay rng) and floor 1 is generated again, so both machines stand on the same floor with the same gids.
function setRunSeed(seed) {
  runSeed = seed >>> 0; stageThemes = themesFor(runSeed);
  stageNum = 1; theme = stageThemes[0]; stage.setTheme(theme.key); Sfx.setTheme(theme.key);
  planStage(1); gameRng = makeRng(runSeed);
  startFloor(1);
}
// The stairs in the safe room lead to the next stage; after the last stage (the final boss) the run is over.
function enterNextStage() { if (stageNum < FINAL_STAGE) changeStage(stageNum + 1, 'down'); else finishRun(); }
function finishRun() { endRun(true); }
// Where you stand when you arrive on a floor, beside the stairs you came by: 'down' = came down, so by the stairs up (on the open side of the flight);
// 'up' = came up, so by the stairs down. Outside both flights, facing away from them.
function arriveBy(dir) {
  const anchor = dir === 'up' ? floor.stairs : floor.start, w = floor.w;
  const ok = (x, y) => floor.tiles[y * w + x] === T_FLOOR && !floor.blocked[y * w + x];
  const pref = dir === 'down' && floor.up ? [[0, floor.up.dir], [0, -floor.up.dir], [1, 0], [-1, 0]] : [[0, 1], [0, -1], [1, 0], [-1, 0]];
  const nb = anchor && pref.find(([dx, dy]) => ok(anchor.x + dx, anchor.y + dy));
  if (!nb) { player.place(floor); return; }
  player.x = (anchor.x + nb[0] + 0.5) * TILE; player.z = (anchor.y + nb[1] + 0.5) * TILE;
  player.vx = player.vz = 0; player.pitch = 0;
  player.yaw = Math.atan2(-nb[0], -nb[1]);
}

// ---------------------------------------------------------------------------
//  The player, once a frame: speed, noise, stamina, upkeep, and whatever the
//  hands are doing.
// ---------------------------------------------------------------------------
const inSafeRoom = () => {
  const s = floor.safe;
  return !!(s && s.open && player.tileX >= s.rect.x0 && player.tileX <= s.rect.x1 && player.tileY >= s.rect.y0 && player.tileY <= s.rect.y1);
};
function updateCombat(dt) {
  stepKnock(dt);                                  // a shove from a boss blow (arms.js), before anything reads where you stand
  inSafe = inSafeRoom();
  player.speedMul = (dev.on ? 5 : 1) * (inv.buffs.swift > 0 ? 1.35 : 1) * pst.moveMul();
  if (!inSafe) {                                  // boss ground hazards: ale slows, flames burn
    player.speedMul *= bossPuddleMul(player.x, player.z);
    if (bossFlameAt(player.x, player.z)) flameBurn();
  }
  mechStep(dt);                                   // theme patches (js/game/mechanics.js): ice slide and its carry, wading, the sight multiplier
  if (bossLaneAt(player.x, player.z)) player.slipT = Math.max(player.slipT, 0.6);     // the Frost Giant's lane: ice, and for a moment after leaving it
  updateUpkeep(dt);
  player.noiseBonus = inv.armorNoise();
  player.noiseMul = PD.noiseMul; player.crouchNoise = PD.crouchNoise; player.senseMul = PD.senseMul;
  const hidden = hatUpdate(dt);
  player.stealthMul = hidden ? 0 : (inv.buffs.shadow > 0 ? 0.5 : 1) * MECH.seen;   // MECH.seen: moonlight, shade, glow, dark, crowd, brush (mechStep)
  if (inv.refillStamina) { cb.stamina = STAMINA_MAX; inv.refillStamina = false; }

  if (player.sprinting) spend(TUNE.sprintDrain * dt);
  else if (cb.delay > 0) cb.delay -= dt;
  else cb.stamina = Math.min(STAMINA_MAX, cb.stamina + TUNE.staminaRegen * (inv.buffs.vigor > 0 ? 2 : 1)
    * (inv.buffs.hearty > 0 ? 1.5 : 1) * (1 + inv.stamBonus) * PD.regenMul * hunger.regenMul() * dt);
  cb.stamina = Math.min(cb.stamina, STAMINA_MAX * hunger.maxStaminaMul());
  if (dev.on) cb.stamina = STAMINA_MAX;
  if (cb.stamina <= 1) cb.canSprint = false; else if (cb.stamina > 25) cb.canSprint = true;
  player.canSprint = cb.canSprint && hunger.canSprint() && !cb.eat;

  for (const k of ['bashCd', 'rageCd', 'limpMsg', 'dashCd', 'iframe', 'exhT']) if (cb[k] > 0) cb[k] -= dt;
  if (cb.bash > 0) cb.bash -= dt * (cb.bashSlow ? TUNE.exhaustedAtkMul : 1);
  if (cb.dash.n < PD.dashMax) chargeTick(cb.dash, dt, PD.dashMax, PD.dashRecharge); else cb.dash.t = 0;
  if (cb.dashReq) { cb.dashReq = false; tryDash(); }
  if (inv.rageReq) { playRage(inv.rageReq); inv.rageReq = null; }
  if (inv.zapReq) { const z = inv.zapReq; inv.zapReq = null; zapWand(z); }
  if (cb.zap && (cb.zap.t += dt * (cb.zap.slow ? TUNE.exhaustedAtkMul : 1)) >= cb.zap.dur) cb.zap = null;

  if (cb.press) {
    cb.press = false;
    if (!inSafe || cb.eat) startAttack(); else flash('No one fights in the safe room.');
  }
  if (cb.draw) updateDraw(dt);
  if (cb.atk) {
    const w = wstats();
    cb.atk.t += dt * (cb.atk.slow ? TUNE.exhaustedAtkMul : 1);
    if (!cb.atk.hit && cb.atk.t >= w.dur * w.hitAt) { cb.atk.hit = true; playerHit(); }
    if (cb.atk && cb.atk.t >= w.dur) cb.atk = null;
  }
  const canBlock = cb.want && !cb.atk && !cb.eat && !cb.zap && !pst.has('stun') && inv.swapT <= 0 && !wstats().ranged && (cb.stamina > 0 || dev.on);
  if (canBlock) { if (!cb.block) { cb.block = true; cb.blockT = 0; } else cb.blockT += dt; } else cb.block = false;
}

// ---------------------------------------------------------------------------
//  Damage and death
// ---------------------------------------------------------------------------
let winTimer = 0;   // the final boss's delayed Run complete (a real-time 2.5 s, as upgrades)
function bossDefeated(e) {
  bossDead[stageNum] = true;
  if (coop.host) coop.bossDown(e);                                    // co-op: the guest opens its safe door (or ends its run) too
  Sfx.play('levelup');
  awardKill(e, false);
  discover('boss:' + e.def.id, e.def.name);
  const rng = makeRng((e.seed ^ 0xb055) >>> 0);
  const epic = rollEquipment(effFloor(), rng, {});
  epic.tier = rng() < TUNE.bossLegendary ? 4 : 3;
  const uniq = epic.tier === 4 ? rollUniqueGear(rng, rng() < 0.5) : null, bust = rollBust(rng, 0.12);   // draw order as upgrades: epic, tier, unique, Bust, extra piece, gold, Rage
  const left = [uniq || epic, rollEquipment(effFloor(), rng, { boost: 1, minTier: 2 }), { type: 'gold', n: rng.int(120, 200) }];
  if (rng() < 0.25) left.push({ type: 'rage' });
  if (bust) left.push(bust);
  e.corpseDone = true;                                                // the body goes after DROPS.bodyT s like any other (goneBodies)
  dropAll(left, e, true);                                             // its hoard lies scattered round the body, never evicted
  if (e.final) {                                                      // the last boss: the run ends a moment after it falls (no safe room, no stairs)
    flash('The Cinder Wyrm falls! The chamber goes quiet.', 'good');
    clearTimeout(winTimer); winTimer = setTimeout(() => { if (state === 'play') endRun(true); }, 2500);
    return;
  }
  flash('The boss falls! Its loot lies on the floor. A rumble shakes the arena: a hidden door in the north wall grinds open.', 'good');
  HUD.objective('Take the stairs down');
  openSafeDoor();
}

// The log line for a death the player did not strike (upgrades' frame loop): "The bandit bled out." / "was blown up" / "was beaten down by its own side".
function deathLine(e) { addLog(e.spec.mini ? `${e.spec.mini.name} ${e.cause}.` : `The ${e.T.name.toLowerCase()} ${e.cause}.`, '#ff6a6a'); }
function makeCorpse(e, sneak) {
  if (e.corpseDone) return;                                          // a blast can reach an enemy that is already down
  e.corpseDone = true;
  awardKill(e, sneak);
  onEnemyDeath(e);                                                   // spores, a dropped bomb: summons too (js/game/hazards.js)
  if (e.minion || e.isAlly) return;
  if (!e.T.mimic) squad.corpses.push(e.corpseEv = { x: e.x, z: e.z });   // a broken chest does not alarm the guards; the alarm ends when the body goes (goneBodies)
  const left = e.T.mimic ? mimicLoot(e) : rollLoot('corpse', effFloor(), makeRng(e.seed), sneak ? 0.15 : 0, e.gear, e.type);
  if (e.loot) left.push({ type: 'gold', n: e.loot });                 // stolen gold
  if (e.carry) left.push(e.carry);                                    // the cell key a quest guard carries
  dropAll(left, e, e.type === 'sackthief' || !!e.spec.mini || !!e.spec.qguard);   // its loot lies on the floor; the body (the dead mesh) goes after DROPS.bodyT s
}

// A dead mimic pays out like a chest one grade better, with gear guaranteed.
function mimicLoot(e) {
  const rng = makeRng((e.seed ^ 0x31c1c) >>> 0), t = Math.min(4, (e.spec.tier | 0) + 1);
  const left = rollLoot('chest', effFloor(), rng, 0, [], undefined, t);
  if (!left.some(d => d.type === 'weapon' || d.type === 'armor' || d.type === 'shield'))
    left.push(rollEquipment(effFloor(), rng, { boost: t >= 3 ? 1 : 0, minTier: t >= 2 ? t - 1 : 0 }));
  return left;
}

const shake = { t: 0, dur: 0.32, mag: 0 };
// A jolt without a wound: the camera shake and the red arrow toward `from`, both scaled by n.
function hitReaction(n, from) {
  if (settings.shake) { shake.mag = Math.min(0.055, 0.012 + n * 0.0012); shake.t = shake.dur; }
  HUD.damageFrom(player.x, player.z, player.yaw, from ? from.x : player.x, from ? from.z : player.z, n);
}
function damage(n, from) {
  if (inSafe || cb.iframe > 0 || coop.down) return;  // the safe room, or the dash's invulnerable moment, or down and waiting for a revive: nothing can hurt you
  hitReaction(n, from);
  Sfx.play('phurt', Math.min(1.4, 0.5 + n / 30));   // a heavier blow sounds heavier
  hunger.fight = 3;
  if (cb.eat) { cb.eat = null; flash('Interrupted!', 'bad'); }
  if (dev.on) return;
  inv.hp = Math.max(0, inv.hp - n);
  if (inv.hp <= 0) {
    if (coop.on && coop.downed()) return;            // co-op: down (revivable) while the partner still stands; false means both are down and the run is over
    endRun(false);
  }
}

function endRun(won) {
  state = won ? 'won' : 'dead';
  clearTimeout(winTimer);
  document.exitPointerLock();
  const p = el('pause');
  p.innerHTML = Screens.endHtml(won);                                          // the stats screen is built in js/ui/screens.js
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

// First-person hands (W15): upgrades' poses and numbers. The weapon, the shield and the wand are bones of ONE mesh (world.js buildViewModel), so a swing, a block or a
// zap only writes matrices; the three pose holders below are never in the scene. The mesh is rebuilt only when the weapon, its tier, its limpness or the shield's tier changes.
const vm = { key: '', mesh: null, mat: null, w: new THREE.Group(), s: new THREE.Group(), wand: new THREE.Group() };
vm.s.scale.setScalar(0.82);   // (the shield is held a little smaller so it is not a screen-filling disc)
function updateViewmodel(dt) {
  const w = inv.equip.weapon, limp = isLimp(w), sh = shield(), spear = w.base === 'spear';
  const key = `${w.base}${limp ? ':limp' : ''}|${w.tier | 0}|${sh ? sh.tier | 0 : -1}`;
  if (vm.key !== key) {
    if (vm.mesh) { camera.remove(vm.mesh); vm.mesh.geometry.dispose(); }
    vm.mesh = buildViewModel(stage, w.base, w.tier, { limp, shield: sh ? sh.tier | 0 : undefined, mat: vm.mat });
    vm.mat = vm.mesh.material; vm.key = key; camera.add(vm.mesh);
    if (limp) limpReset();
  }
  // the off-hand shield, raised while blocking, thrust forward on a bash
  if (sh) {
    const bashK = cb.bash > 0 ? Math.sin((1 - cb.bash / 0.25) * Math.PI) : 0;   // (a tired bash plays slower: cb.bash counts down at the exhausted speed)
    const tx = cb.block ? -0.1 : -0.42, ty = cb.block ? -0.2 : -0.4, tz = (cb.block ? -0.62 : -0.68) - 0.3 * bashK;
    const k2 = 1 - Math.exp(-16 * dt), sp = vm.s.position;
    sp.x += (tx - sp.x) * k2; sp.y += (ty - sp.y) * k2; sp.z += (tz - sp.z) * k2;
    vm.s.rotation.y += ((cb.block ? 0.05 : 0.4) - vm.s.rotation.y) * k2;
  }
  // the zap: the wand comes up in the off hand (left), jabs forward at the crosshair and lowers again over WAND.cd; the weapon dips a little meanwhile
  const zp = cb.zap && !inv.swapT ? Math.min(1, cb.zap.t / cb.zap.dur) : -1;
  let wandBone = 0;
  if (zp >= 0) {
    const up = Math.sin(Math.min(1, zp * 1.6) * Math.PI * 0.5) * (1 - Math.max(0, (zp - 0.6) / 0.4) ** 2), jab = Math.sin(Math.min(1, zp / 0.45) * Math.PI);   // up fast, down at the end
    vm.wand.position.set(-0.3 + 0.2 * up, -0.75 + 0.4 * up, -0.55 - 0.3 * jab);
    vm.wand.rotation.set(-0.3 - 0.95 * up, 0, 0.1 * (1 - up));
    wandBone = VM_BONE.wand + Math.max(0, Object.keys(WANDS).indexOf(cb.zap.kind));
  }
  let x = 0.38, y = -0.5, z = -0.7, rx = -0.15, rz = 0.15;
  if (zp >= 0) y -= 0.12 * Math.sin(zp * Math.PI);
  if (w.base === 'dagger') { y = -0.4; rx = -0.32; }   // a short blade is held higher and tipped up so it reads on screen
  if (spear) { x = 0.32; y = -0.62; z = -0.5; rx = limp ? -0.85 : -1.2; rz = 0.04; }   // a spear is held pointing forward, a limp one sags
  if (cb.draw) { const f = Math.min(1, cb.draw.t / wstats().draw); x = 0.2; y = -0.38; z = -0.8 + 0.18 * f; rx = 0.05; rz = 0.02; }   // the bow is raised and the string drawn back
  if (cb.block) { x = 0.05; y = -0.36; z = -0.62; rx = -0.05; rz = 0; }
  if (inv.swapT > 0) y -= 0.5 * Math.sin(inv.swapT / SWAP_TIME * Math.PI);
  if (cb.eat) y -= 0.4;
  let k = 1 - Math.exp(-16 * dt);
  if (cb.atk) {
    const ws = wstats(), p = Math.min(1, cb.atk.t / ws.dur), s = Math.sin(p * Math.PI);
    if (spear) { x -= 0.08 * s; z -= 0.9 * s; y += 0.06 * s; }              // a thrust, not a swing
    else { x -= 0.6 * s; z -= 0.25 * s; rx -= 1.25 * s; rz += 0.7 * s; }
    k = 1;
  }
  // sway with movement so the hand is not welded to the screen
  if (settings.headbob) { const bb = player.bobAmt; x += Math.sin(player.bob) * 0.022 * bb; y += Math.abs(Math.cos(player.bob)) * -0.018 * bb; }
  // Keep the weapon out of walls and furniture: pull it back toward the camera by however far it would reach past the nearest obstacle.
  const pull = Math.max(0, Math.min(1.3, (cb.atk ? 1.9 : 0.95) - freeAhead()));
  z += pull; y -= pull * 0.15; rx += pull * 0.5;
  const g = vm.w;
  g.position.x += (x - g.position.x) * k; g.position.y += (y - g.position.y) * k; g.position.z += (z - g.position.z) * k;
  g.rotation.x += (rx - g.rotation.x) * k; g.rotation.z += (rz - g.rotation.z) * k;
  // write the poses into the bone table
  const U = vm.mat.uniforms.uBones.value;
  g.updateMatrix(); U[VM_BONE.weapon].copy(g.matrix);
  if (limp) { limpStep(dt, player.yaw, player.pitch, player.vx, player.vz, camera.position.y); vmChain(U, g.matrix); }   // it flops: a soft chain driven by how you move and turn
  vm.s.updateMatrix(); U[VM_BONE.shield].copy(sh ? vm.s.matrix : VM_HIDE);
  vm.wand.updateMatrix();
  for (let i = 0; i < 6; i++) U[VM_BONE.wand + i].copy(VM_BONE.wand + i === wandBone ? vm.wand.matrix : VM_HIDE);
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
// 0 off the stairs up, 1 at the top step; the eye rises as you climb (the flight rises from its open side, upBox.dir)
function upProgress() {
  const b = upBox;
  if (!b || player.x < b.x0 || player.x > b.x1 || player.z < b.z0 || player.z > b.z1) return 0;
  const t = b.dir > 0 ? (b.z1 - player.z) / (b.z1 - b.z0) : (player.z - b.z0) / (b.z1 - b.z0);
  return Math.max(0.02, Math.min(1, t));
}
function eyeY() { return player.eye - stairProgress() * STAIR_DEPTH + upProgress() * UP_RISE; }

let sealedMsgT = -1e4;   // (so the first 'sealed' message is never held back by a page that has only just loaded)
function sealedUp() { if (performance.now() - sealedMsgT > 2500) { sealedMsgT = performance.now(); flash('The way back is sealed.', 'bad'); } }
function checkStairs() {
  if (floor.boss && enemies.some(e => e.boss && !e.dead) && stairProgress() > 0.25) {
    player.z = stairBox.z0 - 0.45; player.vz = 0;
    if (performance.now() - sealedMsgT > 2500) { sealedMsgT = performance.now(); flash('The way down is sealed until the boss falls.', 'bad'); }
    return;
  }
  if (coop.on && coop.stairs()) return;                            // co-op: both players take the stairs together; going back up is sealed (js/net/coop.js)
  // Climbing back up works only into floors still cached (a floor you left is never rebuilt); from floor 1 it leads to the previous stage's safe room.
  const up = upProgress();
  if (up > 0.25) {
    const dest = floorNum > 1 ? floorCache[floorNum - 1] : stageCaches[stageNum - 1] && stageCaches[stageNum - 1][MAX_FLOOR];
    if (!dest) { player.z = upBox.dir > 0 ? upBox.z1 + 0.45 : upBox.z0 - 0.45; player.vz = 0; sealedUp(); return; }
    if (up >= 0.85) { if (floorNum > 1) changeFloor(floorNum - 1, 'up'); else changeStage(stageNum - 1, 'up'); return; }
  }
  if (stairProgress() < 0.85) return;
  // Floor 5 of a stage is its boss arena. Its stairs lead OUT of the stage, so
  // taking them is a stage change, not a floor change - and the last stage's
  // stairs are the end of the run.
  if (floorNum < MAX_FLOOR && stageNum !== FINAL_STAGE) changeFloor(floorNum + 1, 'down');
  else enterNextStage();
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
    if (e.dormant && e.T.mimic) continue;                    // not recorded until it shows itself
    const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz);
    if (d > 16 || (dx * fx + dz * fz) / (d || 1) < 0.5 || !hasLOS(floor, player.x, player.z, e.x, e.z)) continue;
    if (e.boss) discover('boss:' + e.def.id, (e.def && e.def.name) || 'Boss');
    else discover('enemy:' + e.type, e.T.name || 'Goblin Guard');
  }
}

// Respawns (upgrades' rules), on every floor but the boss arena: each kill of an ordinary guard (not a mimic, summon, quest target or escaped thief) queues a
// timer of respawnMin + rnd * respawnSpan seconds in respawnQ (seeded gameRng, kept per floor in the floor cache). A due timer spawns one replacement walking an
// unaware patrol, only while fewer than baseGuards live, in a room that takes spawns, not the player's, under its cap, out of line of sight, respawnMinDist
// metres away and 6 m from any other enemy. No room fits: retry in 8 s. Off in co-op (the replacement would exist on one machine only).
function updateRespawn(dt) {
  if (typeof coop !== 'undefined' && coop.on) return;
  if (floor.boss) return;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.dead || e.rq) continue;
    e.rq = true;                                      // counted once, whatever happens to the body
    if (!e.boss && !e.T.mimic && !e.minion && !e.isAlly && !e.escaped && !e.spec.mini && !e.spec.qguard && e.type !== 'sackthief') respawnQ.push(TUNE.respawnMin + gameRng() * TUNE.respawnSpan);
  }
  for (let i = respawnQ.length - 1; i >= 0; i--) {
    respawnQ[i] -= dt;
    if (respawnQ[i] > 0) continue;
    if (trySpawnGuard()) respawnQ.splice(i, 1); else respawnQ[i] = 8;
  }
}
function trySpawnGuard() {
  let alive = 0; for (let i = 0; i < enemies.length; i++) { const e = enemies[i]; if (!e.dead && !e.T.mimic && !e.minion) alive++; }
  if (alive >= baseGuards) return false;
  const pRoom = roomOf(floor, player.tileX, player.tileY), minD2 = TUNE.respawnMinDist ** 2, w = floor.w;
  const ok = floor.rooms.filter((r, i) => spawnRoom(r, i) && r !== pRoom && roomTiles(floor, r).length);
  for (let n = ok.length; n > 0;) {                   // rooms in random order
    const j = Math.floor(gameRng() * n), r = ok[j]; ok[j] = ok[--n]; ok[n] = r;
    let held = 0; for (let i = 0; i < enemies.length; i++) { const e = enemies[i]; if (!e.dead && e.x >= r.x * TILE && e.x < (r.x + r.w) * TILE && e.z >= r.y * TILE && e.z < (r.y + r.h) * TILE) held++; }
    const tiles = roomTiles(floor, r);
    if (held >= roomCap(r) || !tiles.length) continue;
    for (let t = 0; t < 10; t++) {
      const c = tiles[Math.floor(gameRng() * tiles.length)], x = (c.x + 0.5) * TILE, z = (c.y + 0.5) * TILE;
      if (floor.tiles[c.y * w + c.x] !== T_FLOOR || floor.blocked[c.y * w + c.x]) continue;
      if ((x - player.x) ** 2 + (z - player.z) ** 2 <= minD2 || hasLOS(floor, player.x, player.z, x, z)) continue;
      let near = false;
      for (let i = 0; i < enemies.length && !near; i++) { const e = enemies[i]; near = !e.dead && (e.x - x) ** 2 + (e.z - z) ** 2 < 36; }
      if (near) continue;
      const others = ok.length > 1 ? ok.filter(q => q !== r) : [r], bt = roomTiles(floor, others[Math.floor(gameRng() * others.length)]), b = bt.length ? bt[Math.floor(gameRng() * bt.length)] : c;   // patrol on to a random spot in one of the other eligible rooms
      const e = new Enemy({ x: c.x, y: c.y, route: [{ x: c.x, y: c.y }, { x: b.x, y: b.y }], seed: (gameRng() * 4294967296) >>> 0, type: respawnType(theme.name, floorNum, gameRng) }, floor, stage, theme, squad);
      e.resp = true;                                  // pays only xpRespawn of its XP
      stage.scene.add(e.mesh); enemies.push(e);
      return true;
    }
  }
  return false;
}
// ---------------------------------------------------------------------------
//  Input
// ---------------------------------------------------------------------------
function begin() {
  if (state === 'won' || state === 'dead') { location.search = '?seed=' + ((Math.random() * 4294967296) >>> 0); return; }
  if (!session.started && !coop.beforeStart()) return;                 // co-op lobby: only the host's Start begins the run (js/net/coop.js)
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
  if (code === KEYS.dash) cb.dashReq = true;
}
addEventListener('keydown', e => {
  if (!e.repeat && e.code === 'Backquote') setDev(!dev.on);
  if (dev.on && !e.repeat && state === 'play') {
    if (e.code === 'KeyN') { if (floorNum < MAX_FLOOR && stageNum !== FINAL_STAGE) changeFloor(floorNum + 1, 'down'); else if (stageNum < FINAL_STAGE) enterStage(stageNum + 1); else endRun(true); }
    if (e.code === 'KeyJ') explored.fill(1);
  }
  const slot = [KEYS.slot1, KEYS.slot2, KEYS.slot3, KEYS.slot4].indexOf(e.code);
  if (state === 'play' && !e.repeat && slot >= 0 && !coop.down) {
    const msg = inv.use(slot);
    if (msg) flash(msg, 'good');
    if (inv.swapT > 0) cb.atk = null;
  }
  if (state === 'play' && !e.repeat) {
    pressAction(e.code);
  }
  player.keys[e.code] = true;
  if (e.code === 'ControlLeft' || (state === 'play' && e.code === 'Space')) e.preventDefault();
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
  tunePanel.show(on);                       // the dev tuning panel (js/ui/tune.js)
  if (on) inv.hp = inv.maxHp;
}

// ---------------------------------------------------------------------------
//  Floating names (bosses and named mini-bosses)
// ---------------------------------------------------------------------------
//  upgrades drew these as one sprite (and one SpriteMaterial) per name. Here they are plain DOM labels in one fixed overlay, moved each frame to
//  where the head projects on screen: no sprite, no material, no shader program. A label shows only for a living enemy you have line of sight to.
const TAG_RANGE = 28;
let tagLayer = null; const tagEls = [];
function nameTag(e, name, color) { e.tagText = name; e.tagColor = color; }
function nameTagOf(e) {                                  // the name an enemy carries, if any: a boss's own, or a quest mini-boss's
  if (e.boss && e.def) nameTag(e, e.def.name, e.def.color || '#ffd23a');
  else if (e.spec && e.spec.mini) nameTag(e, e.spec.mini.name, e.type === 'wanted' ? '#ffd23a' : '#ff9a6a');
}
const _tagV = new THREE.Vector3();
function updateNameTags() {
  if (!tagLayer) {
    tagLayer = document.createElement('div'); tagLayer.className = 'hud'; tagLayer.id = 'nameTags'; tagLayer.style.inset = '0'; tagLayer.style.overflow = 'hidden';
    document.body.appendChild(tagLayer);
  }
  let n = 0;
  const av = typeof coopS !== 'undefined' && coop.on ? coopS.av : null;        // co-op: the partner's avatar carries its name too (it is not in `enemies`)
  if (state === 'play') for (let ei = 0, en = enemies.length + (av ? 1 : 0); ei < en; ei++) {
    const e = ei < enemies.length ? enemies[ei] : av;
    if (!e.tagText || e.dead || e.gone || !e.mesh.visible) continue;
    const d = Math.hypot(e.x - player.x, e.z - player.z);
    if (d > TAG_RANGE || !hasLOS(floor, player.x, player.z, e.x, e.z)) continue;
    _tagV.set(e.x, (e.boss && e.body && e.body.tagY ? e.body.tagY : (e.markerY || 2.2) + 0.35) * e.scale + (e.boss ? e.alt || 0 : 0), e.z).project(camera);   // (a boss model: upgrades' tagY)
    if (_tagV.z > 1 || Math.abs(_tagV.x) > 1.1 || Math.abs(_tagV.y) > 1.1) continue;
    let t = tagEls[n];
    if (!t) { t = tagEls[n] = document.createElement('div'); t.style.cssText = 'position:absolute;transform:translate(-50%,-100%);font:bold 15px system-ui,sans-serif;white-space:nowrap;text-shadow:0 0 4px #000,0 0 2px #000,1px 1px 2px #000'; tagLayer.appendChild(t); }
    if (t.textContent !== e.tagText) t.textContent = e.tagText;
    t.style.color = e.tagColor; t.style.display = 'block';
    t.style.left = ((_tagV.x * 0.5 + 0.5) * innerWidth).toFixed(1) + 'px'; t.style.top = ((-_tagV.y * 0.5 + 0.5) * innerHeight).toFixed(1) + 'px';
    t.dataset.of = e.tagText; n++;
  }
  for (let i = n; i < tagEls.length; i++) tagEls[i].style.display = 'none';
  return n;
}

// ---------------------------------------------------------------------------
//  Frozen Chapel footprints
// ---------------------------------------------------------------------------
//  The last PRINT_N steps you took in the snow. The state is a ring of {x, z, t, id} (guards read it: Enemy.followPrints). The marks are one batched
//  mesh of PRINT_N flat quads, one per bone of the ordinary world material (the same program as everything else), laid by writing that bone's matrix
//  and hidden by scaling it to nothing. Numbers: theme.mechanic.TUNE (printAge, printSusp, printGap, printSight).
const PRINT_N = 8;
let printT = 0;                                          // seconds of play, for the age of a print
let gameT = 0;                                           // seconds of play, for the rune circle's flare (mechanics.js updateRunes)
function buildPrints() {
  const b = new Batch(64), st = styles();
  for (let i = 0; i < PRINT_N; i++) { b.bone_(i + 1); b.alpha_(0.5).plate(0.17, 0.34, st.flat, rgb(0x2a3a4c), 0, 0.03, 0); }   // upgrades: prints are 0.5
  const mat = stage.makeMaterial(), mesh = new THREE.Mesh(b.finish(), mat);
  mesh.frustumCulled = false; mesh.userData.ownMat = true;
  for (const m of mat.uniforms.uBones.value) m.makeScale(0, 0, 0);
  world.group.add(mesh);
  return { list: Array.from({ length: PRINT_N }, () => ({ x: 0, z: 0, t: -1e9, id: 0 })), next: 0, id: 0, lx: 1e9, lz: 1e9, side: 1, chk: 0, bones: mat.uniforms.uBones.value };
}
function layPrint(P, fx, fz, x = player.x, z = player.z) {   // (fx, fz): the unit direction walked; (x, z): who walked
  const p = P.list[P.next], rx = -fz, rz = fx;
  p.x = x; p.z = z; p.t = printT; p.id = ++P.id;
  const m = P.bones[P.next + 1];
  m.makeRotationY(Math.atan2(-fx, -fz)); m.setPosition(x + rx * 0.12 * P.side, 0, z + rz * 0.12 * P.side);
  P.side = -P.side; P.next = (P.next + 1) % PRINT_N;
}
function updatePrints(dt) {
  const P = floor.prints, T = theme.mechanic.TUNE, vl = Math.hypot(player.vx, player.vz);
  if (vl > 0.5 && Math.hypot(player.x - P.lx, player.z - P.lz) >= T.printGap) { layPrint(P, player.vx / vl, player.vz / vl); P.lx = player.x; P.lz = player.z; }
  if ((P.chk -= dt) > 0) return;
  P.chk = 0.5;                                           // twice a second: wipe the prints that have faded
  for (let i = 0; i < PRINT_N; i++) if (P.list[i].t > -1e8 && printT - P.list[i].t > T.printAge) { P.list[i].t = -1e9; P.bones[i + 1].makeScale(0, 0, 0); }
}

// Jungle brush (an enemy in brush drawn faint and off the map): updateBrush in js/game/mechanics.js.

// ---------------------------------------------------------------------------
//  Frame
// ---------------------------------------------------------------------------
startFloor(1);
Screens.init();
if (params.has('dev')) setDev(true);

let last = performance.now(), frameNo = 0, fpsAcc = 0, fpsN = 0, fps = 0, fovNow = null, dazeOn = false;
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
    player.mobs = enemies;          // living guards are solid circles to the player (Player.slideOffProps); `enemies` is reassigned per floor
    if (coop.on) coop.tick(dt);     // co-op: send my state, show the partner, run the stair gate, the revive and the snapshots (js/net/coop.js)
    if (!coop.down) player.update(dtRaw, floor);   // (down: no movement, no search, no fighting, until the partner revives you)
    // Footsteps are driven by distance walked, not by a timer, so they stay in
    // step with the legs at any speed and stop dead when you do.
    Sfx.walk(dt, Math.hypot(player.vx || 0, player.vz || 0), player.sprinting, player.crouching);
    inv.update(dt);
    if (!coop.down) { updateSearch(dt); updateDrops(dt); }
    if (!coop.down) updateCombat(dt);
    updateRespawn(dt);
    updateHazards(dt);              // before the shots: updateShots uploads the buffer the bombs are drawn in
    updateShots(dt);
    bossLanesUpdate(dt); bossPuddlesUpdate(dt);     // the pure state of the ice and the ale (core/bossdefs.js); the decals fade on their own clock
    if (bossFx) bossFx.update(dt);
    bossShadowSync(enemies);        // a boss's floor shadow (js/gfx/bossfx.js)
    world.bones.update(dt);
    gameT += dt;                    // the clock the Final Chamber's rune circle flares by
    updateMovers(dt);               // the Library's sliding shelves (js/game/mechanics.js)

    const events = pending.splice(0);
    for (const n of events) if (n.src) rings.push({ x: n.x, z: n.z, r: n.r, t: 0 });
    mechNoise(events, pulse);        // the player's own noise with the theme's rules (js/game/mechanics.js)
    updateAssist(pulse, dt);         // the noise symbol, and in Easy mode the vision fans and hearing ring (js/game/assist.js)
    pulse = 0;
    // `noise` is how the brains talk back to the world: a sound they made, or
    // a projectile they loosed. Both are things the simulation does on their
    // behalf, so neither brain ever touches the renderer directly.
    const noise = {
      events,
      emit: (x, z, r, src) => pending.push({ x, z, r, src }),
      shoot: spawnEnemyShot,
      prints: floor.prints || null, pt: floor.prints ? theme.mechanic.TUNE : null, t: printT,   // the Frozen Chapel's footprints (Enemy.followPrints)
    };
    printT += dt;
    if (floor.prints) updatePrints(dt);
    // Co-op: the squad brain and every guard's AI run on the HOST only. The guest's enemies are puppets of the host's snapshots (coop.enemies -> coopPuppets).
    if (!coop.guest) squad.assign(enemies, player.x, player.z, coop.on && coopS.rp.on && !coopS.rp.down ? coopS.rp : undefined);
    updateBrush();
    let anyAlert = false;
    if (coop.on) {
      coop.enemies(dt, noise);                // the host's guards each pick a player to hunt (coop.js), the guest only follows the snapshots
      for (const e of enemies) if (!e.dead && e.state === 'alert') { anyAlert = true; break; }
    } else for (const e of enemies) {
      const zone = e.update(dt, player, noise, enemies, world.lightMap);
      if (zone) resolveEnemyAttack(e, zone);
      // A shot the brain decided on last tick becomes a real projectile here,
      // aimed at where you are now rather than where you were when it started
      // drawing - so stepping aside during the wind-up actually works.
      if (e.shoot) {
        spawnEnemyShot({ from: e, kind: e.shoot.kind, speed: e.shoot.speed, y: 1.35 * e.scaleK });
        e.shoot = null;
      }
      if (!e.dead && e.state === 'alert') anyAlert = true;
    }
    if (!coop.guest) separateBodies(enemies, player, floor);   // the hard pass: after the brains and the squad's steering, bodies are solid (guards vs guards, guards vs you); a guest's puppets sit where the host put them
    if (!coop.guest) squad.update(dt, anyAlert);
    goneBodies();                       // bodies 30 s dead leave the scene, and the corpse alarm with them
    if (allyRun) allyStep(dt, noise);
    if (prisonerWalk) prisonerStep(dt);
    checkShopSight();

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
  // A short FOV kick while dashing, eased in and out (upgrades); the base is the player's own FOV setting.
  { const fk = player.dashS.t > 0 ? 1 : 0, fovT = settings.fov + TUNE.dashFov * fk;
    if (fovNow === null) fovNow = settings.fov;
    if (fovNow !== fovT) { fovNow += (fovT - fovNow) * (1 - Math.exp(-(fk ? 30 : 10) * dt)); if (Math.abs(fovT - fovNow) < 0.02) fovNow = fovT; }
    if (camera.fov !== fovNow) { camera.fov = fovNow; camera.updateProjectionMatrix(); } }
  // Daze: the picture blurs (CSS filter on the canvas) and the camera sways.
  const dazed = pst.has('daze');
  if (dazed !== dazeOn) { dazeOn = dazed; canvas.style.filter = dazed ? 'blur(2.5px)' : ''; }
  if (dazed) camera.rotation.z += Math.sin(now / 180) * 0.035;
  if (shake.t > 0) {
    shake.t = Math.max(0, shake.t - dt);
    const s = shake.mag * (shake.t / shake.dur) ** 1.5;
    camera.rotation.x += (Math.random() - 0.5) * 2 * s;
    camera.rotation.y += (Math.random() - 0.5) * 2 * s;
    camera.rotation.z += (Math.random() - 0.5) * 3 * s;
    camera.position.y -= s * 2;
  }
  camera.updateMatrixWorld();
  if (world.sky) world.material.uniforms.uBones.value[world.sky].makeTranslation(camera.position.x, camera.position.y, camera.position.z);   // the sky dome rides along with the camera

  // enemy bones need the camera to aim their markers
  for (const e of enemies) e.sync(0.0001, camera);
  updateNameTags();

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
    HUD.setPerf(`${fps} fps · ${world.stats.draws + enemies.length + 1} draws · 2 shaders · 2 textures`); }

  if (!NORENDER) qualityTick(gap);   // adaptive quality (js/game/assist.js, core/perf.js): the real frame time, so a hitch is seen as a spike
  stage.render(t);
}
if (!NORENDER || params.has('raf')) requestAnimationFrame(frame);

// A small, honest hook for debugging and automated checks: `state` is a real
// accessor onto the loop's own variable, not a copy, so setting it actually
// starts the simulation.
window.game = { player, inv, startFloor, stage, get floor() { return floor; }, get enemies() { return enemies; },
                get world() { return world; }, squad, setDev, begin,
                get state() { return state; }, set state(v) { state = v; } };
