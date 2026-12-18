// ============================================================================
//  HOLD-TO-USE: searching, doors, locked and trapped chests, the merchant,
//  altars and quest folk. Moved out of main.js.
// ============================================================================

// The merchant and their counter, plus a one-time prayer at each plain altar.
function setupShop() {
  const sh = floor.shop;
  if (sh) {
    floor.shopStock = floor.shopStock || makeStock(stageSeed, effFloor());
    const co = world.decorObjs.find(o => o.kind === 'counter');
    const m = makeNPC('cook', sh.merchant.x, sh.merchant.y, sh.seed, (sh.counter.x + 0.5) * TILE, (sh.counter.y + 0.5) * TILE);
    addSolid({ x: m.x, z: m.z, r: 0.45 });
    propObjs.push({ p: { kind: 'merchant', x: sh.counter.x, y: sh.counter.y, opened: false },
                    x: co ? co.x : (sh.counter.x + 0.5) * TILE, z: co ? co.z : (sh.counter.y + 0.5) * TILE, r: 0 });
  }
  for (const o of world.decorObjs) {
    if (o.kind === 'altar' && !o.src.shrine) propObjs.push({ p: { kind: 'prayer', x: o.src.x, y: o.src.y, opened: false }, x: o.x, z: o.z, r: 0 });
  }
}
// The first sight of the counter says how to trade.
function checkShopSight() {
  if (!floor.shop || floor.shopSeen) return;
  const c = floor.shop.counter, cx = (c.x + 0.5) * TILE, cz = (c.y + 0.5) * TILE;
  if (Math.hypot(cx - player.x, cz - player.z) < 9 && hasLOS(floor, player.x, player.z, cx, cz)) {
    floor.shopSeen = true;
    flash(`A goblin merchant! Hold ${keyName(KEYS.interact)} at the counter to trade.`, 'good');
  }
}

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
  if (o.p.kind === 'door' && !inv.has('key', o.p.lock)) return { label: `Locked — needs the ${o.p.keyLabel}`, time: 0, locked: true };
  if (o.p.kind === 'chest') {
    const t = o.p.tier | 0, base = 0.9 + 0.15 * t;                 // better chests take a little longer
    if (o.p.locked) {
      const pk = inv.pack.find(i => i.type === 'lockpick');
      return pk ? { label: `Pick the lock of the ${CHEST_NAMES[t]} (${pk.n} lockpick${pk.n > 1 ? 's' : ''})`, time: LOCKPICK.time }
                : { label: 'Locked — needs a lockpick, or smash it with a weapon', time: 0, locked: true };
    }
    // Crouched is slower for every chest, so the bar never gives a trap away.
    return player.crouching ? { label: `Search carefully: ${CHEST_NAMES[t]}`, time: base * TRAP.disarmMul } : { label: `Open ${CHEST_NAMES[t]}`, time: base };
  }
  if (o.p.kind === 'questnpc') return { label: questPrompt(floor, o), time: PROP_INFO.questnpc.time };
  const pi = PROP_INFO[o.p.kind] || { label: 'Search', time: 1 };
  return player.crouching && (o.p.kind === 'barrel' || o.p.kind === 'rubble') ? { label: 'Search carefully', time: pi.time * TRAP.disarmMul } : pi;
}

const SEARCH_NOISE = { chest: 3, vaultchest: 3, barrel: 4, rubble: 4, pantry: 3, door: 5, sarcophagus: 6, well: 4, cage: 3, anvil: 3, crate: 4 };

