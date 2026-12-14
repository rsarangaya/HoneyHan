// ============================================================================
//  GUARDS
// ----------------------------------------------------------------------------
//  The old guard saw you, ran at you in a straight line, and swung. Every
//  other guard on the floor did the same thing at the same time, so a fight
//  was a scrum in a doorway.
//
//  This one belongs to a squad. It reads how lit you are off the baked light
//  map, it calls out what it saw and where, only two of them press the attack
//  while the rest take flanking stations and circle, it searches the places
//  you could actually be hiding instead of standing on your last footprint,
//  it notices bodies, and it remembers.
//
//  Its body is one batched mesh with seven bones, drawn by the same shader as
//  the walls.
// ============================================================================

const FOV_HALF = 52;
const COS_HALF_FOV = Math.cos(FOV_HALF * Math.PI / 180);
const VIS_RANGE = 11;
const SHOUT_R = TUNE.callRadius;
const CLASH_R = 5;
const HEAR_THROUGH_WALLS = 0.5;
const SPEED = { get patrol() { return TUNE.patrolSpeed; }, investigate: 2.5, search: 2.9, circle: 3.4 };
const STRIKE_T = 0.07;
const PERIPHERAL = 2.6;          // you cannot sneak up on someone's elbow
const easeInOut = t => t * t * (3 - 2 * t);

// raise pose, then strike pose: [upper x, upper y, right arm x, left arm x, dip]
const ATTACK_POSES = {
  head: [[0.35, 0, 2.8, 1.2, 0],   [-0.55, 0, 0.25, 0.4, 0.08]],
  body: [[0, -1.0, 1.45, 0.3, 0],  [0, 0.9, 1.45, 0.3, 0]],
  legs: [[-0.5, 0, -0.7, 0, 0.2],  [-0.85, 0, 1.4, 0, 0.3]],
};
// Which part of you a blow is aimed at. The weights are the creature's own
// (core/enemytypes.js `zones`), because what a thing can reach is part of what
// it is: a rat goes almost entirely for the legs, an animated book for the
// body, and a golem can comfortably reach a head.
//
// `rng` is optional so the boss brain can call this with the floor's shared
// gameplay RNG and keep a seeded run repeatable.
const pickZone = (w, rng) => {
  const r = (rng || gameRng)() * (w[0] + w[1] + w[2]);
  return r < w[0] ? 'head' : r < w[0] + w[1] ? 'body' : 'legs';
};

const wallAt = (floor, tx, ty) => tx < 0 || ty < 0 || tx >= floor.w || ty >= floor.h
  || floor.tiles[ty * floor.w + tx] === T_WALL || floor.tiles[ty * floor.w + tx] === T_DOOR
  || floor.tiles[ty * floor.w + tx] === T_SAFEDOOR;

function hasLOS(floor, x0, z0, x1, z1) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.4);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (wallAt(floor, Math.floor((x0 + (x1 - x0) * t) / TILE), Math.floor((z0 + (z1 - z0) * t) / TILE))) return false;
  }
  return true;
}

// Can a body walk the straight line without crossing a furniture tile or the stairwell? (sight only cares about walls; walking cares about these too,
// or the string-pulling below would cut a path straight through a blocked tile.)
function walkClear(floor, x0, z0, x1, z1) {
  const d = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(d / 0.4), st = floor.stairs, up = floor.up;
  for (let i = 1; i < n; i++) {
    const t = i / n, tx = Math.floor((x0 + (x1 - x0) * t) / TILE), ty = Math.floor((z0 + (z1 - z0) * t) / TILE);
    if (floor.blocked[ty * floor.w + tx] === 1 || (tx === st.x && ty === st.y) || (up && tx === up.x && ty === up.y)) return false;
  }
  return true;
}

// The four orthogonal steps. Diagonals are deliberately absent: a diagonal
// step between two walls would let a guard slip through a corner it could not
// physically fit through, and the string-pulling below recovers the diagonal
// movement anyway wherever there is really room for it.
const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// BFS over tiles, then string-pulled: consecutive waypoints that can see each
// other collapse, so guards cut corners smoothly instead of walking the grid.
function findPath(floor, sx, sy, tx, ty) {
  const { w, h } = floor, st = floor.stairs, up = floor.up;
  const blocked = (x, y) => wallAt(floor, x, y) || (x === st.x && y === st.y) || (up && x === up.x && y === up.y) || floor.blocked[y * w + x] === 1;   // (the stairwell and the stairs up are off limits)
  if (blocked(tx, ty)) {
    const side = DIR4.find(([dx, dy]) => !blocked(tx + dx, ty + dy));
    if (!side) return [];
    tx += side[0]; ty += side[1];
  }
  const prev = new Int32Array(w * h).fill(-1);
  const q = [sy * w + sx]; prev[q[0]] = q[0];
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi], x = i % w, y = (i / w) | 0;
    if (x === tx && y === ty) break;
    for (const [dx, dy] of DIR4) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (blocked(nx, ny) || prev[ny * w + nx] >= 0) continue;
      prev[ny * w + nx] = i; q.push(ny * w + nx);
    }
  }
  if (prev[ty * w + tx] < 0) return [];
  const raw = [];
  for (let i = ty * w + tx; i !== sy * w + sx; i = prev[i]) raw.push({ x: i % w, y: (i / w) | 0 });
  raw.reverse();
  // Standing on the goal tile already: no waypoints at all. Falling through
  // here would push raw[-1], i.e. undefined, and every later step would read
  // .x off it.
  if (!raw.length) return [];

  // string pull
  const out = [];
  let cur = { x: sx, y: sy };
  for (let i = 0; i < raw.length; i++) {
    const look = raw[Math.min(raw.length - 1, i + 1)];
    const clear = hasLOS(floor, (cur.x + 0.5) * TILE, (cur.y + 0.5) * TILE, (look.x + 0.5) * TILE, (look.y + 0.5) * TILE)
      && walkClear(floor, (cur.x + 0.5) * TILE, (cur.y + 0.5) * TILE, (look.x + 0.5) * TILE, (look.y + 0.5) * TILE);
    if (!clear) { out.push(raw[i]); cur = raw[i]; }
  }
  out.push(raw[raw.length - 1]);
  return out;
}

// ---------------------------------------------------------------------------
//  Squad: the shared brain. One per floor.
// ---------------------------------------------------------------------------
class Squad {
  constructor() { this.reset(); }
  reset() {
    this.alarm = 0;              // 0 calm .. 1 the whole floor is looking for you
    this.lastKnown = null;       // { x, z, t } the squad's agreed belief
    this.slots = new Map();      // enemy -> flank angle
    this.engaged = [];
    this.corpses = [];
    this.t = 0;
  }
  // A guard calls out. Everyone in earshot adopts the belief, even through a wall.
  call(from, x, z, floor, enemies, hard) {
    this.lastKnown = { x, z, t: this.t };
    this.alarm = Math.min(1, this.alarm + (hard ? 0.5 : 0.22));
    for (const e of enemies) {
      if (e === from || e.dead || e.dormant) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      // `shout` is the caller's own voice: a captain carries three times as far.
      const reach = SHOUT_R * (from.T ? from.T.shout : 1) * (hasLOS(floor, e.x, e.z, from.x, from.z) ? 1 : 0.6);
      if (d > reach) continue;
      e.hear(x, z, hard ? 0.95 : 0.6);
      // ...and its full bellow (not a mere "what was that?") turns everyone in earshot alerted.
      if (hard && from.T && from.T.callAll && !(e.sleepT > 0)) { e.belief = { x, z }; e.set('alert'); }
    }
  }
  // Which guards are allowed to press in. Everyone else circles.
  assign(enemies, px, pz, other) {
    // Only the ones that fight hand to hand take part in the ring. Archers
    // and shamans keep their own distance and would otherwise soak up the two
    // attack tokens standing at the back doing nothing, which stalls the
    // whole engagement.
    const live = enemies.filter(e => !e.dead && e.state === 'alert' && !e.T.ranged && !e.T.fleer && !(e.rageT > 0) && !e.foe);
    if (other) {                                          // co-op host (js/net/coop.js): the guards hunting the partner (e.pickR) get their own ring round the partner
      this.engaged = [];
      this.ringAround(live.filter(e => !e.pickR), px, pz);
      this.ringAround(live.filter(e => e.pickR), other.x, other.z);
      return;
    }
    this.engaged = [];
    this.ringAround(live, px, pz);
  }
  ringAround(live, px, pz) {
    live.sort((a, b) => ((a.x - px) ** 2 + (a.z - pz) ** 2) - ((b.x - px) ** 2 + (b.z - pz) ** 2));
    for (let i = 0; i < live.length && i < TUNE.maxEngaged; i++) this.engaged.push(live[i]);
    // flank slots spread evenly round the player, kept stable per guard
    const ring = live.slice(TUNE.maxEngaged);
    ring.forEach((e, i) => {
      if (!this.slots.has(e)) this.slots.set(e, Math.atan2(e.z - pz, e.x - px));
      const want = Math.atan2(e.z - pz, e.x - px);
      const spread = (i - (ring.length - 1) / 2) * (Math.PI * 2 / Math.max(4, ring.length + 2));
      this.slots.set(e, lerp(this.slots.get(e), want + spread * 0.6, 0.04));
    });
  }
  update(dt, anyAlert) {
    this.t += dt;
    this.alarm = Math.max(0, this.alarm - (anyAlert ? 0 : dt * 0.035));
    if (this.lastKnown && this.t - this.lastKnown.t > TUNE.memory) this.lastKnown = null;
  }
}

