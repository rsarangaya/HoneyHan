// ============================================================================
//  COMBAT NUMBERS AND HIT ZONES
// ----------------------------------------------------------------------------
//  No rendering here: weapon and creature models are recipes in js/model,
//  drawn by the one master shader. This file is tables and pure maths, so it
//  can be reasoned about (and tuned live) without touching the renderer.
// ============================================================================

const ZONE_MUL = { head: 1.75, body: 1.0, legs: 0.65 };

// Default model size for a boss, when its own definition does not give one.
// Lives here rather than in the renderer because aim height is divided by it:
// a boss is modelled at a guard's proportions and scaled up, so a hit aimed at
// its head must be measured in the model's own units, not in metres.
const BOSS_SCALE = 1.6;

// Global combat numbers, editable live from the dev tuning panel (js/tune.js).
const TUNE = {
  enemyHp: 55, enemyDmg: 13, floorHpScale: 0.12, floorDmgScale: 0.06, windup: 0.35, enemyCooldown: 0.6,
  enemyAtkSpd: 1.68,                   // attack speed stat: x its weapon's spd. Cooldown / this, wind-up / sqrt(this)
  enemyReach: 1.7,                    // how close an alerted guard must be to start a swing
  chaseSpeed: 5.0,                    // alerted guards run faster than a sprinting player
  playerAtkSpd: 1,                    // attack speed stat: x the weapon's spd. Swing time / this
  walkSpeed: 3.0, sprintSpeed: 4.6, crouchSpeed: 1.4,
  coopFF: 0.5,                        // co-op friendly fire: share of the normal damage a partner's melee, arrow or wand does to you
  coopRevive: 3,                      // s holding interact beside a downed partner to get them up (at coopReviveHp of their max HP)
  coopReviveHp: 0.4, coopXpRange: 20, // m: a kill gives XP to each player this close
  coopStairWait: 8,                   // s after one player reaches the stairs before the other is pulled along
  enemyTurnAlert: 12,                  // rad/s a guard turns in EVERY state (walking, patrol look-around, searching, alerted); wind-up and charge telegraphs stay slower on purpose
  patrolSpeed: 1.1,                   // unaware patrol pace: slower than a crouching player (1.4), so a sneaker can catch up
  patrolWaitMin: 3, patrolWaitMax: 7, patrolRestChance: 0.25, patrolRestMin: 8, patrolRestMax: 12,   // seconds a guard stands at a waypoint; sometimes a long rest
  bossHp: 220, bossDmgMul: 1.4,       // the boss wears Rare plate, so its real toughness is higher than its HP
  bossWake: 12,                       // metres: the boss stays asleep until you are this close
  bossSpeed: 4.2,                     // a sprinting player (4.6) can outrun it
  bossWindMul: 1.35, bossReachMul: 1.4, bossAtkSpd: 0.84, bossWeaponTier: 3,   // wind-up x (longer telegraph), reach x, own attack-speed stat, mace tier
  bossLegendary: 0.10,                // chance its guaranteed Epic drop upgrades to Legendary
  // Stages (js/main.js): per stage past the first, enemies get HP x (1 + stageHpScale) and damage x (1 + stageDmgScale) on top of the per-floor scaling;
  // stage bosses HP x (1 + stageBossHp) and damage x (1 + stageBossDmg). The final boss (the Cinder Wyrm) is the stage 1 boss x finalBossHp / finalBossDmg.
  // stageLootDepth: loot, shop and chest tiers use floor + this x (stage - 1).
  stageHpScale: 0.35, stageDmgScale: 0.20, stageBossHp: 0.5, stageBossDmg: 0.2, finalBossHp: 3.0, finalBossDmg: 1.8, stageLootDepth: 1.5,
  damageCap: 2,                       // zone multiplier cap, as in Test1
  staminaRegen: 28, staminaDelay: 0.8, sprintDrain: 14,
  exhaustedAtkMul: 0.4,               // below a weapon's stamina cost you can still attack, but the swing, draw, bash recovery and zap recovery run at this speed (x2.5 time); stamina never goes below 0
  dashStam: 25, dashDist: 6, dashTime: 0.18, dashCd: 0.8, dashNoise: 10, dashFov: 9,   // the dash (js/main.js tryDash): stamina, metres, seconds, gap between two dashes, noise metres, and the FOV kick in degrees
  dashCharges: 2, dashRecharge: 6,    // dash charges you start with, and seconds to get one back (one at a time); skills and Agility add charges / shorten it (js/progress.js)
  // Levels (js/progress.js): per-point numbers of the five stats. Vigor: max HP. Strength: damage x. Endurance: max stamina and regen. Agility: attack speed x and dash recharge. Stealth: noise x and sight/awareness x, never below lvStealthMin.
  lvVigorHp: 8, lvStrDmg: 0.04, lvEndStam: 6, lvEndRegen: 0.04, lvAgiAtk: 0.03, lvAgiDash: 0.04, lvStealthNoise: 0.04, lvStealthSense: 0.03, lvStealthMin: 0.6,
  // XP: xpKill = a goblin guard on floor 0 of stage 1 (x (1 + xpFloor x floor) x (1 + xpStage x (stage - 1)) x the type's weight). xpSneak: clean sneak kill bonus. xpRespawn: a guard that respawned pays this share.
  // xpBudget: the ordinary XP a floor pays = xpBudget x (1 + xpFloor x floor) x (1 + xpBudStage x (stage - 1)) x (1 + xpBudFloor x (floor - 1)), measured at 63 to 85% of a full clear (see STATUS.md); after it each kill pays only xpOverCap of its XP (bosses and quests are exempt).
  xpKill: 10, xpFloor: 0.1, xpStage: 0.35, xpSneak: 0.25, xpRespawn: 0.25, xpBudget: 105, xpBudFloor: 0.45, xpBudStage: 0.5, xpOverCap: 0.1,
  respawnMin: 60, respawnSpan: 60,    // a killed guard is replaced after respawnMin + rnd * respawnSpan seconds (js/main.js updateRespawn)
  respawnMinDist: 24,                 // metres: a replacement appears at least this far from you (and out of sight)
  roomCapTiles: 15,                   // a room holds max(2, floor(area in tiles / this)) enemies at spawn (js/enemytypes.js spreadEnemies)
  parryRestore: 30, blockRefund: 0.5,   // stamina a parry gives back, and the fraction of a normal block's cost that comes back (rewards blocking)

  // ---- the squad ----------------------------------------------------------
  // Guards used to think alone: every alerted one ran straight at your last
  // known position and swung the moment it was in reach, so six guards meant
  // six simultaneous wind-ups on one approach line, untangled only by the
  // collision pass. These numbers are the shared brain that replaced that.
  //
  // maxEngaged is the one that matters. Only this many may press the attack;
  // the rest take a flank slot and circle at flankRadius, which turns a mob
  // into a surround and gives you something to read and fight your way out of.
  maxEngaged: 2,        // guards allowed to attack at once; the rest circle
  flankRadius: 3.2,     // metres out that circling guards hold station
  separation: 1.15,     // steering force that keeps them from stacking up
  searchTime: 14,       // seconds a guard sweeps a lost contact before giving up
  callRadius: 13,       // metres a shout carries to the rest of the squad
  corpseAlarm: 7,       // metres: a guard that walks this close to a body raises the alarm
  memory: 25,           // seconds a guard stays jumpy after losing you
  stoneNoise: 9,        // metres a thrown stone is heard: the lure's whole point
};

