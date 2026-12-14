// ============================================================================
//  WHAT A DEATH OR A MOVE LEAVES BEHIND: spore clouds, bombs and their blasts,
//  and the creatures a boss calls to its side. This file only defines things at
//  load time; the floor, the player and the enemies are read inside functions.
// ============================================================================

const CLOUD_TICK = 0.5;                  // s between a spore cloud's puffs on whoever stands in it
const BOMB_MAX = 6, BOMB_Y = 0.17;
const bombs = [];                        // dropped bombs counting down: { slot, x, z, t }

// The recruited ally, if it is standing on this floor.
const hazardAlly = () => allyRun && allyRun.recruited && allyRun.mode !== 'gone' && allyRun.f === floor && !allyRun.e.dead ? allyRun.e : null;

// ---- spore clouds ---------------------------------------------------------
// js/boss.js calls this by name for the Spore Lob.
function spawnCloud(x, z, r, dur, daze, hitPlayer) {
  const fx = bossFxGet(); if (!fx) return;
  if (coop.host && hitPlayer && !coop.mute) coop.send({ k: 'cl', fk: coopFloorKey(), x, z, r, dur, daze });   // co-op: the guest breathes it too
  fx.patch('spore', x, z, r, dur, { daze, hitPlayer, tick: 0 });
  fx.ping(x, z, r, 0xa88ae0, 0.5);
}

function updateClouds(dt) {
  if (!bossFx) return;
  for (const f of bossFx.flames) {
    if (!f.live || f.kind !== 'spore' || (f.tick -= dt) > 0) continue;
    f.tick += CLOUD_TICK;
    const inside = o => (o.x - f.x) ** 2 + (o.z - f.z) ** 2 < f.r * f.r;
    if (f.hitPlayer && !inSafe && inside(player)) {
      if (!pst.has('daze')) addStatus('daze', f.daze); else pst.apply('daze', f.daze);   // no log line every tick
    }
    for (const e of enemies) if (!e.dead && !e.boss && inside(e)) e.addStatus('daze', f.daze);
    const al = hazardAlly(); if (al && inside(al)) al.addStatus('daze', f.daze);
  }
}

// ---- deaths ----------------------------------------------------------------
// Called once for every non-boss death (main.js makeCorpse), summons included.
function onEnemyDeath(e) {
  if (e.T.onDeath === 'spores') sporeBurst(e);
  if (e.T.bomb && !e.exploded) dropBomb(e);
}

// A puffer bursting: Slow and Daze for anything within 3 m, you included, and
// the cloud it leaves goes on dazing the enemies that stand in it.
function sporeBurst(e) {
  const near = o => Math.hypot(o.x - e.x, o.z - e.z) < 3;
  if (!inSafe && near(player)) { addStatus('slow', 4); addStatus('daze', 3); flash('The puffer bursts! Spores!', 'bad'); }
  for (const o of enemies) if (o !== e && !o.dead && near(o)) o.addStatus('slow', 4);
  const al = hazardAlly(); if (al && near(al)) al.addStatus('slow', 4);
  const T = theme.mechanic.TUNE || {};   // only the Cellar tunes its clouds; the others use the same numbers
  spawnCloud(e.x, e.z, T.cloudR || 3, T.cloudDur || 6, T.cloudDaze || 1, false);
}

// ---- bombs (numbers: BOMB in js/core/enemytypes.js) -------------------------
// A goblin killed before its fuse ran out drops the bomb where it fell.
function dropBomb(e) {
  if (bombs.length >= BOMB_MAX) return;
  if (!projectiles) projectiles = buildProjectiles(stage);
  const b = { slot: projectiles.take('bomb'), x: e.x, z: e.z, t: e.chained ? BOMB.chain : BOMB.dropDelay };
  b.slot.pinned = true;
  projectiles.place(b.slot, b.x, BOMB_Y, b.z, 0.001, 0, 0);
  bombs.push(b);
}

