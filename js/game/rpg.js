// ============================================================================
//  PROGRESSION AND UPKEEP: XP, level points, hunger, eating, and the statuses
//  on the player. The rules are in core/ (progress, hunger, status); this file
//  joins them to the run. State shared with main.js: prog, PD, inv, cb, player.
// ============================================================================

const HUNGER_MSG = { hungry: 'Your stomach growls. You are hungry.', weak: 'You feel weak with hunger.',
                     starving: 'You are starving! Find food.', fed: 'You feel fed.' };

let xpT = 0;                       // seconds the XP popup stays up
function xpPopup(text, color) {
  const x = el('xpgain');
  x.textContent = text; x.style.color = color; x.style.opacity = 1; xpT = 2.2;
}

// XP for one dead enemy. Summons give none, a respawned guard a share, a clean
// sneak kill a bonus; bosses and quest targets ignore the floor's budget.
function awardKill(e, sneak) {
  if (e.minion || e.isAlly || e.paid) return;
  e.paid = true;
  const exempt = !!(e.boss || (e.spec && e.spec.mini));
  let base = e.boss ? (e.final ? PROG.xpFinalBoss : PROG.xpStageBoss * stageFactor(stageNum, TUNE))
                    : killXp(e.T, stageNum, floorNum, TUNE);
  if (!e.boss) { if (e.resp) base *= TUNE.xpRespawn; if (sneak) base *= 1 + TUNE.xpSneak; }
  if (coop.on && !coop.share(e, base, exempt)) return;     // co-op: each player within range of the kill gets the XP (the host pays itself, the guest by 'xp')
  gainXp(base, exempt);
}
function gainXp(base, exempt) {
  const r = prog.award(base, floorKey(stageNum, floorNum), xpBudget(stageNum, floorNum, TUNE), exempt, TUNE);
  if (r.up) {
    Sfx.play('levelup');
    const parts = [];
    if (prog.pts) parts.push(`${prog.pts} stat point${prog.pts > 1 ? 's' : ''}`);
    if (prog.skp) parts.push(`${prog.skp} skill point${prog.skp > 1 ? 's' : ''}`);
    flash(`Level ${prog.level}! ${parts.join(' and ')} to spend (${keyName(KEYS.inventory)})`, 'good');
    xpPopup('LEVEL ' + prog.level, '#7fffd4');
  } else if (r.capped) xpPopup(r.xp ? `no more XP here (+${r.xp})` : 'no more XP here', '#9a9a9a');
  else if (r.xp) xpPopup(`+${r.xp} XP`, '#9ad4ff');
}
const questXp = () => gainXp(PROG.xpQuest * stageFactor(stageNum, TUNE), true);

// Spend a point ('stat' or 'skill'), instantly and for good.
function spendPoint(kind, id) {
  if (!(kind === 'stat' ? prog.spendStat(id) : prog.spendSkill(id))) return false;
  derive(prog, TUNE, PD);
  if (id === 'vig') { inv.maxHp += TUNE.lvVigorHp; inv.hp += TUNE.lvVigorHp; }   // added, not recomputed: a shrine may have taken max HP
  else if (id === 'end') { STAMINA_MAX = PD.stamMax; cb.stamina += TUNE.lvEndStam; }
  else if (id === 'dashCh') cb.dash.n++;
  return true;
}

// ---- statuses on the player ----------------------------------------------
function addStatus(name, dur) {
  if (!pst.apply(name, dur)) return false;
  discover('status:' + name, STATUS[name].name);
  addLog(STATUS[name].name + '!', 'bad');
  return true;
}

// ---- eating ---------------------------------------------------------------
function startEat(it) {
  if (cb.eat || !inv.find(it.id)) return;
  if (hunger.v >= 97) { flash('You are not hungry.'); return; }
  cb.eat = { it, t: 0, dur: FOOD[it.kind].time, n: 0 };
}
function finishEat() {
  const it = cb.eat.it, f = FOOD[it.kind]; cb.eat = null;
  const hearth = world.decorObjs.some(o => o.kind === 'hearth' && Math.hypot(o.x - player.x, o.z - player.z) < 3.2);
  const feed = Math.round(f.feed * (hearth ? 1.25 : 1));
  hunger.feed(feed);
  if (f.buff) inv.buffs[f.buff] = BUFF_TIME[f.buff];
  if (--it.n <= 0) inv.remove(it);
  flash(`Ate ${f.name}${hearth ? ' by the fire' : ''}. +${feed} food`, 'good');
}