// ---------------------------------------------------------------------------
//  Enemy
// ---------------------------------------------------------------------------
class Enemy {
  constructor(spec, floor, stage, theme, squad) {
    this.floor = floor; this.squad = squad;
    this.boss = !!spec.boss;
    this.dormant = this.boss;
    this.sentry = !!spec.sentry;
    this.home = spec.home;
    this.x = (spec.x + 0.5) * TILE; this.z = (spec.y + 0.5) * TILE;
    this.post = { x: this.x, z: this.z, yaw: spec.facing || 0 };
    this.route = spec.route.map(p => ({ x: (p.x + 0.5) * TILE, z: (p.y + 0.5) * TILE }));
    this.ri = this.route.length > 1 ? 1 : 0;
    this.seed = spec.seed;
    this.nid = spec.gid;                // the generator's stable id (core/gen.js stampIds), what co-op names it by; undefined for a respawn or a test spawn
    this.rng = makeRng(spec.seed ^ 0x9e3779b9);
    this.yaw = (spec.seed % 628) / 100;
    this.headYaw = 0;

    this.state = this.sentry ? 'post' : 'patrol';
    this.aware = 0; this.confidence = 0;
    this.belief = null;                 // where this guard thinks you are
    this.path = []; this.pk = ''; this.rp = 0;
    this.wait = spec.pause || 0; this.lookT = 0; this.lookBase = 0; this.lostT = 0; this.atkCd = 0; this.walkT = 0; this.stuckT = 0; this.slideSide = 1;   // pause: the generator's opening wait at the first waypoint
    this.searchSpots = []; this.searchT = 0;
    this.handlerRef = null;             // a wolf's goblin handler (linkHandlers in core/enemytypes.js, called from main.js)
    this.healCd = 3; this.healFx = 0; this.cast = null; this.castTarget = null;   // shaman: heals wounded allies
    this.chargeWind = 0; this.chargeT = 0; this.cdx = 0; this.cdz = 0; this.hitMul = 1;   // boars (hitMul: the blow's multiplier, read and reset by resolveEnemyAttack)
    this.fade = 1; this.hide = 1;       // opacity: the model's own fade and the brush's (see sync)
    this.printId = 0;                   // the newest footprint this guard has followed
    this.strafe = this.rng() < 0.5 ? 1 : -1; this.strafeT = 0;
    this.seen = false; this.shouted = false; this.jumpy = 0;
    // Ranged state. `shoot` is a one-frame handoff: the brain decides a shot
    // has left, main.js turns that into a projectile and clears it. The brain
    // never touches the renderer, and the renderer never second-guesses the
    // brain about whether a shot happened.
    this.casting = false; this.castWind = 0; this.castT = 0; this.shoot = null;

    // Slow, bleed, burn, freeze and the rest. Every creature carries its own
    // set of timers (core/status.js); a boss takes reduced burn because a
    // damage-over-time tuned against a guard would otherwise trivialise a
    // fight that is meant to last.
    this.st = new Statuses();
    if (this.boss) this.st.burnMul = STATUS.burn.bossMul;

    // ---- bosses ----------------------------------------------------------
    // A boss is an ordinary enemy with a move list bolted on. Its senses, its
    // body and its place in the world are the same; only the decision of what
    // to do next is taken by js/boss.js instead of the guard brain.
    if (this.boss) {
      this.def = bossDefOf(spec);
      this.bs = bossState(this.def);
      this.alt = 0;              // height off the floor, for leaps and flight
      this.hitMul = 1;           // the current move's damage multiplier
      this.mv = null;            // the move being executed, if any
      this.other = null;         // a second target (an ally), if there is one
    }

    // ---- the kind of thing this is -------------------------------------
    // Every enemy is one of the types in core/enemytypes.js, and a plain
    // goblin guard is simply the type with no modifiers. The table is the one
    // place the differences live: nothing below asks "is this a wolf", it asks
    // the type for a multiplier, so a new creature is a new table row and not
    // a new branch in the brain.
    this.type = spec.type || 'goblin';
    this.T = ENEMY_TYPES[this.type] || ENEMY_TYPES.goblin;
    const T = this.T;
    this.elite = !!T.elite;
    this.noStagger = !!T.noStagger;
    this.packId = spec.pack;            // rats and wolves move as one

    // An ambusher is scenery until you come close: it does not patrol, does
    // not look around, and nothing it does gives it away until it moves.
    this.ambush = T.ambush || 0;
    if (this.ambush) { this.dormant = true; this.state = 'post'; }
    // A mimic is a chest until it is searched or hit (wake). windOvr / spring: the free first bite. propObj: the chest it stands in for.
    if (T.mimic) { this.dormant = true; this.state = 'post'; }
    this.windOvr = 0; this.spring = false; this.propObj = null;

    // Scaling is upgrades' (core/combat.js): a guard by floor within its stage AND by stage, a boss by its def and stage (final: finalBossHp/Dmg).
    this.final = !!spec.final;
    const sNum = floor.stageNum || 1, fNum = floor.floorNum || 1;
    this.hp = this.maxHp = enemyMaxHp(this.boss, T, this.def, fNum, sNum, this.final);
    this.dmgMul = enemyDmgMul(this.boss, T, this.def, fNum, sNum, this.final);   // a boss's includes TUNE.bossDmgMul
    // `r` not `radius`: this is the name core/ranged.js and js/boss.js already
    // use when they test a body against an arrow or a wall.
    this.r = T.r;
    this.stun = 0; this.hitT = 0;
    this.winding = false; this.windT = 0; this.zone = 'body';
    this.dead = false; this.deadT = 0; this.looted = false; this.cause = 'died';   // cause: the log line for a death the player did not strike (deathLine, main.js)

    // wands, quests and the thief (js/game/actors.js)
    this.spec = spec; this.sleepT = 0; this.rageT = 0; this.rageFrom = null; this.rageTarget = null;
    this.foe = null; this.isAlly = this.type === 'ally'; this.noMarker = !!spec.npc || this.isAlly;
    this.carry = spec.carry || null; this.name = spec.mini ? spec.mini.name : null;
    this.loot = 0; this.fleeT = 0; this.fleeTo = null;
    // bomb goblins: seconds left on the fuse (-1 = not lit yet)
    this.fuse = -1; this.exploded = false; this.chained = false;

    this.build(stage, theme);
  }

