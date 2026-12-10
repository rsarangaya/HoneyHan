// ============================================================================
//  THE BOSS STATE MACHINE
// ----------------------------------------------------------------------------
//  Drives whatever BOSS_DEFS (js/core/bossdefs.js) describes: phases by HP,
//  weighted move choice with per-move and global cooldowns, chained combos,
//  leaps, charges, summons, and the dragon's whole flight cycle.
//
//  A phase only ever advances out of chase or recover, so a boss can never
//  change phase in the middle of a swing and swallow the hit you earned.
// ============================================================================


// ---- state machine ----
// Co-op: every strike also tests the OTHER player (e.other, set on the host by js/coop.js, which resolves it through e.otherHit). Solo: e.other is undefined.
function bossOther(e, mv, los) {
  const o = e.other; if (!o || (los && !hasLOS(e.floor, e.x, e.z, o.x, o.z))) return;
  const z = moveHits(mv, e, o); if (z) e.otherHit(z);
}
// Where a blink lands: `dist` m behind the player (opposite his facing), nearer if a wall or prop is there, else in front of him, else it stays put. Writes bs.tx / bs.tz.
function bossBlinkSpot(e, player, dist) {
  const bs = e.bs, sx = Math.sin(player.yaw), sz = Math.cos(player.yaw); collider.props = e.floor.solids; const r0 = collider.radius; collider.radius = e.r || r0;   // test with the boss own radius, not the shared 0.4 m
  for (let i = 0; i < 6; i++) {
    const d = dist * (i < 3 ? 1 - i * 0.25 : -(1 - (i - 3) * 0.25)), x = player.x + sx * d, z = player.z + sz * d;
    if (!Player.prototype.blocked.call(collider, e.floor, x, z)) { bs.tx = x; bs.tz = z; collider.radius = r0; return; }
  }
  collider.radius = r0; bs.tx = e.x; bs.tz = e.z;
}
function bossLock(e, player) {
  const bs = e.bs, mv = bs.mv; if (mv.shape === 'blink') { bossBlinkSpot(e, player, mv.behind || 3); return; }
  if (mv.shape === 'land') { bossLandSpot(e, player); return; }
  let dx = player.x - e.x, dz = player.z - e.z; const d = Math.hypot(dx, dz) || 1;
  dx /= d; dz /= d; bs.dx = dx; bs.dz = dz;
  const k = mv.shape === 'leap' && mv.maxD > 0 ? (d > mv.maxD ? mv.maxD : Math.max(0, d - (mv.stop || 0))) : d;   // a leap lands `stop` m short of you (so it never lands on top of you), or 10 m out at most
  bs.tx = e.x + dx * k; bs.tz = e.z + dz * k;
  if (mv.shape === 'dive') bossDiveLine(e, d);
}
// ---- the flying boss (the Cinder Wyrm): x, z are logical as ever, e.alt is its height. It orbits its home point (the arena centre), dives, lands and takes off on a clock (bs.cyc). ----
// Where it lands: on you if that spot is open for its body, else the nearest open spot toward home (the dais). Writes bs.tx / bs.tz and the glide origin.
function bossLandSpot(e, player) {
  const bs = e.bs; collider.props = e.floor.solids; const r0 = collider.radius; collider.radius = e.r || r0;
  let x = player.x, z = player.z;
  for (let i = 0; i < 16 && Player.prototype.blocked.call(collider, e.floor, x, z); i++) { const dx = bs.hx - x, dz = bs.hz - z, d = Math.hypot(dx, dz) || 1; x += dx / d * 1.5; z += dz / d * 1.5; }
  if (Player.prototype.blocked.call(collider, e.floor, x, z)) { x = bs.hx; z = bs.hz; }
  collider.radius = r0; bs.tx = x; bs.tz = z; bs.ox = e.x; bs.oz = e.z; bs.a0 = e.alt;
  bs.y0 = Math.hypot(x - e.x, z - e.z) > 1 ? Math.atan2(-(x - e.x), -(z - e.z)) : e.yaw;
}
// The line of a dive: d m to you plus mv.exit beyond, cut short where a wall or pillar would be in the way (bs.dl); bs.dd is where it skims lowest (over you).
function bossDiveLine(e, d) {
  const bs = e.bs, mv = bs.mv; collider.props = e.floor.solids; const r0 = collider.radius; collider.radius = 2;
  let L = d + (mv.exit || 12);
  for (let s = 3; s < L; s += 2) if (Player.prototype.blocked.call(collider, e.floor, e.x + bs.dx * s, e.z + bs.dz * s)) { L = Math.max(4, s - 2); break; }
  collider.radius = r0; bs.dl = L; bs.dd = Math.max(3, Math.min(d, L - 2)); bs.ox = e.x; bs.oz = e.z; bs.a0 = e.alt;
}
// The orbit radius for this flight: the first of def.fly.radii whose ring is clear of walls and pillars (else the one with the fewest blocked samples). Runs once per take-off.
function bossOrbitR(e) {
  const bs = e.bs, f = e.def.fly; collider.props = e.floor.solids; const r0 = collider.radius; collider.radius = 2.4;
  let best = f.radii[0], bn = 1e9;
  for (let k = 0; k < f.radii.length && bn > 0; k++) {
    const R = f.radii[k]; let n = 0;
    for (let i = 0; i < 48; i++) { const a = i * Math.PI / 24; if (Player.prototype.blocked.call(collider, e.floor, bs.hx + Math.cos(a) * R, bs.hz + Math.sin(a) * R)) n++; }
    if (n < bn) { bn = n; best = R; }
  }
  collider.radius = r0; return best;
}
const bossCyc = (e, air) => { const c = e.def.fly.cyc[Math.min(e.bs.phase, e.def.fly.cyc.length - 1)]; return air ? c[0] : c[1]; };   // seconds of this stance in the current phase
// One frame of the orbit: ease the radius toward bs.R (5 m/s), go round at fly.speed, face the way it flies, and ease the height to fly.alt (bobbing).
function bossOrbit(e, dt) {
  const bs = e.bs, f = e.def.fly, sp = f.speed * bs.spd * e.st.moveMul(), ax = e.x - bs.hx, az = e.z - bs.hz, rad = Math.hypot(ax, az) || 1, ang = Math.atan2(az, ax);
  const nr = rad + Math.max(-5 * dt, Math.min(5 * dt, bs.R - rad)), na = ang + bs.cw * sp * dt / Math.max(nr, 6);
  e.yaw = turnToward(e.yaw, Math.atan2(bs.cw * Math.sin(na), -bs.cw * Math.cos(na)), 3 * dt);   // along the tangent
  e.x = bs.hx + Math.cos(na) * nr; e.z = bs.hz + Math.sin(na) * nr; e.walkT += sp * dt;
  e.alt += (f.alt + f.bob * Math.sin(bs.fp * 1.1) - e.alt) * (1 - Math.exp(-2.2 * dt));
}
// The glide of a landing: k 0..1 over the wind-up, from where it was (bs.ox, oz, a0) onto the locked spot, easing in and out.
function bossGlide(e, k) { const bs = e.bs, s = k * k * (3 - 2 * k); e.x = bs.ox + (bs.tx - bs.ox) * s; e.z = bs.oz + (bs.tz - bs.oz) * s; e.alt = bs.a0 * (1 - s); }
// The dive: along the locked line at mv.speed, height easing from where it was down to mv.low over you and back up to the orbit height. Returns the zone when it passes over you (once).
function bossDive(e, dt, player) {
  const bs = e.bs, mv = bs.mv, f = e.def.fly, sp = (mv.speed || 22) * bs.spd, lo = mv.low || 1.6;
  bs.run = Math.min(bs.dl, bs.run + sp * dt);
  const run = bs.run, D = bs.dd, L = bs.dl, u = run <= D ? run / D : (run - D) / Math.max(0.01, L - D), c = (1 - Math.cos(Math.PI * Math.min(1, u))) * 0.5;
  e.x = bs.ox + bs.dx * run; e.z = bs.oz + bs.dz * run; e.alt = run <= D ? bs.a0 + (lo - bs.a0) * c : lo + (f.alt - lo) * c;
  e.yaw = Math.atan2(-bs.dx, -bs.dz); e.walkT += sp * dt * 0.2;
  let attack = null;
  if (e.other && !bs.hit2) { const z2 = diveHit(mv, bs.ox, bs.oz, bs.dx, bs.dz, run, e.alt, e.other); if (z2) { bs.hit2 = true; e.otherHit(z2); } }
  if (!bs.hit) { const z = diveHit(mv, bs.ox, bs.oz, bs.dx, bs.dz, run, e.alt, player); if (z) { bs.hit = true; attack = z; } }
  if (run >= L) { bossTeleHide(); bossAfter(e, mv, player); }
  return attack;
}
function bossTakeoff(e) { const bs = e.bs; bs.air = true; bs.cyc = bossCyc(e, true); bs.R = bossOrbitR(e); bs.cw = -bs.cw; e.atkCd = Math.max(e.atkCd, 1.2); }
function bossLand(e) { const bs = e.bs; e.x = bs.tx; e.z = bs.tz; e.alt = 0; bs.air = false; bs.cyc = bossCyc(e, false); bs.hp0 = e.hp; e.pk = ''; e.rp = 0; e.stuckT = 0; }   // touchdown: the land stance starts, and the early take-off counts damage from here
// The flying boss's chase step. Returns true when it handled the frame (orbiting, or starting the landing / the take-off), false to walk after you like the others.
function bossFly(e, dt, player, dist) {
  const bs = e.bs, f = e.def.fly;
  if (!bs.air) { if (bs.cyc > 0) return false; bossStart(e, e.def.byId.buffet, player); return true; }
  bossOrbit(e, dt);
  if (bs.cyc <= 0) { bossStart(e, e.def.byId.land, player); return true; }
  if (e.atkCd <= 0 && e.alt > f.alt - 1.2) { const mv = bossPick(e, dist); if (mv) bossStart(e, mv, player); }
  return true;
}
function bossLive(e) { let live = 0; const all = Enemy.all; for (let i = 0; i < all.length; i++) if (all[i].minion === e && !all[i].dead) live++; return live; }
function bossPick(e, dist) {
  const bs = e.bs, mvs = e.def.moves, cand = bs.cand; let n = 0, tot = 0;
  for (let i = 0; i < mvs.length; i++) {
    const mv = mvs[i];
    if (mv.chain || bs.phase < mv.phase[0] || bs.phase > mv.phase[1] || bs.cd[mv.id] > 0 || !!mv.air !== bs.air) continue;   // (air moves only in the air, the others only on the ground)
    if (dist < (mv.minD || 0) || dist >= (mv.maxD || mv.reach || e.reach)) continue;
    if (mv.shape === 'summon' && bossLive(e) >= (mv.cap || e.def.summonCap || 4)) continue;   // the cap is full: no howl
    cand[n++] = i; tot += mv.weight;
  }
  if (n === 0) return null;
  if (n === 1) return mvs[cand[0]];                       // no random draw for a single choice (keeps seeded runs identical to the old single swing)
  let r = gameRng() * tot;
  for (let i = 0; i < n; i++) { r -= mvs[cand[i]].weight; if (r < 0) return mvs[cand[i]]; }
  return mvs[cand[n - 1]];
}
function bossStart(e, mv, player) {
  const bs = e.bs;
  bs.mv = e.mv = mv; bs.st = 'telegraph'; e.winding = true; e.windT = 0;
  e.zone = mv.zone === 'rand' ? pickZone(e.T.zones) : mv.zone; e.hitMul = mv.dmg;
  if (mv.lowHead) bs.lowT = mv.wind * bs.windMul + STRIKE_T + (mv.lowT || 0.6);   // the head drops for the strike and just after it
  bossLock(e, player);
}
function bossAfter(e, mv, player) {
  const bs = e.bs, by = e.def.byId; let nx = null;
  if (mv.next) { if (typeof mv.next === 'string') nx = by[mv.next]; else for (let i = 0; i < mv.next.length && !nx; i++) { const c = by[mv.next[i]]; if (c && bs.phase >= c.phase[0] && bs.phase <= c.phase[1]) nx = c; } }
  if (nx && bs.phase >= nx.phase[0] && bs.phase <= nx.phase[1]) { bs.nx = nx; bs.st = 'chain'; bs.combo++; return; }   // started next frame, after this hit is resolved
  bs.combo = 0;
  if (mv.after === 'fly') bossTakeoff(e);
  if (mv.expose) { bs.exp = mv.expose.t; bs.expMul = mv.expose.mul; bs.expAll = !!mv.expose.all; }
  if (mv.rec > 0) { bs.st = 'recover'; bs.t = mv.rec; } else bs.st = 'chase';
}
function bossPhase(e, i) {
  const bs = e.bs, p = e.def.phases[i - 1];
  bs.phase = i; bs.spd = (p.speedMul || 1) * (p.enrage || 1); bs.windMul = p.windMul || 1; bs.gcdMul = p.gcdMul || 1;
  bs.st = 'phase'; bs.t = p.dur === undefined ? 1.2 : p.dur; e.winding = false; e.atkCd = Math.max(e.atkCd, 0.5);
  if (p.add) for (let k = 0; k < p.add.length; k++) bossSummon(e, p.add[k], 1, e.def.summonCap || 4);
}
// A parry staggered it (enemy.js update sees stun > 0): drop the move, hide its telegraph, stand on the ground.
function bossStagger(e) {
  const bs = e.bs; if (bs.st === 'stagger') return;
  if (e.mv && e.mv.lowHead) bs.lowT = 1.0;                // a parried Bite leaves the head down for the stagger
  bs.st = 'stagger'; bs.combo = 0; bs.nx = null; bs.exp = 0; e.mv = null; if (!bs.air) e.alt = 0; bossTeleHide();
}
function bossFire(e, mv, noise) {
  const n = mv.n || 1, bs = e.bs, gap = mv.gap || 0, y = mv.muzzle ? e.alt + mv.muzzle : 1.35 * e.scaleK;
  if (mv.flight) {                                         // lobbed fire: every shot lands mv.flight s from now on its own spot (you, and mv.spread m either side), each with a ground ring from the telegraph pool
    const mx = e.x - Math.sin(e.yaw) * (mv.front || 0), mz = e.z - Math.cos(e.yaw) * (mv.front || 0); collider.props = e.floor.solids;
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * (mv.spread || 0); let tx = bs.tx - bs.dz * o, tz = bs.tz + bs.dx * o;
      if (o && Player.prototype.blocked.call(collider, e.floor, tx, tz)) { tx = bs.tx; tz = bs.tz; }   // not into a wall: then on you
      if (noise.shoot({ from: e, kind: mv.kind, x: mx, y, z: mz, speed: 12, dmg: mv.dmg, mv, fan: 0, tx, tz, time: mv.flight, ring: i }) !== false) bossTeleShow(i, 'disc', tx, tz, 0, mv.r, mv.r);
    }
    // (The old renderer dimmed a shared telegraph material here. The marks
    // now carry their own fill, and bossTeleShow already draws these landing
    // rings at half strength, so there is nothing left to do.)
    return;
  }
  for (let i = 0; i < n; i++) noise.shoot({ from: e, kind: mv.kind, x: e.x - bs.dx * gap * i, y, z: e.z - bs.dz * gap * i, speed: mv.speed || 12, dmg: mv.dmg, mv,   // gap: lined up one behind another
    fan: mv.ring ? (i / n * 360 + (mv.off || 0)) * Math.PI / 180 : n > 1 && mv.arc ? (i / (n - 1) - 0.5) * mv.arc * Math.PI / 180 : 0 });   // ring: spread round the whole circle
}
function bossStrike(e, mv, player, noise, los) {
  const bs = e.bs;
  e.winding = false; e.atkCd = mv.gcd >= 0 ? mv.gcd * bs.gcdMul : e.cooldown; bs.cd[mv.id] = mv.cd;
  noise.emit(e.x, e.z, CLASH_R, e);                       // a fight is loud
  if (mv.shape !== 'leap' && mv.shape !== 'dive' && mv.shape !== 'sweep' && !mv.ticks) bossTeleHide();   // a leap keeps its landing mark until it lands, a whirlwind its circle until it stops, a dive its strip and a sweep its fan
  if (mv.shape === 'leap' || mv.shape === 'charge' || mv.shape === 'dive') { bs.st = 'special'; bs.t = 0; bs.run = 0; bs.ox = e.x; bs.oz = e.z; bs.hit = false; bs.hit2 = false; bs.a0 = e.alt; return null; }
  if (mv.shape === 'sweep') { bs.st = 'sweep'; bs.t = 0; bs.tk = 1; bs.y0 = e.yaw; bs.sg = -bs.sg; bossSweepTick(e, mv, 0); bossOther(e, mv, true); return hasLOS(e.floor, e.x, e.z, player.x, player.z) ? moveHits(mv, e, player) : null; }   // the first tick lands with the strike, the beam turns the other way each time
  if (mv.shape === 'land') bossLand(e);
  if (mv.ticks > 1) { bs.st = 'spin'; bs.t = 0; bs.tk = 1; bossOther(e, mv, false); return moveHits(mv, e, player); }   // the first tick lands with the strike, the rest while it spins
  let attack = null;
  if (mv.shape === 'blink') { e.x = bs.tx; e.z = bs.tz; e.yaw = Math.atan2(-(player.x - e.x), -(player.z - e.z)); }   // gone, and there behind you
  else if (mv.shape === 'projectile') bossFire(e, mv, noise);
  else if (mv.shape === 'summon') bossSummon(e, mv.spawn, mv.n || 1, mv.cap || e.def.summonCap || 4);
  else if (mv.cloud) { if (typeof spawnCloud === 'function') spawnCloud(bs.tx, bs.tz, mv.r, mv.cloud.dur, mv.cloud.daze, true); }   // a spore lob: a daze cloud where you stood, no damage
  else if (mv.shape !== 'cone' || los) attack = moveHits(mv, e, player);   // no swings through a wall corner
  if (!mv.cloud) bossOther(e, mv, mv.shape === 'cone');
  if (mv.lane) { bossLaneAdd(e, mv); if (e.coopFx) e.coopFx('ln', mv); }
  bossAfter(e, mv, player);
  return attack;
}
// The Shield Charge: run along the locked line at mv.speed. Reaching you ends it with the hit (the caller resolves it); a wall or prop ends it with a stagger of mv.selfStun s (e.stun, the one
// stun the boss can get: the Enemy.update stun branch then stands it still and poses it staggered); running out of line just stops it. Returns the hit zone or null.
function bossCharge(e, dt, player) {
  const bs = e.bs, mv = bs.mv, sp = mv.speed || 11, step = sp * dt, nx = e.x + bs.dx * step, nz = e.z + bs.dz * step;
  collider.props = e.floor.solids; const r0 = collider.radius; collider.radius = e.r || r0;
  const free = !Player.prototype.blocked.call(collider, e.floor, nx, nz); collider.radius = r0;
  e.yaw = Math.atan2(-bs.dx, -bs.dz); e.walkT += sp * dt * 5;
  if (free) { e.x = nx; e.z = nz; bs.run += step; }
  if (e.other && !bs.hit2) { const z2 = moveHits(mv, e, e.other); if (z2) { bs.hit2 = true; e.otherHit(z2); } }
  const hit = moveHits(mv, e, player);
  if (hit) { bossAfter(e, mv, player); return hit; }
  if (!free && mv.selfStun) { bs.st = 'recover'; bs.t = 0; bs.combo = 0; e.stun = mv.selfStun; e.atkCd = Math.max(e.atkCd, 0.6); }   // it hit the stonework: a free window
  else if (!free || bs.run >= (mv.len || 16)) bossAfter(e, mv, player);
  return null;
}
// One frame of an alerted boss. Returns the zone of a hit that lands this frame, else null (main.js resolves it). dist/los: to the player, from Enemy.update.
function bossUpdate(e, dt, player, noise, dist, los) {
  const bs = e.bs, def = e.def, cd = bs.cd, mvs = def.moves, dx = player.x - e.x, dz = player.z - e.z;
  let attack = null;
  e.atkCd -= dt;
  for (let i = 0; i < mvs.length; i++) { const id = mvs[i].id; if (cd[id] > 0) cd[id] -= dt; }
  if (bs.exp > 0) bs.exp -= dt;
  if (bs.lowT > 0) bs.lowT -= dt;
  if (e.mv && bs.st !== 'telegraph' && bs.st !== 'attack' && bs.st !== 'special' && bs.st !== 'spin' && bs.st !== 'sweep') e.mv = null;   // a finished move stops being the boss's move (its hit was resolved last frame)
  if (bs.st === 'idle') { if (def.fly) { bs.hx = e.x; bs.hz = e.z; bs.hp0 = e.hp; bs.cyc = bossCyc(e, false); } bs.st = 'chase'; }   // a flying boss wakes on its landing pad: that is its home point
  else if (bs.st === 'stagger') bs.st = 'chase';
  if (def.fly) { bs.cyc -= dt; bs.fp += dt; if (!bs.air && bs.cyc > 0 && bs.hp0 - e.hp >= def.fly.early * e.maxHp) bs.cyc = 0; }   // the stance clock; badly hurt on the ground: up it goes
  if ((bs.st === 'chase' || bs.st === 'recover') && bs.phase < def.phases.length && e.hp <= def.phases[bs.phase].at * e.maxHp) bossPhase(e, bs.phase + 1);
  switch (bs.st) {
    case 'phase': case 'recover':
      e.yaw = turnToward(e.yaw, Math.atan2(-dx, -dz), TUNE.enemyTurnAlert * dt);
      if ((bs.t -= dt) <= 0) bs.st = 'chase';
      break;
    case 'chain': bossStart(e, bs.nx, player); break;
    case 'telegraph': case 'attack': {
      const mv = bs.mv, w = e.windT_; e.windT += dt;
      if (e.windT < w) {
        e.yaw = turnToward(e.yaw, mv.shape === 'dive' ? Math.atan2(-bs.dx, -bs.dz) : mv.shape === 'land' ? bs.y0 : Math.atan2(-dx, -dz), 4 * dt);   // locked once the swing starts (a dive and a landing face their own line)
        if (mv.lock === 'end') bossLock(e, player);
      } else bs.st = 'attack';
      if (mv.shape === 'land') bossGlide(e, Math.min(1, e.windT / w));
      if (mv.ground || mv.tele) bossTeleDraw(e, mv, Math.min(1, e.windT / w));
      if (e.windT >= w + STRIKE_T) attack = bossStrike(e, mv, player, noise, los);
      break;
    }
    case 'spin': {                                                      // the Whirlwind: it stays put and spins; a tick every spin / (ticks - 1) s after the first
      const mv = bs.mv, n = mv.ticks; bs.t += dt;
      e.yaw += 9 * dt; bossTeleDraw(e, mv, 1);
      if (bs.tk < n && bs.t >= bs.tk * (mv.spin || 1.6) / (n - 1)) {
        bs.tk++; e.hitMul = mv.dmg; attack = moveHits(mv, e, player); bossOther(e, mv, false);
        if (bs.tk >= n) { bossTeleHide(); bossAfter(e, mv, player); }
      }
      break;
    }
    case 'sweep': {                                                     // the Fire Sweep: the beam turns mv.sweep degrees over mv.spin s, a tick every mv.tick s (the first came with the strike), flames where it falls
      const mv = bs.mv, n = Math.round(mv.spin / mv.tick); bs.t += dt;
      e.yaw = bs.y0 + bs.sg * mv.sweep * Math.PI / 180 * Math.min(1, bs.t / mv.spin); bossTeleDraw(e, mv, 1);
      if (bs.tk < n && bs.t >= bs.tk * mv.tick) { bossSweepTick(e, mv, bs.tk); bs.tk++; e.hitMul = mv.dmg; if (hasLOS(e.floor, e.x, e.z, player.x, player.z)) attack = moveHits(mv, e, player); bossOther(e, mv, true); }
      if (bs.t >= mv.spin) { bossSweepTick(e, mv, n); bossTeleHide(); bossAfter(e, mv, player); }
      break;
    }
    case 'special': {                                                   // a leap: slide from the take-off point to the locked landing point, arcing up, then the landing circle hits
      const mv = bs.mv, dur = mv.dur || 0.6;
      if (mv.shape === 'charge') { attack = bossCharge(e, dt, player); break; }
      if (mv.shape === 'dive') { attack = bossDive(e, dt, player); break; }
      bs.t += dt;
      let k = Math.min(1, bs.t / dur);
      const nx = bs.ox + (bs.tx - bs.ox) * k, nz = bs.oz + (bs.tz - bs.oz) * k;
      collider.props = e.floor.solids; const r0 = collider.radius; collider.radius = e.r || r0;   // the boss's own body radius, not the shared 0.4 m
      if (!Player.prototype.blocked.call(collider, e.floor, nx, nz)) { e.x = nx; e.z = nz; } else { k = 1; bs.tx = e.x; bs.tz = e.z; }   // a wall or pillar ends the leap there
      collider.radius = r0;
      e.alt = Math.sin(Math.PI * k) * (mv.h || 2.5);
      e.yaw = Math.atan2(-(bs.tx - bs.ox), -(bs.tz - bs.oz));
      if (k >= 1) { e.alt = 0; bossTeleHide(); noise.emit(e.x, e.z, CLASH_R, e); attack = moveHits(mv, e, player); bossOther(e, mv, false); bossAfter(e, mv, player); }
      break;
    }
    default: {                                                          // chase, same movement as every alerted guard
      if (def.fly && bossFly(e, dt, player, dist)) break;              // (a flying boss orbits while it is up, and starts its landing and take-off on the clock)
      if (dist > 1.0 || !e.seen) { if (e.goTo(e.last.x, e.last.z, e.chase, dt) < 0.8 && !e.seen) e.lostT += dt; }
      else e.yaw = turnToward(e.yaw, Math.atan2(-dx, -dz), TUNE.enemyTurnAlert * dt);
      if (!e.seen) e.lostT += dt * 0.5;
      if (los && e.atkCd <= 0) { const mv = bossPick(e, dist); if (mv) bossStart(e, mv, player); }
      if (e.lostT > 3 && !def.fly) { e.aware = 0.6; e.set('searching'); }   // (the dragon never loses you: it keeps its cycle going and hunts from the air)
    }
  }
  return attack;
}

// Tick i of a Fire Sweep: a flame patch on the beam (8 m out, then 3 m farther each tick), mv.flame = { dur, r, n }.
function bossSweepTick(e, mv, i) {
  const d = 8 + 3 * i, x = e.x - Math.sin(e.yaw) * d, z = e.z - Math.cos(e.yaw) * d; bossFlameAdd(x, z, mv.flame.r, mv.flame.dur);
  if (e.coopFx) e.coopFx('fl', mv, x, z);
}

// Summon up to n of enemy type `type` round the boss, never more than cap alive from this boss. Returns how many appeared. Main.js builds them (Enemy.summon).
function bossSummon(e, type, n, cap) {
  if (!Enemy.summon) return 0;
  let live = bossLive(e), made = 0;
  while (made < n && live < cap) { if (!Enemy.summon(e, type)) break; made++; live++; }
  return made;
}

