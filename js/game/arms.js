// ============================================================================
//  ARMS: melee, shield, bow, wands, Hanahan's Rage, the dash, and
//  everything in flight. Moved out of main.js. Numbers live in core/ (combat,
//  ranged, wands); shared state (cb, inv, player, enemies, floor) in main.js.
// ============================================================================

const tiredFor = cost => !dev.on && cb.stamina < cost;
function exhaustedHint() {
  if (cb.exhT > 0) return;
  cb.exhT = 6;
  flash('Exhausted: slower until you catch your breath.', 'info');
}

const shield = () => inv.equip.offhand && !wstats().ranged ? inv.equip.offhand : null;   // stowed while the bow is out
const LOWGUARD = -0.44;            // look this far down and a plain block covers the legs instead
function blockStats() {
  const w = wstats(), sh = shield();
  if (!sh) return { parryWin: w.parryWin, cost: w.blockCost, legs: false, low: player.pitch <= LOWGUARD };
  return { parryWin: Math.max(w.parryWin, SHIELD.parryWin), cost: SHIELD.cost / TIERS[sh.tier].mul, legs: true, low: false };
}

// ---- melee ----------------------------------------------------------------
function startAttack() {
  if (cb.eat) { cb.eat = null; flash('Stopped eating'); return; }
  if (pst.has('stun')) return;
  const w = wstats();
  if (w.ranged) { startDraw(w); return; }
  if (cb.block && shield()) { bash(); return; }
  if (isLimp(inv.equip.weapon)) { if (!cb.atk && cb.limpMsg <= 0) { flash("Ian's Hog has gone limp. It needs a Recharge Wand."); cb.limpMsg = 1.2; } return; }
  if (cb.atk || cb.block || cb.zap || inv.swapT > 0) return;
  const tired = tiredFor(w.stam);
  spend(w.stam); hunger.fight = 3;
  cb.atk = { t: 0, hit: false, slow: tired };
  Sfx.play('swing');
  if (tired) exhaustedHint();
}

function playerHit() {
  const w = wstats();
  const t = findMeleeTarget(player, eyeY(), enemies, floor, w.reach);
  if (!t) { if (!smashChest(w)) loud(2); return; }     // nothing there: maybe a locked chest is
  if (!t.zone) { loud(2); HUD.mark('aim off', '#aaa'); return; }
  dealHit(t.e, t.zone, w.dmg, w, w.noise);
}

// Damage you deal with a swing or an arrow. base is already scaled by tier and
// draw; noise is what is heard at once (a bow makes its noise at both ends).
function dealHit(e, zone, base, w, noise) {
  const sneak = !e.boss && e.state !== 'alert' && !e.seen;
  // A raised shield takes hits from the front.
  const guarded = !sneak && e.stun <= 0 && e.T.blockFront < 1
    && (-Math.sin(e.yaw) * (player.x - e.x) - Math.cos(e.yaw) * (player.z - e.z)) > 0;
  const dmg = base * Math.min(TUNE.damageCap, ZONE_MUL[zone]) * (sneak ? Math.min(w.sneak, e.sneakCap) : 1) * (guarded ? e.T.blockFront : 1)
    * (inv.buffs.might > 0 ? 1.4 : 1) * PD.dmgMul * (e.resist[zone] || 1);
  const killed = e.hurt(dmg, player);
  // A silent kill is silent: the blow that lands it gets no impact sound.
  if (!(killed && sneak)) Sfx.play('hit');
  Sfx.play(killed ? 'edie' : 'ehurt', killed && sneak ? 0.25 : 1);
  if (noise) loud(sneak && killed ? 2 : noise);
  if (killed) {
    if (e.boss) bossDefeated(e); else makeCorpse(e, sneak);
    HUD.mark(sneak ? 'SILENT KILL' : 'KILLED', '#ffd23a');
    HUD.addLog(sneak ? 'A guard dies without a sound.' : 'A guard falls.', sneak ? 'good' : 'info');
    if (w.kills) hogKill();
  } else {
    const pr = w.proc;                    // dagger bleeds, mace stuns, sword may cripple, bow slows
    const proc = pr && pr.zone === zone && gameRng() < pr.chance && e.addStatus(pr.status, pr.dur);
    if (proc) discover('status:' + pr.status, STATUS[pr.status].name);
    HUD.mark(`${guarded ? 'GUARDED ' : ''}${zone.toUpperCase()}${sneak ? ' · SNEAK' : ''}  ${Math.round(dmg)}${proc ? ' +' + STATUS[pr.status].name.toUpperCase() : ''}`, zone === 'head' ? '#ff9a3a' : '#fff');
  }
}