  // ---- body -------------------------------------------------------------
  // Seven bones, one buffer, one draw call. Bone 0 is the static trunk.
  build(stage, theme) {
    const st = styles();
    const rg = this.rng;
    const pal = arr => arr[Math.floor(rg() * arr.length)];
    // A type may fix its own colour (a brute's pale hide, a wolf's grey fur);
    // otherwise the seed picks from the goblin range, so no two guards in a
    // room are quite the same green.
    const T = this.T;
    const skinHex = this.spec.skin || T.skin || T.fur || pal([0x5f8a3c, 0x6a9244, 0x557a3a, 0x7b8f40, 0x4e7a38]);
    const skin = rgb(skinHex), dark = rgb(skinHex, 0.62);
    const clothHex = pal([0x6a3f2a, 0x5a3a46, 0x3a4a5a, 0x5a5230]);
    const cloth = rgb(clothHex), leather = rgb(0x3a2616), metal = rgb(0x8a8e96);
    const bone = rgb(0xe6e0c8), black = rgb(0x120c08);

    const tierOf = () => rollTier(typeof floorNum === 'number' ? floorNum : 1, rg);
    // A cook or a shaman wears no armour and drops none: the type says so,
    // and the same flag drives both the model and the loot table, so what you
    // see on the body is what you find on it.
    const piece = (slot, chance) => (!T.noGear && rg() < chance)
      ? { type: 'armor', slot, cls: weighted(rg, [50, 35, 15]), tier: tierOf() } : null;
    const heavy = slot => ({ type: 'armor', slot, cls: 2, tier: 2 });
    const plate = this.boss || T.heavy;     // upgrades: the boss, captains, ice knights and the wanted guard wear full plate (Rare), as the type table says (heavy)
    const helmet = plate ? heavy('helmet') : piece('helmet', 0.4);
    const vest = plate ? heavy('chest') : piece('chest', 0.4);
    const boots = plate ? heavy('boots') : piece('boots', 0.35);
    const hood = !helmet && rg() < 0.4;
    const kind = this.boss ? 'mace' : (T.weapon || rg.pick(['dagger', 'sword', 'mace']));
    const weapon = { type: 'weapon', base: kind, tier: this.boss ? 3 : tierOf() };
    this.weaponKind = kind;
    this.spdRoll = this.boss ? TUNE.bossAtkSpd : WSTATS[kind].spd * (0.9 + rg() * 0.2);
    this.gear = [helmet, vest, boots, weapon].filter(Boolean);
    const cut = it => it ? Math.min(0.5, ARMOR_RED[it.cls] * TIERS[it.tier].mul) : 0;
    this.resist = { head: 1 - cut(helmet), body: 1 - cut(vest), legs: 1 - cut(boots) };
    const armCol = it => rgb(it.tier >= 2 ? TIERS[it.tier].hex : [0x6a4a2a, 0x8a8e96, 0x5a5e66][it.cls]);
    const armSt = it => it.cls === 0 ? st.leather : st.steel;

    // scale is the one normalised field that defaults to 0 rather than 1,
    // because 0 means "no fixed size": the type has not asked for one, so the
    // seed gives this individual its own build and no two guards in a room
    // are the same height. Anything non-zero is the type's own fixed size.
    this.scale = this.boss ? BOSS_SCALE : (T.scale || 0.92 + rg() * 0.2);
    const b = new Batch(2048);
    if (T.model === 'mimic') return this.buildMimic(b, stage, st);

    // ---- creatures that are not goblin-shaped --------------------------
    // A quadruped or a floater is a different body on the same seven bones
    // (js/model/creatures.js explains the mapping). They share the marker and
    // the mesh plumbing below, and nothing else: no armour, no weapon, no
    // upright pose. `rig` is what sync() and writeBones() switch on.
    // A boss whose def names a model in js/model/bossmodels.js gets rig 'boss': its own
    // body on bone slots 1-6 and 8+ (never 7). The gear, weapon and resist the biped
    // roll above are kept (the boss still drops its plate); a def may set its own resist.
    const bm = this.boss && this.def && this.def.model && BOSS_MODELS[this.def.model] || null;
    if (bm) {
      this.rig = 'boss'; this.bm = bm; this.bt = 0;
      if (this.def.resist) this.resist = { ...this.def.resist };
      this.scale = this.def.scale || BOSS_SCALE;
      this.body = bm.build(b, st);
      this.markerY = this.body.markerY;
      return this.finishMesh(b, stage);
    }
    this.rig = T.model === 'quad' ? 'quad' : T.model === 'float' ? 'float' : 'biped';
    if (this.rig !== 'biped') {
      this.gear = [];
      this.resist = { head: 1, body: 1, legs: 1 };
      this.weaponKind = 'dagger';
      this.spdRoll = WSTATS.dagger.spd;
      this.quad = this.rig === 'quad';
      const opt = {
        height: T.height || (this.rig === 'quad' ? 0.9 : 1.1),
        fur: T.fur || T.skin, hover: T.hover,
        ears: this.type === 'rat' ? 'long' : 'folded',
        fangs: this.type !== 'rat',
        eye: T.orb || undefined,
      };
      this.body = this.rig === 'quad' ? buildQuad(b, st, opt) : buildFloat(b, st, opt);
      this.markerY = (opt.height || 1) * 1.6 + 0.5;
      return this.finishMesh(b, stage);
    }
    this.markerY = 0;

    // Goblin build: heavy at the bottom, narrow at the shoulders, big head.
    // The legs are darkest and the head lightest, so that at six metres in a
    // dark room the thing you read first is a face, not a green rectangle.
    const legSkin = rgb(skinHex, 0.68), armSkin = rgb(skinHex, 0.86);

    // --- bone 4 / 5: legs, splayed and tapering up into the hip
    for (const [bi, s] of [[4, -1], [5, 1]]) {
      b.bone_(bi);
      const ox = s * 0.15;
      b.wedge(0.26, 0.7, 0.26, 0.72, st.skin, legSkin, ox, 0.35, 0);
      b.wedge(0.3, 0.2, 0.36, 0.82, boots ? armSt(boots) : st.leather, boots ? armCol(boots) : leather, ox, 0.1, -0.04);
      if (boots && boots.cls >= 1) b.wedge(0.27, 0.3, 0.28, 0.85, st.steel, armCol(boots), ox, 0.3, 0);
      if (boots && boots.cls === 2) b.box(0.3, 0.1, 0.3, st.steel, armCol(boots), ox, 0.58, 0);
      b.box(0.31, 0.05, 0.34, st.leather, black, ox, 0.015, -0.04);     // sole
      b.box(0.07, 0.05, 0.09, st.bone, bone, ox - 0.07, 0.03, -0.2);    // toe claws
      b.box(0.07, 0.05, 0.09, st.bone, bone, ox + 0.07, 0.03, -0.2);
    }

    // --- bone 1: torso + head, pivoting at the hips
    b.bone_(1);
    // barrel chest narrowing to the neck, leaning forward over the feet
    b.wedge(0.6, 0.72, 0.38, 0.74, st.cloth, cloth, 0, 1.04, -0.03, 0, 0, 0.82);
    b.box(0.6, 0.08, 0.37, st.leather, leather, 0, 0.78, -0.02);
    b.box(0.1, 0.08, 0.02, st.iron, metal, 0, 0.78, -0.21);
    b.box(0.46, 0.3, 0.05, st.cloth, cloth, 0, 0.64, -0.19);
    // shoulder mass, so the arms are attached rather than pinned on
    for (const s of [-1, 1]) b.wedge(0.22, 0.18, 0.3, 0.7, st.cloth, rgb(clothHex, 1.12), s * 0.31, 1.33, -0.03);
    // hunched neck: the head sits forward of the spine, not on top of it
    b.wedge(0.26, 0.16, 0.26, 1.25, st.skin, dark, 0, 1.44, -0.06);
    if (vest) {
      const vc = armCol(vest), vs = armSt(vest);
      b.box(0.5, 0.38, 0.05, vs, vc, 0, 1.15, -0.19);
      b.box(0.58, 0.05, 0.34, st.leather, leather, 0, 1.32, 0);
      if (vest.cls >= 1) b.box(0.58, 0.5, 0.06, vs, vc, 0, 1.1, 0.18);
      if (vest.cls === 2) for (const s of [-1, 1]) b.box(0.22, 0.12, 0.3, vs, vc, s * 0.38, 1.42, 0);
    }
    if (rg() < 0.6) b.box(0.28, 0.12, 0.28, st.leather, leather, -0.38, 1.44, 0);
    if (rg() < 0.5) { b.box(0.04, 0.12, 0.04, st.bone, bone, 0.38, 1.56, -0.05); b.box(0.04, 0.1, 0.04, st.bone, bone, 0.38, 1.54, 0.07); }
    if (rg() < 0.4) { b.box(0.36, 0.3, 0.2, st.leather, leather, 0, 1.1, 0.28); b.box(0.08, 0.06, 0.08, st.bone, bone, 0, 1.28, 0.28); }

    // head: wide at the jaw, narrowing to a low brow, pushed forward on the neck
    const hz = -0.09;
    b.wedge(0.42, 0.26, 0.38, 0.86, st.skin, skin, 0, 1.6, hz);
    b.wedge(0.36, 0.1, 0.34, 0.9, st.skin, rgb(skinHex, 1.1), 0, 1.76, hz);   // crown catches light
    b.box(0.38, 0.07, 0.08, st.skin, dark, 0, 1.69, hz - 0.17);               // heavy brow
    b.wedge(0.14, 0.15, 0.17, 0.6, st.skin, skin, 0, 1.55, hz - 0.21);        // snout
    for (const s of [-1, 1]) {
      // ears: long, tapered, swept back
      b.wedge(0.24, 0.08, 0.05, 0.25, st.skin, skin, s * 0.3, 1.66, hz + 0.03, 0, s * 0.5);
      b.box(0.07, 0.05, 0.04, st.skin, dark, s * 0.4, 1.71, hz + 0.03);
      b.box(0.08, 0.055, 0.02, st.eye, rgb(0xffe060), s * 0.09, 1.615, hz - 0.185);
      b.box(0.036, 0.046, 0.02, st.flat, rgb(0x000000), s * 0.09, 1.615, hz - 0.197);
      // tusks jut up out of the lower jaw
      b.wedge(0.05, 0.11, 0.05, 0.35, st.bone, bone, s * 0.085, 1.46, hz - 0.17);
    }
    b.box(0.22, 0.03, 0.02, st.flat, black, 0, 1.455, hz - 0.185);            // mouth line
    for (let i = 0; i < 2; i++) b.box(0.03, 0.03, 0.03, st.skin, dark, (rg() - 0.5) * 0.25, 1.48 + rg() * 0.14, hz - 0.185);
    if (helmet) {
      const hc = armCol(helmet), hs = armSt(helmet);
      if (helmet.cls === 0) { b.wedge(0.44, 0.13, 0.42, 0.82, hs, hc, 0, 1.79, hz); b.box(0.45, 0.05, 0.43, hs, hc, 0, 1.71, hz); }
      else {
        b.wedge(0.44, 0.14, 0.42, 0.78, hs, hc, 0, 1.8, hz); b.box(0.45, 0.06, 0.43, hs, hc, 0, 1.71, hz);
        b.box(0.04, 0.16, 0.03, hs, hc, 0, 1.63, hz - 0.21); b.box(0.05, 0.08, 0.05, st.leather, leather, 0, 1.9, hz);
        if (helmet.cls === 2) {
          b.wedge(0.46, 0.3, 0.44, 0.92, hs, hc, 0, 1.66, hz);
          b.box(0.22, 0.04, 0.03, st.flat, black, 0, 1.64, hz - 0.23);
          b.wedge(0.07, 0.22, 0.07, 0.3, st.bone, bone, 0, 1.98, hz);
        }
      }
    } else if (hood) {
      b.wedge(0.45, 0.18, 0.44, 0.8, st.cloth, cloth, 0, 1.78, hz);
      b.box(0.42, 0.34, 0.07, st.cloth, cloth, 0, 1.6, hz + 0.22);
    } else b.wedge(0.11, 0.15, 0.28, 0.5, st.cloth, black, 0, 1.82, hz);

    // --- bones 2 / 3: arms, pivot at the shoulder. Long and thin, tapering to
    // an oversized hand: the classic goblin read even in silhouette.
    for (const [bi, s] of [[3, -1], [2, 1]]) {
      b.bone_(bi);
      const ox = s * 0.37;
      b.wedge(0.19, 0.6, 0.21, 0.72, st.skin, armSkin, ox, 1.08, -0.02, 0, 0, 0.75);
      b.box(0.2, 0.16, 0.2, st.skin, dark, ox, 0.73, -0.02);                 // fist
      b.wedge(0.22, 0.11, 0.23, 0.85, st.leather, leather, ox, 0.88, -0.02); // bracer
      if (bi === 3 && rg() < 0.3) { b.wedge(0.06, 0.46, 0.46, 0.8, st.leather, leather, ox - 0.14, 0.98, -0.16); b.box(0.07, 0.1, 0.1, st.iron, metal, ox - 0.17, 0.98, -0.16); }
      // a bomb goblin hugs its round black bomb in the off hand, the spark above it
      if (bi === 3 && T.bomb) { b.blob(0.15, st.iron, rgb(0x151515), ox, 0.62, -0.12); b.blob(0.05, st.flameHot, rgb(0xffa030), ox, 0.8, -0.12); }
    }

    // --- bone 6: the weapon, follows the right hand
    b.bone_(6);
    const blade = rgb(weapon.tier >= 2 ? TIERS[weapon.tier].hex : 0x8a8e96);
    const bst = weapon.tier >= 2 ? st.gold : st.steel;
    const hx = 0.38;
    if (this.spec.avatar) {   // co-op partner: no baked blade; what it holds is drawn on spare bones 8-22 (js/model/creatures.js buildHeld, writeHeld below)
      this.held = true; this.hs = { block: 0, low: 0, draw: 0 }; this.heldIn = null;
      buildHeld(b, st); b.bone_(6);
    } else if (kind === 'mace') {
      b.box(0.07, 0.6, 0.07, st.leather, rgb(0x4a3018), hx, 0.46, -0.04);
      b.box(0.17, 0.2, 0.17, bst, blade, hx, 0.16, -0.04);
      for (let i = 0; i < 3; i++) b.box(0.05, 0.05, 0.05, st.steel, metal, hx + (i - 1) * 0.07, 0.18, -0.13);
    } else if (kind === 'sword') {
      b.box(0.06, 0.3, 0.06, st.leather, leather, hx, 0.58, -0.04);
      b.box(0.22, 0.05, 0.08, st.iron, metal, hx, 0.41, -0.04);
      b.box(0.05, 0.62, 0.12, bst, blade, hx, 0.08, -0.08);
    } else {
      b.box(0.05, 0.22, 0.05, st.leather, leather, hx, 0.6, -0.04);
      b.box(0.14, 0.04, 0.06, st.iron, metal, hx, 0.48, -0.04);
      b.box(0.04, 0.3, 0.1, bst, blade, hx, 0.3, -0.08);
    }

    // --- bone 7: the awareness marker, a small lozenge above the head that
    // the CPU turns to face the camera. No sprite material, no extra program.
    if (!this.noMarker) {
      b.bone_(7);
      b.box(0.16, 0.42, 0.04, surf('flat', 1.0), rgb(0xffd23a), 0, 2.3, 0);
      b.box(0.16, 0.12, 0.04, surf('flat', 1.0), rgb(0xffd23a), 0, 2.02, 0);
      b.bone_(0);
    }

    return this.finishMesh(b, stage);
  }

  // The mimic: the chest of drawProp (js/model/props.js) turned to face -z, plus a tongue and teeth.
  // Bones: 1 body, 2 lid, 3 upper teeth (ride the lid), 6 lower teeth and mouth.
  buildMimic(b, stage, st) {
    this.rig = 'mimic'; this.quad = true;          // aimed at like an animal: quadZone over T.height
    this.gear = []; this.resist = { head: 1, body: 1, legs: 1 };
    this.weaponKind = 'mace'; this.spdRoll = WSTATS.mace.spd;
    this.mt = 0; this.lid = 0.08; this.lunge = 0;
    const look = CHEST_LOOK[this.spec.tier | 0] || CHEST_LOOK[0];
    const [body, lidc, trim] = look.map(h => rgb(h));
    const iron = rgb(0x2a2a30), tooth = rgb(0xf0ead0), pink = rgb(0xc8506a);
    b.bone_(1);
    b.box(1.0, 0.5, 0.65, st.plank, body, 0, 0.25, 0);
    for (const s of [-1, 1]) b.box(0.12, 0.62, 0.7, st.gold, trim, s * 0.3, 0.3, 0);
    b.box(0.14, 0.14, 0.05, st.gold, trim, 0, 0.5, -0.34);
    b.box(0.4, 0.03, 0.06, st.cloth, pink, 0, 0.49, -0.327);       // the tell: a tongue edge at the seam
    b.bone_(2);
    b.box(1.04, 0.18, 0.69, st.plank, lidc, 0, 0.59, 0);
    b.box(1.06, 0.05, 0.1, st.iron, iron, 0, 0.69, 0);
    b.bone_(3);
    for (let i = 0; i < 6; i++) b.box(0.06, 0.12, 0.04, st.bone, tooth, -0.38 + i * 0.152, 0.45, -0.32);
    b.bone_(6);
    for (let i = 0; i < 6; i++) b.box(0.06, 0.12, 0.04, st.bone, tooth, -0.31 + i * 0.152, 0.55, -0.3);
    b.box(0.34, 0.04, 0.3, st.cloth, pink, 0, 0.5, -0.27);           // the tongue
    b.bone_(0);
    this.markerY = 1.3;
    return this.finishMesh(b, stage);
  }