// updateShots, which runs next, uploads the projectile buffer.
function updateBombs(dt) {
  for (let i = bombs.length - 1; i >= 0; i--) {
    const b = bombs[i];
    b.t -= dt;
    if (b.t <= 0) { projectiles.free(b.slot); bombs.splice(i, 1); explodeAt(b.x, b.z, null); continue; }
    const hide = b.t < BOMB.warn && ((b.t * 14) | 0) % 2;                  // it blinks just before it goes
    projectiles.place(b.slot, b.x, hide ? -50 : BOMB_Y, b.z, 0.001, 0, 0);
  }
}

function clearBombs() {
  for (const b of bombs) projectiles.free(b.slot);
  bombs.length = 0;
}

// One blast: the player and every enemy in range and in sight, in a single pass.
// `src` is the goblin that blew itself up, or null for a dropped bomb.
function explodeAt(x, z, src) {
  const blast = d => BOMB.dmg * (1 - BOMB.falloff * d / BOMB.radius);      // full at the centre, (1 - falloff) of it at the edge
  const caught = o => { const d = Math.hypot(o.x - x, o.z - z); return d < BOMB.radius && hasLOS(floor, x, z, o.x, o.z) ? d : -1; };
  if (coop.host && src) coop.blast(src, x, z);                             // co-op: a goblin blowing itself up reaches the guest too (dropped bombs run on both machines)
  if (bossFxGet()) bossFx.ping(x, z, BOMB.radius, 0xffb040, BOMB.fx);
  pending.push({ x, z, r: BOMB.noise, src: null });                        // the bang is heard far and wide
  Sfx.play('boom');
  const dp = Math.hypot(player.x - x, player.z - z), hit = caught(player);
  if (!inSafe && hit >= 0) {
    damage(blast(hit) * (1 - inv.armorRed('body')), { x, z });
    addStatus('daze', 2);
    HUD.mark('BLASTED', '#ff9a3a'); addLog('Caught in the blast!', 'bad');
    if (state !== 'play') return;
  }
  for (const e of enemies) {
    if (e === src || e.dead) continue;
    const d = caught(e);
    if (d < 0) continue;
    if (e.dormant) {
      if (e.boss) { e.dormant = false; e.justWoke = true; e.belief = { x, z }; e.set('alert'); }
      else if (e.T.mimic) e.wake(false, null);
      else e.dormant = false;
    }
    if (e.T.bomb && e.fuse > 0) e.chained = true;                          // a lit goblin killed by a blast drops a bomb that goes off almost at once
    if (e.hurt(blast(d), { x, z })) { if (e.boss) bossDefeated(e); else { e.cause = 'was blown up'; makeCorpse(e, false); deathLine(e); } }
    else if (e.T.bomb && e.fuse > BOMB.chain) e.fuse = BOMB.chain;         // a lit goblin that survives goes off right after
  }
  const al = hazardAlly();
  if (al) { const d = caught(al); if (d >= 0) al.hurt(blast(d), { x, z }); }
  if (dp < 20) discover('enemy:bomber', 'Bomb Goblin');
}
Enemy.explode = e => explodeAt(e.x, e.z, e);

// ---- boss summons ------------------------------------------------------------
// js/boss.js bossSummon: one enemy of `type` beside the boss, already alerted.
// False when there is no open spot.
Enemy.summon = (boss, type) => {
  for (let k = 0; k < 6; k++) {
    const a = gameRng() * Math.PI * 2, x = boss.x + Math.cos(a) * 2.4, z = boss.z + Math.sin(a) * 2.4;
    collider.props = floor.solids; collider.radius = 0.5;
    if (Player.wallHit(floor, x, z, 0.5) || Player.prototype.blocked.call(collider, floor, x, z)) continue;
    const tx = Math.floor(x / TILE), ty = Math.floor(z / TILE);
    const e = new Enemy({ x: tx, y: ty, route: [{ x: tx, y: ty }], seed: (gameRng() * 4294967296) >>> 0, type }, floor, stage, theme, squad);
    e.x = x; e.z = z; e.minion = boss;                     // no XP and no loot
    e.belief = { x: player.x, z: player.z }; e.set('alert');
    stage.scene.add(e.mesh); enemies.push(e); e.sync(0);
    coopHook('summoned', e, boss);
    return true;
  }
  return false;
};

function updateHazards(dt) { updateBombs(dt); updateClouds(dt); }