// Ian's Hog: every kill uses a charge; at 0 it goes limp until recharged.
function hogKill() {
  const it = inv.equip.weapon;
  if (it.base !== 'spear' || it.charges <= 0) return;
  if (--it.charges <= 0) flash("Ian's Hog has gone limp.", 'bad');
}

function bash() {
  if (cb.bashCd > 0) return;
  const tired = tiredFor(SHIELD.bashStam);
  spend(SHIELD.bashStam); cb.bashCd = SHIELD.bashCd / (tired ? TUNE.exhaustedAtkMul : 1); loud(SHIELD.noise);
  if (tired) exhaustedHint();
  Sfx.play('swing');
  const t = findMeleeTarget(player, eyeY(), enemies, floor, SHIELD.bashReach);
  if (!t) return;
  const e = t.e, sh = inv.equip.offhand;
  if (e.hurt(SHIELD.bashDmg * TIERS[sh.tier].mul, player)) { if (e.boss) bossDefeated(e); else makeCorpse(e, false); HUD.mark('KILLED', '#ffd23a'); return; }
  const stunned = e.addStatus('stun', SHIELD.bashStun);
  if (stunned) discover('status:stun', 'Stun');
  const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz) || 1;
  if (!e.boss && !Player.wallHit(floor, e.x + dx / d * SHIELD.bashPush, e.z + dz / d * SHIELD.bashPush, e.r)) { e.x += dx / d * SHIELD.bashPush; e.z += dz / d * SHIELD.bashPush; }
  HUD.mark(stunned ? 'BASH +STUN' : 'BASH', '#7fe8ff');
}

// ---- what lands on you ----------------------------------------------------
// What a landed hit does besides damage: leg hits slow (a boss cripples), head
// hits daze, a dagger bleeds.
function hitStatuses(e, zone) {
  if (e.T.onHit) addStatus(e.T.onHit);
  if (zone === 'legs') addStatus(e.boss ? 'cripple' : 'slow');
  else if (zone === 'head') addStatus('daze');
  else if (e.weaponKind === 'dagger') addStatus('bleed');
}

function resolveEnemyAttack(e, zone) {
  if (inSafe) return;
  const w = wstats();
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz) || 1;
  const facing = (dx * fx + dz * fz) / d > 0.2;
  const full = TUNE.enemyDmg * e.dmgMul * (e.boss ? TUNE.bossDmgMul : 1) * ZONE_MUL[zone] * (1 - inv.armorRed(zone));
  const bs = blockStats();
  if (cb.block && facing && !w.ranged) {
    if (bs.low && zone !== 'legs') HUD.mark('HIGH HIT: guard is low', '#ff6a4a');
    else if (!bs.low && zone === 'legs' && !bs.legs) HUD.mark('LEG SWEEP: look down to guard low', '#ff6a4a');
    else if (zone === 'legs' && bs.legs) {                     // a shield covers most of a sweep
      const c = bs.cost * SHIELD.legsCost;
      if (cb.stamina >= c || dev.on) { spend(c); HUD.mark('LOW BLOCK', '#cfe'); loud(5); cb.atk = null; damage(full * SHIELD.legsTake, e); return; }
      cb.stamina = 0; HUD.mark('GUARD BROKEN', '#ff6a4a'); damage(full * 0.5, e); hitStatuses(e, zone); return;
    } else if (cb.blockT <= bs.parryWin) {
      e.stun = 1.0; e.winding = false; e.atkCd = 0.6;
      cb.stamina = Math.min(STAMINA_MAX, cb.stamina + TUNE.parryRestore);
      HUD.mark('PARRY', '#7fe8ff'); loud(5); return;
    } else if (bs.cost > 0) {
      if (cb.stamina >= bs.cost || dev.on) { spend(bs.cost); cb.stamina = Math.min(STAMINA_MAX, cb.stamina + bs.cost * TUNE.blockRefund); HUD.mark('BLOCKED', '#cfe'); loud(5); return; }
      cb.stamina = 0; HUD.mark('GUARD BROKEN', '#ff6a4a'); damage(full * 0.5, e); hitStatuses(e, zone); return;
    }
  }
  if (cb.iframe > 0) return;
  cb.atk = null;
  if (e.T.thief) { stealGold(e); return; }
  damage(full, e);
  hitStatuses(e, zone);
}