  // The marker, the material and the mesh: the parts every creature needs
  // whatever shape it is. Split out so a quadruped or a floater can return
  // early from build() without repeating any of it.
  finishMesh(b, stage) {
    if (this.markerY) {
      const y = this.markerY;
      b.bone_(7);
      b.box(0.16, 0.42, 0.04, surf('flat', 1.0), rgb(0xffd23a), 0, y, 0);
      b.box(0.16, 0.12, 0.04, surf('flat', 1.0), rgb(0xffd23a), 0, y - 0.28, 0);
      b.bone_(0);
    }
    this.buildGoo(b);
    this.mat = stage.makeMaterial();
    this.bones = this.mat.uniforms.uBones.value;
    this.tints = this.mat.uniforms.uBoneTint.value;
    this.tints[GOO_BONE].set(1.12, 1.12, 1.08, 0.12);   // a little self-light, so the white coat reads in a dark room
    this.mesh = new THREE.Mesh(b.finish(), this.mat);
    this.mesh.frustumCulled = true;
    this.mesh.rotation.order = 'YXZ';
    this.mesh.scale.setScalar(this.scale);
    this.pose = [0, 0, 0, 0, 0];
    this.markerAlpha = 0;
  }

  // Aj's Bust: a thick white coat over the whole body, a puddle underneath and a few drips. Plain batched geometry on one spare bone, so it costs
  // no material and no draw call; writeBones shows it (identity) only while the creature is stuck and shrinks it to nothing otherwise.
  buildGoo(b) {
    const st = styles(), goo = rgb(0xf6f6f0), rnd = makeRng((this.seed ^ 0x6a09e667) >>> 0);
    const H = this.rig === 'biped' ? 1.8 : this.rig === 'mimic' ? 0.8 : this.rig === 'boss' ? Math.max(1.8, ((this.body && this.body.height) || this.markerY || 3) * 0.7) : ((this.body && this.body.height) || 0.9) * 1.1;
    const W = this.rig === 'mimic' ? 0.5 : H * 0.17, D = this.rig === 'quad' ? H * 0.8 : this.rig === 'mimic' ? 0.4 : W * 1.5;
    this.gooOn = true; b.bone_(GOO_BONE); b.alpha_(0.88);                                 // upgrades: the coat is 0.88 opaque
    b.disc(W * 1.7, D * 1.1, st.bone, goo, 0, 0.03, 0, 0, 12, 0.25, rnd);                 // the puddle
    b.ell(W * 2.1, H * 0.34, D * 1.4, st.bone, goo, 0, H * 0.2, 0);                      // legs and hips
    b.ell(W * 2.2, H * 0.4, D * 1.5, st.bone, goo, 0, H * 0.55, 0);                      // the torso
    if (this.rig === 'biped' || this.rig === 'boss') b.ell(W * 1.5, H * 0.24, W * 1.4, st.bone, goo, 0, H * 0.88, 0);   // the head
    for (let i = 0; i < 3; i++) b.box(0.05, 0.16 + rnd() * 0.12, 0.05, st.bone, goo, (rnd() - 0.5) * W * 2.6, 0.12, (rnd() - 0.5) * D * 1.6);   // drips
    b.alpha_(1); b.bone_(0);
  }

  // ---- senses ----------------------------------------------------------
  // How far this guard sees you right now (perceive's range; also the radius of the Easy-mode vision fan, js/game/assist.js).
  sightRange(player) {
    let range = VIS_RANGE * player.exposure * player.stealthMul * this.T.vis;
    if (player.crouching) range *= 0.78;
    if (player.sprinting) range *= 1.2;
    range *= 1 + this.squad.alarm * 0.3;
    range *= player.senseMul || 1;
    if (this.st.has('daze')) range *= 0.5;            // spore clouds: a dazed guard sees half as far
    return range;
  }

  // Sight range is scaled by how lit the player is, which the baked light map
  // knows exactly. Standing in a torch pool is genuinely dangerous now.
  perceive(dt, player, lightMap) {
    const f = this.floor;
    const dx = player.x - this.x, dz = player.z - this.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const los = hasLOS(f, this.x, this.z, player.x, player.z);

    player.lit = lightMap ? lightMap.sample(player.x, player.z) : 0.5;
    const range = this.sightRange(player);

    // Smell ignores both the cone and the dark. A wolf that cannot see you at
    // all still knows roughly where you are, which is what makes the handler
    // and wolf pair genuinely different to walk past than two guards. As in
    // upgrades it smells only a MOVING player (speed over 0.4 m/s): stand still and it loses you.
    if (this.T.smell && dist < this.T.smell && los && Math.hypot(player.vx, player.vz) > 0.4) {
      this.aware = Math.min(1, this.aware + 0.5 * dt);
      if (this.aware > 0.35) this.belief = { x: player.x, z: player.z };
    }

    // An ambusher does nothing at all until you are close enough, and then it
    // is simply awake: no gradual suspicion, no shout, no warning.
    if (this.dormant && this.ambush) {
      // (crouch: creep up on a scarecrow and it wakes at 0.4 of the distance)
      if (dist < this.ambush * (player.crouching ? 0.4 : 1)) { this.dormant = false; this.aware = 1; this.confidence = 1; this.belief = { x: player.x, z: player.z }; this.set('alert'); }
      return { dist, dx, dz, los };
    }

    const cosA = (dx * -Math.sin(this.yaw) + dz * -Math.cos(this.yaw)) / dist;
    const inCone = cosA > COS_HALF_FOV;
    const close = dist < PERIPHERAL;
    this.seen = los && dist < range && (inCone || close);

    if (this.seen) {
      // centre of vision and short range read you much faster
      const focus = clamp((cosA - COS_HALF_FOV) / (1 - COS_HALF_FOV), 0, 1);
      const near = 1 - clamp(dist / range, 0, 1);
      let gain = 0.45 + 1.7 * near * (0.45 + 0.55 * focus);
      if (close) gain = Math.max(gain, 2.2);
      gain *= player.stealthMul < 1 ? 0.55 : 1;
      gain *= (1 + this.jumpy * 0.6) * (player.senseMul || 1);
      this.aware = Math.min(1, this.aware + gain * dt);
      this.belief = { x: player.x, z: player.z };
      this.confidence = 1; this.lostT = 0;
    } else {
      this.confidence = Math.max(0, this.confidence - dt * 0.4);
      const decay = this.state === 'patrol' || this.state === 'post' ? 0.28 : 0.07;
      this.aware = Math.max(0, this.aware - decay * dt);
    }
    return { dist, dx, dz, los };
  }

  hear(x, z, strength) {
    if (this.dead || this.dormant || this.sleepT > 0) return;
    this.belief = { x, z };
    // Sharp ears make a faint sound a real one; dull ears let you get away
    // with a clumsy step. Capped at 1 so a keen-eared type cannot be startled
    // past certainty by a noise it only half heard.
    this.aware = Math.max(this.aware, Math.min(1, strength * this.T.hear));
    this.jumpy = Math.max(this.jumpy, 0.6);
    if (this.state === 'patrol' || this.state === 'post') this.set('suspect');
    else if (this.state === 'search') { this.searchSpots = []; this.set('investigate'); }
  }

  set(state) {
    if (this.state === state) return;
    this.state = state; this.wait = 0; this.lookT = 0; this.rp = 0;
    if (state === 'alert') { this.aware = 1; this.confidence = 1; this.atkCd = 0.45; }
    if (state === 'alert' && this.T.bomb && this.fuse < 0) this.fuse = BOMB.fuse;   // a bomb goblin lights up when it is alerted
    if (state === 'search') { this.searchT = TUNE.searchTime; this.buildSearchPlan(); }
  }

  // Where could someone standing there have gone? Corners of the room, the
  // far side of furniture, the mouth of each exit. Visited nearest first.
  buildSearchPlan() {
    const f = this.floor, b = this.belief;
    if (!b) { this.searchSpots = []; return; }
    const bx = Math.floor(b.x / TILE), by = Math.floor(b.z / TILE);
    const spots = [];
    for (let r = 2; r <= 6; r += 2) {
      for (let a = 0; a < 8; a++) {
        const ang = a * Math.PI / 4 + (this.seed % 10) * 0.1;
        const tx = Math.round(bx + Math.cos(ang) * r), ty = Math.round(by + Math.sin(ang) * r);
        if (wallAt(f, tx, ty)) continue;
        if (f.blocked[ty * f.w + tx]) continue;
        // prefer spots that are hidden from the believed position: that is
        // where a sensible person would have run to
        const hidden = !hasLOS(f, b.x, b.z, (tx + 0.5) * TILE, (ty + 0.5) * TILE);
        spots.push({ x: (tx + 0.5) * TILE, z: (ty + 0.5) * TILE, score: (hidden ? 0 : 6) + r });
      }
    }
    spots.sort((p, q) => p.score - q.score);
    this.searchSpots = spots.slice(0, 5);
  }

  // ---- movement ---------------------------------------------------------
  // `enemies` is optional: the boss brain calls this with four arguments,
  // and a boss has nobody to shoulder past anyway.
  goTo(tx, tz, speed, dt, enemies = NO_ONE) {
    const T = TILE, key = Math.floor(tx / T) + ',' + Math.floor(tz / T);
    if (key !== this.pk || this.rp <= 0) {
      this.path = findPath(this.floor, Math.floor(this.x / T), Math.floor(this.z / T), Math.floor(tx / T), Math.floor(tz / T));
      this.pk = key; this.rp = 0.45;
    }
    this.rp -= dt;
    let gx = tx, gz = tz;
    const wp = this.path[0];
    if (wp) {
      gx = (wp.x + 0.5) * T; gz = (wp.y + 0.5) * T;
      const nd = Math.hypot(gx - this.x, gz - this.z);
      collider.props = this.floor.solids; collider.radius = this.r;
      if (nd < 0.55 || (nd < 1.3 && colBlocked(this.floor, gx, gz))) { this.path.shift(); return Math.hypot(tx - this.x, tz - this.z); }   // (a node under a prop or NPC that bulges into the tile is passed once close: the body cannot stand on it)
    }
    let dx = gx - this.x, dz = gz - this.z;

    // separation: guards shoulder past each other instead of merging
    for (const o of enemies) {
      if (o === this || o.dead) continue;
      const ox = this.x - o.x, oz = this.z - o.z, d2 = ox * ox + oz * oz;
      if (d2 > 1.4 * 1.4 || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), push = (1.4 - d) * TUNE.separation;
      dx += ox / d * push; dz += oz / d * push;
    }

    let d = Math.hypot(dx, dz) || 1;
    collider.props = this.floor.solids; collider.radius = this.r;
    // Stuck on a corner or prop (it is gliding round them, see below, so this means that failed too): after a moment, re-path from here and steer to the
    // nearest free spot toward the goal (the old tile centre can lie inside a prop or NPC), and after 1.2 s hop to that spot (to the tile centre if there is none).
    if (this.stuckT > 0.3) {
      this.rp = 0;
      const ok = freeSpot(this.floor, this.x, this.z, gx, gz), cx = ok ? SPOT.x : (Math.floor(this.x / T) + 0.5) * T, cz = ok ? SPOT.z : (Math.floor(this.z / T) + 0.5) * T;
      if (this.stuckT > 1.2) { this.x = cx; this.z = cz; this.stuckT = 0; }
      else { dx = cx - this.x; dz = cz - this.z; d = Math.hypot(dx, dz) || 1; }
    }
    // Every kind of movement goes through here, so this is the one place that
    // needs to know about slow, cripple and freeze.
    const step = Math.min(speed * this.st.moveMul() * wadeMul(this.floor, this.x, this.z) * dt, d);   // (wadeMul: the Tavern's flooded patches, js/game/mechanics.js)
    const ux = dx / d, uz = dz / d, nx = this.x + ux * step, nz = this.z + uz * step, ox = this.x, oz = this.z;
    if (!colBlocked(this.floor, nx, this.z)) this.x = nx;
    if (!colBlocked(this.floor, this.x, nz)) this.z = nz;
    if (step > 0.005 && Math.hypot(this.x - ox, this.z - oz) < step * 0.3) glideRound(this, this.floor, nx, nz, ux, uz, step);   // blocked head-on by a round prop: slide along it instead of stopping
    if (step > 0.005 && Math.hypot(this.x - ox, this.z - oz) < step * 0.3) this.stuckT += dt;
    else this.stuckT = Math.max(0, this.stuckT - dt * 2);
    this.faceMove(dx, dz, dt);
    this.walkT += step * 5;
    return Math.hypot(tx - this.x, tz - this.z);
  }
  faceMove(dx, dz, dt) { this.yaw = turnToward(this.yaw, Math.atan2(-dx, -dz), TUNE.enemyTurnAlert * dt); this.lookT = 0; }   // walking and chasing turn at upgrades' one guard rate (12 rad/s); wind-up and charge telegraphs stay slower

