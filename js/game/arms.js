// ============================================================================
//  ARMS: melee, shield, bow, wands, Hanahan's Rage, the dash, and
//  everything in flight. Moved out of main.js. Numbers live in core/ (combat,
//  ranged, wands); shared state (cb, inv, player, enemies, floor) in main.js.
// ============================================================================

const tiredFor = cost => !dev.on && cb.stamina < cost;
// Every swing, bash or wand zap made tired says EXHAUSTED and flashes the stamina bar red (cb.exhT, read by HUD.vitals), as upgrades.
function exhaustedHint() {
  cb.exhT = 0.7;
  HUD.hint('EXHAUSTED', '#ff6a4a');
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
  if (typeof coop !== 'undefined' && coop.on && coop.melee(t, w)) return;   // co-op: the swing met the partner first (friendly fire)
  if (!t) { if (!smashChest(w) && !cutBell(w)) loud(2); return; }     // nothing there: maybe a locked chest is, or a tripwire bell (cut: no ring, no noise)
  if (!t.zone) { loud(2); return; }                                   // (no on-screen 'aim off' text, as upgrades)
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
    * (inv.buffs.might > 0 ? 1.4 : 1) * PD.dmgMul * (e.resist[zone] || 1) * (e.bs ? bossTakeMul(e, zone) : 1);   // (a boss's open window: Spore Burst, Shatter Nova)
  if (coop.guest) return coopGuestHit(e, zone, dmg, sneak, guarded, w, noise);   // co-op guest: the host owns the enemy and only gets the claim
  const killed = e.hurt(dmg, player);
  // A silent kill is silent: the blow that lands it gets no impact sound.
  if (!(killed && sneak)) Sfx.play('hit');
  Sfx.play(killed ? 'edie' : 'ehurt', killed && sneak ? 0.25 : 1);
  if (noise) loud(sneak && killed ? 2 : noise);
  if (killed) {
    if (e.boss) bossDefeated(e); else makeCorpse(e, sneak);
    HUD.mark(sneak ? 'SNEAK KILL' : 'KILLED', '#ffd23a');            // (the mark is also the log line, as upgrades)
    if (w.kills) hogKill();
  } else {
    const pr = w.proc;                    // dagger bleeds, mace stuns, sword may cripple, bow slows
    const proc = pr && pr.zone === zone && gameRng() < pr.chance && e.addStatus(pr.status, pr.dur);
    if (proc) discover('status:' + pr.status, STATUS[pr.status].name);
    HUD.mark(`${zone.toUpperCase()}${sneak ? ' SNEAK' : ''}${guarded ? ' GUARDED' : ''} ${Math.round(dmg)}${proc ? ' +' + STATUS[pr.status].name.toUpperCase() : ''}`, zone === 'head' ? '#ff9a3a' : '#fff');
  }
}

// Ian's Hog: every kill uses a charge; at 0 it goes limp until recharged.
function hogKill() {
  const it = inv.equip.weapon;
  if (it.base !== 'spear' || it.charges <= 0) return;
  it.charges--;
  flash(it.charges <= 0 ? "Ian's Hog goes limp! Find a Recharge Wand to stiffen it again." : `Ian's Hog: ${it.charges} kill${it.charges === 1 ? '' : 's'} left before it goes limp.`, it.charges <= 0 ? 'bad' : 'info');
}

function bash() {
  if (cb.bashCd > 0) return;
  const tired = tiredFor(SHIELD.bashStam);
  spend(SHIELD.bashStam); cb.bashCd = SHIELD.bashCd / (tired ? TUNE.exhaustedAtkMul : 1); cb.bash = 0.25; cb.bashSlow = tired; loud(SHIELD.noise);   // (cb.bash: the shield thrust animation, js/main.js updateViewmodel)
  if (tired) exhaustedHint();
  Sfx.play('swing');
  const t = findMeleeTarget(player, eyeY(), enemies, floor, SHIELD.bashReach);
  if (!t) return;
  const e = t.e, sh = inv.equip.offhand;
  if (coop.guest) { coop.hit(e, SHIELD.bashDmg * TIERS[sh.tier].mul * (e.bs ? bossTakeMul(e, 'body') : 1), 'body', false, true, { status: 'stun', dur: SHIELD.bashStun }); HUD.mark('BASH', '#7fe8ff'); return; }   // co-op guest: the host takes the bash
  if (e.hurt(SHIELD.bashDmg * TIERS[sh.tier].mul * (e.bs ? bossTakeMul(e, 'body') : 1), player)) { if (e.boss) bossDefeated(e); else makeCorpse(e, false); HUD.mark('KILLED', '#ffd23a'); return; }
  const stunned = e.addStatus('stun', SHIELD.bashStun);
  if (stunned) discover('status:stun', 'Stun');
  const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz) || 1;
  if (!e.boss && !e.st.has('stuck') && !Player.wallHit(floor, e.x + dx / d * SHIELD.bashPush, e.z + dz / d * SHIELD.bashPush, e.r)) { e.x += dx / d * SHIELD.bashPush; e.z += dz / d * SHIELD.bashPush; }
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