// AK's Dumbass: Corner Time (crouch still and unnoticed guards look past you)
// and Cone of Shame (the first guard per floor to spot you bursts out laughing).
// Returns true while you are hidden.
const hat = { still: 0, hidden: false, hiddenT: 0, cd: 0, coned: new Set() };
function hatUpdate(dt) {
  if (hat.cd > 0) hat.cd -= dt;
  if (!wearingDunce(inv)) { hat.still = 0; hat.hidden = false; return false; }
  const moving = Math.hypot(player.vx, player.vz) > 0.3 || cb.atk || cb.draw || cb.eat;
  const hunted = enemies.some(e => !e.dead && e.state === 'alert' && !e.boss && !e.T.fleer);
  if (hat.hidden) {
    hat.hiddenT += dt;
    if (moving || !player.crouching || hunted || hat.hiddenT > DUNCE.hideMax) { hat.hidden = false; hat.cd = DUNCE.hideCd; hat.still = 0; flash('Guards can see you again.'); }
  } else if (player.crouching && !moving && !hunted) {
    if ((hat.still += dt) >= DUNCE.hideStill && hat.cd <= 0) { hat.hidden = true; hat.hiddenT = 0; flash('You crouch motionless. The guards look right past you.'); }
  } else hat.still = 0;
  const key = floorKey(stageNum, floorNum);
  if (!hat.coned.has(key)) {
    const g = enemies.find(e => !e.dead && e.state === 'alert' && e.seen && !(e.rageT > 0) && !e.boss && !e.T.fleer);
    if (g) { hat.coned.add(key); if (g.addStatus('stun', DUNCE.laugh)) { discover('status:stun', 'Stun'); flash('A guard spots your hat and bursts out laughing!'); } }
  }
  return hat.hidden;
}

// Everything about your body that moves with time. Called once a frame from
// updateCombat, before anything reads speed or stamina.
function updateUpkeep(dt) {
  const bleed = pst.update(dt);
  const safe = dev.on || inSafe;
  if (bleed > 0 && !safe && inv.hp > 1) inv.hp = Math.max(1, inv.hp - bleed);   // bleeding never kills on its own
  if (pst.has('daze')) spend(STATUS.daze.drain * dt);
  if (!safe) {
    const r = hunger.update(dt, { sprinting: player.sprinting, still: Math.hypot(player.vx, player.vz) < 0.2, crouching: player.crouching }, gameRng);
    if (r.growl) loud(r.growl);
    if (r.hp && inv.hp > 1) inv.hp = Math.max(1, inv.hp - r.hp);                // starving hurts but never kills
    if (r.stage) { flash(HUNGER_MSG[r.stage], r.stage === 'fed' ? 'good' : 'bad'); if (r.stage !== 'fed') discover('item:hunger', 'Hunger'); }
  }
  if (!dev.on && bleed <= 0) {            // passive healing, up to a ceiling, slower the hungrier you are
    const cap = inv.maxHp * hunger.healCap(inv.hp / inv.maxHp);
    if (inv.hp < cap) inv.hp = Math.min(cap, inv.hp + hunger.hpRegen() * dt);
  }
  if (inv.eatReq) { startEat(inv.eatReq); inv.eatReq = null; }
  if (cb.eat) {
    const ea = cb.eat; ea.t += dt; cb.atk = null; cb.block = false; cb.draw = null;
    player.speedMul *= 0.5;                                 // you shuffle while eating
    if ((ea.n += dt) > 0.6) { ea.n = 0; loud(2); }
    if (!inv.find(ea.it.id)) cb.eat = null; else if (ea.t >= ea.dur) finishEat();
  }
  if (xpT > 0 && (xpT -= dt) <= 0) el('xpgain').style.opacity = 0;
}