  // Every one of these is the base number times the type's own multiplier, so
  // a wolf is fast and short-reaching and a brute is slow and heavy without a
  // single branch on what kind of creature this is.
  get atkSpd() { return enemyAtkSpdOf(this.spdRoll); }
  get windTime() { return this.windOvr || enemyWindBase(this.boss, this.T, this.atkSpd); }
  // Every field the table normalises is a MULTIPLIER on the goblin's number,
  // defaulting to 1, so the plain guard is the baseline by construction and a
  // missing field can never mean "zero reach".
  get reach() { return enemyReachOf(this.boss, this.T); }
  get chase() { return enemyChase(this.boss, this.T, this.def, this.bs ? this.bs.spd : 1); }
  get cooldown() { return TUNE.enemyCooldown / this.atkSpd * this.T.cdMul; }
  // How much a sneak attack is allowed to multiply damage by. A brute or a
  // wolf is too big or too alert to be taken out by one quiet dagger, so the
  // multiplier is capped rather than the attack being refused: creeping up on
  // one is still worth doing, it just is not an instant kill. The table's
  // default of 99 is its way of saying "no cap".
  get sneakCap() { return this.T.sneakCap; }

  // ---- names js/boss.js uses -------------------------------------------
  // The boss brain came from a codebase that called these things by slightly
  // different names. Aliasing them here is better than renaming throughout
  // the guard brain, because it keeps the boss logic readable against its own
  // documentation while the rest of the file keeps its own vocabulary.
  get last() { return this.belief || { x: this.x, z: this.z }; }
  // Wind-up for the current move: a named move states its own, and anything
  // without one falls back to the ordinary swing timing.
  get windT_() {
    const mv = this.bs && this.bs.mv;
    if (this.windOvr) return this.windOvr;
    if (mv && mv.wind > 0) return mv.wind * this.bs.windMul;   // a named move states its own, scaled by the phase
    return this.windTime;
  }
  // How tall this creature's model is in its own units, which is what the
  // hit-zone maths divides by.
  get scaleK() { return this.scale; }

  // A sweep of the head at the one guard turn rate (upgrades' lookAround): the sweep is centred on the yaw it started from (lookT 0), and walking resets it (faceMove).
  lookAround(dt) { if (this.lookT === 0) this.lookBase = this.yaw; this.lookT += dt; this.yaw = turnToward(this.yaw, this.lookBase + Math.sin(this.lookT * 2.2) * 0.65, TUNE.enemyTurnAlert * dt); }

  // The Frozen Chapel's footprints (main.js: floor.prints, a ring of 8 with ids that count up). A guard that is not alerted and can see a print newer than the
  // last one it followed, within pt.printSight metres and pt.printAge seconds old, turns suspicious and heads for it (and on to the next, newer one).
  followPrints(noise) {
    const P = noise.prints, pt = noise.pt, f = this.floor;
    let best = null;
    for (let i = 0; i < P.list.length; i++) {
      const p = P.list[i];
      if (p.id <= this.printId || noise.t - p.t > pt.printAge || (best && p.id < best.id)) continue;
      if (Math.abs(p.x - this.x) > pt.printSight || Math.abs(p.z - this.z) > pt.printSight || Math.hypot(p.x - this.x, p.z - this.z) > pt.printSight) continue;
      best = p;
    }
    if (!best || !hasLOS(f, this.x, this.z, best.x, best.z)) return;
    this.printId = best.id; this.belief = { x: best.x, z: best.z };
    this.aware = Math.max(this.aware, pt.printSusp);
    if (this.state === 'suspect' || this.state === 'search') { this.wait = 0; this.set('suspect'); }
  }

  // A mimic shows itself: you searched it (bite, the free first strike) or something hit it. The chest it
  // stood for stops being a chest and stops being an obstacle.
  wake(bite, p) {
    if (!this.T.mimic || !this.dormant) return;
    this.dormant = false; this.sleepT = 0;
    const o = this.propObj;
    if (o) { o.p.opened = true; o.r = 0; if (o.solid) o.solid.r = 0; }
    if (p) this.belief = { x: p.x, z: p.z };
    this.set('alert');
    if (bite) { this.winding = true; this.windT = 0; this.zone = 'body'; this.windOvr = MIMIC.springWind; this.spring = true; this.atkCd = 0; }
  }

  hurt(dmg, player) {
    if (this.T.mimic && this.dormant) this.wake(false, player);   // first, so a killing blow also retires the chest
    if (this.foe && player && !player.T) this.foe = null;   // you hit it: it turns back to you
    this.hp -= dmg; this.hitT = 0.16; this.sleepT = 0;
    if (this.hp <= 0) { this.dead = true; this.winding = false; this.chargeT = 0; this.chargeWind = 0; this.cast = null; this.castTarget = null; return true; }
    // Most things flinch and lose the swing they were building. A boss, a
    // brute or a bouncer does not: you cannot stunlock them, which is what
    // makes them a fight rather than a sequence of free hits.
    if (!this.boss && !this.noStagger) { this.stun = 0.35; this.winding = false; this.cast = null; this.castTarget = null; }
    this.belief = { x: player.x, z: player.z };
    this.jumpy = 1;
    if (this.state !== 'alert') this.set('alert');
    return false;
  }

