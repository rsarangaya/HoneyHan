// ============================================================================
//  OPTIONAL ENCOUNTERS, in play: the mini-boss, the shrine, the wanted guard,
//  the sack thief, the prisoner and the recruit. Data, the per-stage roll and
//  the shrine's rules are in core/quests.js.
// ============================================================================

// A body you cannot walk through: guards read floor.solids, you read blockers.
function addSolid(s) { floor.solids.push(s); world.blockers.push(s); }
function removeSolid(s) {
  for (const list of [floor.solids, world.blockers]) { const i = list.indexOf(s); if (i >= 0) list.splice(i, 1); }
}
function removeNPC(n) {
  if (n.mesh.parent) n.mesh.parent.remove(n.mesh);
  const i = world.npcs.indexOf(n); if (i >= 0) world.npcs.splice(i, 1);
}

const WANTED_ROOMS = { generic: 'plain room', messhall: 'mess hall', storeroom: 'storeroom', barracks: 'barracks', library: 'library', shrine: 'shrine', brewery: 'brewery' };

// ---- the table of encounter types. weight: how often it is rolled. spawn(f): extra enemies, after assignEnemyTypes.
// build(f, ctx): runtime pieces once the floor's meshes exist. line(f): the one short line for the inventory screen ('' when done). ----
const QUEST_TYPES = {
  miniboss: {
    weight: 1,
    spawn(f) {
      const q = f.quest; q.name = makeRng(q.seed).pick(MINIBOSS_NAMES);
      f.enemies.push({ x: q.route[0].x, y: q.route[0].y, route: q.route, seed: q.seed, type: 'miniboss', mini: { name: q.name } });
    },
    build(f, ctx) {
      const e = ctx.enemies.find(en => en.spec.mini); if (!e) return;
      f.quest.boss = e;
    },
    line(f) {
      const q = f.quest; if (q.boss && q.boss.dead) return '';
      return `${q.name} waits in a locked room on this floor (${inv.has('key', q.lock) ? 'you have its key' : 'its key is in a chest'}).`;
    },
  },
  shrine: {
    weight: 1,
    spawn() {},
    build(f, ctx) {
      const a = f.quest.altar, o = ctx.decorObjs.find(d => d.kind === 'altar' && d.src.x === a.x && d.src.y === a.y); if (!o) return;
      f.quest.prop = { p: { kind: 'altar', x: a.x, y: a.y, opened: !!f.quest.used }, x: o.x, z: o.z, r: 0 };   // the altar's mesh is plain merged decor; this is just the spot you use
      ctx.propObjs.push(f.quest.prop);
    },
    line(f) { return f.quest.used ? '' : 'A shrine on this floor offers a bargain. Hold E at its altar; you may decline.'; },
  },
  // Wanted guard: a hooded defector stands in the start room (a body that is not in the enemy list, so it cannot be hit and guards ignore it).
  // Talk to it (hold E) for the target's name and room; kill the target any way you like and talk to it again for the reward.
  wanted: {
    weight: 1,
    spawn(f) {
      const q = f.quest; q.name = makeRng(q.seed).pick(MINIBOSS_NAMES);
      f.enemies.push({ x: q.route[0].x, y: q.route[0].y, route: q.route, seed: q.seed, type: 'wanted', mini: { name: q.name } });
    },
    build(f, ctx) {
      const q = f.quest, e = ctx.enemies.find(en => en.spec.mini); if (!e) return;
      q.boss = e;
      const n = makeNPC('defector', q.npc.x, q.npc.y, (q.seed ^ 0x6a09e) >>> 0, (f.start.x + 0.5) * TILE, (f.start.y + 0.5) * TILE);   // the quest-giver: posed once, never updated
      addSolid({ x: n.x, z: n.z, r: 0.45 });                                                // guards walk round it
      ctx.propObjs.push({ p: { kind: 'questnpc', x: q.npc.x, y: q.npc.y, opened: false }, x: n.x, z: n.z, r: 0.45 });
    },
    prompt(q) { return q.done ? 'Talk to the defector' : q.boss && q.boss.dead ? 'Claim your reward' : q.talked ? 'Talk to the defector' : 'Talk to the hooded stranger'; },
    talk(f) {
      const q = f.quest, room = WANTED_ROOMS[q.room] || 'room';
      if (q.done) { flash('"Thank you again. The dungeon is a little safer."'); return; }
      if (q.boss && q.boss.dead) {                                                                 // reward: rolled once from the quest seed, handed over when there is room
        const rng = makeRng((q.seed ^ 0x3a17) >>> 0), W = QUESTS.wanted;
        const d = q.reward || (q.reward = rng() < W.potionShare ? { type: 'potion', kind: rng.pick(W.potionKinds), n: W.potionN } : rollEquipment(effFloor(), rng, { minTier: W.gearMinTier, boost: floorNum >= 3 ? 1 : 0 }));
        const got = inv.add(d);
        if (!got) { flash('"Make room in your pack first."'); return; }
        q.done = true; flash(`"${q.name} is dead? Take this." You receive: ${got}.`); questXp(); return;
      }
      q.talked = true; discover('quest:wanted', 'Wanted guard');
      flash(`"Kill ${q.name}. He patrols the ${room}. Come back to me after."`);
    },
    line(f) {
      const q = f.quest, room = WANTED_ROOMS[q.room] || 'room';
      if (q.done) return '';
      if (q.boss && q.boss.dead) return `${q.name} is dead. Return to the defector near the start for your reward.`;
      return q.talked ? `Hunt ${q.name}, who patrols the ${room}. Then return to the defector near the start.` : 'A hooded defector near the start room has a request. Talk to it (hold E).';
    },
  },
  // Sneak thief chase: one thief with a loot sack wanders; see Enemy.updateFleer. The sack is the thief's corpse loot (rollLootBase).
  thief: {
    weight: 1,
    spawn(f) { const q = f.quest; f.enemies.push({ x: q.route[0].x, y: q.route[0].y, route: q.route, seed: q.seed, type: 'sackthief' }); },
    build(f, ctx) { f.quest.thief = ctx.enemies.find(en => en.type === 'sackthief') || null; },
    line(f) {
      const q = f.quest;
      if (q.gone || !q.thief || q.thief.dead) return '';
      return 'A thief with a loot sack lurks on this floor. Stab it unaware, or shoot it down before it reaches the stairs.';
    },
  },
  // Prisoner rescue: a captive in a locked cell (gen.js), one extra guard on the approach. The cell key is carried by another guard (spec.carry: it hangs on
  // its belt and is in its corpse's loot) or, if there is none, lies in a chest. Unlocking the door frees the prisoner (prisonerFree): it walks to the stairs and
  // is gone. The run remembers it (prisonerRun), and the safe room after the boss holds it again (prisonerSafeBuild), where hold E pays the reward (prisonerTalk).
  prisoner: {
    weight: 1,
    spawn(f) {
      const q = f.quest, rng = makeRng((q.seed ^ 0x4b3d1) >>> 0), key = { type: 'key', lock: q.lock, label: (f.doors.find(d => d.lock === q.lock) || { keyLabel: LOCKED_ROOMS.cell.key }).keyLabel };
      const cands = f.enemies.filter(e => !e.boss && !e.qguard && !CARRY_NO.has(e.type) && !CARRY_SOFT.has(e.type));
      const chest = q.holder && f.props.find(p => p.kind === 'chest' && p.x === q.holder.x && p.y === q.holder.y);
      if (cands.length) { rng.pick(cands).carry = key; q.keyOn = 'guard'; }
      else if (chest) { chest.extra = [...(chest.extra || []), key]; chest.holdsKey = true; q.keyOn = 'chest'; }
      else {                                                                                // no other guard and no chest: the patrol (or any guard that leaves a body) carries it
        const last = f.enemies.find(e => e.qguard && !CARRY_NO.has(e.type) && !CARRY_SOFT.has(e.type)) || f.enemies.find(e => !e.boss && !CARRY_NO.has(e.type));
        if (last) { last.carry = key; q.keyOn = 'guard'; }
      }
    },
    build(f, ctx) {
      const q = f.quest, T = TILE, n = makeNPC('prisoner', q.npc.x, q.npc.y, (q.seed ^ 0x51ed) >>> 0, (q.door.x + 0.5) * T, (q.door.y + 0.5) * T);   // posed once, not updated until freed
      const sol = { x: n.x, z: n.z, r: 0.45 }, o = { p: { kind: 'decor', opened: true, x: q.npc.x, y: q.npc.y }, x: n.x, z: n.z, r: 0.45 };
      addSolid(sol); ctx.propObjs.push(o);                                            // a body you cannot walk through, until it is freed
      q.cell = { e: n, o, sol };
    },
    line(f) {
      const q = f.quest;
      if (q.freed) return prisonerRun && !prisonerRun.paid ? 'You freed the prisoner. Meet them in the safe room after the boss.' : '';
      return inv.has('key', q.lock) ? 'You have the cell key. Unlock the cell to free the prisoner.' : `A prisoner is locked in a cell on this floor. Find the cell key (${q.keyOn === 'chest' ? 'it is in a chest' : 'a guard carries it'}).`;
    },
  },
};
// Ally recruit: a wounded adventurer or goblin defector waits in an ordinary room (gen.js). Hold E: the ask is a Healing Potion or gold. Then it is a live creature
// (allyRun, driven by allyStep below once a frame, and only while it exists): it follows, fights enemies that are alerted, and rests in the safe room.
QUEST_TYPES.ally = {
  weight: 1,
  spawn() {},
  build(f, ctx) {
    const q = f.quest, rng = makeRng((q.seed ^ 0xa11e5) >>> 0), gob = rng() < 0.5, T = TILE;
    q.ask = rng() < QUESTS.ally.potionShare ? 'potion' : 'gold';
    const n = makeNPC('ally', q.npc.x, q.npc.y, (q.seed ^ 0x51ed) >>> 0, (f.start.x + 0.5) * T, (f.start.y + 0.5) * T, { skin: gob ? 0x7a9a4a : 0xd0a888 });   // allyStep drives it after the recruit
    const sol = { x: n.x, z: n.z, r: 0.45 }, o = { p: { kind: 'questnpc', who: 'ally', x: q.npc.x, y: q.npc.y, opened: false, ally: null }, x: n.x, z: n.z, r: 0.45 };
    addSolid(sol); ctx.propObjs.push(o);
    if (allyRun && allyRun.recruited && allyRun.mode !== 'gone' && allyRun.mode !== 'safe') { allyRun.mode = 'gone'; allyRun.carry = false; allyRun.o.p.opened = true; Enemy.ally = null; removeNPC(allyRun.e); }   // one ally per stage: an earlier stage's recruit leaves when a new one is met
    allyRun = { depth: effFloor() - floorNum, e: n, f, n: floorNum, o, sol, name: gob ? 'goblin defector' : 'wounded adventurer', ask: q.ask, price: QUESTS.ally.goldBase + QUESTS.ally.goldPerFloor * floorNum,
      recruited: false, mode: 'idle', dist: null, ptile: -1, re: 0, think: 0, nz: 0, walk: false, foeE: null, fightT: 0, carry: false, dying: false, reward: null };
    q.ally = allyRun; o.p.ally = allyRun;                                                    // the prop keeps its own ally: allyRun is replaced by the next stage's recruit
  },
  line() { return ''; },                                                                     // allyLine (the run-level line) covers it on every floor
};
// The run's one ally: { e: its Enemy, f/n: the floor it is on, o: its prop (the Hold E target), mode: 'idle' (not recruited) | 'follow' | 'wait' | 'safe' | 'gone' }.
let allyRun = null;
const allyAlive = A => A && A.recruited && A.mode !== 'gone' && !A.e.dead;
function allyReset() { allyRun = null; Enemy.ally = null; }                                // a fresh run or a dev floor jump
const allyPotion = () => inv.pack.find(i => i.type === 'potion' && i.kind === 'heal');
function allyPrompt(A) {
  if (!A.recruited) return A.ask === 'potion' ? `Recruit the ${A.name}: heal it with a Healing Potion${allyPotion() ? '' : ' (you have none)'}` : `Hire the ${A.name} for ${A.price} gold${inv.gold >= A.price ? '' : ' (you cannot afford it)'}`;
  return A.mode === 'safe' ? "Take your ally's thank-you gift" : A.mode === 'wait' ? 'Tell your ally to follow' : 'Tell your ally to wait';
}
function allyTalk(A) {
  if (!A || A.mode === 'gone' || A.e.dead) return;
  if (!A.recruited) {
    if (A.ask === 'potion') {
      const it = allyPotion(); if (!it) { flash('"A Healing Potion would save me... but you have none."'); return; }
      if (--it.n <= 0) inv.remove(it);
    } else {
      if (inv.gold < A.price) { flash(`"I need ${A.price} gold. You only have ${inv.gold}."`); return; }
      inv.gold -= A.price;
    }
    A.recruited = true; A.mode = 'follow'; A.ptile = -1; A.think = 0;
    removeSolid(A.sol);
    A.dist = new Int32Array(A.f.w * A.f.h);                                                  // the follow path's distance field: one buffer per floor it walks
    Enemy.ally = A.e; discover('quest:ally', 'Ally recruit'); if (coop.on) coop.recruited();   // the partner sees the NPC go (js/net/coop.js coopAllyTaken)
    flash(`"Thank you. I will fight beside you." The ${A.name} joins you (hold E on it to make it wait).`); addLog(`The ${A.name} joined you.`, '#7ad8ff');
    return;
  }
  if (A.mode === 'safe') { allyReward(A); return; }
  A.mode = A.mode === 'wait' ? 'follow' : 'wait'; A.walk = false;
  flash(A.mode === 'wait' ? 'Your ally waits here.' : 'Your ally follows you.');
}
// After the boss: the thank-you, rolled once from the run seed. Needs room in the pack for gear. Then the ally leaves.
function allyReward(A) {
  const P = QUESTS.ally;
  if (!A.reward) {
    const rng = makeRng((stageSeed ^ 0xa11e5) >>> 0);
    A.reward = rng() < P.rewardGearShare ? rollEquipment(A.n + (A.depth | 0), rng, { minTier: P.gearMinTier, boost: A.n >= 3 ? 1 : 0 }) : { type: 'gold', n: rng.int(P.goldMin, P.goldMax) + P.rewardGoldPerFloor * A.n };   // A.depth: the stage's extra loot depth
  }
  const got = inv.add(A.reward);
  if (!got) { flash('"Make room in your pack first."'); return; }
  flash(`"We made it. Take this, and farewell." You receive: ${got}.`); questXp();
  A.mode = 'gone'; A.o.p.opened = true; Enemy.ally = null;
  const j = propObjs.indexOf(A.o); if (j >= 0) propObjs.splice(j, 1);
  removeNPC(A.e);
}
function allyLine(f) {
  const A = allyRun; if (!A || A.mode === 'gone' || A.e.dead) return '';
  if (!A.recruited) return A.f === f ? `A ${A.name} waits in a room on this floor. Hold E on it: ${A.ask === 'potion' ? 'heal it with a Healing Potion from your pack' : `hire it for ${A.price} gold`}. It will follow and fight beside you.` : '';
  if (A.mode === 'safe') return 'Your ally rests in the safe room. Hold E on it for its thank-you gift.';
  const hp = `${Math.ceil(A.e.hp)}/${Math.ceil(A.e.maxHp)} HP`;
  return A.mode === 'wait' ? (A.n === floorNum ? `Your ally (${hp}) waits here. Hold E on it to make it follow.` : `Your ally waits on floor ${A.n}.`) : `Your ally (${hp}) follows you. Hold E on it to make it wait.`;
}
// A Healing Potion you drank heals the ally too, if it is within healR m (called from Inventory.drink).
function allyHeal() {
  const A = allyRun, P = QUESTS.ally; if (!allyAlive(A) || A.n !== floorNum) return;
  const e = A.e; if (e.hp >= e.maxHp || Math.hypot(e.x - player.x, e.z - player.z) > P.healR) return;
  e.hp = Math.min(e.maxHp, e.hp + P.healAmt); e.healFx = 0.7; flash('Your ally is healed too.');
}
// Taking stairs (main.js changeFloor): a following ally within bringR comes along; otherwise it waits where it is. allyDepart runs before the floor is saved, allyArrive once the new one is built.
function allyDepart() {
  const A = allyRun; if (!allyAlive(A) || A.n !== floorNum || A.f !== floor) return;
  const e = A.e; for (const c of enemies) if (c.foe === e) c.foe = null;
  A.foeE = null; e.winding = false; A.carry = A.mode === 'follow' && Math.hypot(e.x - player.x, e.z - player.z) <= QUESTS.ally.bringR;
  if (!A.carry) { if (A.mode === 'follow') { A.mode = 'wait'; addLog('Your ally was too far behind and waits on this floor.', '#7ad8ff'); } return; }
  removeNPC(e);
  const j = propObjs.indexOf(A.o); if (j >= 0) propObjs.splice(j, 1);
}
function allyArrive() {
  const A = allyRun; if (!A || !A.carry) return;
  A.carry = false;
  const e = A.e, p = nearPoint(floor, player.tileX, player.tileY, 1);
  e.x = (p.x + 0.5) * TILE; e.z = (p.y + 0.5) * TILE; e.floor = floor; e.winding = false; e.atkCd = 0;
  A.f = floor; A.n = floorNum; A.dist = new Int32Array(floor.w * floor.h); A.ptile = -1; A.walk = false; A.foeE = null;
  world.group.add(e.mesh); world.npcs.push(e); e.mesh.visible = true; stage.setLightMap(world.lightMap); propObjs.push(A.o); e.sync(0.016);
}
// The think tick (every QUESTS.ally.think s, one pass over the floor's enemies): who the ally fights, who has noticed it, and which alerted guards turn on it instead of you.
function allyThink(A, dp) {
  const e = A.e, P = QUESTS.ally, f = A.f, quiet = A.mode === 'wait' || player.crouching, fighting = A.fightT > 0, far = dp > P.leash;
  let best = null, bd = P.foeR;
  for (const c of enemies) {
    if (c.dead || c.dormant || c.sleepT > 0 || c.T.mimic || c.T.fleer) continue;   // the boss can be fought by the ally but never takes a foe lock (its own logic stays)
    const cx = c.x - e.x, cz = c.z - e.z, cd = Math.hypot(cx, cz);
    if (c.foe === e && cd > P.foeR + 2) c.foe = null;
    if (cd > P.foeR || !hasLOS(f, e.x, e.z, c.x, c.z)) continue;
    if (c.state === 'alert') {
      const cp = Math.hypot(c.x - player.x, c.z - player.z);
      if (!c.boss && !c.T.ranged && !c.T.bomb && c.rageT <= 0) { if (cd < cp - 0.5 || !c.seen) c.foe = e; else if (c.foe === e && cp < cd) c.foe = null; }   // it fights whoever is nearer (or whoever it can see)
      if (!far && cd < bd && (!quiet || c.foe === e || cd < 3)) { best = c; bd = cd; }
    } else if (!c.foe) {                                                                     // unaware: it may notice the ally; it only turns alerted if it sees it fight
      const range = P.seeR * c.T.vis * (quiet ? 0.5 : 1);
      if (cd < range && (cx * Math.sin(c.yaw) + cz * Math.cos(c.yaw)) / cd > 0.5) {
        c.belief = { x: e.x, z: e.z };
        if (fighting) c.set('alert');                                                      // it saw the ally fight: alerted at once (a raised awareness would decay before its next update)
        else c.aware = Math.min(0.9, c.aware + 0.45);
      }
    }
  }
  A.foeE = best;
}
// One frame of the ally (main.js calls it every frame; it returns at once unless a recruited ally is alive on this floor).
function allyStep(dt, noise) {
  const A = allyRun; if (!A || !A.recruited || A.mode === 'gone' || A.n !== floorNum || A.f !== floor) return;
  const e = A.e, P = QUESTS.ally, f = floor, T = TILE;
  if (e.dead) {                                                                              // it falls: its gear is left on the body and it is gone
    if (!A.dying) {
      A.dying = true; Enemy.ally = null; A.foeE = null;
      removeSolid(A.sol); A.o.p = { kind: 'corpse', x: Math.floor(e.x / T), y: Math.floor(e.z / T), opened: false, seed: e.seed, left: e.gear.map(g => ({ ...g })) }; A.o.r = 0;
      for (const c of enemies) if (c.foe === e) c.foe = null;
      flash('Your ally has fallen.'); addLog('Your ally fell. It left its gear.', '#ff6a6a');
    }
    e.deadT += dt; e.sync(dt);
    if (e.deadT > 1) A.mode = 'gone';
    return;
  }
  { const bl = e.st.update(dt); if (bl > 0) { e.hp -= bl; if (e.hp <= 0) { e.dead = true; return; } } }   // its own statuses run out (bleed from thorns or a dart, slow, daze)
  if (A.mode === 'safe') return;                                                             // resting
  if (inSafe) {                                                                              // you reached the safe room: it rests by the stairs
    const ok = (x, y) => f.tiles[y * f.w + x] === T_FLOOR && !f.blocked[y * f.w + x];
    const sp = [[-2, 1], [-2, 0], [-3, 1], [-1, 1]].map(([dx, dy]) => ({ x: f.stairs.x + dx, y: f.stairs.y + dy })).find(s => ok(s.x, s.y)) || nearPoint(f, f.stairs.x, f.stairs.y, 2);
    e.x = (sp.x + 0.5) * T; e.z = (sp.y + 0.5) * T; e.winding = false; e.set('patrol'); e.yaw = Math.atan2(-(player.x - e.x), -(player.z - e.z));
    for (const c of enemies) if (c.foe === e) c.foe = null;
    A.mode = 'safe'; A.foeE = null; A.o.x = e.x; A.o.z = e.z; A.o.p.x = sp.x; A.o.p.y = sp.y; e.sync(0.016);
    flash('Your ally rests. Hold E on it for its thank-you.'); return;
  }
  const dx = player.x - e.x, dz = player.z - e.z, d = Math.hypot(dx, dz), quiet = A.mode === 'wait' || player.crouching;
  A.fightT -= dt;
  if ((A.think -= dt) <= 0) { A.think = P.think; allyThink(A, d); }
  if (e.stun > 0) { e.stun -= dt; e.winding = false; e.sync(dt); return; }
  const t = A.foeE;
  if (t && !t.dead) {                                                                        // melee with the guard's own rules (Enemy.fightOther)
    if (Math.hypot(t.x - e.x, t.z - e.z) < 5) { if (A.fightT <= 0) A.think = 0; A.fightT = 1.5; }   // a fight just broke out: look around for watchers on the very next frame
    e.state = 'alert'; e.fightOther(t, dt, noise);
  } else {
    A.foeE = null; e.state = 'patrol'; e.aware = 0; e.winding = false;
    let step = 0;
    if (A.mode === 'follow') {
      if (!A.walk && d > P.followMax) A.walk = true; else if (A.walk && d < P.followMin) A.walk = false;
      if (A.walk) {
        const tx = player.tileX, ty = player.tileY, pt = ty * f.w + tx;
        if (pt !== A.ptile && (A.re -= dt) <= 0) { A.re = P.think; A.ptile = pt; floodDist(f, tx, ty, A.dist); }   // re-plan: one flood from your tile when you changed tile (preallocated buffer)
        let gx = player.x, gz = player.z;
        const ex = Math.floor(e.x / T), ez = Math.floor(e.z / T), di = A.dist[ez * f.w + ex];
        if (di > 1 && A.ptile === pt) for (let k = 0; k < 4; k++) {                            // the neighbour one step nearer you
          const nx = ex + (k === 0 ? 1 : k === 1 ? -1 : 0), nz = ez + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (A.dist[nz * f.w + nx] === di - 1) { gx = (nx + 0.5) * T; gz = (nz + 0.5) * T; break; }
        }
        step = allyMove(A, gx, gz, (d > 8 ? P.catchUp : P.speed) * (quiet ? 0.6 : 1), dt);
      } else if (d < 1.6) step = allyMove(A, e.x - dx, e.z - dz, P.speed * 0.8, dt);          // gives way: steps back out of your path
      else e.yaw = turnToward(e.yaw, Math.atan2(-dx, -dz), 3 * dt);
    } else if (d < 1.2) step = allyMove(A, e.x - dx, e.z - dz, P.speed * 0.8, dt);
    if (step > 0 && !quiet && (A.nz -= dt) <= 0) { A.nz = 0.6; noise.emit(e.x, e.z, P.noise, e); }   // a walking noise (like yours), none when sneaking or waiting
    e.sync(dt);
  }
  A.o.x = e.x; A.o.z = e.z; A.o.p.x = Math.floor(e.x / T); A.o.p.y = Math.floor(e.z / T);   // the Hold E target and the minimap dot follow it
}
// Walk toward a point with prop collision (slide along an axis, snap to the tile centre if stuck). Returns the metres moved.
function allyMove(A, gx, gz, speed, dt) {
  const e = A.e, F = A.f, T = TILE, dx = gx - e.x, dz = gz - e.z, d = Math.hypot(dx, dz) || 1, step = Math.min(speed * e.st.moveMul() * dt, d), nx = e.x + dx / d * step, nz = e.z + dz / d * step, ox = e.x, oz = e.z;
  collider.props = F.solids;
  if (!Player.prototype.blocked.call(collider, F, nx, e.z)) e.x = nx;
  if (!Player.prototype.blocked.call(collider, F, e.x, nz)) e.z = nz;
  if (step > 0.005 && Math.hypot(e.x - ox, e.z - oz) < step * 0.3) { if ((e.stuckT += dt) > 1) { e.x = (Math.floor(e.x / T) + 0.5) * T; e.z = (Math.floor(e.z / T) + 0.5) * T; e.stuckT = 0; A.ptile = -1; } } else e.stuckT = 0;
  e.yaw = turnToward(e.yaw, Math.atan2(-dx, -dz), 8 * dt); e.walkT += step * 5;
  return step;
}
const CARRY_NO = new Set(['bomber', 'mimic', 'sackthief']);                                 // never the cell key: they leave no lootable body (a bomb goblin blows itself up, a thief may escape)
const CARRY_SOFT = new Set(['wolf', 'rat']);                                                // animals: only if nothing else can
// Run-level prisoner state, so it survives floor changes: { floor: the floor it was freed on, paid, reward }. prisonerWalk: the one prisoner on its way to the stairs.
let prisonerRun = null, prisonerWalk = null;
// Door unlocked: the cell frees its captive. The distance field to the stairs is built once (shared queue, one buffer for the run); the walk then only reads it.
function prisonerFree() {
  const f = floor, q = f.quest; if (!q || q.type !== 'prisoner' || q.freed) return;
  const c = q.cell, P = QUESTS.prisoner, sp = nearPoint(f, f.stairs.x, f.stairs.y, 0), dist = new Int32Array(f.w * f.h);
  q.freed = true; c.o.r = 0;
  prisonerRun = prisonerRun || { floor: effFloor(), paid: false, reward: null };   // one per stage (main.js keeps one per stage)
  removeSolid(c.sol);
  const j = propObjs.indexOf(c.o); if (j >= 0) propObjs.splice(j, 1);                       // no longer something to interact with
  c.e.yaw = Math.atan2(-(player.x - c.e.x), -(player.z - c.e.z)); c.e.mesh.visible = true; c.e.sync(0.016);
  floodDist(f, sp.x, sp.y, dist);
  if (dist[Math.floor(c.e.z / TILE) * f.w + Math.floor(c.e.x / TILE)] < 0) {                // no way to the stairs: it waits in the cell (the reward is still due)
    console.warn('prisoner: no path from the cell to the stairs'); addLog('The prisoner is free, but cannot reach the stairs and waits here.', '#9ad8ff');
  } else prisonerWalk = { e: c.e, f, dist, wait: P.wait, re: 0, gx: c.e.x, gz: c.e.z };
  discover('quest:prisoner', 'Prisoner rescue');
  flash('"You freed me! Thank you! I will wait for you beyond the boss."'); addLog('The prisoner is free. It will meet you in the safe room after the boss.', '#9ad8ff');
}
// One step of the walk (main.js calls it only while prisonerWalk is set): re-plan from the distance field when it reaches its waypoint or every P.think seconds
// (4 array reads), then walk straight to the next tile's centre. Reaching the tile beside the stairs ends it.
function prisonerStep(dt) {
  const w = prisonerWalk, e = w.e, F = w.f, T = TILE, P = QUESTS.prisoner;
  if (w.wait > 0) { w.wait -= dt; return; }
  let dx = w.gx - e.x, dz = w.gz - e.z;
  if ((w.re -= dt) <= 0 || dx * dx + dz * dz < 0.04) {
    w.re = P.think;
    const tx = Math.floor(e.x / T), ty = Math.floor(e.z / T), d = w.dist[ty * F.w + tx];
    if (d < 0) { console.warn('prisoner: lost its path'); prisonerWalk = null; return; }
    if (d === 0) { e.mesh.visible = false; prisonerWalk = null; if (F === floor) addLog('The prisoner slips down the stairs.', '#9ad8ff'); return; }   // hidden, not removed: the floor's group is disposed whole
    for (let k = 0; k < 4; k++) {
      const nx = tx + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = ty + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (w.dist[ny * F.w + nx] === d - 1) { w.gx = (nx + 0.5) * T; w.gz = (ny + 0.5) * T; break; }
    }
    dx = w.gx - e.x; dz = w.gz - e.z;
  }
  const d = Math.hypot(dx, dz) || 1, step = Math.min(P.speed * dt, d);
  const nx = e.x + dx / d * step, nz = e.z + dz / d * step, ox = e.x, oz = e.z;
  collider.props = F.solids;                                                                 // steer round props like every other mover; slide along one axis, snap to the tile centre if stuck
  if (!Player.prototype.blocked.call(collider, F, nx, e.z)) e.x = nx;
  if (!Player.prototype.blocked.call(collider, F, e.x, nz)) e.z = nz;
  if (step > 0.005 && Math.hypot(e.x - ox, e.z - oz) < step * 0.3) { if ((e.stuckT += dt) > 1) { e.x = (Math.floor(e.x / T) + 0.5) * T; e.z = (Math.floor(e.z / T) + 0.5) * T; e.stuckT = 0; w.re = 0; } } else e.stuckT = 0;
  e.yaw = turnToward(e.yaw, Math.atan2(-dx, -dz), 8 * dt); e.walkT += step * 5; e.sync(dt);
}
// After the boss: the freed prisoner stands in the safe room, by the stairs (called from questBuild on the boss floor).
function prisonerSafeBuild(f, ctx) {
  const x = f.stairs.x + 2, y = f.stairs.y + 1, d = f.safe.door, T = TILE;
  f.prisonerRun = prisonerRun;
  const n = makeNPC('prisoner', x, y, (stageSeed ^ 0x51ed) >>> 0, (d.x + 0.5) * T, (d.y + 0.5) * T);
  addSolid({ x: n.x, z: n.z, r: 0.45 });
  ctx.propObjs.push({ p: { kind: 'questnpc', who: 'prisoner', x, y, opened: false, run: prisonerRun }, x: n.x, z: n.z, r: 0.45 });
}
// Hold E on it: the reward, rolled once from the run seed (the kind by weight, the gear scaled by the floor it was freed on). Needs room in the pack for gear or potions.
function prisonerTalk(o) {
  const R = o.p.run || prisonerRun, P = QUESTS.prisoner; if (!R || R.paid) return;
  if (!R.reward) {
    const rng = makeRng((stageSeed ^ 0x7e55) >>> 0), k = weightedIndex(rng, [P.gearWeight, P.potionWeight, P.goldWeight]);
    R.reward = k === 0 ? rollEquipment(R.floor, rng, { minTier: P.gearMinTier, boost: R.floor >= 3 ? 1 : 0 }) : k === 1 ? { type: 'potion', kind: rng.pick(P.potionKinds), n: P.potionN } : { type: 'gold', n: rng.int(P.goldMin, P.goldMax) + P.goldPerFloor * R.floor };
  }
  const got = inv.add(R.reward);
  if (!got) { flash('"Make room in your pack first."'); return; }
  R.paid = true; o.p.opened = true;                                                          // done: no more prompt
  flash(`"You saved me. Take this." You receive: ${got}.`); questXp();
}
// The Hold E label and the talk action of a quest NPC (main.js: targetInfo, finishSearch): the wanted guard's quest-giver, or the freed prisoner in the safe room.
const questPrompt = (f, o) => o && o.p.who === 'ally' ? allyPrompt(o.p.ally || allyRun) : o && o.p.who === 'prisoner' ? 'Take the prisoner\'s reward' : f.quest && f.quest.type === 'wanted' ? QUEST_TYPES.wanted.prompt(f.quest) : 'Talk';
function questTalk(o) {
  player.keys[KEYS.interact] = false;                                                              // one talk per press, not one every hold
  if (o && o.p.who === 'ally') { allyTalk(o.p.ally || allyRun); return; }
  if (o && o.p.who === 'prisoner') { prisonerTalk(o); return; }
  if (floor.quest && QUEST_TYPES[floor.quest.type].talk) QUEST_TYPES[floor.quest.type].talk(floor);
}
// A sack thief reached the stairs while running (main.js wires this to Enemy.escaped): it is gone, and so is the sack.
function questThiefEscaped(e) {
  e.escaped = e.dead = e.corpseDone = true; e.winding = false; e.gone = true; e.mesh.visible = false;   // (escaped/corpseDone: upgrades' Enemy.escape(), as the co-op host's 'ed' message already sets them)
  if (floor.quest && floor.quest.thief === e) floor.quest.gone = true;
  discover('quest:thief', 'Sneak thief chase'); flash('The sack thief escapes down the stairs with its loot!');
}

const questSpawn = f => { if (f.quest) QUEST_TYPES[f.quest.type].spawn(f); };               // after assignEnemyTypes
const questBuild = (f, ctx) => { if (f.quest) QUEST_TYPES[f.quest.type].build(f, ctx); if (f.safe && prisonerRun) prisonerSafeBuild(f, ctx); };   // after the floor's meshes and enemies exist
const questLine = f => [f.quest ? QUEST_TYPES[f.quest.type].line(f) : f.safe && f.prisonerRun && !f.prisonerRun.paid ? 'The prisoner you freed waits in the safe room beyond the boss (hold E to talk).' : '', allyLine(f)].filter(Boolean).join(' ');   // the inventory screen's line
function questDoorOpened(o) {                                                               // a quest room's door was unlocked
  if (o.p.room === 'cell') { prisonerFree(); return; }
  if (o.p.room !== 'lair' || !floor.quest) return;
  discover('quest:lair', 'Locked mini-boss room');
  addLog(`${floor.quest.name} is in there.`, '#ff9a6a');
}