// A thief's blow takes gold instead of health; it drops it all when it dies.
function stealGold(e) {
  const n = Math.min(inv.gold, 25);
  inv.gold -= n; e.loot += n;
  damage(3, e);
  e.startFlee(player);
  flash(n ? `Thief! ${n} gold stolen. Kill it to get it back.` : 'A thief rifles your pockets and finds nothing.', 'bad');
  discover('enemy:thief', 'Thief Goblin');
}

// ---- dash and knockback ---------------------------------------------------
function tryDash() {
  if (state !== 'play' || cb.dashCd > 0 || (cb.dash.n < 1 && !dev.on) || cb.eat || cb.draw || player.dashS.t > 0
      || pst.has('stun') || pst.has('daze') || pst.moveMul() < 0.3) return false;
  if (!dev.on && cb.stamina < TUNE.dashStam) return false;
  spend(TUNE.dashStam); cb.dashCd = TUNE.dashCd; if (cb.dash.n > 0) cb.dash.n--; cb.iframe = PD.dashIframe;
  player.startDash(PD.dashDist, TUNE.dashTime);
  loud(TUNE.dashNoise); Sfx.play('dash');
  return true;
}

// ---- the bow --------------------------------------------------------------
function startDraw(w) {
  if (cb.draw || inv.swapT > 0) return;
  if (inv.arrows <= 0 && !dev.on) { flash('No arrows'); return; }
  const tired = tiredFor(w.stam);
  spend(w.stam); hunger.fight = 3;
  cb.draw = { t: 0, slow: tired };
  if (tired) exhaustedHint();
}
// Aim straight down the crosshair.
function aimDir() {
  const cp = Math.cos(player.pitch);
  return [-Math.sin(player.yaw) * cp, Math.sin(player.pitch), -Math.cos(player.yaw) * cp];
}
function launch(kind, speed, gravity, extra) {
  if (!projectiles) projectiles = buildProjectiles(stage);
  const [dx, dy, dz] = aimDir();
  const a = { slot: projectiles.take(kind), kind, x: player.x + dx * 0.5, y: eyeY() - 0.1, z: player.z + dz * 0.5,
              vx: dx * speed, vy: dy * speed, vz: dz * speed, gravity, owner: 'player', life: 4, ...extra };
  shots.push(a);
  return a;
}
function fireArrow(frac) {
  if (inSafe) return;
  const w = wstats();
  launch('arrow', BOW.speedMin + (BOW.speedMax - BOW.speedMin) * frac, BOW.gravity, { dmg: w.dmg * (0.4 + 0.6 * frac), w });
  if (!dev.on) inv.arrows--;
  Sfx.play('bow');
  loud(w.noise);
}
function updateDraw(dt) {
  const w = wstats();
  cb.draw.t += dt * (cb.draw.slow ? TUNE.exhaustedAtkMul : 1); player.speedMul *= 0.4;
  if (!w.ranged || inv.swapT > 0 || cb.eat || pst.has('stun') || cb.want) cb.draw = null;
  else if (!player.keys[KEYS.attack]) {
    const frac = Math.min(1, cb.draw.t / w.draw);
    if (frac >= BOW.minDraw) fireArrow(frac);
    cb.draw = null;
  }
}