// One blow, arrow or blast reaching you. `ranged`: it came from a shot (no parry stagger, no
// knockback from the blow itself). shotMv / shotDmg: a boss's projectile brings its own move and
// damage multiplier, so a shot landing mid-telegraph never touches the boss's live e.mv / e.hitMul.
// src: where the hit came from, for the damage arrow on the HUD (default the attacker).
function resolveEnemyAttack(e, zone, ranged = false, shotMv = null, shotDmg = 1, src = e) {
  if (inSafe) return;
  if (e.T.thief && !ranged) { stealGold(e); return; }                 // a thief's blow takes gold, and no block stops it
  const w = wstats();
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz) || 1;
  const facing = (dx * fx + dz * fz) / d > 0.2;
  const full = TUNE.enemyDmg * e.dmgMul * (shotMv ? shotDmg : e.hitMul || 1) * ZONE_MUL[zone] * (1 - inv.armorRed(zone));
  if (!shotMv) e.hitMul = 1;
  const mv = shotMv || e.mv;                                           // a boss's move in play (js/boss.js)
  if (mv && mv.ground && !ranged) { groundHit(e, mv, zone, full, facing, w, -dx / d, -dz / d, src); return; }   // circles, floor lines, shockwaves: a block only softens them
  const bs = blockStats();
  if (cb.block && facing && !w.ranged) {
    const lowG = bs.low && !ranged;                                    // low guard: covers legs only
    if (lowG && zone !== 'legs') HUD.mark('HIGH HIT: guard is low', '#ff6a4a');
    else if (!lowG && zone === 'legs' && !bs.legs) HUD.mark('LEG SWEEP: look down to guard low', '#ff6a4a');   // goes under a high guard
    else if (zone === 'legs' && bs.legs) {                             // a shield covers most of a low sweep
      const c = bs.cost * SHIELD.legsCost;
      if (cb.stamina >= c || dev.on) { spend(c); HUD.mark('LOW BLOCK', '#cfe'); loud(5); cb.atk = null; damage(full * SHIELD.legsTake, src); return; }
      cb.stamina = 0; HUD.mark('GUARD BROKEN', '#ff6a4a'); damage(full * 0.5, src); hitStatuses(e, zone); return;
    }
    else if (cb.blockT <= bs.parryWin && !(mv && mv.parry === false)) {   // (a boss move with parry: false is only blocked)
      if (!ranged) { e.stun = 1.0; e.winding = false; e.atkCd = 0.6; if (coop.guest) coop.parried(e); }  // (co-op: a guest tells the host, whose enemy it really is) parrying a blow staggers the attacker (a boss too: enemy.js calls bossStagger), an arrow just stops
      cb.stamina = Math.min(STAMINA_MAX, cb.stamina + TUNE.parryRestore);
      HUD.mark(ranged ? 'ARROW BLOCKED' : 'PARRY', '#7fe8ff'); loud(5); return;
    } else if (bs.cost > 0) {
      if (cb.stamina >= bs.cost || dev.on) { spend(bs.cost); cb.stamina = Math.min(STAMINA_MAX, cb.stamina + bs.cost * TUNE.blockRefund); HUD.mark(ranged ? 'ARROW BLOCKED' : 'BLOCKED', '#cfe'); loud(5); return; }
      cb.stamina = 0; HUD.mark('GUARD BROKEN', '#ff6a4a'); damage(full * 0.5, src); hitStatuses(e, zone); return;
    }
  }
  cb.atk = null;
  damage(full, src);
  hitStatuses(e, zone);
  if (mv && mv.status) moveStatus(mv);
  if (mv && mv.knock && !ranged) applyKnock(-dx, -dz, mv.knock);
}