// dmg: base damage. dur: swing time. hitAt: fraction of the swing where the hit lands.
// sneak: damage multiplier on an unaware enemy. parryWin: seconds after RMB that count as a parry.
// blockCost: stamina per blocked hit (0 means the weapon cannot block normally).
// spd: attack speed stat. Swing time is dur / (spd x the wielder's attack speed), so 1.35 swings 35% faster.
const WSTATS = {
  sword:  { proc: { zone: 'legs', status: 'cripple', chance: 0.25 }, dmg: 20, dur: 0.50, spd: 1.0,  hitAt: 0.45, reach: 2.3, stam: 12, sneak: 3,   noise: 6, parryWin: 0.20, blockCost: 15 },
  dagger: { proc: { zone: 'body', status: 'bleed', chance: 1 }, dmg: 12, dur: 0.30, spd: 1.35, hitAt: 0.40, reach: 1.8, stam: 7,  sneak: 99,  noise: 3, parryWin: 0.15, blockCost: 0 },
  mace:   { proc: { zone: 'head', status: 'stun', chance: 1, dur: 1.6 }, dmg: 32, dur: 0.85, spd: 0.8,  hitAt: 0.55, reach: 2.1, stam: 22, sneak: 2.5, noise: 8, parryWin: 0.0,  blockCost: 25 },
  // bow: dmg is a full-draw body hit (about 65% of a same-tier sword hit). draw: seconds to full draw. A sneak shot is x2.5.
  // Ian's Hog (Legendary only, one per run): a spear three times as long as the sword, with a sword's Legendary damage
  // (20 x 1.75). `kills`: it goes limp after that many kills and only a recharge wand stiffens it again.
  spear:  { kills: 3, dmg: 20, dur: 0.60, spd: 0.9,  hitAt: 0.50, reach: 6.9, stam: 14, sneak: 3,   noise: 5, parryWin: 0.0,  blockCost: 0 },
  bow:    { ranged: true, proc: { zone: 'legs', status: 'slow', chance: 1 }, dmg: 13, draw: 0.8, stam: 10, noise: 4, sneak: 2.5, parryWin: 0, blockCost: 0 },
};