// ---- wands ----------------------------------------------------------------
function zapWand(it) {
  if (!inv.find(it.id)) return;
  if (inSafe) { flash('No one fights in the safe room.'); return; }
  if (cb.eat) { cb.eat = null; flash('Stopped eating'); return; }
  if (cb.zap || cb.draw || pst.has('stun')) return;
  if (it.charges <= 0) { flash(`The ${WANDS[it.kind].name} is empty. A Recharge Wand would fill it.`); return; }
  const tired = tiredFor(WAND.stam);
  spend(WAND.stam); hunger.fight = 3; cb.atk = null; cb.block = false;
  cb.zap = { t: 0, dur: WAND.cd, slow: tired };
  if (tired) exhaustedHint();
  const W = WANDS[it.kind];
  launch(it.kind, WAND.speed, 0, { wand: it.kind, life: WAND.range / WAND.speed });
  loud(W.noise); Sfx.play('wand_' + it.kind);
  discover('wand:' + it.kind, W.name);
  if (--it.charges <= 0) { inv.remove(it); flash(`The ${W.name} crumbles to dust.`); }
  else if (it.charges === 1) flash(`The ${W.name} is nearly spent (1 charge).`);
}
function hurtByWand(e, dmg) {                                  // wands ignore armour and hit zones
  const killed = e.hurt(dmg * PD.dmgMul, player);
  Sfx.play(killed ? 'edie' : 'ehurt');
  if (killed) { if (e.boss) bossDefeated(e); else makeCorpse(e, false); }
  return killed;
}
function applyWand(kind, e) {
  const W = WANDS[kind], tag = s => discover('status:' + s, STATUS[s].name);
  if (kind === 'fire') {
    const dead = hurtByWand(e, W.dmg), burn = !dead && gameRng() < WAND.burnChance && e.addStatus('burn');
    if (burn) tag('burn');
    HUD.mark(burn ? `FIRE ${W.dmg} +BURN` : `FIRE ${W.dmg}`, '#ff9a3a');
  } else if (kind === 'frost') {
    let froze = false;
    if (!hurtByWand(e, W.dmg)) {
      if (e.addStatus('slow', W.slow)) tag('slow');
      if (gameRng() < WAND.freezeChance && !e.boss && e.addStatus('freeze')) { froze = true; tag('freeze'); }
    }
    HUD.mark(froze ? 'FROZEN SOLID' : 'FROST +SLOW', '#7fd8ff');
  } else if (kind === 'lightning') {
    if (!hurtByWand(e, W.dmg) && e.addStatus('stun', W.stun)) tag('stun');
    const o = nearestOther(e, enemies, W.chain);
    if (o && !hurtByWand(o, W.chainDmg) && o.addStatus('stun', W.chainStun)) tag('stun');
    HUD.mark(o ? 'LIGHTNING ARCS' : 'LIGHTNING +STUN', '#ffe84a');
  } else if (kind === 'force') {
    const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz) || 1;
    let hitWall = false;
    if (!e.boss && !e.st.has('stuck')) {
      collider.props = floor.solids; collider.radius = e.r;
      for (let moved = 0; moved < W.push; moved += 0.25) {
        const nx = e.x + dx / d * 0.25, nz = e.z + dz / d * 0.25;
        if (Player.prototype.blocked.call(collider, floor, nx, nz)) { hitWall = true; break; }
        e.x = nx; e.z = nz;
      }
      e.rp = 0;
    }
    if (bossFxGet()) bossFx.ping(e.x, e.z, hitWall ? 2.6 : 1.8, 0xc58aff, 0.35);
    hurtByWand(e, W.dmg + (hitWall ? W.wallDmg : 0));
    HUD.mark(hitWall ? 'FORCE: SLAMMED' : 'FORCE', '#c58aff');
  } else if (kind === 'bust') {
    if (e.boss || e.elite) HUD.mark('TOO BIG TO STICK', '#aaa');
    else if (e.st.has('stuck')) HUD.mark('ALREADY STUCK', '#aaa');
    else if (e.addStatus('stuck')) { tag('stuck'); HUD.mark('STUCK FAST', '#ffffff'); }
  } else if (kind === 'sleep') HUD.mark(e.sleep(W.sleep) ? 'ASLEEP' : 'IT WILL NOT SLEEP', '#8a9aff');
}