// A boss's ground move (red telegraph) landing on you. No parry, no stagger. Blocking (facing it, stamina paid as a normal block) lets only mv.blockTake of the damage
// through (0.5; a shield takes less: x SHIELD.legsTake) and skips the status; the knockback (mv.knock metres, away from the boss) happens either way.
function groundHit(e, mv, zone, full, facing, w, nx, nz, src) {
  const bs = blockStats();
  let take = 1, broke = false;
  // Same cover rule as a normal hit: a low guard only covers a legs-zone move, a high guard covers head/body ones (a leg sweep goes under it), a shield covers both.
  const covers = bs.legs || (bs.low ? zone === 'legs' : zone !== 'legs');
  if (cb.block && facing && !w.ranged && !covers) HUD.mark(zone === 'legs' ? 'LEG SWEEP: look down to guard low' : 'HIGH HIT: guard is low', '#ff6a4a');
  if (cb.block && facing && !w.ranged && bs.cost > 0 && covers) {
    if (cb.stamina >= bs.cost || dev.on) { spend(bs.cost); cb.stamina = Math.min(STAMINA_MAX, cb.stamina + bs.cost * TUNE.blockRefund); take = (mv.blockTake === undefined ? 0.5 : mv.blockTake) * (bs.legs ? SHIELD.legsTake : 1); HUD.mark('BRACED: it still hurts', '#cfe'); loud(5); }
    else { cb.stamina = 0; HUD.mark('GUARD BROKEN', '#ff6a4a'); take = 0.5; broke = true; }   // a broken guard: half damage and the statuses, like the normal path
  }
  if (take === 1) cb.atk = null;
  damage(full * take, src);
  if (take === 1 || broke) { hitStatuses(e, zone); if (mv.status) moveStatus(mv); }
  if (mv.knock) applyKnock(nx, nz, mv.knock);
}
function moveStatus(mv) { addStatus(mv.status, mv.statusDur); }

// A thief's blow takes gold instead of health; it drops it all when it dies. A jolt, no damage, no block.
function stealGold(e) {
  const n = Math.min(inv.gold, 25);
  inv.gold -= n; e.loot += n;
  hitReaction(4, e);
  e.startFlee(player);
  flash(n ? `Thief! ${n} gold stolen. Kill it to get it back.` : 'A thief rifles your pockets and finds nothing.', 'bad');
  discover('enemy:thief', 'Thief Goblin');
}

// ---- dash and knockback ---------------------------------------------------
function tryDash() {
  if (state !== 'play' || cb.dashCd > 0 || (cb.dash.n < 1 && !dev.on) || cb.eat || cb.draw || knock.m > 0 || player.dashS.t > 0
      || pst.has('stun') || pst.has('daze') || pst.moveMul() < 0.3) return false;
  if (!dev.on && cb.stamina < TUNE.dashStam) { cb.exhT = 0.5; return false; }   // too tired: the stamina bar flashes
  spend(TUNE.dashStam); cb.dashCd = TUNE.dashCd; if (cb.dash.n > 0) cb.dash.n--; cb.iframe = PD.dashIframe;
  player.startDash(PD.dashDist, TUNE.dashTime);
  loud(TUNE.dashNoise); Sfx.play('dash');
  return true;
}