let STAMINA_MAX = 100;   // 100 + Endurance x TUNE.lvEndStam: main.js sets it when a point is spent (never per frame)

// Which part of an enemy the crosshair ray crosses at this distance. null = over or under it.
// ---- Enemy and boss scaling (pure; the numbers are upgrades' js/enemy.js, copied exactly) -------------------------------------------
// floorNum counts within the stage (1..5), stage is 1..5. A guard scales by floor and by stage; a boss ignores the floor and scales by its def and stage
// (stage 5 is the final arena: e.final replaces the stage term with finalBossHp / finalBossDmg).
const stageIdx = s => Math.max(0, (typeof s === 'number' ? s : 1) - 1);
const floorIdx = n => Math.max(0, (typeof n === 'number' ? n : 1) - 1);
function enemyMaxHp(boss, T, def, floorNum, stage, final) {
  return boss ? TUNE.bossHp * def.hpMul * (final ? TUNE.finalBossHp : 1 + TUNE.stageBossHp * stageIdx(stage))
    : TUNE.enemyHp * T.hpMul * (1 + TUNE.floorHpScale * floorIdx(floorNum)) * (1 + TUNE.stageHpScale * stageIdx(stage));
}
const enemyDmgScale = (boss, floorNum, stage) => (1 + TUNE.floorDmgScale * (boss ? 0 : floorIdx(floorNum))) * (1 + TUNE.stageDmgScale * stageIdx(stage));
const enemyBossDmg = (stage, final) => final ? TUNE.finalBossDmg : 1 + TUNE.stageBossDmg * stageIdx(stage);
// The damage multiplier an attack of this enemy is built on (before enemyDmg, hit zone and the move's own dmg).
function enemyDmgMul(boss, T, def, floorNum, stage, final) {
  return boss ? TUNE.bossDmgMul * enemyBossDmg(stage, final) * (def ? def.dmgMul : 1) : T.dmgMul * enemyDmgScale(false, floorNum, stage);
}
const enemyChase = (boss, T, def, bsSpd) => boss ? TUNE.bossSpeed * (def ? def.speedMul * bsSpd : 1) : TUNE.chaseSpeed * T.speed;
const enemyReachOf = (boss, T) => TUNE.enemyReach * (boss ? TUNE.bossReachMul : T.reach);
// The plain swing's wind-up (a boss move states its own: mv.wind x bs.windMul).
const enemyWindBase = (boss, T, atkSpd) => TUNE.windup / Math.sqrt(atkSpd) * (boss ? TUNE.bossWindMul : T.windMul);
const enemyAtkSpdOf = spdRoll => TUNE.enemyAtkSpd * spdRoll;

function aimZone(eyeY, pitch, dist, scale = 1) {
  const y = (eyeY + Math.tan(pitch) * dist) / scale;      // a big target (the boss) has its zones stretched
  if (y > 2.05 || y < -0.1) return null;
  return y > 1.4 ? 'head' : y > 0.7 ? 'body' : 'legs';
}