function updateSearch(dt) {
  if (coop.on && coop.revivePrompt()) { search = null; setSearchBar(-1); return null; }   // beside a downed partner the interact key revives (js/net/coop.js)
  const target = lookTarget();
  const info = target && targetInfo(target);
  const holding = player.keys[KEYS.interact];
  if (target && !info.locked && holding) {
    if (!search || search.o !== target) search = { o: target, t: 0 };
    search.t += dt;
    if (search.t >= info.time) { search = null; finishSearch(target); }
  } else search = null;

  const prompt = el('prompt');
  const bar = pct => { el('barFill').style.width = pct + '%'; };
  const show = (key, text, pct) => { prompt.style.display = 'block'; el('promptKey').textContent = key; el('promptText').textContent = text; bar(pct); };
  const E = keyName(KEYS.interact);
  if (cb.eat) show('…', `Eating ${FOOD[cb.eat.it.kind].name} (attack to stop)`, Math.min(1, cb.eat.t / cb.eat.dur) * 100);
  else if (cb.draw) { const f = Math.min(1, cb.draw.t / wstats().draw); show(keyName(KEYS.attack), f >= 1 ? 'Release to fire' : 'Drawing…', f * 100); }
  else if (target) show(E, info.label, search && info.time ? Math.min(1, search.t / info.time) * 100 : 0);
  else prompt.style.display = 'none';
  setSearchBar(search && info && info.time > 0 && !NO_SEARCH_BAR.has(search.o.p.kind) ? Math.min(1, search.t / info.time) : -1, info && info.label);
  return target;
}
// Kinds that are not a search: they open their own UI, a conversation or a door, and the prompt bar already shows the hold. Timing is unchanged.
const NO_SEARCH_BAR = new Set(['altar', 'prayer', 'merchant', 'questnpc', 'door']);
// The timed-use bar under the prompt (search, open, lockpick, careful search/disarm, doors): fill = progress, hidden (-1) when nothing is being held.
function setSearchBar(f, label) {
  const b = el('searchBar');
  if (!b) return;
  b.style.display = f < 0 ? 'none' : 'block';
  if (f < 0) { el('searchFill').style.width = '0%'; return; }
  el('searchLabel').textContent = /pick the lock/i.test(label || '') ? 'Picking...' : /carefully/i.test(label || '') ? 'Searching carefully...' : 'Searching...';
  el('searchFill').style.width = (f * 100) + '%';
}

// ---- locks and traps -------------------------------------------------------
// A padlock or tripwire goes when its job is done: its bone (in the mechanism mesh, world.js) is scaled to nothing. Only when neither is left on the chest.
function dropTell(o) {
  if (!o || !o.tell || o.p.locked || o.p.trap || !world.mech || !world.mech.bones) return;
  world.mech.bones[o.tell].makeScale(0, 0, 0);
}
function springTrap(kind, o) {
  if (kind === 'dart') {
    damage(TRAP.dart);
    addStatus('bleed', TRAP.bleed);
    flash('A dart shoots out of the chest!', 'bad');
  } else if (kind === 'gas') {
    if (bossFxGet()) bossFx.ping(o.x, o.z, TRAP.gasRadius, 0x9bd86a, TRAP.fx);
    if (!inSafe && Math.hypot(player.x - o.x, player.z - o.z) < TRAP.gasRadius && hasLOS(floor, o.x, o.z, player.x, player.z)) {
      addStatus('daze', TRAP.gasDaze); addStatus('slow', TRAP.gasSlow);
    }
    for (const e of enemies) {
      if (e.dead || Math.hypot(e.x - o.x, e.z - o.z) >= TRAP.gasRadius || !hasLOS(floor, o.x, o.z, e.x, e.z)) continue;
      e.addStatus('daze', TRAP.gasDaze); e.addStatus('slow', TRAP.gasSlow);
    }
    const al = hazardAlly();                                       // upgrades: the recruited ally in the cloud is dazed and slowed too
    if (al && Math.hypot(al.x - o.x, al.z - o.z) < TRAP.gasRadius && hasLOS(floor, o.x, o.z, al.x, al.z)) { al.addStatus('daze', TRAP.gasDaze); al.addStatus('slow', TRAP.gasSlow); }
    flash('A cloud of gas bursts from the chest!', 'bad');
  } else {
    loud(TRAP.alarmNoise);
    flash('An alarm bell clangs!', 'bad');
  }
}
// A melee swing that hits no enemy but lands on a locked chest counts against
// the lock. Returns true if it did.
function smashChest(w) {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), reach = w.reach + 0.9;
  for (const o of propObjs) {
    if (o.p.kind !== 'chest' || !o.p.locked || o.p.opened) continue;
    const dx = o.x - player.x, dz = o.z - player.z, d = Math.hypot(dx, dz);
    if (d > reach || (dx * fx + dz * fz) / (d || 1) < 0.7 || !hasLOS(floor, player.x, player.z, o.x, o.z)) continue;
    const need = inv.equip.weapon.base === 'mace' ? LOCKED.maceHits : LOCKED.hits;
    loud(LOCKED.noise); Sfx.play('hit');
    o.p.hits = (o.p.hits | 0) + 1;
    if (o.p.hits >= need) finishSearch(o, true);
    else flash(`The lock rattles (${o.p.hits}/${need})`);
    return true;
  }
  return false;
}