// Knockback: a short eased slide (about a quarter second) of `metres` along (dx, dz), stepped through the player's own collision (walls and props), so it never carries you
// through a wall: a blocked step slides along the wall or ends the push. One shared state, no allocation.
const knock = { dx: 0, dz: 0, m: 0, t: 0, dur: 0.25, done: 0 };
function applyKnock(dx, dz, metres) {
  let d = Math.hypot(dx, dz); if (!(metres > 0) || inSafe) return;
  if (d < 1e-6) { dx = Math.sin(player.yaw); dz = Math.cos(player.yaw); d = 1; }   // dead centre of the blast (a dragon landing on you): back the way you face
  player.dashS.t = 0;                                                                // a shove ends a dash
  knock.dx = dx / d; knock.dz = dz / d; knock.m = metres; knock.t = 0; knock.done = 0; knock.dur = 0.2 + 0.03 * metres;
}
function stepKnock(dt) {
  if (knock.m <= 0) return;
  knock.t = Math.min(knock.dur, knock.t + dt);
  const u = knock.t / knock.dur;
  let rem = knock.m * (1 - (1 - u) * (1 - u)) - knock.done;                          // ease out
  while (rem > 1e-4) {
    const s = Math.min(rem, 0.2), mx = knock.dx * s, mz = knock.dz * s;
    let moved = false;
    if (!player.blocked(floor, player.x + mx, player.z)) { player.x += mx; moved = true; }
    if (!player.blocked(floor, player.x, player.z + mz)) { player.z += mz; moved = true; }
    if (!moved) { knock.m = 0; return; }
    knock.done += s; rem -= s;
  }
  if (u >= 1) knock.m = 0;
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
  coopHook('shot', a);                                                // co-op: the partner sees it as a ghost shot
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
  cb.zap = { t: 0, dur: WAND.cd, slow: tired, kind: it.kind };   // (kind: which wand the off hand raises, updateViewmodel)
  if (tired) exhaustedHint();
  const W = WANDS[it.kind];
  launch(it.kind, WAND.speed, 0, { wand: it.kind, life: WAND.range / WAND.speed });
  loud(W.noise); Sfx.play('wand_' + it.kind);
  discover('wand:' + it.kind, W.name);
  if (--it.charges <= 0) { inv.remove(it); flash(`The ${W.name} crumbles to dust.`); }
  else if (it.charges === 1) flash(`The ${W.name} is nearly spent (1 charge).`);
}
const wandFxY = e => Math.max(0.3, Math.min(1.5, (e.T.height || 1.7) * 0.6 * (e.scaleK || 1))) + (e.alt || 0);   // about its chest (the wire carries a height; Reforged draws the impact as a floor ring)
function hurtByWand(e, dmg) {                                  // wands ignore armour and hit zones
  const killed = e.hurt(dmg * PD.dmgMul * (e.bs ? bossTakeMul(e, 'body') : 1), coop.src || player);   // (a boss's open window counts for a bash and a wand too; co-op: coop.src is the guest whose bolt it was)
  Sfx.play(killed ? 'edie' : 'ehurt');
  if (killed) { if (e.boss) bossDefeated(e); else makeCorpse(e, false); }
  return killed;
}
function applyWand(kind, e) {
  if (coop.guest) return coop.wand(kind, e);                       // co-op guest: the host works the whole wand (damage, statuses, push, chain)
  const W = WANDS[kind], tag = s => discover('status:' + s, STATUS[s].name);
  if (coop.host && !coop.src) coop.fx(0, kind, e.x, wandFxY(e), e.z, 1);   // (the guest's own bolt already flashed on its screen when it landed)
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
    if (o && coop.host) coop.fx(0, 'lightning', o.x, wandFxY(o), o.z, 0.7);
    if (o && !hurtByWand(o, W.chainDmg) && o.addStatus('stun', W.chainStun)) tag('stun');
    HUD.mark(o ? 'LIGHTNING ARCS' : 'LIGHTNING +STUN', '#ffe84a');
  } else if (kind === 'force') {
    const by = coop.src || player, dx = e.x - by.x, dz = e.z - by.z, d = Math.hypot(dx, dz) || 1;   // (co-op: pushed away from whoever zapped)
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
    if (coop.host) coop.fx(1, 'force', e.x, 0, e.z, hitWall ? 2.6 : 1.8);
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
  if (coop.host) coop.fx(1, 'rage', player.x, 0, player.z, RAGE.radius);
  const victims = coop.guest ? coop.rage() : rageVictims(enemies, player.x, player.z).filter(e => e.enrage(RAGE.dur, player.x, player.z));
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
const MAX_STUCK = BOW.maxStuck;       // recoverable arrows lying about (40; the pool, 64 slots, is shared with live shots)

// An enemy's shot: an archer's arrow, a shaman's hex, a boss's crow, cleaver, bottle or fireball. s: { from (the shooter), kind,
// speed, x/y/z (muzzle; default the shooter and 1.25 m up), tx/tz (aim; default you), time (an exact lob onto the spot, `speed`
// ignored), dmg (a multiplier), mv (the boss move that threw it), ring (the telegraph ring a fireball lands in), fan (radians the
// aim is turned about the vertical) }. Returns false when it could not be loosed.
function spawnEnemyShot(s) {
  if (!projectiles) projectiles = buildProjectiles(stage);
  const e = s.from, kind = BOSS_SHOT[s.kind] || PROJ_KINDS[s.kind] ? s.kind : 'hex', bk = BOSS_SHOT[kind];
  const g = bk ? bk.g : kind === 'arrow' ? 4 : 0;                                  // arrows drop, boss shots by their table, the rest fly flat
  const sx = s.x !== undefined ? s.x : e.x, sy = s.y !== undefined ? s.y : 1.25, sz = s.z !== undefined ? s.z : e.z;
  const tgt = coop.shotTgt || player;                                              // co-op: the host aims a shot at whichever player the shooter is hunting
  const tx = s.tx !== undefined ? s.tx : tgt.x, ty = s.time ? 0.05 : eyeY() - 0.3, tz = s.tz !== undefined ? s.tz : tgt.z;   // (a lobbed fireball: its own landing spot on the floor, s.time s from now)
  const dx = tx - sx, dy = ty - sy, dz = tz - sz, dist = Math.hypot(dx, dz) || 1, t = s.time || Math.max(0.05, Math.hypot(dx, dy, dz) / (s.speed || 14));
  const jitter = s.time ? () => 0 : () => (gameRng() - 0.5) * 0.05 * dist / t;   // a little inaccuracy (none for a fireball: its ring on the floor is exact)
  const a = { slot: projectiles.take(kind), kind, x: sx, y: sy, z: sz, vx: dx / t + jitter(), vy: (dy + 0.5 * g * t * t) / t, vz: dz / t + jitter(), gravity: g, life: 4,
              owner: 'enemy', from: e, dmg: s.dmg || 1, mv: s.mv || null, ring: s.ring === undefined ? -1 : s.ring };
  if (s.fan) { const c = Math.cos(s.fan), n = Math.sin(s.fan), vx = a.vx; a.vx = vx * c - a.vz * n; a.vz = vx * n + a.vz * c; }   // a fan of shots: turn the velocity about the vertical axis
  if (s.vel) { a.vx = s.vel[0]; a.vy = s.vel[1]; a.vz = s.vel[2]; }              // co-op guest: the host's exact flight (js/net/coop.js 'sp')
  shots.push(a);
  coopHook('shotSent', a, s);
  const snd = { arrow: 'bow', bolt: 'bow', dart: 'bow', bottle: 'swing', axe: 'swing', hex: 'wand_sleep', curse: 'wand_sleep', page: 'wand_sleep', thorn: 'wand_frost', spore: 'wand_frost', shard: 'wand_frost', fire: 'wand_fire', crow: 'wand_lightning' };
  Sfx.play(snd[kind] || 'wand_sleep', 0.8);
  return true;
}
// An arrow that has landed: either it lies there to be picked up, or it is lost.
function stickArrow(a, hitEnemy) {
  const stuck = shots.reduce((n, s) => n + (s.stuck ? 1 : 0), 0);
  if (!(gameRng() < (hitEnemy ? BOW.recoverHit : BOW.recoverWorld)) || stuck >= MAX_STUCK) return false;
  a.stuck = true; coopHook('stuck', a);
  if (!hitEnemy && a.px !== undefined) { a.x = a.px; a.z = a.pz; }
  a.y = 0.05;
  projectiles.place(a.slot, a.x, a.y, a.z, a.vx || 0.001, 0, a.vz);
  return true;
}

function updateShots(dt) {
  if (!projectiles) return;
  for (let i = shots.length - 1; i >= 0; i--) {
    const a = shots[i];
    if (a.ghost) { coopGhostStep(a, i, dt); continue; }                 // the partner's shot: flies and vanishes, hurts nobody (js/net/coop.js)
    if (a.stuck) {
      if (Math.hypot(a.x - player.x, a.z - player.z) < 1.0 && inv.arrows < QUIVER_MAX) {
        coopHook('unstuck', a); inv.arrows++; addLog('Picked up an arrow.', 'good'); projectiles.free(a.slot); shots.splice(i, 1);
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
        else if (hit.type === 'ally') allyShotHit(a, hit);
        else if (hit.type === 'hit') dealHit(hit.e, hit.zone, a.dmg, a.w, 0);
        if (a.owner === 'player') { pending.push({ x: a.x, z: a.z, r: BOW.impactNoise, src: null }); keep = stickArrow(a, hit.type === 'hit'); }
      }
      if (a.ring >= 0) bossTeleOff(a.ring);
      if (!keep) { projectiles.free(a.slot); shots.splice(i, 1); }
      continue;
    }    if (a.life <= 0) { if (a.ring >= 0) bossTeleOff(a.ring); projectiles.free(a.slot); shots.splice(i, 1); continue; }
    projectiles.place(a.slot, a.x, a.y, a.z, a.vx, a.vy, a.vz);
  }
  projectiles.flush();
}

// A fireball landing (the Cinder Wyrm's volley): the ground burns there a moment, and anyone within the ring is hit like by any ground move (a block still hurts, knockback).
function fireBurst(a) {
  const mv = a.mv; bossFlameAdd(a.x, a.z, mv.r * 0.6, 1.5);
  if (!a.from.dead && Math.hypot(a.x - player.x, a.z - player.z) <= mv.r + player.radius) resolveEnemyAttack(a.from, 'body', false, mv, a.dmg, a);
}

// A bottle that reached the floor: it leaves an ale puddle, and anyone within its splash radius is hit like by a thrown bottle (blockable).
function bottleLand(a) {
  const mv = a.mv; bossPuddleAdd(a.x, a.z, mv);
  if (Math.hypot(a.x - player.x, a.z - player.z) <= mv.splash + player.radius) resolveEnemyAttack(a.from, 'body', true, mv, a.dmg, a);
}

// An enemy shot (arrow, hex, thorn, curse, dart) that reached the player's ally first: arrows hurt by zone, the others apply their status.
function allyShotHit(a, ev) {
  const al = ev.e, k = a.kind;
  if (k === 'thorn') al.addStatus('bleed', 4); else if (k === 'dart') al.addStatus('bleed', 5); else if (k === 'curse') al.addStatus('slow', 5); else if (k === 'hex') al.addStatus(gameRng() < 0.5 ? 'slow' : 'daze', 4);
  else al.hurt(TUNE.enemyDmg * a.from.dmgMul * ZONE_MUL[ev.zone] * (al.resist[ev.zone] || 1), a.from);
}
// Standing in burning ground: bleed, refreshed while you stay.
function flameBurn() {
  if (!pst.has('bleed')) { discover('status:bleed', STATUS.bleed.name); addLog('Burning: Bleed!', 'bad'); }
  pst.apply('bleed', 3);
}

// An enemy shot reaching you. A dart, a thorn, a curse and a hex only apply a status (no damage, and no block stops them);
// every other kind hurts by where it landed, by your height, and a shield or a guard can block it like a blow.
function enemyShotHit(a) {
  if (inSafe) return;
  const k = a.kind, src = { x: a.x - a.vx, z: a.z - a.vz };            // where it came from, for the damage arrow
  const stat = (name, dur, mark, col, log) => { hitReaction(4, src); if (pst.apply(name, dur)) discover('status:' + name, STATUS[name].name); HUD.mark(mark, col); addLog(log, 'bad'); };
  if (k === 'dart') return stat('bleed', 5, 'POISONED', '#7aff5a', 'Poisoned: Bleed!');      // a poison dart: bleed for 5 s
  if (k === 'thorn') return stat('bleed', 4, 'THORNS', '#6aff6a', 'Thorns: Bleed!');          // thorns make you bleed
  if (k === 'curse') return stat('slow', 5, 'CURSED', '#9adaff', 'Cursed: Slow!');            // a curse slows you
  if (k === 'hex') { const s = gameRng() < 0.5 ? 'slow' : 'daze'; return stat(s, 4, 'HEXED', '#c58aff', `Hexed: ${STATUS[s].name}!`); }   // a hex slows or dazes
  const zone = a.y > player.eye - 0.4 ? 'head' : a.y > 0.65 ? 'body' : 'legs';       // where it landed, by your height
  resolveEnemyAttack(a.from, zone, true, a.mv, a.dmg, src);                          // a boss's shot: the move's damage, blockable like an arrow (passed in, the boss's own move state is untouched)
}