  // ---- the tick ---------------------------------------------------------
  update(dt, player, noise, enemies, lightMap) {
    if (this.dead) { this.deadT += dt; this.sync(dt); return null; }
    const f = this.floor;
    this.jumpy = Math.max(0, this.jumpy - dt * 0.08);

    // Statuses tick before anything decides anything, so a creature that
    // freezes this frame cannot also swing this frame. Bleed and burn are
    // returned as damage and applied here; dying to one counts as a kill, so
    // the body and its loot appear exactly as they would from a blow.
    const dot = this.st.update(dt);
    if (dot > 0 && !this.dead) {
      this.hp -= dot;
      if (this.hp <= 0) { this.dead = true; this.winding = false; if (this.st.has('bleed')) this.cause = 'bled out'; if (this.onDot) this.onDot(this); this.sync(dt); return null; }
    }
    if (this.st.has('stun') || this.st.has('freeze')) { this.winding = false; this.stun = Math.max(this.stun, dt); }

    if (this.sleepT > 0) { this.sleepT -= dt; this.aware = 0; this.seen = false; this.sync(dt); return null; }
    if (this.T.mimic && this.dormant) { this.sync(dt); return null; }   // a chest until it is searched or hit
    if (this.fuse > 0 && (this.fuse -= dt) <= 0) { this.blow(); return null; }   // the fuse burns whatever else it is doing (but not while asleep)
    if (this.foe && (this.foe.dead || this.foe.floor !== this.floor)) this.foe = null;
    if (this.rageT > 0 || this.foe) {
      if (this.stun > 0) { this.stun -= dt; this.sync(dt); return null; }
      return this.rageT > 0 ? this.updateRage(dt, noise) : this.fightOther(this.foe, dt, noise);
    }
    if (this.fleeT > 0 && this.stun <= 0) {             // a thief running off with your gold
      this.fleeT -= dt;
      if (this.fleeTo) this.goTo(this.fleeTo.x, this.fleeTo.z, 6.2, dt);
      if (this.fleeT <= 0) { this.aware = 0; this.belief = null; this.set('patrol'); }
      this.sync(dt); return null;
    }

    if (this.boss && this.dormant) {
      const d = Math.hypot(player.x - this.x, player.z - this.z);
      if (d >= TUNE.bossWake) { this.sync(dt); return null; }
      this.dormant = false; this.justWoke = true;
      this.belief = { x: player.x, z: player.z };
      this.set('alert');
      this.squad.call(this, player.x, player.z, f, enemies, true);
    }

    const { dist, dx, dz, los } = this.perceive(dt, player, lightMap);

    // noises the world made this frame
    if (this.state !== 'alert') {
      for (const n of noise.events) {
        if (n.src === this) continue;
        const nd = Math.hypot(n.x - this.x, n.z - this.z);
        const reach = n.r * this.T.hear * (hasLOS(f, this.x, this.z, n.x, n.z) ? 1 : HEAR_THROUGH_WALLS);   // as upgrades: the type's ears scale how far a sound carries (a book 2.5x, a skeleton is deaf)
        if (nd < reach) this.hear(n.x, n.z, clamp(0.4 + (1 - nd / reach) * 0.4, 0.4, 0.85) / this.T.hear);   // (hear() multiplies by T.hear again: undone here, the awareness a sound gives stays 0.4-0.85)
      }
    }

    // bodies on the floor are evidence
    if (this.state !== 'alert') {
      for (const c of this.squad.corpses) {
        if (Math.hypot(c.x - this.x, c.z - this.z) > TUNE.corpseAlarm) continue;
        if (!hasLOS(f, this.x, this.z, c.x, c.z)) continue;
        if (c.seenBy && c.seenBy.has(this)) continue;
        (c.seenBy = c.seenBy || new Set()).add(this);
        this.belief = { x: c.x, z: c.z };
        this.set('alert'); this.jumpy = 1;
        this.squad.call(this, c.x, c.z, f, enemies, true);
        if (typeof flash === 'function') flash('A guard has found a body.', 'bad');
      }
    }

    if (noise.prints && this.state !== 'alert') this.followPrints(noise);   // fresh footprints in the snow: investigate them, newest first
    // A wolf copies its handler: when the goblin goes alert the wolf is let off the leash and told where you are.
    const hd = this.handlerRef;
    if (hd && !hd.dead && hd.state === 'alert' && this.state !== 'alert') { this.belief = hd.belief ? { x: hd.belief.x, z: hd.belief.z } : { x: player.x, z: player.z }; this.aware = 1; }
    let attack = null;
    if (this.state !== 'alert' && this.aware >= 1) {
      this.set('alert');
      if (!this.T.fleer) this.squad.call(this, player.x, player.z, f, enemies, true);
      this.shouted = true;
    }
    if (this.state !== 'alert') this.shouted = false;
    if (this.stun > 0) { this.stun -= dt; this.winding = false; if (this.bs) bossStagger(this); this.sync(dt); return null; }   // a parried boss drops its move (js/boss.js)

    switch (this.state) {
      case 'post': {
        if (this.aware >= 0.3 && this.belief) { this.set('suspect'); break; }
        // a sentry scans a slow arc across its approach
        this.lookT += dt;
        this.yaw = this.post.yaw + Math.sin(this.lookT * 0.5) * 0.9;
        const back = Math.hypot(this.post.x - this.x, this.post.z - this.z);
        if (back > 0.6) this.goTo(this.post.x, this.post.z, SPEED.patrol, dt, enemies);
        break;
      }
      case 'patrol': {
        if (this.aware >= 0.3 && this.belief) { this.set('suspect'); break; }
        if (hd) {                                   // a wolf trots after its handler, and just waits if the handler is gone
          if (hd.dead) { this.lookAround(dt * 0.4); break; }
          if (Math.hypot(hd.x - this.x, hd.z - this.z) > 2.6) this.goTo(hd.x + 1.1, hd.z + 0.8, TUNE.patrolSpeed * 1.6, dt, enemies); else this.lookAround(dt * 0.4);
          break;
        }
        if (this.wait > 0) { this.wait -= dt; this.lookAround(dt * 0.4); break; }
        const p = this.route[this.ri];
        if (!p) { this.ri = 0; break; }
        if (this.goTo(p.x, p.z, SPEED.patrol, dt, enemies) < 0.8) {
          this.ri = (this.ri + 1) % this.route.length;
          // a guard stops at each waypoint (a seeded random wait, sometimes a long rest): upgrades' TUNE.patrolWait* / patrolRest*
          this.wait = gameRng() < TUNE.patrolRestChance ? TUNE.patrolRestMin + gameRng() * (TUNE.patrolRestMax - TUNE.patrolRestMin) : TUNE.patrolWaitMin + gameRng() * (TUNE.patrolWaitMax - TUNE.patrolWaitMin);
        }
        break;
      }
      case 'suspect': {
        // walks up to look, does not commit; if it finds nothing it shrugs
        if (!this.belief) { this.set(this.sentry ? 'post' : 'patrol'); break; }
        if (this.wait > 0) {
          this.wait -= dt; this.lookAround(dt);
          if (this.wait <= 0) { this.aware *= 0.3; this.belief = null; this.set(this.sentry ? 'post' : 'patrol'); }
          break;
        }
        if (this.goTo(this.belief.x, this.belief.z, SPEED.investigate, dt, enemies) < 1.0) this.wait = 2.5 + this.rng() * 2;
        if (this.aware > 0.75 && !this.shouted) {
          this.shouted = true;
          this.squad.call(this, this.belief.x, this.belief.z, f, enemies, false);
        }
        break;
      }
      case 'investigate': {
        if (!this.belief) { this.set('search'); break; }
        if (this.goTo(this.belief.x, this.belief.z, SPEED.search, dt, enemies) < 1.0) this.set('search');
        break;
      }
      case 'alert': {
        if (this.T.fleer) { this.updateFleer(dt, player); break; }
        if (this.T.bomb) { this.updateBomber(dt, dist, los, enemies); break; }
        // A boss hands the whole state off to its move list. It still had its
        // senses run above, so it sees and hears exactly as a guard does; what
        // changes is that it picks a named move out of its definition instead
        // of simply swinging.
        if (this.boss && this.def) { attack = bossUpdate(this, dt, player, noise, dist, los); break; }
        this.atkCd -= dt;
        // A boar paws the ground, then charges in a straight line (T.charge). It holds one of the squad's attack tokens like any other melee guard
        // before it winds up, but once it is running the charge is its own: a glued boar cannot charge.
        const C = this.st.has('stuck') ? null : this.T.charge;
        if (C && !this.winding) {
          if (this.chargeT > 0) {
            this.chargeT -= dt;
            const sp = C.speed * this.st.moveMul(), nx = this.x + this.cdx * sp * dt, nz = this.z + this.cdz * sp * dt;
            collider.props = this.floor.solids; collider.radius = this.r;
            if (!Player.prototype.blocked.call(collider, this.floor, nx, nz)) { this.x = nx; this.z = nz; this.walkT += sp * dt * 5; } else this.chargeT = 0;
            this.yaw = Math.atan2(-this.cdx, -this.cdz);
            if (Math.hypot(player.x - this.x, player.z - this.z) < 1.15) { this.chargeT = 0; this.atkCd = 1.8; this.zone = 'legs'; this.hitMul = C.dmgMul; attack = 'legs'; noise.emit(this.x, this.z, CLASH_R, this); }
            break;
          }
          if (this.chargeWind > 0) {
            this.chargeWind -= dt; this.yaw = turnToward(this.yaw, Math.atan2(-dx, -dz), 6 * dt);
            if (this.chargeWind <= 0) { this.cdx = dx / dist; this.cdz = dz / dist; this.chargeT = 1.1; }
            break;
          }
          if (this.seen && los && dist >= C.min && dist <= C.max && this.atkCd <= 0 && this.squad.engaged.includes(this)) { this.chargeWind = C.wind; break; }
        }
        if (this.winding) {
          this.windT += dt;
          if (this.windT < this.windTime) this.yaw = turnToward(this.yaw, Math.atan2(-dx, -dz), 4 * dt);
          if (this.windT >= this.windTime + STRIKE_T) {
            this.winding = false; this.atkCd = this.cooldown;
            noise.emit(this.x, this.z, CLASH_R, this);
            if (dist <= (this.spring ? MIMIC.springReach : this.reach + 0.5)) attack = this.zone;
            this.spring = false; this.windOvr = 0;
            this.strafe = this.rng() < 0.5 ? 1 : -1;      // reposition after every swing
            this.strafeT = 0.5;
          }
          break;
        }

        const pressing = this.boss || this.T.mimic || this.squad.engaged.includes(this);   // a mimic never leaves to circle
        if (!this.seen && this.confidence <= 0) this.lostT += dt;
        else this.lostT = Math.max(0, this.lostT - dt);

        // ---- things that shoot ---------------------------------------
        // An archer or a shaman does not want to be next to you. It holds a
        // band of distance, backing off when you close and stepping up when
        // you break away, and it only looses when it can actually see you.
        // It never takes a flank slot, so it is not competing with the melee
        // for a place in the ring - which is what makes a mixed room feel
        // like a fight on two fronts instead of a queue.
        const R = this.T.ranged;
        if (R && !this.stun) {
          this.castT = (this.castT || 0) - dt; this.healCd -= dt;
          // A shaman (R.healAt) heals a badly hurt ally in sight before it attacks: it stands and chants for R.healWind, then the ally gains R.healAmt.
          if (this.cast === 'heal') {
            const a = this.castTarget;
            if (a && !a.dead) this.yaw = turnToward(this.yaw, Math.atan2(-(a.x - this.x), -(a.z - this.z)), 5 * dt);
            this.castWind += dt;
            if (this.castWind >= R.healWind) {
              if (a && !a.dead) { a.hp = Math.min(a.maxHp, a.hp + R.healAmt); a.healFx = 0.7; noise.emit(this.x, this.z, 3, this); }
              this.healCd = R.healCd; this.castT = Math.max(this.castT, 1);
              this.cast = null; this.castTarget = null;
            }
            break;
          }
          if (R.healAt && this.healCd <= 0 && !this.casting) {
            const ally = nearestOther(this, Enemy.all, R.healR, o => o.boss || o.hp >= o.maxHp * R.healAt || !hasLOS(f, this.x, this.z, o.x, o.z));
            if (ally) { this.cast = 'heal'; this.castTarget = ally; this.castWind = 0; break; }
          }
          const tooClose = dist < R.min, tooFar = dist > R.max;
          this.yaw = turnToward(this.yaw, Math.atan2(-dx, -dz), TUNE.enemyTurnAlert * dt);
          if (tooFar) {
            const t = this.belief || { x: player.x, z: player.z };
            this.goTo(t.x, t.z, this.chase, dt, enemies);
          } else if (tooClose) {
            // Back away along the line to the player, never through a wall.
            const bx = this.x + (dx / dist) * -this.chase * dt, bz = this.z + (dz / dist) * -this.chase * dt;
            collider.props = this.floor.solids; collider.radius = this.r;
            if (!Player.prototype.blocked.call(collider, this.floor, bx, bz)) { this.x = bx; this.z = bz; this.walkT += this.chase * dt * 5; }
          }
          if (this.casting) {
            this.castWind += dt;
            if (this.castWind >= (R.wind || 0.8)) {
              this.casting = false;
              this.castT = R.cd || 2;
              if (los) this.shoot = { kind: R.kind, speed: R.speed || 20 };   // main.js reads and clears this
            }
          } else if (los && this.seen && !tooFar && this.castT <= 0) {
            this.casting = true; this.castWind = 0;
          }
          break;
        }

        if (pressing) {
          if (dist > this.reach * 0.85) {
            const t = this.belief || { x: player.x, z: player.z };
            this.goTo(t.x, t.z, this.chase, dt, enemies);
          } else {
            // in range: hold, face, and sidestep so a fight has movement in it
            this.yaw = turnToward(this.yaw, Math.atan2(-dx, -dz), TUNE.enemyTurnAlert * dt);
            this.strafeT -= dt;
            if (this.strafeT <= 0) { this.strafeT = 0.8 + this.rng(); this.strafe *= -1; }
            const px = -dz / dist, pz = dx / dist;
            const sp = SPEED.circle * 0.55 * this.strafe;
            const nx = this.x + px * sp * dt, nz = this.z + pz * sp * dt;
            collider.props = this.floor.solids; collider.radius = this.r;
            if (!Player.prototype.blocked.call(collider, this.floor, nx, nz)) { this.x = nx; this.z = nz; }
            this.walkT += Math.abs(sp) * dt * 5;
          }
          if (dist < this.reach && los && this.atkCd <= 0) { this.winding = true; this.windT = 0; this.zone = pickZone(this.T.zones, this.rng); this.windOvr = 0; this.spring = false; }   // (a parried spring leaves them set)
        } else {
          // circling: hold a flank slot and wait for a turn to come in
          const a = this.squad.slots.get(this) ?? Math.atan2(this.z - player.z, this.x - player.x);
          const tx = player.x + Math.cos(a) * TUNE.flankRadius;
          const tz = player.z + Math.sin(a) * TUNE.flankRadius;
          this.goTo(tx, tz, SPEED.circle, dt, enemies);
          this.yaw = turnToward(this.yaw, Math.atan2(-dx, -dz), TUNE.enemyTurnAlert * dt);
        }

        if (this.lostT > 2.6) { this.aware = 0.7; this.set('search'); }
        break;
      }
      case 'search': {
        this.searchT -= dt;
        if (this.searchT <= 0) {
          this.aware = 0; this.belief = null; this.jumpy = 0.4;
          this.set(this.sentry ? 'post' : 'patrol');
          break;
        }
        if (this.wait > 0) { this.wait -= dt; this.lookAround(dt); break; }
        if (!this.searchSpots.length) { this.buildSearchPlan(); if (!this.searchSpots.length) { this.searchT = 0; break; } }
        const s = this.searchSpots[0];
        if (this.goTo(s.x, s.z, SPEED.search, dt, enemies) < 1.0) { this.searchSpots.shift(); this.wait = 1.2 + this.rng(); }
        break;
      }
    }

    this.sync(dt);
    return attack;
  }

  // ---- bomb goblins ------------------------------------------------------
  // Rush where you were last seen and blow up on reaching you (or when the
  // fuse ends, see update).
  updateBomber(dt, dist, los, enemies) {
    if (this.seen && los && dist < BOMB.trigger) { this.blow(); return; }
    if (this.goTo(this.last.x, this.last.z, this.chase, dt, enemies) < 0.8 && !this.seen) this.lostT += dt;
    if (!this.seen) this.lostT += dt * 0.5;
    if (this.lostT > 3) { this.aware = 0.6; this.set('search'); }
  }