// Hitbox tuning for low and floating enemies (quad, float, mimic). Melee tolerance grows with distance because a level swing
// from eye height (1.6 m) passes over a wolf or rat; arrows are tighter. Biped bands are untouched.
const HIT = {
  meleeTop: 0.25, meleeTopPerM: 0.65, meleeBottom: -0.3,   // a swing hits up to height + top + perM x distance, down to bottom
  rangedTop: 0.15, rangedBottom: -0.05,                    // arrows and bolts
  legsFrac: 0.4,                                           // below this share of its height is the legs
  legsPitchDeg: 25,                                        // aiming down this steeply is always a leg hit
  floatBelow: 0.3, floatAbove: 0.5,                        // floating types: band is hover - below .. hover + height x above
  reachRadius: 0.5,                                        // share of the target's radius that counts toward melee reach
};

// Hit zone at height y for a low or floating enemy, or null (over or under it). d = melee distance (omit for arrows),
// pitch = the swinger's pitch (melee only). Pure: no globals besides HIT.
function quadZone(y, e, d, pitch) {
  const h = e.T.height, melee = d !== undefined, hover = e.T.model === 'float' ? e.T.hover || 0 : 0;
  if (hover) {
    if (y < hover - HIT.floatBelow || y > hover + h * HIT.floatAbove + (melee ? HIT.meleeTopPerM * d : 0)) return null;
    return y >= hover ? 'body' : 'legs';
  }
  const top = h + (melee ? HIT.meleeTop + HIT.meleeTopPerM * d : HIT.rangedTop), bottom = melee ? HIT.meleeBottom : HIT.rangedBottom;
  if (y > top || y < bottom) return null;
  if (melee && pitch !== undefined && pitch <= -HIT.legsPitchDeg * Math.PI / 180) return 'legs';
  return y < h * HIT.legsFrac ? 'legs' : 'body';
}

// Best living enemy in the swing cone, or null. Walls block the swing. Nearest candidate whose zone is not null wins;
// if none qualifies the nearest one is returned with zone null (aim off).
function findMeleeTarget(player, eyeY, enemies, floor, reach) {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), tp = Math.tan(player.pitch);
  let best = null, bestD = 1e9, bestZ = null, near = null, nearD = 1e9;
  for (const e of enemies) {
    if (e.dead) continue;
    const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz);
    if (d - (e.r || 0) * HIT.reachRadius > reach + 0.3 || (d > 0.8 && (dx * fx + dz * fz) / d < 0.82)) continue;
    if (d >= bestD) continue;                                  // cannot beat the current pick (a null near one is tracked below)
    if (!hasLOS(floor, player.x, player.z, e.x, e.z)) continue;
    const y = eyeY + tp * d;
    const zone = e.quad ? quadZone(y, e, d, player.pitch) : e.boss && e.def && e.def.bands ? bossZone(y, e, d) : aimZone(eyeY, player.pitch, d, e.boss ? e.scaleK : e.T.scale || 1);
    if (zone) { best = e; bestD = d; bestZ = zone; }
    else if (d < nearD) { near = e; nearD = d; }
  }
  if (best) return { e: best, zone: bestZ, dist: bestD };
  return near ? { e: near, zone: null, dist: nearD } : null;
}