// ---- Hanahan's Rage: nearby enemies fight each other for a while ----------
const SPEAK = typeof speechSynthesis !== 'undefined' && !new URLSearchParams(location.search).has('mute') ? speechSynthesis : null;
function playRage(it) {
  if (cb.rageCd > 0) { flash('The recorder is still rewinding.'); return; }
  cb.rageCd = RAGE.cd; loud(RAGE.noise);
  if (bossFxGet()) bossFx.ping(player.x, player.z, RAGE.radius, 0xff3a2a, 0.7);
  const victims = rageVictims(enemies, player.x, player.z).filter(e => e.enrage(RAGE.dur, player.x, player.z));
  discover('item:rage', "Hanahan's Rage");
  try {
    if (SPEAK && !Sfx.muted) { SPEAK.cancel(); const u = new SpeechSynthesisUtterance(RAGE_LINES[Math.floor(Math.random() * RAGE_LINES.length)]); u.pitch = 0.55; u.rate = 1.15; u.volume = Sfx.volume; SPEAK.speak(u); }
  } catch (e) {}
  flash(victims.length ? `Hanahan's Rage! ${victims.length} ${victims.length === 1 ? 'enemy turns' : 'enemies turn'} on each other.` : "Hanahan's Rage plays... but nobody is close enough to hear it.");
  if (--it.charges <= 0) { inv.remove(it); addLog("The recorder's speakers blow out.", 'bad'); }
}

// ---------------------------------------------------------------------------
//  Things in flight: one pool, reused for every floor. stepArrow() in
//  core/ranged.js is the pure flight maths; this joins it to the pool and to
//  the damage rules.
// ---------------------------------------------------------------------------
const MAX_STUCK = 14;                 // recoverable arrows lying about (the pool is shared with live shots)

// opt: time (seconds in the air: an exact lob onto the target, `speed` ignored),
// grav (overrides the kind's), mv (the boss move that threw it), ring (index of
// a fireball's landing ring).
function fireShot(from, kind, speed, tx, ty, tz, owner, dmg, opt = {}) {
  if (!projectiles) projectiles = buildProjectiles(stage);
  const K = PROJ_KINDS[kind] || PROJ_KINDS.arrow;
  const sy = from.y !== undefined ? from.y : 1.25;
  const g = opt.grav ?? K.grav;
  let vx = tx - from.x, vy = ty - sy, vz = tz - from.z;
  if (opt.time) {                       // ballistic: lands on the target `time` s from now
    const t = opt.time;
    vx /= t; vz /= t; vy = (vy + 0.5 * g * t * t) / t;
  } else {
    const d = Math.hypot(vx, vy, vz) || 1;
    // Lead the drop: lift the launch by roughly what gravity takes back in flight.
    const tof = d / speed;
    vy += 0.5 * g * tof * tof;
    const k = speed / (Math.hypot(vx, vy, vz) || 1);
    vx *= k; vy *= k; vz *= k;
  }
  shots.push({ slot: projectiles.take(kind), kind, x: from.x, y: sy, z: from.z,
               vx, vy, vz, gravity: g, owner, dmg, life: 4, mv: opt.mv || null, ring: opt.ring ?? -1 });
  Sfx.play(kind === 'arrow' || kind === 'bolt' ? 'bow' : kind === 'bottle' ? 'swing' : 'wand_' + (kind === 'hex' ? 'sleep' : kind === 'spore' ? 'frost' : kind), 0.8);
  loud(4);
}

// An arrow that has landed: either it lies there to be picked up, or it is lost.
function stickArrow(a, hitEnemy) {
  const stuck = shots.reduce((n, s) => n + (s.stuck ? 1 : 0), 0);
  if (!(gameRng() < (hitEnemy ? BOW.recoverHit : BOW.recoverWorld)) || stuck >= MAX_STUCK) return false;
  a.stuck = true;
  if (!hitEnemy && a.px !== undefined) { a.x = a.px; a.z = a.pz; }
  a.y = 0.05;
  projectiles.place(a.slot, a.x, a.y, a.z, a.vx || 0.001, 0, a.vz);
  return true;
}

