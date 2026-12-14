// ============================================================================
//  ENEMY STATES THE QUESTS AND WANDS NEED: statuses from you, sleep, rage,
//  creature-against-creature melee, fleeing, and posed non-combatants. Added
//  onto Enemy (js/enemy.js), which calls them from its update().
// ============================================================================

// Steps from (sx, sy) to every reachable tile, -1 where unreachable.
function floodDist(f, sx, sy, out) {
  const { w } = f, st = f.stairs, up = f.up;
  out.fill(-1);
  const q = [sy * w + sx]; out[q[0]] = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi], x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of DIR4) {
      const nx = x + dx, ny = y + dy, ni = ny * w + nx;
      if (wallAt(f, nx, ny) || out[ni] >= 0 || f.blocked[ni] === 1 || (nx === st.x && ny === st.y) || (up && nx === up.x && ny === up.y)) continue;
      out[ni] = out[i] + 1; q.push(ni);
    }
  }
}

// A body that stands somewhere and does nothing on its own: merchant,
// quest-giver, captive, recruit. Never in the enemy list.
function makeNPC(type, tx, ty, seed, faceX, faceZ, extra) {
  const spot = { x: tx, y: ty };
  const n = new Enemy({ x: tx, y: ty, route: [spot, spot], seed, type, npc: true, ...extra }, floor, stage, theme, squad);
  n.yaw = Math.atan2(-(faceX - n.x), -(faceZ - n.z));
  n.sync(0.016);
  world.group.add(n.mesh);
  world.npcs.push(n);
  return n;
}