  // It goes off: no body, no loot and no XP. The blast is js/game/hazards.js.
  blow() {
    if (this.exploded || this.dead) return;
    this.exploded = this.dead = this.gone = this.corpseDone = true;
    this.winding = false; this.mesh.visible = false;
    if (Enemy.explode) Enemy.explode(this);
  }

  // ---- animation --------------------------------------------------------
  sync(dt, camera) {
    const m = this.mesh;
    m.position.set(this.x, this.boss ? this.alt || 0 : 0, this.z);   // alt: a flying boss's height
    m.rotation.y = this.yaw;

    if (this.dead && this.rig === 'quad') {   // an animal lies on its side: the whole fall is bone matrices (writeBones), the mesh itself stays upright
      m.rotation.x = m.rotation.z = 0; m.position.y = 0;
      this.markerAlpha = 0;
      this.writeBones(true, undefined, dt);
      return;
    }
    if (this.dead) {
      const k = this.rig === 'mimic' ? 0 : Math.min(1, this.deadT / 0.45);   // a dead chest does not topple
      m.rotation.z = 0;
      m.rotation.x = k * Math.PI / 2 * 0.98;
      m.position.y = k * 0.2 * this.scale;
      this.markerAlpha = 0;
      this.writeBones(true, undefined, dt);
      return;
    }

    const sw = Math.sin(this.walkT) * 0.6;
    let target = [0, 0, this.state === 'alert' ? 0.7 : sw * 0.8, -sw * 0.8, 0];
    let snap = false;
    if (this.stun > 0) target = [0.35, 0, -0.3, -0.3, 0];
    else if (this.winding) {
      const [A, B] = ATTACK_POSES[this.zone], w = this.windTime;
      if (this.windT < w) {
        const k = easeInOut(Math.min(1, this.windT / (w * 0.75)));
        target = A.map(v => v * k);
      } else {
        const s = 1 - Math.pow(1 - Math.min(1, (this.windT - w) / STRIKE_T), 2);
        target = A.map((v, i) => v + (B[i] - v) * s);
        snap = true;
      }
    }
    const e = snap ? 1 : 1 - Math.exp(-14 * dt);
    for (let i = 0; i < 5; i++) this.pose[i] += (target[i] - this.pose[i]) * e;

    this.legSwing = sw;
    // a drunk's roll (a bandit's `sway`): it steadies when it fights
    m.rotation.z = this.T.sway && !this.stun ? Math.sin(this.walkT * 0.5 + this.seed) * (this.state === 'alert' ? 0.04 : 0.1) : 0;
    this.hitT = Math.max(0, this.hitT - dt); this.healFx = Math.max(0, this.healFx - dt);
    const showMark = this.state !== 'patrol' && this.state !== 'post' || this.aware > 0.2;
    this.markerAlpha += ((showMark ? 1 : 0) - this.markerAlpha) * (1 - Math.exp(-9 * dt));
    this.writeBones(false, camera, dt);
  }

  // The co-op partner's held items (this.heldIn = { w: weapon id, t: its tier, s: shield tier or -1, zap: wand kind or '' }, this.hs = eased { block, low, draw } 0..1,
  // both set by js/net/coop.js). Bones 8-22 (HELD_BONE, js/model/creatures.js): a weapon in the right hand rides the right-arm bone (a swing carries it), a bow and the
  // shield are placed on the upper body and eased between rest and raised (an arm turned forward would turn them face-down), a wand rides the left-arm bone while zapping.
  // An item that is not held gets a zero-scale matrix. The matrices are written fresh every call, so a swap needs no rebuild.
  writeHeld(upper, B) {
    const hi = this.heldIn || HELD_NONE, k = this.hs, Z = HELD_BONE, tm = _hT, rm = _hR;
    for (let i = 8; i <= 22; i++) B[i].makeScale(0, 0, 0);
    const w = hi.w, bone = Z.weapon[w];
    if (bone && w === 'bow') {                         // off hand: hangs at the side, comes up in front to draw
      const d = k.draw;
      B[bone].copy(upper).multiply(tm.makeTranslation(-0.4 + 0.02 * d, 0.8 + 0.56 * d, -0.12 - 0.54 * d)).multiply(rm.makeRotationY(0.4 * (1 - d))); B[Z.acc[w]].copy(B[bone]);
    } else if (bone) {
      B[bone].copy(B[2]).multiply(tm.makeTranslation(0.37, 0.78, -0.02)).multiply(rm.makeRotationX(Math.PI + (HELD_TILT[w] || 0.55))); B[Z.acc[w]].copy(B[bone]);
    }
    if (hi.s >= 0 && w !== 'bow') {                    // shield: at the left side, raised in front for a block (low when guarding the legs)
      const bk = k.block, y = 0.95 + (1.2 - 0.95) * bk - 0.58 * k.low * bk;
      B[Z.shield].copy(upper).multiply(tm.makeTranslation(-0.54 + 0.42 * bk, y, -0.06 - 0.44 * bk)).multiply(rm.makeRotationY(0.5 - 0.45 * bk)).multiply(_hS); B[Z.face].copy(B[Z.shield]);
    }
    if (hi.zap) {                                      // the wand continues the raised left arm
      B[Z.wand].copy(B[3]).multiply(tm.makeTranslation(-0.37, 0.8, -0.02)).multiply(rm.makeRotationX(Math.PI)); B[Z.crystal].copy(B[Z.wand]); B[Z.halo].copy(B[Z.wand]);
    }
  }
  // Tints of the held bones: a weapon takes half of its tier colour (Rare and up), its gems the whole colour, the shield face the tier colour, the wand's crystal and halo the wand's own.
  tintHeld(tr, tg, tb, f) {
    const hi = this.heldIn || HELD_NONE, T = this.tints, Z = HELD_BONE, fl = f ? 0.55 : 1, e = f * 0.35;
    const col = t => { const h = (TIERS[t] || TIERS[0]).hex; return [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255]; };
    const set = (i, c, a = 0) => T[i].set(c[0] * tr, c[1] * tg * fl, c[2] * tb * fl, a + e);
    const tc = col(hi.t | 0), half = hi.t >= 2 ? tc.map(v => (1 + v) / 2) : [1, 1, 1];
    for (const w of HELD_WEAPONS) { set(Z.weapon[w], half); set(Z.acc[w], tc, 0.12); }
    set(Z.shield, [1, 1, 1]); set(Z.face, col(hi.s | 0));
    const wc = hi.zap && WANDS[hi.zap] ? WANDS[hi.zap].color : '#ffffff', wr = [1, 3, 5].map(i => parseInt(wc.slice(i, i + 2), 16) / 255);
    set(Z.wand, [1, 1, 1]); set(Z.crystal, wr, 0.7); set(Z.halo, wr, 0.5);
  }