function updateShots(dt) {
  if (!projectiles) return;
  for (let i = shots.length - 1; i >= 0; i--) {
    const a = shots[i];
    if (a.stuck) {
      if (Math.hypot(a.x - player.x, a.z - player.z) < 1.0 && inv.arrows < QUIVER_MAX) {
        inv.arrows++; addLog('Picked up an arrow.', 'good'); projectiles.free(a.slot); shots.splice(i, 1);
      }
      continue;
    }
    a.life -= dt;
    const ally = allyRun && allyRun.recruited && allyRun.f === floor && !allyRun.e.dead ? allyRun.e : null;
    const hit = stepArrow(a, dt, floor, enemies, a.owner === 'player' ? null : player, ally);
    let keep = false;
    if (hit) {
      if (a.wand) { if (hit.type === 'hit') applyWand(a.wand, hit.e); }
      else {
        if (a.ring >= 0) { if (hit.type === 'ground' || hit.type === 'player') fireBurst(a); }     // a fireball hurts with its burst, not itself
        else if (a.mv && a.mv.puddle && hit.type === 'ground') bottleLand(a);
        else if (hit.type === 'player') { enemyShotHit(a); if (a.mv && a.mv.puddle) bossPuddleAdd(a.x, a.z, a.mv); }
        else if (hit.type === 'ally') hit.e.hurt(a.dmg, a.owner);
        else if (hit.type === 'hit') dealHit(hit.e, hit.zone, a.dmg, a.w, 0);
        pending.push({ x: a.x, z: a.z, r: BOW.impactNoise, src: null });
        if (a.owner === 'player') keep = stickArrow(a, hit.type === 'hit');
      }
      if (a.ring >= 0) bossTeleOff(a.ring);
      if (!keep) { projectiles.free(a.slot); shots.splice(i, 1); }
      continue;
    }
    if (a.life <= 0) { if (a.ring >= 0) bossTeleOff(a.ring); projectiles.free(a.slot); shots.splice(i, 1); continue; }
    projectiles.place(a.slot, a.x, a.y, a.z, a.vx, a.vy, a.vz);
  }
  projectiles.flush();
}

// A fireball landing (the Cinder Wyrm's volley): the ground burns there a
// moment, and anyone within the ring is hit.
function fireBurst(a) {
  const mv = a.mv;
  bossFlameAdd(a.x, a.z, mv.r * 0.6, 1.5);
  if (inSafe || cb.iframe > 0 || a.owner.dead || Math.hypot(a.x - player.x, a.z - player.z) > mv.r + player.radius) return;
  damage(a.dmg * (1 - inv.armorRed('body')), a);
  if (mv.status) addStatus(mv.status, mv.statusDur);
}

// A bottle that reached the floor: it leaves an ale puddle, and anyone within
// its splash radius is hit as by the bottle itself (blockable).
function bottleLand(a) {
  bossPuddleAdd(a.x, a.z, a.mv);
  if (Math.hypot(a.x - player.x, a.z - player.z) <= a.mv.splash + player.radius) enemyShotHit(a);
}

// Standing in burning ground: bleed, refreshed while you stay.
function flameBurn() {
  if (!pst.has('bleed')) { discover('status:bleed', STATUS.bleed.name); addLog('Burning: Bleed!', 'bad'); }
  pst.apply('bleed', 3);
}

// Arrows, bolts, darts and bottles can be blocked; spells cannot.
function enemyShotHit(a) {
  if (inSafe || cb.iframe > 0) return;
  const solid = a.kind === 'arrow' || a.kind === 'bolt' || a.kind === 'dart' || a.kind === 'bottle';
  const facing = (a.vx * -Math.sin(player.yaw) + a.vz * -Math.cos(player.yaw)) < 0;
  if (solid && cb.block && facing) {
    const bs = blockStats();
    if (bs.cost > 0 && (cb.stamina >= bs.cost || dev.on)) { spend(bs.cost); HUD.mark('ARROW BLOCKED', '#cfe'); loud(5); return; }
  }
  damage(a.dmg * ZONE_MUL.body * (1 - inv.armorRed('body')), { x: a.x - a.vx, z: a.z - a.vz });
  if (a.mv && a.mv.status) addStatus(a.mv.status, a.mv.statusDur);
}