// ---- finishing a hold -------------------------------------------------------
const PRAYER = { heal: 12 };
function pray(o) {
  discover('item:altar', 'Altars');
  if (inv.hp >= inv.maxHp) { flash('Nothing to mend. Come back when you are hurt.'); return; }
  inv.hp = Math.min(inv.maxHp, inv.hp + PRAYER.heal); o.p.opened = true;
  flash(`You kneel and pray: +${PRAYER.heal} HP.`, 'good');
}

// What a searched prop holds: what was left behind last time, else its seeded roll.
function propDrops(o) {
  return o.p.left || (o.p.fixed ? [{ type: 'potion', kind: o.p.fixed, n: 1 }]
    : [...rollLoot(o.p.kind, effFloor(), makeRng(o.p.seed), o.p.bonus || 0, o.p.gear || [], o.p.type, Math.min(4, (o.p.tier | 0) + (o.p.grade | 0))), ...(o.p.extra || [])]);
}
function breakPotions(drops) {
  return drops.filter(d => {
    if (d.type !== 'potion') return true;
    let keep = 0;
    for (let i = d.n || 1; i > 0; i--) if (gameRng() >= LOCKED.potionBreak) keep++;
    d.n = keep;
    return keep > 0;
  });
}

function finishSearch(o, smashed) {
  if (o.p.busy) return;                                          // co-op: the partner is emptying this one
  if (o.p.kind === 'merchant') { player.keys[KEYS.interact] = false; shopUI.open(); return; }
  if (o.p.kind === 'altar') { player.keys[KEYS.interact] = false; dealUI.open(o); return; }
  if (o.p.kind === 'prayer') { player.keys[KEYS.interact] = false; pray(o); return; }
  if (o.p.kind === 'questnpc') { questTalk(o); return; }
  if (o.p.mimic && o.mimic && o.mimic.dormant) {                 // it was a mimic: the lid yawns and it bites
    const m = o.mimic;
    m.wake(true, player);
    m.yaw = Math.atan2(-(player.x - m.x), -(player.z - m.z));
    discover('enemy:mimic', 'Mimic');
    flash('It is a MIMIC!', 'bad');
    addLog('The chest was a mimic!', 'bad');
    if (coop.guest) coop.mimicWake(o);                           // the host owns the mimic: it wakes there
    return;
  }
  if (o.p.kind === 'door') {
    loud(SEARCH_NOISE.door);
    if (theme.doors && theme.doors.noise) loud(theme.doors.noise);   // upgrades: an ice seal shatters loudly (8 m), a gate grinds (7 m); the loudest of the two counts
    inv.remove(inv.pack.find(i => i.type === 'key' && i.lock === o.p.lock));
    openDoor(o); if (coop.on) coop.opened(o);
    flash(`The ${o.p.room} is open.`, 'good');
    questDoorOpened(o);
    return;
  }

  const chest = o.p.kind === 'chest', unlocked = chest && o.p.locked;
  let sprung = false, noise = (SEARCH_NOISE[o.p.kind] || 3) + (chest ? 0.5 * (o.p.tier | 0) : 0);
  if (chest && o.p.locked) {
    if (smashed) noise = 0;                                    // the blows were loud already
    else {
      const pk = inv.pack.find(i => i.type === 'lockpick');
      if (!pk) return;
      noise = LOCKPICK.noise; discover('item:lockpick', 'Lockpick');
      if (gameRng() < LOCKPICK.breakChance) { if (--pk.n <= 0) inv.remove(pk); flash('The lockpick snapped!'); }
    }
    o.p.locked = false; o.p.grade = LOCKED.gradeUp; dropTell(o); discover('chest:locked', 'Locked chests');
  } else if (chest && o.p.trap) {
    const kind = o.p.trap; o.p.trap = null; dropTell(o); discover('chest:trap', 'Trapped chests');
    if (player.crouching) { noise = 0; flash('You disarm the trap.', 'good'); }
    else { sprung = true; springTrap(kind, o); }
    if (state === 'dead') return;
  }
  if (coop.host && chest && !o.p.locked) coop.propState(o);    // the padlock and tripwire go on the guest's screen too
  loud(noise);
  watchedSearch(o);                                            // the Market's stallkeepers
  if (chest) discover('item:chest', 'Chests');
  Sfx.play(chest ? 'chest' : 'pickup');

  if (coop.guest) return coop.requestLoot(o, !!smashed, !!unlocked, sprung);   // co-op: the host alone owns what is inside
  let drops = propDrops(o);
  const got = [], left = [], notes = [];
  if (smashed && !o.p.left) {                                  // smashing a lock rattles what is inside
    const count = list => list.reduce((a, d) => a + (d.type === 'potion' ? d.n || 1 : 0), 0);
    const n = count(drops);
    drops = breakPotions(drops);
    const broke = n - count(drops);
    if (broke) notes.push(`${broke} potion${broke > 1 ? 's' : ''} broke`);
  }
  for (const d of drops) {
    const text = inv.add(d);
    if (text) got.push(text);
    else if (d.type === 'arrows') notes.push('quiver full');
    else left.push(d);
  }
  if (left.length) { o.p.left = left; notes.push(`pack full, ${left.length} left`); }
  else {
    o.p.opened = true;
    if (o.bone) world.bones.open(o.bone, o.p.kind === 'sarcophagus' ? 0.7 : 1.7);
    if (coop.on) coop.opened(o);
  }
  let msg = got.length ? 'Found ' + got.join(', ') : left.length ? '' : 'Nothing worth taking';
  if (notes.length) msg += (msg ? ' ' : '') + `(${notes.join(', ')})`;
  flash(msg, got.length ? 'loot' : 'info');
}

function openDoor(o) {
  Sfx.play('door');
  floor.tiles[o.p.y * floor.w + o.p.x] = T_FLOOR;
  relight(o.p.x, o.p.y);                                    // the shut door stopped the baked light: let it through now
  o.p.opened = true;
  for (const n of [o.bone, ...(o.extra || [])]) world.bones.open(n, 0.6);
  if (theme.doors && theme.doors.style === 'spore') {       // the Cellar's spore seal puffs as it gives way
    const T = theme.mechanic.TUNE;
    coop.mute = true; spawnCloud(o.x, o.z, T.puffR, T.puffDur, T.puffDaze, true); coop.mute = false;   // (the guest opens the same door itself and has its own cloud)
  }
}

// The wall of rock behind a stage boss: it sinks once the boss is dead.
function openSafeDoor() {
  const s = floor.safe;
  if (!s || s.open) return;
  s.open = true;
  floor.tiles[s.door.y * floor.w + s.door.x] = T_SAFEDOOR;      // open to you, still a wall to them
  relight(s.door.x, s.door.y);
  if (world.safeBone) world.bones.open(world.safeBone, 0.4);
  Sfx.play('door');
}