Object.assign(Enemy.prototype, {
  // Apply a status from something you did. Returns true if it took.
  addStatus(n, dur) {
    if (n === 'stun' && (this.boss || this.noStagger)) return false;
    if (n === 'bleed' && this.T.resistBleed) return false;
    if (n === 'freeze' && this.boss) { n = 'slow'; dur = STATUS.freeze.bossSlow; }
    const ok = this.st.apply(n, dur);
    if (ok && n === 'freeze') this.winding = false;
    if (ok && n === 'stun') { this.stun = Math.max(this.stun, dur || STATUS.stun.dur); this.winding = false; }
    return ok;
  },

  // A sleep wand: blind and deaf until it wakes or is hurt. Bosses never sleep.
  sleep(sec) {
    if (this.boss || this.dead) return false;
    this.sleepT = sec; this.winding = false; this.stun = 0; this.rageT = 0; this.foe = null;
    this.set(this.sentry ? 'post' : 'patrol'); this.aware = 0; this.belief = null; this.seen = false;
    return true;
  },

  // Hanahan's Rage: for dur seconds it hunts the nearest other enemy.
  enrage(dur, fx, fz) {
    if (this.boss || this.dead || this.T.fleer) return false;
    this.rageT = dur; this.rageFrom = { x: fx, z: fz }; this.rageTarget = null;
    this.sleepT = 0; this.winding = false; this.stun = 0; this.dormant = false;
    this.set('alert');
    return true;
  },

  updateRage(dt, noise) {
    this.rageT -= dt;
    if (this.rageT <= 0) {                                   // calm again, and curious about the noise
      this.rageT = 0; this.rageTarget = null; this.winding = false;
      this.belief = { x: this.rageFrom.x, z: this.rageFrom.z }; this.aware = 0.6; this.set('suspect');
      this.sync(dt); return null;
    }
    if (!this.rageTarget || this.rageTarget.dead) {
      this.rageTarget = nearestOther(this, enemies, 30);
      const al = Enemy.ally;
      if (al && !al.dead && al.floor === this.floor
          && Math.hypot(al.x - this.x, al.z - this.z) < (this.rageTarget ? Math.hypot(this.rageTarget.x - this.x, this.rageTarget.z - this.z) : 30)) this.rageTarget = al;
    }
    if (!this.rageTarget) { this.lookAround(dt); this.sync(dt); return null; }
    return this.fightOther(this.rageTarget, dt, noise);
  },

  // Melee against another creature (rage, or the player's ally on either side).
  // Always returns null: it never lands on the player.
  fightOther(t, dt, noise) {
    const dx = t.x - this.x, dz = t.z - this.z, dist = Math.hypot(dx, dz) || 0.001;
    if (this.T.bomb) {                                        // under Rage a bomb goblin rushes the other enemies
      if (dist < BOMB.trigger) { this.blow(); return null; }
      this.goTo(t.x, t.z, this.chase, dt); this.sync(dt); return null;
    }
    this.atkCd -= dt;
    if (this.winding) {
      this.windT += dt;
      if (this.windT < this.windTime) this.yaw = turnToward(this.yaw, Math.atan2(-dx, -dz), 4 * dt);
      if (this.windT >= this.windTime + STRIKE_T) {
        this.winding = false; this.atkCd = this.cooldown;
        noise.emit(this.x, this.z, CLASH_R, this);
        if (dist <= this.reach + 0.5) {
          const dmg = TUNE.enemyDmg * this.dmgMul * ZONE_MUL[this.zone] * ((t.resist && t.resist[this.zone]) || 1);
          const killed = t.hurt(dmg, this);
          Sfx.play('hit', 0.4);
          if (killed && !t.isAlly) { t.cause = this.isAlly ? 'was cut down by the ally' : 'was beaten down by its own side'; makeCorpse(t, false); deathLine(t); }
          else if (!killed && this.rageT > 0 && !t.isAlly && !(t.rageT > 0) && t.enrage(this.rageT, this.rageFrom.x, this.rageFrom.z)) t.rageTarget = this;
        }
      }
    } else {
      if (dist > this.reach * 0.8) this.goTo(t.x, t.z, this.chase, dt);
      else this.yaw = turnToward(this.yaw, Math.atan2(-dx, -dz), 7 * dt);
      if (dist < this.reach && this.atkCd <= 0) { this.winding = true; this.windT = 0; this.zone = pickZone(this.T.zones, this.rng); }
    }
    this.sync(dt);
    return null;
  },

  // A thief that has just robbed you runs to the room farthest away.
  startFlee(player) {
    let best = null, bd = -1;
    for (const r of this.floor.rooms) {
      if (r.locked || r.theme === 'shop') continue;
      const d = Math.hypot((r.cx + 0.5) * TILE - player.x, (r.cy + 0.5) * TILE - player.z);
      if (d > bd) { bd = d; best = r; }
    }
    this.fleeTo = best ? { x: (best.cx + 0.5) * TILE, z: (best.cy + 0.5) * TILE } : null;
    this.fleeT = 9; this.winding = false;
  },

  // The sack thief: never fights, keeps rooms between you and it, and escapes
  // if it reaches the stairs.
  updateFleer(dt, player) {
    const F = this.floor, Q = QUESTS.thief, w = F.w;
    if (Math.hypot(this.x - (F.stairs.x + 0.5) * TILE, this.z - (F.stairs.y + 0.5) * TILE) < Q.escapeDist) { questThiefEscaped(this); return; }
    if ((this.fre = (this.fre || 0) - dt) <= 0) {
      this.fre = Q.think;
      if (!F.fleeSpots) {
        F.fleeSpots = F.rooms.filter(r => !r.locked && r.theme !== 'shop').map(r => nearPoint(F, r.cx, r.cy, 0));
        F.fleeSpots.push({ ...nearPoint(F, F.stairs.x, F.stairs.y, 0), stairs: true });
        F.fleeA = new Int32Array(w * F.h); F.fleeB = new Int32Array(w * F.h);
      }
      floodDist(F, player.tileX, player.tileY, F.fleeA);
      floodDist(F, Math.floor(this.x / TILE), Math.floor(this.z / TILE), F.fleeB);
      let best = null, bs = -1e9;
      for (const s of F.fleeSpots) {
        const k = s.y * w + s.x, dp = F.fleeA[k], dm = F.fleeB[k];
        if (dp < 0 || dm < 0 || dm <= 1 || dm > dp) continue;       // unreachable, already here, or you get there first
        const sc = dp + (s.stairs ? Q.stairsBonus : 0);
        if (sc > bs) { bs = sc; best = s; }
      }
      this.fgoal = best;
    }
    if (this.fgoal) this.goTo((this.fgoal.x + 0.5) * TILE, (this.fgoal.y + 0.5) * TILE, this.chase, dt);
    else this.yaw = turnToward(this.yaw, Math.atan2(-(player.x - this.x), -(player.z - this.z)), 7 * dt);   // cornered: it cowers
    this.lostT = this.seen ? 0 : this.lostT + dt;
    if (this.lostT > Q.giveUp) { this.aware = 0; this.belief = null; this.set('patrol'); }
  },
});

// A death by bleeding or burning still leaves a body, loot and XP.
Enemy.prototype.onDot = e => { if (e.boss) bossDefeated(e); else if (!e.isAlly) { makeCorpse(e, false); deathLine(e); } };