// ---- Ian's Hog "floppy mode" (upgrades js/combat.js, same numbers): when the spear is limp its five joints are a soft chain of damped springs, driven by how
// the player moves, turns and walks. Pure: the first-person model (world.js buildViewModel) turns the angles into bone matrices (main.js updateViewmodel).
// k stiffness, damp damping, couple how much a joint's swing whips the next one, bend the resting droop of each joint (gravity), turn / strafe / fwd / up / pitch how hard yaw,
// sideways, forward, vertical and pitch accelerations push, bob the footstep sway (grows with speed), idle the resting wobble. Angles in radians.
const LIMP_PHYS = { k: 46, damp: 3.4, couple: 0.55, bend: -0.42, turn: 0.55, strafe: 0.45, fwd: 0.25, up: 0.5, pitch: 0.25, bob: 4.5, idle: 1.6, maxAng: 1.1, maxDrive: 200, maxDt: 1 / 30, step: 1 / 120 };
const LIMP_N = 5;
const LIMP = { ax: new Float32Array(LIMP_N), wx: new Float32Array(LIMP_N), az: new Float32Array(LIMP_N), wz: new Float32Array(LIMP_N), t: 0, phase: 0, have: false, yaw: 0, pitch: 0, y: 0, fy: 0, vf: 0, vr: 0, vy: 0, dX: 0, dZ: 0 };
function limpReset() {
  for (let i = 0; i < LIMP_N; i++) { LIMP.ax[i] = LIMP_PHYS.bend; LIMP.wx[i] = LIMP.az[i] = LIMP.wz[i] = 0; }
  LIMP.have = false; LIMP.fy = LIMP.vf = LIMP.vr = LIMP.vy = 0;
}
const _clampD = v => v > LIMP_PHYS.maxDrive ? LIMP_PHYS.maxDrive : v < -LIMP_PHYS.maxDrive ? -LIMP_PHYS.maxDrive : v;
// Advance the chain by dt seconds given the camera's yaw / pitch / height and the player's world velocity. No allocation; stable at any dt (clamped, fixed substeps).
function limpStep(dt, yaw, pitch, vx, vz, y) {
  const P = LIMP_PHYS, L = LIMP;
  if (!(dt > 0) || !isFinite(yaw + pitch + vx + vz + y)) return;   // (a bad input must never poison the chain state)
  const big = dt > 0.1 || !L.have;                                                           // a pause, a first frame or a debug jump: no fake rates from it
  dt = Math.min(dt, P.maxDt);
  const vf = -vx * Math.sin(yaw) - vz * Math.cos(yaw), rr = vx * Math.cos(yaw) - vz * Math.sin(yaw), speed = Math.hypot(vx, vz);   // forward and rightward speed (forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw))
  let dX = 0, dZ = 0;
  if (!big) {
    const a = Math.min(1, dt / 0.035), yawRate = (yaw - L.yaw) / dt;
    const fy = L.fy + (yawRate - L.fy) * a, yawAcc = (fy - L.fy) / dt;                        // smoothed turn rate and its change
    const af = (vf - L.vf) / dt, ar = (rr - L.vr) / dt, ay = ((y - L.y) / dt - L.vy) / dt;
    dZ += -P.turn * yawAcc + P.strafe * ar; dX += P.fwd * af - P.up * ay - P.pitch * (pitch - L.pitch) / dt * 4;   // (pitch: look up and it trails below, a rate rather than a rate of rate, scaled)
    L.fy = fy; L.vy = (y - L.y) / dt;
  }
  L.vf = vf; L.vr = rr; L.yaw = yaw; L.pitch = pitch; L.y = y; L.have = true;
  const s = Math.min(1.3, speed / 5);
  L.phase += dt * (7 + 6 * s); L.t += dt;
  dX += P.bob * s * Math.sin(L.phase) + P.idle * Math.sin(L.t * 4.4);
  dZ += P.bob * s * 0.6 * Math.cos(L.phase * 0.5) + P.idle * 0.7 * Math.sin(L.t * 3.1 + 1);
  dX = _clampD(dX); dZ = _clampD(dZ);
  let left = dt;
  while (left > 1e-6) {
    const h = Math.min(left, P.step); left -= h;
    let accX = dX, accZ = dZ;                                                                // the first joint feels the hand's motion, the rest what the joint before them does
    for (let i = 0; i < LIMP_N; i++) {
      const g = 1 + 0.2 * i;
      let ax = -P.k * (L.ax[i] - P.bend) - P.damp * L.wx[i] + accX * g, az = -P.k * L.az[i] - P.damp * L.wz[i] + accZ * g;
      L.wx[i] += ax * h; L.wz[i] += az * h;                                                  // semi-implicit Euler: velocity first
      L.ax[i] += L.wx[i] * h; L.az[i] += L.wz[i] * h;
      const ex = L.ax[i] - P.bend, M = P.maxAng;
      if (ex > M) { L.ax[i] = P.bend + M; if (L.wx[i] > 0) L.wx[i] = 0; } else if (ex < -M) { L.ax[i] = P.bend - M; if (L.wx[i] < 0) L.wx[i] = 0; }
      if (L.az[i] > M) { L.az[i] = M; if (L.wz[i] > 0) L.wz[i] = 0; } else if (L.az[i] < -M) { L.az[i] = -M; if (L.wz[i] < 0) L.wz[i] = 0; }
      accX = -P.couple * ax; accZ = -P.couple * az;                                          // the next joint is dragged against this one's acceleration
    }
  }
}