  // Compose the seven bone matrices. Children are multiplied through on the
  // CPU because one matrix per vertex is all the shader needs.
  writeBones(dead, camera, dt = 0) {
    const B = this.bones, p = this.pose;
    const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    const pivot = (px, py, pz, rx, ry, rz) => {
      const m = T(px, py, pz);
      m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')));
      m.multiply(T(-px, -py, -pz));
      return m;
    };
    if (this.rig === 'quad') {
      // A four-legged gait is diagonal: front-left swings with back-right.
      // Getting that pairing right is most of what makes an animal look like
      // it is walking rather than hopping.
      const h = (this.body && this.body.height) || 0.9;
      const sw = dead ? 0 : (this.legSwing || 0);
      const bob = dead ? 0 : Math.sin(this.walkT * 2) * h * 0.022;
      // Dead: legs splay (front pair forward, back pair back, each a little different), then the whole animal rolls 90 degrees about its long axis
      // through the body centre and settles so its widest point rests on the floor. Bone matrices only: nothing sinks, nothing stands.
      const kd = dead ? Math.min(1, this.deadT / 0.45) : 0, ez = kd * kd * (3 - 2 * kd);
      const sp = dead ? (n => n * ez) : (() => 0);
      B[1].copy(T(0, bob, 0).multiply(pivot(0, h * 0.7, 0, dead ? 0 : p[0] * 0.25, 0, 0)));
      B[2].copy(T(0, bob, 0).multiply(pivot(0, h * 0.62, -h * 0.4,  sw + sp(0.55), 0, 0)));
      B[3].copy(T(0, bob, 0).multiply(pivot(0, h * 0.62, -h * 0.4, -sw + sp(0.25), 0, 0)));
      B[4].copy(T(0, bob, 0).multiply(pivot(0, h * 0.62,  h * 0.33, -sw - sp(0.4), 0, 0)));
      B[5].copy(T(0, bob, 0).multiply(pivot(0, h * 0.62,  h * 0.33,  sw - sp(0.7), 0, 0)));
      // The head drops and thrusts forward on a lunge, which is this body's
      // only way of telegraphing a bite.
      const lunge = this.winding ? Math.min(1, this.windT / Math.max(0.01, this.windTime)) : this.chargeWind > 0 ? 0.6 : 0;   // (a charging boar paws the ground: head down)
      B[6].copy(T(0, bob - lunge * h * 0.12, -lunge * h * 0.16).multiply(pivot(0, h * 0.8, 0, lunge * 0.5, 0, 0)));
      if (dead) {
        if (this.deadSide === undefined) {   // fall toward the side that has room: the legs end up on the local +x side when side = 1
          const s = (this.seed | 0) & 1 ? 1 : -1, L = 0.72 * h * this.scale, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
          collider.props = this.floor.solids; collider.radius = 0.2;
          this.deadSide = !colBlocked(this.floor, this.x + s * cy * L, this.z - s * sy * L) ? s : !colBlocked(this.floor, this.x - s * cy * L, this.z + s * sy * L) ? -s : s;
        }
        // c: the body centre standing; w: how far the widest point (the haunch) is out sideways. At roll angle a the lowest point of the standing shape is
        // w sin a + c cos a below the centre, so lifting the centre by exactly that keeps the animal on the floor at every step of the fall.
        const c = h * 0.72, w = h * 0.36, a = ez * Math.PI / 2;
        const root = T(0, w * Math.sin(a) + c * Math.cos(a), 0).multiply(new THREE.Matrix4().makeRotationZ(this.deadSide * a)).multiply(T(0, -c, 0));
        for (let i = 1; i <= 6; i++) B[i].premultiply(root);
      }
    } else if (this.rig === 'mimic') {
      // A positive lid angle lifts the front edge (hinge at the back, front is -z). lunge is along +z: back, then in.
      this.mt += dt;
      let lid = 0.35 + 0.07 * Math.sin(this.mt * 6), lunge = 0, snap = false;      // awake: the mouth gapes
      if (dead) lid = 1.0;
      else if (this.dormant) lid = 0.08 + 0.035 * Math.sin(this.mt * 2.1 + this.seed);   // the tell: ajar and breathing
      else if (this.stun > 0) lid = 0.15;
      else if (this.winding) {
        const w = this.windTime;
        if (this.windT < w) { const k = easeInOut(Math.min(1, this.windT / (w * 0.85))); lid = 0.35 + 0.85 * k; lunge = 0.12 * k; }
        else { lid = 0; lunge = -0.35; snap = true; }
      }
      const k = snap || dead || this.dormant ? 1 : 1 - Math.exp(-14 * dt);
      this.lid += (lid - this.lid) * k; this.lunge += (lunge - this.lunge) * k;
      const awake = dead || !this.dormant;
      B[1].makeTranslation(0, 0, this.lunge);
      B[2].copy(B[1]).multiply(pivot(0, 0.5, 0.325, this.lid, 0, 0));
      if (awake) { B[3].copy(B[2]); B[6].copy(B[1]); } else { B[3].makeScale(0, 0, 0); B[6].makeScale(0, 0, 0); }   // no teeth on a "chest"
      B[4].identity(); B[5].identity();
    } else if (this.rig === 'float') {
      // Nothing holds it up, so the bob is the whole performance: the body
      // rises and falls and the covers beat slightly out of phase with it.
      const t = this.walkT * 0.6 + this.seed * 0.01;
      const bob = dead ? -0.9 : Math.sin(t * 2.2) * 0.10;
      const beat = dead ? 0 : 0.5 + Math.sin(t * 3.4) * 0.45 + (this.winding ? 0.7 : 0);
      B[1].copy(T(0, bob, 0).multiply(pivot(0, 1.0, 0, Math.sin(t * 1.7) * 0.12, 0, Math.sin(t) * 0.1)));
      B[2].copy(T(0, bob, 0).multiply(pivot(-0.05, 1.0, 0, 0, -beat, 0)));
      B[3].copy(T(0, bob, 0).multiply(pivot(0.05, 1.0, 0, 0, beat, 0)));
      B[4].identity(); B[5].identity(); B[6].identity();
    } else if (this.rig === 'boss') {
      this.bt += dt;                                   // the model's own clock, so poses are deterministic under frameBody
      this.bm.pose(this, dt, B);                       // writes bone slots 1-6 and 8+ (js/model/bossmodels.js)
    } else {
      const upper = pivot(0, 0.7, 0, p[0], p[1], 0).multiply(T(0, -p[4], 0));
      B[1].copy(upper);
      B[2].copy(upper.clone().multiply(pivot(0.38, 1.38, 0, p[2], 0, 0)));
      B[3].copy(upper.clone().multiply(pivot(-0.38, 1.38, 0, p[3], 0, 0)));
      const sw = dead ? 0 : (this.legSwing || 0);
      B[4].copy(pivot(-0.15, 0.7, 0, sw, 0, 0));
      B[5].copy(pivot(0.15, 0.7, 0, -sw, 0, 0));
      B[6].copy(B[2]);                                 // weapon rides the right hand
      if (this.held) this.writeHeld(upper, B);
    }

    // the marker turns to face the camera and fades with certainty
    if (camera) {
      const want = Math.atan2(camera.position.x - this.x, camera.position.z - this.z) - this.yaw;
      B[7].copy(pivot(0, this.markerY || 2.2, 0, 0, want, 0));
    }
    // a faded marker is still drawn, as a black lozenge: over a "chest" that would give the mimic away
    if (this.markerAlpha < 0.02) B[7].makeScale(0, 0, 0);
    const alerted = this.state === 'alert';
    const col = alerted ? [1.0, 0.22, 0.18] : this.state === 'search' ? [1.0, 0.54, 0.16] : [1.0, 0.82, 0.22];
    const a = this.markerAlpha * (alerted ? 1 : 0.35 + 0.65 * this.aware);
    this.tints[7].set(col[0] * a, col[1] * a, col[2] * a, a);

    // hit flash rides on the tint of every body bone, no material swap
    // A bomb goblin about to go off flickers the same red (not a dead one: its fuse is frozen).
    const warn = !dead && this.fuse > 0 && this.fuse < BOMB.warn && ((this.fuse * 14) | 0) % 2 === 0;
    const f = this.hitT > 0 || warn ? 1 : 0;
    const nb = this.rig === 'boss' ? this.body.nb : 7;   // a boss body uses slots past 7 (7 stays the marker)
    const s = dead ? null : STATUS_TINT.find(t => this.st.has(t[0]));   // frozen, burning and the rest show on the body
    const [tr, tg, tb] = s ? s[1] : [1, 1, 1];
    const heal = !dead && this.healFx > 0 && !f && !s;                  // a shaman's heal washes the body green for a moment
    for (let i = 0; i < nb; i++) if (i !== 7) this.tints[i].set(heal ? 0.7 : tr, heal ? 1.6 : f ? tg * 0.55 : tg, heal ? 0.8 : f ? tb * 0.45 : tb, f * 0.35 + (heal ? 0.12 : 0));
    if (this.held && this.rig === 'biped') this.tintHeld(tr, tg, tb, f);
    // Aj's Bust: the goo coat lives on one spare bone (GOO_BONE), shrunk to nothing unless the creature is glued fast.
    if (this.gooOn) { if (!dead && this.st.has('stuck')) B[GOO_BONE].identity(); else B[GOO_BONE].makeScale(0, 0, 0); }
    // see-through: fade is the model's (the Lich's Bookmark), hide is the brush's (main.js updateBrush); the shader dithers the product
    if (this.mat) this.mat.uniforms.uOpacity.value = this.fade * this.hide;
  }
}

const STATUS_TINT = [['stuck', [1.5, 1.5, 1.4]], ['freeze', [0.5, 0.9, 1.7]], ['stun', [1.4, 1.35, 0.5]], ['burn', [1.7, 0.7, 0.3]],
                     ['cripple', [1.35, 0.85, 0.5]], ['bleed', [1.3, 0.6, 0.6]], ['slow', [0.65, 0.8, 1.35]]];
const collider = { radius: 0.42, props: [], mob: true };
const NO_ONE = [];     // shared empty list, so the default costs no allocation
// Anti-stuck helpers for goTo (allocation free), from upgrades. colBlocked: is a body at (x, z) in a wall or prop? (the shared collider's radius and props must be set)
const colBlocked = (fl, x, z) => Player.prototype.blocked.call(collider, fl, x, z);
// Glide round the round prop (or NPC) that blocks a step: the solid whose circle the step at (nx, nz) runs into most, then a step of `step` metres along its
// tangent (the side the heading leans to; head-on, the side it glided last time, e.slideSide), kept just outside the circle. Moves e and returns true, or false
// (a wall corner, nothing to glide on, or no free room). The shared collider's props and radius must be set.
function glideRound(e, fl, nx, nz, ux, uz, step) {
  const P = collider.props; let bi = -1, bp = 0;
  for (let i = 0; i < P.length; i++) {
    const s = P[i]; if (!(s.r > 0)) continue;
    const m = collider.radius + s.r, ex = nx - s.x, ez = nz - s.z, pen = m * m - (ex * ex + ez * ez);
    if (pen > bp) { bp = pen; bi = i; }
  }
  if (bi < 0) return false;
  const s = P[bi], m = collider.radius + s.r + 0.01, ex = e.x - s.x, ez = e.z - s.z, len = Math.hypot(ex, ez) || 1, tx = -ez / len, tz = ex / len, lean = ux * tx + uz * tz;
  let sign = lean > 0.15 ? 1 : lean < -0.15 ? -1 : e.slideSide;
  for (let k = 0; k < 2; k++, sign = -sign) {
    let px = e.x + tx * sign * step, pz = e.z + tz * sign * step;
    const dx = px - s.x, dz = pz - s.z, dd = Math.hypot(dx, dz) || 1;
    if (dd < m) { px = s.x + dx / dd * m; pz = s.z + dz / dd * m; }                  // stay on the surface, not inside it
    if (!colBlocked(fl, px, pz)) { e.x = px; e.z = pz; e.slideSide = sign; return true; }
  }
  return false;
}
const SPOT = { x: 0, z: 0 }, SPOT_R = [0.5, 1.0, 1.6];
// The free spot within 1.6 m of (x, z) that is closest to (gx, gz), into SPOT. false when there is none.
function freeSpot(fl, x, z, gx, gz) {
  let best = 1e9, found = false;
  for (let ri = 0; ri < 3; ri++) for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, cx = x + Math.cos(a) * SPOT_R[ri], cz = z + Math.sin(a) * SPOT_R[ri];
    if (colBlocked(fl, cx, cz)) continue;
    const d = (cx - gx) * (cx - gx) + (cz - gz) * (cz - gz) + ri * 0.5;   // (a nearer spot wins a tie)
    if (d < best) { best = d; SPOT.x = cx; SPOT.z = cz; found = true; }
  }
  return found;
}
const HELD_NONE = { w: '', t: 0, s: -1, zap: '' };                                    // nothing held (the avatar before the partner's first 'lk')
const HELD_TILT = { sword: 0.55, dagger: 0.7, mace: 0.5, spear: 1.25 };               // how far a held weapon's tip points forward of straight down the arm
const _hT = new THREE.Matrix4(), _hR = new THREE.Matrix4(), _hS = new THREE.Matrix4().makeScale(0.9, 0.9, 0.9);   // scratch for writeHeld; the shield is held a little smaller
const GOO_BONE = 47;  // the last of the 48 bone slots (js/gfx/shaders.js MAX_BONES): the stuck-goo coat. Bosses use 8 to ~20, creatures 1 to 7.

// Bodies are circles. After every guard has moved (and been steered apart by the squad: goTo's separation, flank slots), this is the hard pass that
// makes the result solid: overlapping living guards are pushed apart (half each) and guards are pushed out of the player. A guard that cannot give
// way (glued fast by Aj's Bust, a mimic standing in for its chest, or pinned against a wall) pushes the player instead. upgrades' separateBodies.
const LIVE = [], sepCol = { radius: 0.4, props: [], mob: true };
function separateBodies(enemies, player, floor) {
  sepCol.props = floor.solids;
  const free = (x, z, r) => { sepCol.radius = r; return !Player.prototype.blocked.call(sepCol, floor, x, z); };
  const live = LIVE; live.length = 0;
  for (let i = 0; i < enemies.length; i++) { const e = enemies[i]; if (!e.dead && !e.gone && !(e.alt > 1.2 && e.boss)) live.push(e); }   // (a flying boss up in the air is not in anyone's way)
  const fixed = e => e.st.has('stuck') || (e.T.mimic && e.dormant);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      let dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      const min = a.r + b.r;
      if (d >= min) continue;
      if (d < 1e-4) { const k = (i * 7 + j * 13) % 628 / 100; dx = Math.cos(k); dz = Math.sin(k); d = 1; }   // exactly stacked: split in a fixed direction
      else { dx /= d; dz /= d; }
      const fa = fixed(a), fb = fixed(b);
      if (fa && fb) continue;
      const push = (min - Math.min(d, min)) / (fa || fb ? 1 : 2);
      if (!fa && free(a.x - dx * push, a.z - dz * push, a.r)) { a.x -= dx * push; a.z -= dz * push; }
      if (!fb && free(b.x + dx * push, b.z + dz * push, b.r)) { b.x += dx * push; b.z += dz * push; }
    }
    for (const e of live) {
      let dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz);
      const min = e.r + player.radius;
      if (d >= min) continue;
      if (d < 1e-4) { dx = -Math.sin(player.yaw); dz = -Math.cos(player.yaw); d = 0; }   // dead centre: step the guard out in front
      else { dx /= d; dz /= d; }
      const push = min - d;
      if (!fixed(e) && free(e.x + dx * push, e.z + dz * push, e.r)) { e.x += dx * push; e.z += dz * push; }
      else if (!Player.wallHit(floor, player.x - dx * push, player.z - dz * push, player.radius)) { player.x -= dx * push; player.z -= dz * push; }
    }
  }
}
