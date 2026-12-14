// ADAPTED FOR REFORGED (C2). This was upgrades' js/coop.js; what changed, so a reader can tell it from the original:
//  - every id on the wire is a generator `gid` (core/gen.js stampIds), never an array index: an enemy is e.nid = spec.gid, a prop is o.p.gid, a bell is its decor
//    gid, a shelf is its mover gid; things made in play take newGid(floor) from the host. Lookups are Maps (coopByNid, coopProp, coopDecor, coopMover).
//  - `stage` is Reforged's renderer object: the stage NUMBER is `stageNum` everywhere here. coopFloorKey is (stageNum - 1) * MAX_FLOOR + floorNum - 1.
//  - shots are not meshes: the partner's arrows and bolts are `ghost` entries in main.js's `shots` list, drawn by the one projectiles pool (CPU-written
//    dynamic geometry, js/gfx/projectiles.js). The partner's avatar is an Enemy puppet (the 'biped' rig and its bone batch), posed through Enemy.pose.
//  - HUD, prompt and screens use Reforged's own (HUD.mark, el('promptText'), Screens, shopUI, dealUI). C3: it IS started from the UI (the Co-op button
//    opens the lobby in js/ui/screens.js, coopMenu) and main.js calls coop.tick / enemies / stairs / share / downed etc. Tests drive it with coop.attach + a fake link.
//  - Nothing below is still marked UNADAPTED: every section is ported to Reforged. All of it sits behind coop.on, so none of it runs in solo play.
//  - Hardening round (safety review): the host clamps how far a guest's reported position may move per packet (coopClampPos); 'wz' (coopWandAllowed), 'pa', 'pd' (coopDropAllowed)
//    and 'ff' are rate-limited and checked like 'hit'; a status riding on a 'hit' must be a real weapon proc, for no longer than that proc (coopProcDur). Still open, and written
//    down in tools/tests/KNOWN-GAPS.md: the first position on a floor is taken as sent, the host cannot see a guest's pack or wand charges, so 'pd' and 'wz' are bounded by rate only.
//  - C4: PORT-PLAN section 5 items 1-6 are fixed here and in net.js: (1) coopHitAllowed (hit budget, rate, reach, sight), (2) the 'sr' check against o.grant and its token,
//    (3) the grant lock timeout and re-send, (4) Net.PROTO + floor fingerprint in hello / ready / go ('rj' refuses), (5) Net.stale on boss and ally packets, (6) go / ga / rs.
//    Tests: tools/tests/browser/coop.defects.test.js and net.test.js.
// Co-op, the game side (2 players, host + guest, js/net.js has the wire). HOST-AUTHORITATIVE: the host runs enemy AI, drops, bosses and
// floor changes. The guest generates the same floors from the host's seed, moves itself (client-side prediction), and shows enemies
// interpolated from the host's snapshots. Everything here is behind `coop.on`; solo play never runs any of it.
// A run can only be joined before it starts (a lobby on the welcome screen; the host presses Start). A disconnect mid run leaves the one
// left playing solo (a guest takes over the enemies), with no rejoin.
// What the partner does or changes is sent so it can be SEEN here: look and poses, arrows and bolts, wand and trap effects, enemy statuses and
// alert marks, shelves, bells, prints, the ally. Per player by design: quest talk and rewards, the shrine, prayer, the shop's stock.
// Known limits: going back up stairs is sealed; the host's guards do not react to the guest's ally. Everything a peer
// sends goes through Net.cleanMsg / Net.packetOk first, and no peer string is ever shown or used as markup.
const COOP = { names: ['Host', 'Guest'], hex: ['#e8a838', '#4aa8ff'], col: [0xe8a838, 0x4aa8ff], stateEvery: 0.05, snapEvery: 1 / 15, snapR: 45, delay: 100, reviveR: 2.2, bodyLen: 1.8,   // reviveR, bodyLen: metres
  // C4 (PORT-PLAN section 5), all in seconds of game time (the tick's dt, so tests that step the game control them): a container's lock on a grant that was never answered, how often the
  // host resends an unacknowledged `go`, when it gives up, how long the guest sees its partner on another floor before asking for a resync, grants a hostile guest may let expire per floor
  grantTimeout: 10, goResend: 1, goTimeout: 15, resyncAfter: 3, grantStrikes: 3,
  hitRate: 10, hitBurst: 14, headroom: 1.25, hitRange: 90,
  // Hardening round: how fast a guest's reported position may move (m/s sustained: the fastest honest sprint with a swift potion, plus headroom; a burst of dash distance + this many metres of knockback),
  // zaps a second a wand allows, drops (pd) a second and a burst, Epic-or-better drops, friendly-fire (ff) blows a second and a burst
  moveBurstExtra: 12, zapRate: 1 / 0.5 * 1.25, zapBurst: 2, pdRate: 1, pdBurst: 6, pdHiRate: 0.1, pdHiBurst: 3, ffRate: 5, ffBurst: 10 };                      // a guest's 'hit' claims: per second and burst, headroom on the damage caps, farthest a ranged hit may come from (m)
// Why a co-op game was stopped, as shown to the player who stopped it and as shown when the partner told them (the 'rj' message).
const COOP_WHY = {
  ver: ['Your partner has a different version of HoneyHan, so co-op cannot work. Both players need the same version.', 'your partner refused: the two games are different versions.'],
  fp: ['Your game and your partner\'s built different floors from the same seed (different game data), so co-op was stopped rather than drift apart.', 'your partner refused: the two games built different floors.'],
  go: ['Your partner never confirmed the move to the next floor, so co-op was stopped rather than drift apart.', 'your partner stopped co-op: they never confirmed the floor change.'],
  sync: ['You and your partner ended up on different floors and could not be brought together, so co-op was stopped.', 'your partner stopped co-op: you were on different floors.'],
};
const coopStats = () => ({ hitDropped: 0, hitPos: 0, hitBig: 0, hitRate: 0, hitRange: 0, hitLos: 0, hitBudget: 0, hitOk: 0, posClamped: 0, wzDropped: 0, wzPos: 0, wzRange: 0, wzLos: 0, wzRate: 0, wzBudget: 0, wzOk: 0, paOk: 0, paDropped: 0, paBoss: 0, paRate: 0, pdDropped: 0, pdRate: 0, pdTier: 0, pdUnique: 0, pdPos: 0, psRefused: 0, ffDropped: 0, ffRate: 0, ffClamped: 0, srRejected: 0, grantResent: 0, grantTimeouts: 0, staleBoss: 0, staleAlly: 0, goResent: 0, goAcked: 0, resyncAsked: 0, resyncAnswered: 0, refused: '' });

const coopS = {
  link: null, role: -1, ready: false, status: '', onStatus: null,
  sid: 0, gtT: 0, lkW: null, lkS: null, lkL: false, look: null, avRole: -1, zapKind: '', plx: 1e9, plz: 1e9, reviving: false, peerRevive: false, mine: new Net.Revive(3),
  ally: null, allyTrack: new Net.Track(), allyIn: { floor: 0, x: 0, z: 0, yaw: 0, flags: 0 }, allyAt: -1e9,
  rp: { block: false, dash: false, draw: false, zap: false, x: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, eye: 1.6, radius: 0.35, crouching: false, sprinting: false, stealthMul: 1, senseMul: 1, tileX: 0, tileY: 0, noiseRadius: 0, on: false, down: false, hp: 1, atk: false, noise: 0, noiseT: 0, lit: 0.5,   // the partner as the AI sees it (Enemy.perceive writes .lit and reads .exposure, as it does on the Player)
    get exposure() { return (0.45 + 0.75 * this.lit) * (this.crouching ? 0.72 : 1) * (this.sprinting ? 1.18 : 1); } },
  av: null, avTrack: new Net.Track(), avSeq: -1, avList: [null], avWind: 0,
  ps: { x: 0, z: 0, yaw: 0, pitch: 0, flags: 0, hp: 1, floor: 0, seq: 0, noise: 0, speed: 0 }, pu: { x: 0, z: 0, yaw: 0, pitch: 0, flags: 0, hp: 1, floor: 0, seq: 0, noise: 0, speed: 0 }, sh: { floor: 0, seq: 0, n: 0 }, se: { nid: 0, x: 0, z: 0, yaw: 0, flags: 0, hp: 0 },
  seq: 0, putBack: false, sent: [], hudNum: -1, sT: 0, nT: 0, snapSeq: 0, snapIn: -1, pulseMax: 0, fk: -1,
  noiseEv: { x: 0, z: 0, r: 0 }, bossOut: {}, bossIn: {}, granted: new Map(), rageAt: 0,
  claims: new Net.ClaimBook(), revive: new Net.Revive(3), gate: new Net.StairGate(8), stairMe: false, stairPeer: false,
  byNid: new Map(), byRef: null, hudEl: null, hudTxt: null, hudBar: null, rng: null,
  // C4: counters (what was refused and why), the guest-claim budgets, per-boss and ally sequence guards, grant tokens, the `go` retry state, the game-time clock
  stats: coopStats(), hitBkt: null, dmgBkt: null, posBkt: null, zapBkt: null, pdBkt: null, pdHiBkt: null, ffBkt: null, bossSeq: new Map(), allySeq: -1, allySeqOut: 0, grantSeq: 0, strikes: 0, busyT: 0,
  clock: 0, goPend: null, lastGo: null, mismSince: -1, rsAt: 0, lastWhy: '',
};
// one byte per floor of the run (Net.cleanMsg's `fk`, 0..255): stage 1..5 x floor 1..5 is at most 25. `stage` is the renderer here, the number is stageNum.
const coopFloorKey = () => (((stageNum - 1) * MAX_FLOOR + floorNum - 1) & 255);

// ---- stable ids: gid -> object (C1). The generator gave every prop, door, decor piece, mover and enemy its `gid`; a peer names things only by it. ----
// propObjs is replaced per floor and has entries pushed and spliced in play (an ally's prop, the shop), so each Map is rebuilt when the array or its length changes.
const coopMaps = { po: null, pn: -1, props: new Map(), dobjs: null, dn: -1, decor: new Map(), mv: null, mvn: -1, movers: new Map() };
function coopProp(gid) {
  const M = coopMaps;
  if (M.po !== propObjs || M.pn !== propObjs.length) { M.po = propObjs; M.pn = propObjs.length; M.props.clear(); for (const o of propObjs) if (o.p.gid !== undefined) M.props.set(o.p.gid, o); }
  return M.props.get(gid);
}
const coopPropId = o => o.p.gid;                                                  // what goes on the wire for a prop (undefined: a runtime prop, never sent)
function coopDecor(gid) {                                                         // a decor piece (a tripwire bell) of the live world
  const M = coopMaps, L = world.decorObjs;
  if (M.dobjs !== L || M.dn !== L.length) { M.dobjs = L; M.dn = L.length; M.decor.clear(); for (const d of L) if (d.src.gid !== undefined) M.decor.set(d.src.gid, d); }
  return M.decor.get(gid);
}
function coopMover(gid) {                                                         // a sliding shelf of the live floor: { m, j } (the mover and its index for the bone)
  const M = coopMaps, L = floor.movers || [];
  if (M.mv !== L || M.mvn !== L.length) { M.mv = L; M.mvn = L.length; M.movers.clear(); L.forEach((m, j) => { if (m.gid !== undefined) M.movers.set(m.gid, { m, j }); }); }
  return M.movers.get(gid);
}

coop.src = null;                                                                   // host: who a wand being worked for the guest came from
// what Net.cleanMsg checks a peer's message against
const coopTables = () => ({ WEAPON_NAMES, ARMOR_NAMES, POTIONS, FOOD, WANDS, STATUS, BOSS_SHOT, ENEMY_TYPES, spearKills: WSTATS.spear.kills, rageCharges: RAGE.charges, doors: floor.doors });
// A death or a co-op end must not be undone by closing a screen that was open (inventory, shop, shrine, pause).
function coopCloseScreens() {
  if (state === 'inv') Screens.closeInv(); else if (state === 'shop') shopUI.close(); else if (state === 'deal') dealUI.close(); else if (state === 'menu' && session.started) el('pause').classList.remove('on');   // (Screens.closePause would also resume play)
}

// ---- connection lifecycle ----
function coopLink() {
  if (coopS.link) coopS.link.close();
  coopS.ready = false;
  coopS.link = new Net.Link({
    onRel: coopMsg, onState: coopState,
    onStatus: t => { coopS.status = t; if (coopS.onStatus) coopS.onStatus(t); },
    onOpen: coopOpened, onClose: coopClosed,
  });
  return coopS.link;
}
// Test seam: hand it any object with the Net.Link surface ({ open, send(o), sendState(view), close() }) and a role (0 host, 1 guest) and it behaves as if that
// link had just connected. force: allow it mid run (the real flow only connects in the lobby, before the run begins). Deliver a peer's packets with
// coop.recv (reliable message) and coop.recvState (a DataView). Nothing in the game calls this.
coop.attach = (link, role, force) => {
  if (coopS.link && coopS.link !== link) coopS.link.close();
  coopS.link = link; coopS.role = role; coopS.ready = !!force;
  coopOpened(force);
  return coop;
};
coop.recv = m => coopMsg(m); coop.recvState = v => coopState(v);                   // (function declarations below are hoisted; tests deliver packets through these)
function coopOpened(force) {
  if (session.started && !force) { coop.leave(); return; }                        // too late: nobody joins a run that has begun
  coop.on = true; coop.host = coopS.role === 0; coop.guest = coopS.role === 1; coop.down = false;
  coopS.revive.secs = TUNE.coopRevive; coopS.gate.wait = TUNE.coopStairWait;
  coopS.mine.secs = TUNE.coopRevive; coopS.mine.t = 0; coopS.reviving = coopS.peerRevive = false; coopS.lkW = coopS.lkS = null; coopS.look = null; coopS.ally = null; coopS.byRef = null;
  coopS.claims.reset(); coopS.sent.length = 0; coopS.fk = -1; coopS.snapIn = -1; coopS.avSeq = -1; coopS.rp.on = false; coopS.rp.down = false; coopS.stairMe = coopS.stairPeer = false;
  coopCapsC = null; const S = coopS, C = coopCaps();                              // C4: fresh counters and budgets for this partner (caps re-derived: TUNE may have been edited)
  S.stats = coop.stats = coopStats(); S.hitBkt = new Net.Bucket(COOP.hitRate, COOP.hitBurst); S.dmgBkt = new Net.Bucket(C.perSec, C.burst);
  S.posBkt = new Net.Bucket(TUNE.sprintSpeed * 1.35 * COOP.headroom, 30); S.zapBkt = new Net.Bucket(COOP.zapRate, COOP.zapBurst);   // (posBkt.burst is re-set from PD.dashDist per packet: a skill can lengthen the dash)
  S.pdBkt = new Net.Bucket(COOP.pdRate, COOP.pdBurst); S.pdHiBkt = new Net.Bucket(COOP.pdHiRate, COOP.pdHiBurst); S.ffBkt = new Net.Bucket(COOP.ffRate, COOP.ffBurst);
  S.bossSeq.clear(); S.allySeq = -1; S.allySeqOut = 0; S.grantSeq = 0; S.strikes = 0; S.busyT = 0; S.clock = 0; S.goPend = S.lastGo = null; S.mismSince = -1; S.rsAt = 0; S.lastWhy = '';
  if (coop.host) coop.send({ k: 'hello', seed: runSeed, stage: 1, floor: 1, v: Net.PROTO, fp: floorFingerprint(floor) });
  coopHud(true);
  if (coopMenu) coopMenu.opened();
}
function coopClosed(why) {
  const wasGuest = coop.guest;
  coopS.lastWhy = why; coopS.goPend = null;
  coop.on = coop.host = coop.guest = false; coopS.ready = false; coopS.rp.on = false; coopS.rp.down = false; coopS.stairMe = coopS.stairPeer = false;
  if (coop.down) { coop.down = false; inv.hp = Math.max(1, inv.maxHp * TUNE.coopReviveHp); }
  if (coopS.av) coopS.av.mesh.visible = false;
  for (const e of enemies) if (e.boss) e.other = e.coopFx = null;
  for (const o of propObjs) if (o.p.busy) coopGrantRelease(o);                   // a container the partner was emptying: still there (the partner is gone, so nobody can dupe it)
  coopHud(false);
  if (coopS.ally && coopS.ally.mesh.parent) coopS.ally.mesh.parent.remove(coopS.ally.mesh);
  coopS.ally = null;
  if (wasGuest) coopTakeover();                                                   // lobby or mid run: puppets must never outlive the link
  if (wasGuest) for (const p of coopS.sent) if (p.fk === coopFloorKey()) dropSpawn(p.d, p.x - 0.25, p.z, false, () => 0, true).fail = true;   // a drop the host never answered stays here
  coopS.sent.length = 0;
  if (session.started && state !== 'dead' && state !== 'won') {                   // mid run: the one left carries on alone, and nobody can rejoin
    flash(`${why} Continuing solo.`);
  }
  if (coopMenu) coopMenu.closed(why);
}
// The host is gone: the guest's puppets become real enemies again, on this floor and every cached one.
function coopTakeover() {
  coopS.byRef = null; coopS.byNid.clear(); bossTeleHide();
  enemies.forEach(coopFree);
  for (const s in stageCaches) for (const n in stageCaches[s]) stageCaches[s][n].enemies.forEach(coopFree);
}
function coopFree(e) {
  delete e.hurt; delete e.addStatus; delete e.sleep; delete e.enrage;
  const glued = e.st.has('stuck'); e.net = null; e.st.clear(); if (glued) e.st.apply('stuck'); e.stun = 0; e.sleepT = 0; e.rageT = 0; e.healFx = 0; e.winding = false; e.path = []; e.pk = ''; e.rp = 0; e.lostT = 0; e.shouted = false;
  if (e.dead) { e.rq = true; return; }                                            // (long dead: no burst of replacement guards)
  if (e.state !== 'patrol' && e.state !== 'post') e.belief = { x: player.x, z: player.z };   // an alerted puppet had no idea where to go
  const bs = e.bs;
  if (!bs) return;
  e.mv = bs.mv = null; bs.nx = null; bs.combo = 0; e.teleOn = false; e.altT = undefined;
  if (e.dormant) return;
  const p = e.def.phases[bs.phase - 1];
  if (p) { bs.spd = (p.speedMul || 1) * (p.enrage || 1); bs.windMul = p.windMul || 1; bs.gcdMul = p.gcdMul || 1; }
  bs.st = 'chase';
  if (e.def.fly) { bs.hx = e.route[0].x; bs.hz = e.route[0].z; bs.hp0 = e.hp; bs.cyc = bossCyc(e, bs.air); bs.R = bossOrbitR(e); } else e.alt = 0;
}
coop.send = o => { if (coopS.link) coopS.link.send(o); };
// Host and Join exist only before the run has begun.
function coopBefore() { if (session.started) throw new Error('Co-op can only be started before a run begins.'); }
coop.hostInvite = async () => { coopBefore(); coopS.role = 0; return coopLink().createInvite(); };
coop.hostConnect = async code => { coopBefore(); if (!coopS.link) throw new Error('Create an invite first.'); return coopS.link.acceptAnswer(code); };
coop.join = async code => { coopBefore(); coopS.role = 1; return coopLink().join(code); };
coop.hostRoom = async () => { coopBefore(); coopS.role = 0; return coopLink().hostRoom(); };      // by room code (the PeerJS server)
coop.joinRoom = async code => { coopBefore(); coopS.role = 1; return coopLink().joinRoom(code); };
coop.leave = why => { if (coopS.link) { const l = coopS.link; coopS.link = null; l.close(); if (coop.on) coopClosed(typeof why === 'string' ? why : 'You left the co-op game.'); } };
// Stop co-op because the two games cannot stay in step (C4): tell the partner why ('rj', queued before the link closes), then leave with the reason on screen.
function coopRefuse(code) {
  coopS.stats.refused = code; coop.send({ k: 'rj', r: code });
  coop.leave(COOP_WHY[code][0]);
}
// main.js begin(): a connected lobby waits for the host's Start; starting solo drops any half-made connection.
coop.beforeStart = () => { if (coop.on) { coopMenu.open(); return false; } coop.leave(); coopMenu.hide(); return true; };
function coopRunStart() {                                                         // both machines begin floor 1: what begin() does, without taking the mouse (coop.start asks for it itself)
  coopMenu.hide(); state = 'play'; session.started = true;
  el('start').classList.remove('on'); el('pause').classList.remove('on');
}
coop.start = () => {                                                              // host only: both begin floor 1 together
  if (!coop.host || !coopS.ready || session.started) return false;
  coop.send({ k: 'start' }); coopRunStart();
  try { const p = canvas.requestPointerLock(); if (p) p.catch(() => {}); } catch (e) { /* no gesture: a click on the canvas takes it */ }
  return true;
};
coop.partner = coopS.rp;                                                           // for tests and the HUD

// ---- the avatar: one existing humanoid (a goblin), tinted by its skin colour, a name tag, and the usual limb animation. Not in `enemies`: no AI, no loot. ----
// A real Enemy: it has a body circle (r), height bands (T.scale) and an `hp`, so findMeleeTarget and zoneAtHeight see it like any guard; it is just never in
// `enemies` (no AI, no loot, nothing hurts it but the partner's own friendly fire, which is sent, not applied). Its model is the existing goblin biped on the
// one bone batch (a material of the world's one program, like every Enemy: nothing new), tinted by its skin colour. npc: true leaves out the awareness marker.
function coopAvatar() {
  if (coopS.av && coopS.avRole === coopS.role) return coopS.av;
  if (coopS.av) { stage.scene.remove(coopS.av.mesh); coopS.av.mesh.geometry.dispose(); coopS.av.mat.dispose(); }   // (hosted before, joined now: another name and colour)
  const idx = 1 - coopS.role;
  const e = new Enemy({ x: 0, y: 0, route: [{ x: 0, y: 0 }, { x: 0, y: 0 }], seed: 4242, type: 'goblin', skin: COOP.col[idx], npc: true, avatar: true }, floor, stage, theme, squad);
  e.isAvatar = true; e.tagText = COOP.names[idx]; e.tagColor = COOP.hex[idx];
  e.mesh.visible = false; stage.scene.add(e.mesh); e.wait = 1e9;
  coopS.avList[0] = e; coopS.avRole = coopS.role;
  return coopS.av = e;
}
// Poses on top of the usual limb animation: crouch, dash, zap, bow draw, block high or low. The biped's pose is five numbers (Enemy.pose: upper pitch, upper turn,
// right arm, left arm, dip), and sync() has already written the bones from its own target, so set the ones we want and write the bones once more.
// What the partner holds ('lk': weapon, tier, shield tier) is drawn on spare bones of the avatar's own batch (Enemy.writeHeld, js/model/creatures.js buildHeld): coopHeld
// hands the avatar the look and the eased block / draw amounts each frame; a wand shows only while the partner zaps, in the colour of its last bolt.
function coopPose(av, rp) {
  const sy = av.scaleK * (rp.crouching && !rp.down ? 0.72 : 1);
  if (av.mesh.scale.y !== sy) av.mesh.scale.y = sy;
  if (rp.down) return;
  const p = av.pose;
  if (rp.dash) { p[0] = -0.6; p[2] = p[3] = -0.8; }
  else if (rp.zap) p[3] = 1.5;
  else if (rp.draw) { p[3] = 1.55; p[2] = 1.45; }
  else if (rp.block) p[2] = p[3] = rp.pitch <= LOWGUARD ? 0.55 : 1.5;
  else return;
  av.writeBones(false, undefined, 0);
}
function coopHeld(av, rp, dt) {
  const L = coopS.look, k = av.hs, e = 1 - Math.exp(-16 * dt), up = rp.down ? 0 : 1;
  k.block += (up * rp.block - k.block) * e; k.low += ((rp.pitch <= LOWGUARD ? 1 : 0) - k.low) * e; k.draw += (up * rp.draw - k.draw) * e;
  av.heldIn = { w: L && L.w || '', t: L ? L.t | 0 : 0, s: L && L.s >= 0 ? L.s | 0 : -1, zap: rp.zap && !rp.down ? coopS.zapKind || Object.keys(WANDS)[0] : '' };
}
function coopAvatarStep(dt, now) {
  const rp = coopS.rp, av = coopAvatar();
  av.floor = floor;
  const show = rp.on && floorNum > 0;
  if (av.mesh.visible !== show) av.mesh.visible = show;
  if (!show) return;
  const tr = coopS.avTrack.at(now - COOP.delay);
  av.x = tr.x; av.z = tr.z; if (!av.dead || !rp.down) av.yaw = tr.yaw; av.walkT += tr.speed * dt * 5;
  if (rp.down !== av.dead) { av.dead = rp.down; av.deadT = 0; if (rp.down) av.winding = false; else av.mesh.rotation.x = 0; }   // (a revived body stands up: sync only tips a dead one)
  if (av.dead) av.deadT += dt;
  else if (rp.atk) { if (!av.winding) { av.winding = true; av.windT = 0; av.zone = 'body'; } av.windT += dt; if (av.windT > av.windTime + 0.5) av.windT = 0; }
  else av.winding = false;
  coopHeld(av, rp, dt);
  av.sync(dt);
  coopPose(av, rp);
  const P = floor.prints;                                                         // the partner leaves footprints in the snow too
  if (P && !rp.down) {
    const d = Math.hypot(av.x - coopS.plx, av.z - coopS.plz);
    if (d >= theme.mechanic.TUNE.printGap) {
      if (d < 4) layPrint(P, -Math.sin(av.yaw), -Math.cos(av.yaw), av.x, av.z);
      coopS.plx = av.x; coopS.plz = av.z;
    }
  }
}
function coopDot(ctx, S) {                                                        // drawMinimap
  const rp = coopS.rp; if (!rp.on) return;
  ctx.fillStyle = COOP.hex[1 - coopS.role]; ctx.beginPath(); ctx.arc(rp.x / TILE * S, rp.z / TILE * S, 3.5, 0, 7); ctx.fill();
}

// ---- seeing what the partner does ----
const coopWandHex = k => k === 'rage' ? 0xff3a2a : parseInt(((WANDS[k] && WANDS[k].color) || '#ffffff').slice(1), 16);
const coopPing = (x, z, r, kind, life) => { if (bossFxGet()) bossFx.ping(x, z, r, coopWandHex(kind), life); };   // (the one reused floor ring of js/gfx/bossfx.js)
coop.shot = a => coop.send({ k: 'pr', fk: coopFloorKey(), x: a.x, y: a.y, z: a.z, vx: a.vx, vy: a.vy, vz: a.vz, w: a.wand || undefined });
coop.stuck = a => { a.sid = ++coopS.sid; coop.send({ k: 'as', fk: coopFloorKey(), id: a.sid, x: a.x, z: a.z, yaw: Math.atan2(-a.vx, -a.vz) }); };
coop.unstuck = a => { if (a.sid) coop.send({ k: 'ag', fk: coopFloorKey(), id: a.sid }); };
coop.fx = (t, w, x, y, z, r) => coop.send({ k: 'fx', fk: coopFloorKey(), t, w, x, y, z, r });
// Called by mechanics.js through coopHook with the tile index it knows; the wire carries the bell's DECOR gid (the same decor list on both machines).
const coopBellAt = i => world.decorObjs.find(o => o.kind === 'bell' && o.src.y * floor.w + o.src.x === i);
coop.bell = (i, rang) => { const d = coopBellAt(i); if (d && d.src.gid !== undefined) coop.send({ k: 'bt', fk: coopFloorKey(), i: d.src.gid, r: rang }); };
coop.mover = (j, s) => { const m = floor.movers && floor.movers[j]; if (m && m.gid !== undefined) coop.send({ k: 'mv', fk: coopFloorKey(), i: m.gid, s }); };
coop.propState = o => { if (coopPropId(o) !== undefined) coop.send({ k: 'ps', fk: coopFloorKey(), i: coopPropId(o) }); };
coop.recruited = () => coop.send({ k: 'al', fk: coopFloorKey() });
// The partner's shots: entries of main.js's `shots` list flagged `ghost`, each holding a slot of the one projectiles pool (js/gfx/projectiles.js: one mesh, one
// draw call, CPU-written dynamic geometry). They fly and are drawn here but hurt nothing: the shooter's machine decides what a shot hits. updateShots hands a
// ghost to coopGhostStep. A wand bolt is the pool's own kind for that wand (fire, frost...), an arrow is the 'arrow' shape.
const COOP_GHOST_MAX = 24, COOP_STUCK_MAX = 8;                                    // the pool holds PROJ_POOL (64) slots: leave room for my own shots
function coopGhostShot(m) {
  let n = 0; for (const s of shots) if (s.ghost) n++;
  if (n >= COOP_GHOST_MAX) return;
  if (!projectiles) projectiles = buildProjectiles(stage);
  const kind = m.w && PROJ_KINDS[m.w] ? m.w : 'arrow', wand = kind !== 'arrow';
  const a = { slot: projectiles.take(kind), kind, ghost: true, owner: 'player', stuck: false, x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz,
              gravity: wand ? 0 : BOW.gravity, life: wand ? WAND.range / WAND.speed : 4 };
  if (wand) { a.wand = kind; coopS.zapKind = kind; }
  projectiles.place(a.slot, a.x, a.y, a.z, a.vx, a.vy, a.vz);
  shots.push(a);
}
function coopGhostStep(a, i, dt) {                                               // updateShots, for a ghost
  if (a.stuck) return;
  const ev = stepArrow(a, dt, floor, enemies, null);                              // (the same flight maths as my own; it stops at a wall, the floor or a guard)
  a.life -= dt;
  if (!ev && a.life > 0) { projectiles.place(a.slot, a.x, a.y, a.z, a.vx, a.vy, a.vz); return; }
  if (a.wand && ev) coopPing(a.px === undefined ? a.x : a.px, a.pz === undefined ? a.z : a.pz, 1.2, a.wand, 0.3);
  projectiles.free(a.slot); shots.splice(i, 1);
}
function coopStuckArrow(m) {                                                      // an arrow of the partner's that lies on the floor where it fell
  let n = 0, old = -1;
  for (let i = 0; i < shots.length; i++) if (shots[i].ghost && shots[i].stuck) { n++; if (old < 0) old = i; }
  if (n >= COOP_STUCK_MAX) { projectiles.free(shots[old].slot); shots.splice(old, 1); }
  if (!projectiles) projectiles = buildProjectiles(stage);
  const a = { slot: projectiles.take('arrow'), kind: 'arrow', ghost: true, owner: 'player', stuck: true, sid: m.id, x: m.x, y: 0.05, z: m.z, vx: -Math.sin(m.yaw), vy: 0, vz: -Math.cos(m.yaw) };
  projectiles.place(a.slot, a.x, a.y, a.z, a.vx, 0, a.vz);
  shots.push(a);
}
const coopGhostGone = id => { const i = shots.findIndex(a => a.ghost && a.sid === id); if (i >= 0) { projectiles.free(shots[i].slot); shots.splice(i, 1); } };// An enemy's status marks, alertness and attack zone as 15 bits; sent only when they change.
const COOP_ST = ['burn', 'freeze', 'slow', 'stun', 'stuck', 'bleed', 'cripple', 'daze'], COOP_ZONES = ['head', 'body', 'legs', 'shoot'];
const COOP_CALM = 1 << 13;                                                        // the mask of an enemy with nothing to show
function coopMask(e) {
  let m = 0;
  for (let i = 0; i < COOP_ST.length; i++) if (e.st.t[COOP_ST[i]] > 0) m |= 1 << i;
  if (e.rageT > 0) m |= 256;
  if (e.healFx > 0) m |= 512;
  if (e.fuse > 0) m |= 1024;
  const z = e.winding ? COOP_ZONES.indexOf(e.zone) : -1;
  return m | ((e.aware > 0.8 ? 3 : e.aware > 0.5 ? 2 : e.aware > 0.2 ? 1 : 0) << 11) | ((z < 0 ? 1 : z) << 13);
}
function coopUnmask(e, m) {                                                       // guest: the puppet's marks (its status timers never run)
  for (let i = 0; i < COOP_ST.length; i++) { if (m & (1 << i)) e.st.t[COOP_ST[i]] = 99; else delete e.st.t[COOP_ST[i]]; }
  e.rageT = m & 256 ? 1 : 0;
  if (m & 512 && !(e.stm & 512)) e.healFx = 0.7;
  e.fuse = m & 1024 ? (e.fuse > 0 ? e.fuse : BOMB.fuse) : -1;
  e.aware = [0, 0.35, 0.65, 1][(m >> 11) & 3];
  if (!e.bs) e.zone = COOP_ZONES[(m >> 13) & 3];
  e.stm = m;
}
// The partner's recruited ally: its idle NPC here becomes a puppet that follows the packets.
function coopAllyTaken() {
  const A = allyRun;
  if (!A || A.recruited || A.mode === 'gone' || A.f !== floor) return;
  A.mode = 'gone'; A.o.p.opened = true;
  const i = A.f.solids.indexOf(A.sol); if (i >= 0) A.f.solids.splice(i, 1);
  const j = propObjs.indexOf(A.o); if (j >= 0) propObjs.splice(j, 1);
  coopS.ally = A.e; coopS.allyTrack.n = 0; coopS.allyAt = -1e9;
  addLog(`${COOP.names[1 - coopS.role]} recruited the ${A.name}.`, '#7ad8ff');
}
function coopAllyStep(dt, now) {
  const e = coopS.ally; if (!e) return;
  const p = coopS.allyIn, on = now - coopS.allyAt < 1000 && p.floor === coopS.fk;
  if (!on) { if (e.mesh.parent) e.mesh.parent.remove(e.mesh); return; }
  if (e.mesh.parent !== world.group) world.group.add(e.mesh);                     // it came down the stairs with them
  const tr = coopS.allyTrack.at(now - COOP.delay), dead = !!(p.flags & 1), wd = !!(p.flags & 2);
  e.floor = floor; e.x = tr.x; e.z = tr.z; e.yaw = tr.yaw; e.walkT += tr.speed * dt * 5; e.mesh.visible = true;
  if (dead !== e.dead) { e.dead = dead; e.deadT = 0; }
  if (dead) e.deadT += dt;
  if (wd) { if (!e.winding) e.windT = 0; e.windT += dt; }
  e.winding = wd; e.sync(dt);                                                     // (an NPC body carries no awareness marker: noMarker)
}

// ---- per frame (state === 'play', coop.on) ----
coop.tick = function (dt) {
  const now = performance.now(), S = coopS, link = S.link, rp = S.rp;
  if (!link || !link.open) return;
  const fk = coopFloorKey();
  S.clock += dt;
  if (coop.guest) coopByNid(0);                                                   // (new floor: make its enemies puppets at once)
  if (fk !== S.fk) { S.plx = S.plz = 1e9; S.peerRevive = false; S.fk = fk; S.sent.length = 0; S.granted.clear(); S.claims.reset(); S.stairMe = S.stairPeer = false; S.avTrack.n = 0; rp.on = false; S.snapIn = -1; S.bossSeq.clear(); S.allySeq = -1; S.strikes = 0; S.mismSince = -1; }
  if (coop.down && inv.hp > 0) inv.hp = 0;
  if (pulse > S.pulseMax) S.pulseMax = pulse;
  // send my state (20 Hz)
  if ((S.sT -= dt) <= 0) {
    S.sT = COOP.stateEvery;
    const p = S.ps;
    p.x = player.x; p.z = player.z; p.yaw = player.yaw; p.pitch = player.pitch; p.hp = inv.hp / inv.maxHp; p.floor = fk; p.seq = ++S.seq;
    p.flags = (player.crouching ? Net.F.CROUCH : 0) | (player.sprinting ? Net.F.SPRINT : 0) | (cb.atk || cb.bash > 0 ? Net.F.ATTACK : 0) | (coop.down ? Net.F.DOWN : 0) | (cb.block ? Net.F.BLOCK : 0) | (player.dashS.t > 0 ? Net.F.DASH : 0) | (cb.draw ? Net.F.DRAW : 0) | (cb.zap ? Net.F.ZAP : 0);
    p.noise = Math.max(player.noiseRadius, S.pulseMax * PD.noiseMul) * hushMul(); S.pulseMax = 0;   // (Reforged's noiseRadius already carries the crouch and the noise multiplier; a one-off pulse gets the multiplier here, as mechNoise does)
    p.speed = Math.hypot(player.vx, player.vz);
    link.sendState(Net.sendView(Net.packPlayer(p)));
    const w = inv.equip.weapon, sh = shield(), limp = !!w && isLimp(w);           // what I hold, sent only when it changes
    if (w && (w !== S.lkW || sh !== S.lkS || limp !== S.lkL)) { S.lkW = w; S.lkS = sh; S.lkL = limp; coop.send({ k: 'lk', w: w.base, t: w.tier | 0, s: sh ? sh.tier | 0 : -1, l: limp ? 1 : 0 }); }
    const A = allyRun;                                                            // my ally, if it is here with me
    if (A && A.recruited && A.mode !== 'gone' && A.f === floor) link.sendState(Net.sendView(Net.packAlly(fk, A.e.x, A.e.z, A.e.yaw, (A.e.dead ? 1 : 0) | (A.e.winding ? 2 : 0), ++S.allySeqOut)));
  }
  if (coop.guest && S.mismSince >= 0 && S.clock - S.mismSince > COOP.resyncAfter && S.clock >= S.rsAt) {   // my partner has been on another floor for a while: a `go` was lost; ask for it again (item 6)
    S.rsAt = S.clock + COOP.resyncAfter; S.stats.resyncAsked++; coop.send({ k: 'rs', fk });
  }
  if (coop.host) {
    if (S.goPend) {                                                               // the guest has not confirmed the last floor change: resend it, and give up after goTimeout (item 6)
      const g = S.goPend;
      if (S.clock - g.t0 > COOP.goTimeout) { coopRefuse('go'); return; }
      if (S.clock >= g.next) { g.next = S.clock + COOP.goResend; S.stats.goResent++; coop.send(g.m); }
    }
    if ((S.busyT -= dt) <= 0) {                                                   // a grant nobody answered (sg or sr lost, or a guest that never replies) must not lock the container for the floor (item 3)
      S.busyT = 0.5;
      for (const o of propObjs) if (o.p.busy && S.clock - o.p.busyAt > COOP.grantTimeout) coopGrantExpire(o);
    }
    if (rp.on && rp.noise > 0 && now - rp.noiseT < 400 && !rp.down) { const n = S.noiseEv; n.x = rp.x; n.z = rp.z; n.r = rp.noise; pending.push(n); }   // what the partner makes is heard by the guards (one reused event)
    if (S.ready && (S.nT -= dt) <= 0) { S.nT = COOP.snapEvery; coopSnapshot(fk); }
    if (floor.runes && (S.gtT -= dt) <= 0) { S.gtT = 2; coop.send({ k: 'gt', t: gameT }); }   // the rune circle flares by the clock: keep the clocks together
    const act = S.ready && rp.on;
    if (S.stairMe || S.stairPeer) { if (S.gate.step(dt, S.stairMe, S.stairPeer, !coop.down, act && !rp.down)) coopGo(); } else S.gate.t = 0;
  }
  coopAvatarStep(dt, now);
  coopAllyStep(dt, now);
  coopArrows();
  coopRevive(dt);
  coopHud(false, dt);
};

// ---- host: choose the target, run the AI, route the attack ----
coop.enemies = function (dt, noise) {
  const rp = coopS.rp, host = coop.host && rp.on && !rp.down;
  if (coop.guest) { coopPuppets(dt); return; }
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    let tgt = player;
    if (host && !e.dead) {
      const bst = e.bs && e.bs.st, free = !bst || bst === 'chase' || bst === 'idle' || bst === 'recover';   // a boss keeps its target through a move
      if ((e.pickT = (e.pickT || 0) - dt) <= 0 && free) { e.pickT = 0.25; e.pickR = coopPickRemote(e); }   // re-chosen 4 times a second, not every frame
      if (coop.down || e.pickR) tgt = rp;
    }
    if (e.boss) { e.other = tgt === rp ? (coop.down ? null : player) : host ? rp : null; e.otherHit = coopOtherHit; e.coopFx = coopBossFx; }   // its strikes test both
    coop.shotTgt = tgt === rp ? rp : null;
    const zone = e.update(dt, tgt, noise, enemies, world.lightMap);
    if (zone) { if (tgt === rp) coopHitGuest(e, zone); else resolveEnemyAttack(e, zone); }
    if (e.shoot) { spawnEnemyShot({ from: e, kind: e.shoot.kind, speed: e.shoot.speed, y: 1.35 * e.scaleK, ...(tgt === rp ? { tx: rp.x, tz: rp.z } : null) }); e.shoot = null; }   // (main.js frameBody turns the brain's shot into a projectile the same way; aimed at the player it chose)
    if (e.dead && !e.sentDead && e.nid !== undefined) { e.sentDead = true; coop.send({ k: 'ed', n: e.nid, g: e.escaped ? 1 : 0 }); }
  }
  coop.shotTgt = null;
};
// A host enemy's blow landing on the guest: the move in play and its multiplier go along, so the guest resolves it exactly as in solo.
function coopHitGuest(e, zone) {
  if (e.nid !== undefined) coop.send({ k: 'eh', n: e.nid, z: zone, hm: e.hitMul || 1, mv: e.mv ? e.mv.id : '' });
  e.hitMul = 1;
}
// A boss strike that also caught the player it was not aiming at (js/boss.js bossOther).
function coopOtherHit(zone) {
  const hm = this.hitMul;
  if (this.other === coopS.rp) coopHitGuest(this, zone); else if (!coop.down) resolveEnemyAttack(this, zone);
  this.hitMul = hm;
}
// Boss floor hazards made on the host that the guest's floor needs too: the ice lane and the Fire Sweep's flame patches.
function coopBossFx(kind, mv, x, z) {
  if (kind === 'ln') coop.send({ k: 'ln', fk: coopFloorKey(), n: this.nid, mv: mv.id, x: this.x, z: this.z, yaw: this.yaw });
  else coop.send({ k: 'fl', fk: coopFloorKey(), x, z, r: mv.flame.r, dur: mv.flame.dur });
}
coop.shotSent = function (a, s) {                                                  // every enemy shot flies on the guest too, which decides whether it hits the guest
  if (!coopS.ready || !s.from || s.from.nid === undefined) return;
  coop.send({ k: 'sp', fk: coopFloorKey(), n: s.from.nid, kind: a.kind, x: a.x, y: a.y, z: a.z, vx: a.vx, vy: a.vy, vz: a.vz, dmg: a.dmg, ring: a.ring, mv: a.mv ? a.mv.id : '', tx: s.tx, tz: s.tz });
};
coop.summoned = function (e, boss) {                                              // host only (js/game/hazards.js Enemy.summon): a mid game id comes from the host's counter, which starts above every generated gid
  if (!coop.host) return;
  e.nid = newGid(floor);
  if (coopS.byRef === enemies) coopS.byNid.set(e.nid, e);
  coop.send({ k: 'sm', fk: coopFloorKey(), n: e.nid, bn: boss.nid | 0, type: e.type, x: e.x, z: e.z, seed: e.seed });
};
coop.parried = function (e) { if (e.nid !== undefined) coop.send({ k: 'pa', n: e.nid }); };
const coopMove = (e, id) => e.def && id && Object.prototype.hasOwnProperty.call(e.def.byId, id) ? e.def.byId[id] : null;
function coopSendBoss(e, fk) {
  const bs = e.bs, o = coopS.bossOut, z = Net.ZONES.indexOf(e.zone), st = Net.BOSS_ST.indexOf(bs.st), mv = e.mv ? e.def.moves.indexOf(e.mv) : -1;
  o.floor = fk; o.seq = coopS.snapSeq; o.nid = e.nid; o.alt = e.alt; o.st = st < 0 ? 0 : st; o.mv = mv < 0 ? 255 : mv; o.zone = z < 0 ? 1 : z; o.air = bs.air; o.expAll = bs.expAll; o.cw = bs.cw;
  o.windT = e.windT; o.tx = bs.tx; o.tz = bs.tz; o.ox = bs.ox; o.oz = bs.oz; o.dx = bs.dx; o.dz = bs.dz; o.dl = bs.dl; o.exp = bs.exp; o.expMul = bs.expMul; o.lowT = bs.lowT; o.phase = bs.phase; o.stun = e.stun;
  coopS.link.sendState(Net.sendView(Net.packBoss(o)));
}
// guest: the boss's detail, then every frame its height, timers and floor marks
function coopBossState(dv) {
  const p = Net.unpackBoss(dv, coopS.bossIn);
  if (p.floor !== coopFloorKey()) return;
  const last = coopS.bossSeq.get(p.nid);                                          // an old packet overtaken by a newer one must not rewind windT, phase or the telegraph (item 5)
  if (last !== undefined && Net.stale(p.seq, last)) { coopS.stats.staleBoss++; return; }
  coopS.bossSeq.set(p.nid, p.seq);
  const e = coopByNid(p.nid);
  if (!e || !e.bs || e.dead) return;
  const bs = e.bs, ph = e.def.phases[p.phase - 1];
  e.mv = bs.mv = e.def.moves[p.mv] || null; bs.st = Net.BOSS_ST[p.st]; e.zone = Net.ZONES[p.zone]; e.windT = p.windT; e.altT = p.alt; e.stun = p.stun;
  bs.air = p.air; bs.cw = p.cw; bs.tx = p.tx; bs.tz = p.tz; bs.ox = p.ox; bs.oz = p.oz; bs.dx = p.dx; bs.dz = p.dz; bs.dl = p.dl; bs.exp = p.exp; bs.expMul = p.expMul; bs.expAll = p.expAll; bs.lowT = p.lowT;
  bs.phase = p.phase; bs.windMul = ph && ph.windMul || 1;
}
function coopBossStep(e, dt) {
  const bs = e.bs, mv = e.mv, st = bs.st;
  if (e.altT !== undefined) e.alt += (e.altT - e.alt) * Math.min(1, dt * 14);
  if (bs.exp > 0) bs.exp -= dt;
  if (bs.lowT > 0) bs.lowT -= dt;
  const wind = st === 'telegraph' || st === 'attack';
  if (mv && (mv.ground || mv.tele) && (wind || st === 'spin' || st === 'sweep' || (st === 'special' && (mv.shape === 'leap' || mv.shape === 'dive')))) { bossTeleDraw(e, mv, wind ? Math.min(1, e.windT / e.windT_) : 1); e.teleOn = true; }
  else if (e.teleOn) { bossTeleHide(); e.teleOn = false; }
}

// Which player a guard goes for: the nearer one, a player it has no line of sight to counting as 30 m farther (so either one in view is noticed).
function coopPickRemote(e) {
  const rp = coopS.rp;
  const a = Math.hypot(e.x - player.x, e.z - player.z), b = Math.hypot(e.x - rp.x, e.z - rp.z);
  if (a > 40 && b > 40) return b < a;                                             // far from both: no sight checks
  return b + (hasLOS(floor, e.x, e.z, rp.x, rp.z) ? 0 : 30) < a + (hasLOS(floor, e.x, e.z, player.x, player.z) ? 0 : 30);
}
// A guard's brain state in the snapshot's two bits. Net.STATES holds upgrades' names; Reforged's own are patrol / post, suspect, alert, search / investigate.
const coopStateIdx = s => s === 'suspect' ? 1 : s === 'alert' ? 2 : s === 'search' || s === 'investigate' ? 3 : 0;
const coopStateName = (e, i) => i === 1 ? 'suspect' : i === 2 ? 'alert' : i === 3 ? 'search' : e.sentry ? 'post' : 'patrol';
function coopSnapshot(fk) {
  const rp = coopS.rp, R2 = COOP.snapR * COOP.snapR, E = Net.E;
  Net.snapBegin(fk, ++coopS.snapSeq);
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.nid === undefined || (e.dead && (e.deadT > 3 || e.exploded || e.escaped))) continue;   // (a blast or an escape arrives as its own message)
    const dx = e.x - player.x, dz = e.z - player.z;
    if (!e.boss && dx * dx + dz * dz > R2) { const rx = e.x - rp.x, rz = e.z - rp.z; if (!rp.on || rx * rx + rz * rz > R2) continue; }
    if (!e.dead) { const m = coopMask(e); if (m !== (e.stm === undefined ? COOP_CALM : e.stm)) { e.stm = m; coop.send({ k: 'es', fk, n: e.nid, m }); } }
    const si = coopStateIdx(e.state);
    if (!Net.snapAdd(e.nid, e.x, e.z, e.yaw, si | (e.dead ? E.DEAD : 0) | (e.stun > 0 ? E.STUN : 0) | (e.winding ? E.WIND : 0) | (e.seen ? E.SEEN : 0) | (e.dormant ? E.DORM : 0) | (e.sleepT > 0 ? E.SLEEP : 0), e.hp / e.maxHp)) break;
  }
  coopS.link.sendState(Net.sendView(Net.snapEnd()));
  for (let i = 0; i < enemies.length; i++) { const e = enemies[i]; if (e.bs && !e.dead && e.nid !== undefined) coopSendBoss(e, fk); }
}
// ---- guest: enemies are puppets of the host's snapshots, 100 ms in the past ----
function coopByNid(n) {
  const S = coopS;
  if (S.byRef !== enemies) { S.byRef = enemies; S.byNid.clear(); for (const e of enemies) { if (e.nid !== undefined) S.byNid.set(e.nid, e); if (coop.guest) coopMakePuppet(e); } }
  return S.byNid.get(n);
}
// A guest's enemy can never be hurt, statused or killed here, whatever code path tries (blasts, clouds, an ally, anything added later):
// player-made damage is sent to the host by its own hook (dealHit, bash, applyWand, playRage); the rest the host already simulates.
function coopPuppetHurt(dmg, src) {
  if (src && src === Enemy.ally) coop.hit(this, dmg, 'body', false, false, null);   // the guest's recruited ally exists only here, so its blows are claimed too
  this.hitT = 0.14;
  return false;
}
const coopNo = () => false;
function coopMakePuppet(e) { e.hurt = coopPuppetHurt; e.addStatus = coopNo; e.sleep = coopNo; e.enrage = coopNo; }
function coopPuppets(dt) {
  const t = performance.now() - COOP.delay;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i], tr = e.net;
    if (e.dead) { e.deadT += dt; e.sync(dt); continue; }
    if (tr) { tr.at(t); e.x = tr.x; e.z = tr.z; e.yaw = tr.yaw; e.walkT += tr.speed * dt * 5; }
    if (e.winding) e.windT += dt;
    if (e.fuse > 0.05) e.fuse -= dt;                                               // a lit bomb flashes
    if (e.bs) coopBossStep(e, dt);
    e.sync(dt);
  }
}
// The host says it died. Reforged's Enemy has no die(): the guest only needs the body (dead, down, no swing); corpseDone lets goneBodies reclaim it, and the
// loot, XP and corpse alarm are the host's business (it sends the drops as 'dr', the XP as 'xp').
function coopKill(e) {
  if (e.dead) return; e.hp = 0; e.cause = 'died'; e.dead = true; e.winding = false; e.corpseDone = true; e.chargeT = 0; e.chargeWind = 0; e.cast = null; e.castTarget = null;
  if (!e.boss) onEnemyDeath(e);                                    // a dropped bomb and a puffer's spores happen on both machines (a goblin that blew itself up has e.exploded from 'bl')
}
function coopGuestHit(e, zone, dmg, sneak, guarded, w, noise) {                    // the guest's dealHit: feedback here, the damage happens on the host
  const pr = w && w.proc, proc = pr && pr.zone === zone && gameRng() < pr.chance ? pr : null;
  coop.hit(e, dmg, zone, sneak, !(w && w.ranged), proc);
  e.hitT = 0.14;                                                                  // a local flinch; the host's snapshot sets the real hp
  Sfx.play('hit'); Sfx.play('ehurt'); if (noise) loud(noise);
  HUD.mark(`${zone.toUpperCase()}${sneak ? ' SNEAK' : ''}${guarded ? ' GUARDED' : ''} ${Math.round(dmg)}${proc ? ' +' + STATUS[pr.status].name.toUpperCase() : ''}`, zone === 'head' ? '#ff9a3a' : '#fff');
}
// ---- host: what a guest may claim with a 'hit' (PORT-PLAN section 5 item 1) ----
// The host cannot see the guest's gear, so the caps are what the game itself allows the BEST possible player, all from the game's own tables:
//   swing   = a weapon's damage x the top tier x the zone cap (TUNE.damageCap) x Might (1.4)
//   perSec  = swing x its swings a second x the best split of every stat point between Strength (+damage) and Agility (+attack speed) [x a boss's expose window]
//   perHit  = swing x the damage-only share of those points [x expose]: the biggest blow on an enemy that is on guard
//   sneak   = (coopSneakCap) the same with the weapon's sneak bonus, up to the TARGET's own sneakCap: only for an enemy the HOST sees unaware (not alert, not seen, not a boss)
// then COOP.headroom on top. A hit is charged min(damage, the enemy's hp, perHit) to a token bucket that refills at perSec and holds one top hit (so a stab that kills a
// sleeper costs what it killed), and also needs a slot in a per-second hit-count bucket. The claim's own 'sn' flag is never trusted: the host judges unaware by its own state.
// A hostile guest can therefore still do about perSec a second to what it can see and reach, but not 5000 a packet, not a floor in one second, and not through a wall.
let coopCapsC = null;
function coopCaps() {
  if (coopCapsC) return coopCapsC;
  const tier = Math.max(...TIERS.map(t => t.mul)), swing = w => w.dmg * tier * TUNE.damageCap * 1.4;
  const pts = PROG.maxLevel * PROG.statPts;
  let both = 1, dmgOnly = 1;
  for (let s = 0; s <= pts; s++) { const d = 1 + s * TUNE.lvStrDmg, a = 1 + (pts - s) * TUNE.lvAgiAtk; both = Math.max(both, d * a); dmgOnly = Math.max(dmgOnly, d); }
  const expose = Math.max(1, ...Object.values(BOSS_DEFS).flatMap(b => (b.moves || []).filter(mv => mv.expose).map(mv => mv.expose.mul)));
  const W = Object.values(WSTATS);
  let perSec = 0, perHit = 0;
  for (const w of W) {
    const rate = w.ranged ? 1 / w.draw : (w.spd || 1) * TUNE.playerAtkSpd;
    perSec = Math.max(perSec, swing(w) * rate * both);
    perHit = Math.max(perHit, swing(w) * dmgOnly);
  }
  const bash = SHIELD.bashDmg * tier * expose;                                    // (a shield bash is small beside any swing)
  perHit = Math.max(perHit * expose, bash); perSec = Math.max(perSec * expose, bash / SHIELD.bashCd);
  const H = COOP.headroom, hit = Math.ceil(perHit * H), sec = Math.ceil(perSec * H);
  const sneak = cap => Math.ceil(Math.max(...W.map(w => swing(w) * Math.min(w.sneak || 1, cap) * dmgOnly)) * H);
  return coopCapsC = { perHit: hit, perSec: sec, burst: Math.max(hit, sec), range: COOP.hitRange, sneak };
}
coop.caps = coopCaps;
function coopHitAllowed(e, m) {
  const S = coopS, rp = S.rp, st = S.stats, C = coopCaps(), now = performance.now();
  const no = k => { st[k]++; st.hitDropped++; return false; };
  if (!rp.on) return no('hitPos');                                                // no position for the guest on this floor: nothing to check a claim against
  const unaware = !e.boss && e.state !== 'alert' && !e.seen;                      // (the same test dealHit makes, from the host's own state)
  if (m.d > (unaware ? Math.max(C.perHit, C.sneak(e.sneakCap)) : C.perHit)) return no('hitBig');   // more than any one blow can do to this target
  if (!S.hitBkt.take(now, 1)) return no('hitRate');                               // more blows a second than anyone can swing (costs a slot even when refused later)
  const dist = Math.hypot(rp.x - e.x, rp.z - e.z);
  if (m.m ? !Net.meleeOk(dist, 7) : dist > C.range) return no('hitRange');         // melee: loose reach (a spear is about 7 m); an arrow: the farthest one flies
  if (dist > 3 && !hasLOS(floor, rp.x, rp.z, e.x, e.z)) return no('hitLos');       // nothing is hit through a wall (inside 3 m: a corner and a 50 ms old position must not cost an honest blow)
  if (!S.dmgBkt.take(now, Math.min(m.d, Math.max(e.hp, 0), C.perHit))) return no('hitBudget');   // more damage this second than the best build could deal
  st.hitOk++; return true;
}
// A status riding on a 'hit': only a proc some weapon really has (the same status, on that zone, melee or ranged as that weapon is), for no longer than that proc lasts
// (its own dur, else the status's default). Returns the duration to apply (0 = the status's default) or null: refuse the status (the damage was already judged).
function coopProcDur(m) {
  for (const k in WSTATS) {
    const w = WSTATS[k], pr = w.proc;
    if (!pr || pr.status !== m.ps || pr.zone !== m.z || !!w.ranged === !!m.m) continue;
    const cap = pr.dur || STATUS[pr.status].dur;
    return m.pd > 0 ? Math.min(m.pd, cap) : 0;
  }
  return null;
}
// host: a guest's wand bolt claims to have hit e. The host cannot see the guest's wand or its charges, so: the guest must have a position on this floor and be up, within the
// bolt's range and (past 3 m) in sight of the target, zap no faster than the wand's own cooldown (zapBkt), and pay the wand's damage (its hit, chain and wall damage) into the same
// hit-count and damage buckets as a 'hit'. Remaining limit: how many charges the guest owns is not checked (KNOWN-GAPS.md).
function coopWandAllowed(e, m) {
  const S = coopS, rp = S.rp, st = S.stats, now = performance.now(), W = WANDS[m.w];
  const no = k => { st[k]++; st.wzDropped++; return false; };
  if (!rp.on || rp.down) return no('wzPos');
  const dist = Math.hypot(rp.x - e.x, rp.z - e.z);
  if (dist > WAND.range + 4) return no('wzRange');
  if (dist > 3 && !hasLOS(floor, rp.x, rp.z, e.x, e.z)) return no('wzLos');
  if (!S.zapBkt.take(now, 1) || !S.hitBkt.take(now, 1)) return no('wzRate');
  const cost = (W.dmg || 0) + (W.chainDmg || 0) + (W.wallDmg || 0);
  if (!S.dmgBkt.take(now, Math.min(cost, Math.max(e.hp, 0), coopCaps().perHit))) return no('wzBudget');
  st.wzOk++; return true;
}
// host: a guest put an item on the floor from its pack ('pd'). The host cannot see the guest's pack, so this is only what can be checked: the guest is up and has a position on
// this floor, at most pdRate a second (pdBkt), Epic or better (tier 3+) at most pdHiRate a second (pdHiBkt), and a one-of-a-kind (Ian's Hog, Aj's Bust, AK's Dumbass) only once the
// host's own loot rolls have made it (UNIQUES). Remaining limit: any other item of any tier can still be claimed, within those rates (KNOWN-GAPS.md).
function coopDropAllowed(d) {
  const S = coopS, st = S.stats, now = performance.now(), rp = S.rp;
  const no = k => { st[k]++; st.pdDropped++; return false; };
  if (!rp.on || rp.down) return no('pdPos');
  if (!S.pdBkt.take(now, 1)) return no('pdRate');
  if ((d.type === 'weapon' && d.base === 'spear' && !UNIQUES.hog) || (d.type === 'armor' && d.unique === 'dunce' && !UNIQUES.dunce) || (d.type === 'wand' && d.kind === 'bust' && !UNIQUES.bust)) return no('pdUnique');
  if (d.tier >= 3 && !S.pdHiBkt.take(now, 1)) return no('pdTier');
  return true;
}
coop.hit = function (e, dmg, zone, sneak, melee, proc) {
  if (e.nid === undefined) return;
  coop.send({ k: 'hit', n: e.nid, d: Math.round(dmg * 10) / 10, z: zone, sn: sneak ? 1 : 0, m: melee ? 1 : 0, ps: proc ? proc.status : 0, pd: proc ? proc.dur : 0 });
};

// ---- what else a guest does to the world is asked of the host ----
coop.wand = function (kind, e) {
  coopPing(e.x, e.z, 1.2, kind, 0.3);                                             // the impact, here at once; the host does the effect
  if (e.nid !== undefined) coop.send({ k: 'wz', n: e.nid, w: kind });
};
coop.rage = function () { coop.send({ k: 'rg' }); return rageVictims(enemies, player.x, player.z); };   // (the list only words the message)
coop.mimicWake = function (o) { if (coopPropId(o) !== undefined) coop.send({ k: 'mw', fk: coopFloorKey(), i: coopPropId(o) }); };
// A padlock / tripwire the partner picked or disarmed goes from this screen too (dropTell, js/game/interact.js).
const coopTell = o => dropTell(o);
coop.requestLoot = function (o, smashed, unlocked, sprung) {                     // a chest, barrel, shelf...: the host rolls and hands out its contents
  const now = performance.now();
  if (coopPropId(o) === undefined || now - (o.asked || -1e9) < 1500) return;
  o.asked = now; o.wasLocked = unlocked;
  coop.send({ k: 'se', fk: coopFloorKey(), i: coopPropId(o), u: unlocked ? 1 : 0, s: smashed ? 1 : 0, t: sprung ? 1 : 0 });
};
coop.blast = function (src, x, z) { if (src.nid !== undefined) coop.send({ k: 'bl', n: src.nid, x, z }); };
const coopLootable = o => o.p.kind !== 'door' && o.p.kind !== 'merchant' && o.p.kind !== 'altar' && o.p.kind !== 'prayer' && o.p.kind !== 'questnpc';
const coopNearProp = o => coopS.rp.on && Math.hypot(coopS.rp.x - o.x, coopS.rp.z - o.z) < 8;
// host: the guest searched a container. The host alone owns its contents, so it can be emptied only once.
// A grant is locked (o.p.busy) with the items the host handed out (o.grant) and a token (o.grantQ) the guest's reply must echo. The lock is released by the reply, by
// the partner leaving, or by COOP.grantTimeout (item 3). A guest that asks again while it is held (its 'sg' was lost) is sent the SAME grant again: nothing is rolled twice.
function coopGrantRelease(o) { o.p.busy = false; o.p.left = o.grant; o.grant = null; o.grantQ = undefined; }
function coopGrantExpire(o) {
  coopGrantRelease(o);                                                            // the contents are still there (a lost 'sg' or 'sr' on a dead link, or a guest that never answers)
  coopS.stats.grantTimeouts++; coopS.strikes++;
}
function coopGrant(m) {
  const o = coopProp(m.i), S = coopS;
  if (o && o.p.busy && o.grant && o.grantQ !== undefined && coopLootable(o) && coopNearProp(o)) { S.stats.grantResent++; coop.send({ k: 'sg', fk: m.fk, i: m.i, q: o.grantQ, d: o.grant }); return; }
  if (!o || !coopLootable(o) || o.p.opened || o.p.busy || o.p.mimic || (o.p.locked && !m.u) || !coopNearProp(o) || S.strikes >= COOP.grantStrikes) { coop.send({ k: 'sg', fk: m.fk, i: m.i, no: 1 }); return; }
  if (o.p.locked) { o.p.locked = false; o.p.grade = LOCKED.gradeUp; coopTell(o); }
  if (o.p.trap) {
    const kind = o.p.trap; o.p.trap = null; coopTell(o);
    if (m.t && kind === 'gas') for (const e of enemies) if (!e.dead && Math.hypot(e.x - o.x, e.z - o.z) < TRAP.gasRadius && hasLOS(floor, o.x, o.z, e.x, e.z)) { e.addStatus('daze', TRAP.gasDaze); e.addStatus('slow', TRAP.gasSlow); }
  }
  let d = propDrops(o);
  if (m.s && !o.p.left) d = breakPotions(d);
  o.p.busy = true; o.grant = d; o.grantQ = ++S.grantSeq; o.p.busyAt = S.clock;
  coop.send({ k: 'sg', fk: m.fk, i: m.i, q: o.grantQ, d });
}
// guest: the contents arrived. What does not fit is reported back and stays in the container.
function coopTake(m) {
  const o = coopProp(m.i);
  if (!o) return;
  if (m.no) { if (o.wasLocked) o.p.locked = true; return; }
  if (o.gotQ === m.q && o.lastSr) { coop.send(o.lastSr); return; }                // the host sent a grant again (it never saw my reply): say the same again, take nothing twice
  const got = [], left = [];
  let quiver = false;
  m.d.forEach((d, j) => { if (!d) return; const t = inv.add(d); if (t) got.push(t); else if (d.type === 'arrows') quiver = true; else left.push(j); });
  o.gotQ = m.q; o.lastSr = { k: 'sr', fk: m.fk, i: m.i, q: m.q, left }; coop.send(o.lastSr);
  o.asked = -1e9; o.wasLocked = false;
  if (got.length) Sfx.play('pickup');
  flash((got.length ? 'Found ' + got.join(', ') : left.length ? '' : 'Nothing useful') + (left.length ? ` (pack full, ${left.length} left behind)` : quiver ? ' (quiver full)' : ''));
}

// ---- friendly fire ----
// melee: the partner's avatar is a target like any guard; the swing hits whichever is nearer. Returns true when the partner took it.
coop.melee = function (t, w) {
  const S = coopS, rp = S.rp;
  if (!rp.on || rp.down || w.ranged || !S.av || !S.av.mesh.visible) return false;
  const r = findMeleeTarget(player, eyeY(), S.avList, floor, w.reach);
  if (!r || !r.zone || (t && t.e && t.dist <= r.dist)) return false;
  const dmg = w.dmg * Math.min(TUNE.damageCap, ZONE_MUL[r.zone]) * (inv.buffs.might > 0 ? 1.4 : 1) * PD.dmgMul;
  coopFriendly(Net.ffDamage(dmg, TUNE.coopFF), r.zone);
  if (w.noise) loud(w.noise);
  return true;
};
function coopFriendly(d, zone) {
  coop.send({ k: 'ff', d: Math.round(d * 10) / 10, z: zone });
  coopS.av.hitT = 0.14; Sfx.play('hit'); HUD.mark(`FRIENDLY FIRE ${Math.round(d)}`, '#ff6a4a'); addLog(`You hit ${COOP.names[1 - coopS.role]}!`, '#ff6a4a');
}
function coopArrows() {                                                           // my arrows and wand bolts against the partner (cheap: a handful of shots at most)
  const S = coopS, av = S.av, rp = S.rp;
  if (!shots.length || !rp.on || rp.down || !av || !av.mesh.visible) return;
  for (let i = shots.length - 1; i >= 0; i--) {
    const a = shots[i];
    if (a.stuck || a.ghost) continue;
    const dx = a.x - av.x, dz = a.z - av.z;
    if (a.owner !== 'player') {                                                    // an enemy's arrow or bolt that struck the partner stops there (looks only; not one that is also at me)
      if (a.ring < 0 && !(a.mv && a.mv.puddle) && dx * dx + dz * dz < av.r * av.r && a.y < 1.8 && (a.x - player.x) ** 2 + (a.z - player.z) ** 2 > 1.4) { projectiles.free(a.slot); shots.splice(i, 1); }
      continue;
    }
    if (dx * dx + dz * dz > (av.r + 0.05) * (av.r + 0.05)) continue;
    const zone = zoneAtHeight(a.y, av); if (!zone) continue;
    const base = a.wand ? (WANDS[a.wand].dmg || 8) : a.dmg * Math.min(TUNE.damageCap, ZONE_MUL[zone]) * PD.dmgMul;
    projectiles.free(a.slot); shots.splice(i, 1);
    coopFriendly(Net.ffDamage(base, TUNE.coopFF), zone);
  }
}

// ---- down, revive, end ----
coop.downed = function () {                                                       // called by damage() at 0 HP: true = down (the partner can revive), false = the run is over
  const S = coopS;
  if (S.rp.down || !S.link || !S.link.open) { coop.send({ k: 'end' }); coopCloseScreens(); return false; }
  coop.down = true; inv.hp = 0; cb.atk = null; cb.draw = null; cb.eat = null; cb.zap = null; player.vx = player.vz = 0; player.dashS.t = 0; knock.m = 0; cb.block = false; cb.bash = 0;
  el('prompt').style.display = 'none'; setSearchBar(-1);                                     // (an eating or drawing bar would stay up: nothing updates it while down)
  coop.send({ k: 'dn' });
  flash('You are down! Your partner can revive you (hold interact).');
  return true;
};
function coopEnd() {
  if (state === 'dead' || state === 'won') return;
  coopCloseScreens(); state = 'dead'; coop.down = false; clearTimeout(winTimer); document.exitPointerLock();
  const p = el('pause');                                                          // the same end panel as endRun (js/main.js)
  p.innerHTML = `<div class="win" style="text-align:center;max-width:520px"><h1>You both fell on stage ${stageNum}, floor ${floorNum}</h1><p>Click to start a new run.</p>
    <p><button class="primary" id="againBtn">Start a new run</button></p></div>`;
  p.classList.add('on');
  el('againBtn').addEventListener('click', () => { location.search = '?seed=' + ((Math.random() * 4294967296) >>> 0); });
}
// The body tips over backward from the feet (rp.x, rp.z), so its torso and name tag lie up to about 2.5 m away: measure to the whole body, not to the feet.
function coopNearBody() {
  const S = coopS, rp = S.rp;
  if (!rp.on || !rp.down || coop.down) return false;
  const yaw = S.av ? S.av.yaw : rp.yaw, sx = Math.sin(yaw), sz = Math.cos(yaw), dx = player.x - rp.x, dz = player.z - rp.z;
  const t = Math.max(0, Math.min(COOP.bodyLen, dx * sx + dz * sz)), ox = dx - sx * t, oz = dz - sz * t;
  return ox * ox + oz * oz < COOP.reviveR * COOP.reviveR;
}
// updateSearch (js/main.js): beside a downed partner the interact key revives, so it shows its own prompt and nothing else is searched or opened. true = handled.
let coopPromptTxt = '';
coop.revivePrompt = function () {
  if (!coopNearBody()) return false;
  const prompt = el('prompt'), txt = el('promptText'), bar = el('barFill'), w = Math.round(coopS.revive.frac * 100) + '%';
  if (prompt.style.display !== 'block' || txt.textContent !== coopPromptTxt) {        // (the text is built only when the prompt appears or was overwritten)
    prompt.style.display = 'block'; el('promptKey').textContent = keyName(KEYS.interact); txt.textContent = coopPromptTxt = `Hold to revive ${COOP.names[1 - coopS.role]}`;
  }
  if (bar.style.width !== w) bar.style.width = w;
  return true;
};
function coopRevive(dt) {
  const S = coopS, rp = S.rp;
  const near = coopNearBody(), holding = near && !!player.keys[KEYS.interact];
  if (holding !== S.reviving) { S.reviving = holding; coop.send({ k: 'rp', v: holding ? 1 : 0 }); }
  S.mine.step(dt, coop.down && S.peerRevive);                                     // the downed player sees the progress too
  if (S.revive.step(dt, holding)) {
    rp.down = false; coop.send({ k: 'rv' }); addLog(`You revived ${COOP.names[1 - S.role]}.`, '#9aff9a');
  }
  if (!near && S.revive.t > 0) S.revive.step(dt, false);
}
function coopRevived() {
  coopS.peerRevive = false; coopS.mine.t = 0; coop.down = false; inv.hp = inv.maxHp * TUNE.coopReviveHp; cb.iframe = 1.5; knock.m = 0;
  pst.clear(); cb.press = cb.want = cb.dashReq = false; inv.eatReq = inv.zapReq = inv.rageReq = null;   // no stun or queued press carries over
  flash('Your partner revived you.');
}

// ---- stairs: both take them together; one waiting pulls the other along after TUNE.coopStairWait seconds ----
coop.stairs = function () {
  if (!stairBox) return true;
  const S = coopS;
  if (upProgress() > 0.25) { player.z = upBox.dir > 0 ? upBox.z1 + 0.45 : upBox.z0 - 0.45; player.vz = 0; sealedUp(); return true; }   // no going back in co-op
  const b = stairBox, on = stairProgress() > 0.25;
  if (on) {
    player.z = b.z0 - 0.45; player.vz = 0;
    if (!S.stairMe) { S.stairMe = true; flash('Waiting for your partner at the stairs...'); coopStairSend(); }
  } else if (S.stairMe && Math.hypot(player.x - (b.x0 + b.x1) / 2, player.z - b.z0) > 2.5) { S.stairMe = false; coopStairSend(); }
  return true;
};
function coopStairSend() { coop.send({ k: 'sa', v: coopS.stairMe ? 1 : 0 }); }
// Host decided: both go. The host changes floor, then tells the guest { from floor key, to floor key, the new floor's fingerprint } and RESENDS it every
// COOP.goResend s until the guest's 'ga' (carrying the floor it reached and its fingerprint) comes back; after COOP.goTimeout s co-op is stopped with a message
// (item 6). A guest that missed it asks ('rs', see tick) and gets the latest go. Not claimed: the `& 65535` staleness guards accept a packet up to 32768 ahead, so
// a forged seq freezes the forger's OWN feed to its partner (nothing of the victim's), which is why that is left alone.
function coopGo() {
  const from = coopFloorKey();
  coopDoGo();
  const m = { k: 'go', fk: from, nk: coopFloorKey(), fp: floorFingerprint(floor) };
  coopS.lastGo = m; coopS.goPend = { m, t0: coopS.clock, next: coopS.clock + COOP.goResend };
  coop.send(m);
}
// guest: the host moved to floor m.nk. Behind it (this go, or several that were lost): follow floor by floor. Already there (a resend): only confirm again.
function coopGoIn(m) {
  const S = coopS;
  let here = coopFloorKey();
  if (here > m.nk || m.nk - here > 8) return coopRefuse('sync');                  // ahead of the host, or impossibly far behind: not a lost message
  for (let n = 0; here < m.nk && n < 8; n++) { coopDoGo(); const k = coopFloorKey(); if (k === here) break; here = k; }
  if (here !== m.nk) return coopRefuse('sync');
  const fp = floorFingerprint(floor);
  if (fp !== m.fp) return coopRefuse('fp');
  coop.send({ k: 'ga', fk: here, fp });
}
function coopDoGo() {
  const S = coopS, hadDown = coop.down || S.rp.down;
  S.stairMe = S.stairPeer = false; S.gate.t = 0; S.rp.on = false;
  if (coop.down) coopRevived();
  S.rp.down = false;
  if (hadDown) addLog('Everyone is back on their feet on the new floor.', '#9aff9a');
  if (floorNum < MAX_FLOOR && stageNum !== FINAL_STAGE) changeFloor(floorNum + 1, 'down'); else enterNextStage();
  if (coop.guest) coopByNid(0);
}

// ---- XP: a kill pays each player within range ----
coop.share = function (e, base, exempt) {                                         // host only (the guest never awards kills); true = the host gets it too
  const S = coopS, rp = S.rp, R = TUNE.coopXpRange;
  if (!coop.host) return true;
  if (e.boss) { coop.send({ k: 'xp', b: base, ex: exempt ? 1 : 0 }); return true; }   // an arena is big: a boss pays both wherever they stand
  if (rp.on && Net.xpInRange(rp.x - e.x, rp.z - e.z, R)) coop.send({ k: 'xp', b: base, ex: exempt ? 1 : 0 });
  return Net.xpInRange(player.x - e.x, player.z - e.z, R) || !rp.on;
};
coop.bossDown = function (e) { coop.send({ k: 'bd', f: e.final ? 1 : 0 }); };

// ---- floor drops: the host decides who gets what ----
const coopDropIdx = id => { const S = floor.items; if (!S) return -1; for (let i = 0; i < S.list.length; i++) if (S.list[i].id === id) return i; return -1; };
coop.dropMade = function (it) {
  if (!coopS.ready || !coopS.link || !coopS.link.open) return;
  coop.send({ k: 'dr', f: coopS.putBack ? 1 : 0, p: it.pl ? 1 : 0, fk: coopFloorKey(), id: it.id, d: it.d, x: Math.round(it.x * 100) / 100, z: Math.round(it.z * 100) / 100, q: it.q ? 1 : 0 });
};
// guest: the host puts my dropped item on the floor (and answers with 'dr'), so it exists once, under the host's id
coop.dropAsk = function (d, x, z) {
  const p = { fk: coopFloorKey(), d, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
  coopS.sent.push(p); coop.send({ k: 'pd', fk: p.fk, d, x: p.x, z: p.z });
};
coop.pickup = function (it) {                                                     // true: this machine may take it now
  if (coop.host) return coopS.claims.claim(it.id, 0);
  const now = performance.now();
  if (it.pend && now - it.pendT < 1500) return false;
  it.pend = true; it.pendT = now; coop.send({ k: 'dc', id: it.id, fk: coopFloorKey() });
  return false;
};
coop.pickedUp = function (it) { if (coop.host) coop.send({ k: 'dg', id: it.id }); };
coop.pickFail = function (it) { if (coop.host) coopS.claims.release(it.id); };
coop.opened = function (o) {
  const i = coopPropId(o);
  if (i !== undefined) coop.send({ k: 'op', fk: coopFloorKey(), i, d: o.p.kind === 'door' ? 1 : 0 });
};
// A container that is empty for good: what interact.js finishSearch does at its end (the lid or door bone swings open).
function coopMarkOpened(o) { o.p.opened = true; if (o.bone) world.bones.open(o.bone, o.p.kind === 'sarcophagus' ? 0.7 : 1.7); }

// ---- incoming ----
// A guest's reported position is untrusted and the host's range and line-of-sight checks (hit, wz, pa, pd, dc, se...) all read it. Per packet it may move only as far as a
// token bucket allows: the fastest honest sprint a second (TUNE.sprintSpeed x the swift potion x headroom), with a burst of the dash distance + knockback metres. The first
// packet on a floor (rp.on false) is taken as it is: nothing to compare it with (a remaining limit, see KNOWN-GAPS.md). Writes the clamped x, z back into p.
function coopClampPos(p, rp, now) {
  const S = coopS, b = S.posBkt;
  if (!rp.on) { b.fill(); return; }
  b.burst = (PD.dashDist + COOP.moveBurstExtra) * COOP.headroom; b.take(now, 0);   // (take with cost 0 only refills)
  const d = Math.hypot(p.x - rp.x, p.z - rp.z), allow = Math.max(0, b.v);
  if (d <= allow) { b.v -= d; return; }
  S.stats.posClamped++;
  const k = d > 0 ? allow / d : 0; p.x = rp.x + (p.x - rp.x) * k; p.z = rp.z + (p.z - rp.z) * k; b.v = 0;
}
function coopState(dv) {                                                          // the unreliable channel
  if (!Net.packetOk(dv)) return;
  const S = coopS, k = Net.kindOf(dv), now = performance.now();
  if (k === Net.T_PLAYER) {
    const p = Net.unpackPlayer(dv, S.pu), rp = S.rp;
    if (Net.stale(p.seq, S.avSeq)) return;                                          // an old packet overtaken by a newer one
    S.avSeq = p.seq;
    if (p.floor !== S.fk) { rp.on = false; if (S.mismSince < 0) S.mismSince = S.clock; return; }   // (the partner is elsewhere: if that lasts, the guest asks for a resync)
    S.mismSince = -1;
    if (rp.on && p.hp < rp.hp - 0.01 && S.av) S.av.hitT = 0.14;                     // the partner is being hurt: they flash
    rp.block = !!(p.flags & Net.F.BLOCK); rp.dash = !!(p.flags & Net.F.DASH); rp.draw = !!(p.flags & Net.F.DRAW); rp.zap = !!(p.flags & Net.F.ZAP);
    if (coop.host) coopClampPos(p, rp, now);                                        // (the host's range / sight checks trust this position: it may only walk, dash or be shoved, never jump)
    rp.on = true; rp.x = p.x; rp.z = p.z; rp.yaw = p.yaw; rp.pitch = p.pitch; rp.hp = p.hp; rp.atk = !!(p.flags & Net.F.ATTACK);
    rp.crouching = !!(p.flags & Net.F.CROUCH); rp.sprinting = !!(p.flags & Net.F.SPRINT);
    rp.vx = -Math.sin(p.yaw) * p.speed; rp.vz = -Math.cos(p.yaw) * p.speed; rp.noise = p.noise; rp.noiseRadius = p.noise; rp.noiseT = now; rp.tileX = Math.floor(p.x / TILE); rp.tileY = Math.floor(p.z / TILE);
    S.avTrack.push(now, p.x, p.z, p.yaw);
  } else if (k === Net.T_ALLY) {
    const p = Net.unpackAlly(dv, S.allyIn);
    if (p.floor === S.fk) {
      if (Net.stale(p.seq, S.allySeq)) { S.stats.staleAlly++; return; }          // (item 5: same guard as the player and snapshot packets)
      S.allySeq = p.seq; S.allyAt = now; S.allyTrack.push(now, p.x, p.z, p.yaw);
    }
  } else if (k === Net.T_BOSS) {
    if (coop.guest) coopBossState(dv);
  } else if (k === Net.T_SNAP && coop.guest) {
    const h = Net.snapHead(dv, S.sh);
    if (h.floor !== coopFloorKey() || Net.stale(h.seq, S.snapIn)) return;
    S.snapIn = h.seq;
    const E = Net.E, se = S.se;
    for (let i = 0; i < h.n; i++) {
      Net.snapAt(dv, i, se);
      const e = coopByNid(se.nid); if (!e) continue;
      const tr = e.net || (e.net = new Net.Track()); tr.push(now, se.x, se.z, se.yaw);
      const f = se.flags;
      if (e.boss && e.dormant && !(f & E.DORM)) e.justWoke = true;
      e.state = coopStateName(e, f & 3); e.seen = !!(f & E.SEEN); e.dormant = !!(f & E.DORM); e.sleepT = f & E.SLEEP ? 1 : 0; e.stun = f & E.STUN ? 1 : 0;
      const wd = !!(f & E.WIND); if (wd && !e.winding && !e.bs) e.windT = 0; e.winding = wd;
      if (e.propObj && !e.dormant && !e.propObj.p.opened) { e.propObj.p.opened = true; e.propObj.r = 0; }   // a woken mimic is no chest
      const hp = se.hp * e.maxHp; if (hp < e.hp - 0.5) e.hitT = 0.14; e.hp = hp;
      if (f & E.DEAD) coopKill(e);
    }
  }
}
function coopMsg(raw) {                                                           // the reliable channel
  const S = coopS, rp = S.rp;
  const m = Net.cleanMsg(raw, S.role === 0 ? 'guest' : 'host', coopTables());       // untrusted: only checked fields get through
  if (!m) return;
  switch (m.k) {
    case 'hello': {                                                               // guest: play the host's run
      if (!coop.guest) return;
      if (m.v !== Net.PROTO) return coopRefuse('ver');                            // item 4: a different build: say so and stop, rather than desync silently
      if (S.ready || session.started) return;                                     // only ever in the lobby, before the run
      setRunSeed(m.seed);                                                         // both begin at floor 1 of the host's seed (js/main.js: reseeds the run and builds floor 1)
      const fp = floorFingerprint(floor);
      if (m.fp !== fp) return coopRefuse('fp');                                   // same version but different floors (different data files): never play on
      coopByNid(0); S.fk = -1; S.ready = true; coop.send({ k: 'ready', v: Net.PROTO, fp });
      if (coopMenu) coopMenu.joined(); break;
    }
    case 'ready':
      if (!coop.host) return;
      if (m.v !== Net.PROTO) return coopRefuse('ver');
      if (m.fp !== floorFingerprint(floor)) return coopRefuse('fp');
      S.ready = true; if (coopMenu) coopMenu.ready(); break;
    case 'rj': coop.leave(COOP_WHY[m.r][1].replace(/^./, c => c.toUpperCase())); break;   // the partner stopped co-op (and said why)
    case 'start': if (S.ready && !session.started) { coopRunStart(); flash('The host started the run. Click to take the mouse.'); } break;
    case 'pr': if (m.fk === coopFloorKey()) coopGhostShot(m); break;
    case 'as': if (m.fk === coopFloorKey() && shots.length <= 30) coopStuckArrow(m); break;
    case 'ag': coopGhostGone(m.id); break;
    case 'fx':
      if (m.fk !== coopFloorKey()) return;
      if (m.t === 0) coopPing(m.x, m.z, 1.2 * (m.r || 1), m.w, 0.3);                // a wand's impact
      else if (m.t === 1) coopPing(m.x, m.z, m.r, m.w, m.w === 'rage' ? 0.7 : 0.35); // a ring: Rage's shout, a Force slam
      else if (bossFxGet()) bossFx.ping(m.x, m.z, TRAP.gasRadius, 0x9bd86a, TRAP.fx);   // a trap's gas
      break;
    case 'es': { const e = m.fk === coopFloorKey() && coopByNid(m.n); if (e && !e.dead) coopUnmask(e, m.m); break; }
    case 'ps': { const o = m.fk === coopFloorKey() && coopProp(m.i); if (o && o.p.kind === 'chest') { o.p.locked = false; o.p.trap = null; coopTell(o); } break; }
    case 'bt': {                                                                  // a tripwire bell: its decor gid
      if (m.fk !== coopFloorKey()) return;
      const d = coopDecor(m.i);
      if (!d || d.kind !== 'bell') return;
      const i = d.src.y * floor.w + d.src.x, x = d.src.x, y = d.src.y;
      if (floor.patches.get(i) !== 'bell') return;
      floor.patches.delete(i); hideBell(i);
      if (m.r) { addLog(`DING! ${COOP.names[1 - S.role]} rang a tripwire bell.`, '#d8a030'); if (coop.host) pending.push({ x: (x + 0.5) * TILE, z: (y + 0.5) * TILE, r: 14 }); }
      break;
    }
    case 'mv': {                                                                  // guest: a shelf starts to slide: the mover's gid
      const r = m.fk === coopFloorKey() && coopMover(m.i);
      if (!r || !world.mech || !world.mech.bones) return;
      const sm = r.m;
      if (sm.k !== m.s) {                                                         // out of step: put it where the host has it
        for (let i = 0; i < 4; i++) floor.tiles[moverTile(sm, i)] = i >> 1 === m.s ? T_WALL : T_FLOOR;
        sm.k = m.s; sm.sliding = false; posMover(sm, r.j, 0);                     // (the shelf is a bone of the mechanism mesh: writing its matrix is all the redraw there is)
      }
      if (!sm.sliding) { sm.t = theme.mechanic.TUNE.shelfEvery - theme.mechanic.TUNE.shelfSlide; sm.go = 1; }
      break;
    }
    case 'gt': gameT = m.t; break;
    case 'lk': S.look = m; break;
    case 'al': if (m.fk === coopFloorKey()) coopAllyTaken(); break;
    case 'rp': S.peerRevive = !!m.v; break;
    case 'hit': {                                                                 // host: the guest hit one of its enemies
      if (!coop.host) return;
      const e = coopByNid(m.n);
      if (!e || e.dead) return;
      if (!coopHitAllowed(e, m)) return;                                           // item 1: range, sight, a hit rate and a per-second damage budget; the rest is dropped and counted
      const killed = e.hurt(m.d, rp);
      if (killed) { if (e.boss) bossDefeated(e); else makeCorpse(e, !!m.sn); }
      else if (m.ps) { const dur = coopProcDur(m); if (dur === null) S.stats.psRefused++; else e.addStatus(m.ps, dur); }
      break;
    }
    case 'wz': {                                                                  // host: the guest's wand bolt reached an enemy
      const e = coopByNid(m.n);
      if (!e || e.dead || !coopWandAllowed(e, m)) return;
      coop.src = rp; try { applyWand(m.w, e); } finally { coop.src = null; }
      break;
    }
    case 'rg': {                                                                  // host: the guest played Hanahan's Rage
      const now = performance.now();
      if (now - S.rageAt < RAGE.cd * 800) return;
      S.rageAt = now; coopPing(rp.x, rp.z, RAGE.radius, 'rage', 0.7);
      for (const e of rageVictims(enemies, rp.x, rp.z)) e.enrage(RAGE.dur, rp.x, rp.z);
      break;
    }
    case 'mw': {                                                                  // host: the guest opened a mimic
      const o = coopProp(m.i);
      if (m.fk !== coopFloorKey() || !o || !o.p.mimic || !o.mimic || !o.mimic.dormant || !coopNearProp(o)) return;
      o.mimic.wake(true, rp); o.mimic.yaw = Math.atan2(-(rp.x - o.mimic.x), -(rp.z - o.mimic.z));
      break;
    }
    case 'se': if (m.fk === coopFloorKey()) coopGrant(m); break;
    case 'sg': if (m.fk === coopFloorKey()) coopTake(m); break;
    case 'sr': {                                                                  // host: what the guest could not carry stays (item 2: checked against what the host itself handed out)
      const o = coopProp(m.i), g = o && o.grant;
      if (m.fk !== coopFloorKey() || !o || !o.p.busy || !g) return;
      // The reply must echo this grant's token (an old or invented one is ignored), name each item at most once, only items the host handed out, and never gold or arrows
      // (those always fit: `inv.add` cannot refuse gold, and a full quiver is not "left behind"). A bad reply is dropped and counted; the container stays locked until the timeout.
      if (m.q !== o.grantQ || m.left.some((j, n) => j >= g.length || !g[j] || g[j].type === 'gold' || g[j].type === 'arrows' || m.left.indexOf(j) !== n)) { S.stats.srRejected++; return; }
      const left = m.left.map(j => g[j]);                                         // (the host's own copy, never anything the guest wrote)
      o.p.busy = false; o.grant = null; o.grantQ = undefined;
      if (left.length) o.p.left = left; else { coopMarkOpened(o); coop.opened(o); }
      break;
    }
    case 'bl': { const e = coopByNid(m.n); if (e) { e.exploded = true; if (e.mesh.parent) e.mesh.parent.remove(e.mesh); } explodeAt(m.x, m.z, e || null); break; }   // guest: a goblin blew itself up
    case 'eh': {                                                                  // guest: a host enemy's blow landed on you
      const e = coopByNid(m.n); if (!e || coop.down) break;
      if (e.bs) e.mv = e.bs.mv = coopMove(e, m.mv);
      e.hitMul = m.hm; resolveEnemyAttack(e, m.z); break;
    }
    case 'sp': {                                                                  // guest: a shot was loosed
      const e = coopByNid(m.n); if (!e || m.fk !== coopFloorKey() || shots.length > 30) break;
      const mv = coopMove(e, m.mv);
      if (m.ring >= 0 && !(mv && mv.r)) break;
      if (spawnEnemyShot({ from: e, kind: m.kind, x: m.x, y: m.y, z: m.z, speed: 12, tx: m.tx, tz: m.tz, dmg: m.dmg, mv, ring: m.ring, vel: [m.vx, m.vy, m.vz] }) && m.ring >= 0) bossTeleShow(m.ring, 'disc', m.tx, m.tz, 0, mv.r, mv.r);
      break;
    }
    case 'ln': { const e = coopByNid(m.n), mv = e && coopMove(e, m.mv); if (m.fk === coopFloorKey() && mv && mv.lane) bossLaneAdd({ x: m.x, z: m.z, yaw: m.yaw }, mv); break; }
    case 'fl': if (m.fk === coopFloorKey()) bossFlameAdd(m.x, m.z, m.r, m.dur); break;
    case 'cl': if (m.fk === coopFloorKey()) spawnCloud(m.x, m.z, m.r, m.dur, m.daze, true); break;
    case 'sm': {                                                                  // guest: a boss called help
      if (m.fk !== coopFloorKey() || coopByNid(m.n) || enemies.length > 200) break;
      const tx = Math.floor(m.x / TILE), ty = Math.floor(m.z / TILE);
      const e = new Enemy({ x: tx, y: ty, route: [{ x: tx, y: ty }, { x: tx, y: ty }], seed: m.seed, type: m.type }, floor, stage, theme, squad);
      e.x = m.x; e.z = m.z; e.minion = coopByNid(m.bn) || true; e.nid = m.n; e.belief = { x: m.x, z: m.z }; e.set('alert');
      coopMakePuppet(e); stage.scene.add(e.mesh); enemies.push(e); S.byNid.set(m.n, e); e.sync(0);
      break;
    }
    case 'pa': {                                                                  // host: the guest parried one of its enemies
      const e = coopByNid(m.n), st = S.stats;
      if (!coop.host || !e || e.dead || !rp.on || rp.down || Math.hypot(rp.x - e.x, rp.z - e.z) >= 16) break;
      if (e.boss) { st.paBoss++; st.paDropped++; break; }                         // a parry never stuns a boss (a forged one would otherwise freeze it)
      if (!S.hitBkt.take(performance.now(), 1)) { st.paRate++; st.paDropped++; break; }   // it shares the hit-count bucket: a parry is a blow's worth of claim
      st.paOk++; e.stun = 1.0; e.winding = false; e.atkCd = 0.6;
      break;
    }
    case 'ff': {                                                                  // the partner hit you
      if (coop.down) break;
      if (!S.ffBkt.take(performance.now(), 1)) { S.stats.ffRate++; S.stats.ffDropped++; break; }   // more blows a second than anyone can swing or shoot
      const cap = Math.ceil(coopCaps().perHit * TUNE.coopFF);                    // and none bigger than the best build's biggest blow, after the friendly-fire share
      if (m.d > cap) { m.d = cap; S.stats.ffClamped++; }
      const n = m.d * (1 - inv.armorRed(m.z));
      addLog(`${COOP.names[1 - S.role]} hit you for ${Math.round(n)}!`, '#ff6a4a'); damage(n);
      break;
    }
    case 'ed': {
      const e = coopByNid(m.n); if (!e || !coop.guest) break;
      if (!m.g) coopKill(e);
      else if (!e.dead) { e.escaped = e.dead = e.corpseDone = true; questThiefEscaped(e); }   // the sack thief got away
      break;
    }
    case 'xp': gainXp(m.b, !!m.ex); break;
    case 'bd': {
      if (!coop.guest) return;
      bossDead[stageNum] = true;
      if (m.f) { flash('The Cinder Wyrm falls! The chamber goes quiet.'); clearTimeout(winTimer); winTimer = setTimeout(() => { if (state === 'play') finishRun(); }, 2500); }
      else { flash('The boss falls! A hidden door in the north wall grinds open.'); if (floor.safe) openSafeDoor(); }
      break;
    }
    case 'dr': {                                                                  // guest: a drop appeared
      if (m.fk !== coopFloorKey() || coopDropIdx(m.id) >= 0) return;
      const it = dropSpawn(m.d, m.x - 0.25, m.z, !!m.q, () => 0, !!m.p);        // (rng 0: it lands exactly at x, z)
      it.id = m.id; if (floor.items.seq < m.id) floor.items.seq = m.id;
      if (m.f) { it.fail = true; it.cd = DROPS.retry; if (m.p) S.sent.shift(); }   // my own drop, or put back because my pack was full: retry only on holding interact
      break;
    }
    case 'dc': {                                                                  // host: the guest wants a drop. First claim wins.
      if (m.fk !== coopFloorKey()) return;
      const i = coopDropIdx(m.id);
      if (i < 0 || !Net.meleeOk(Math.hypot(floor.items.list[i].x - rp.x, floor.items.list[i].z - rp.z), DROPS.pick) || !coopS.claims.claim(m.id, 1)) { coop.send({ k: 'dg', id: m.id, no: 1 }); return; }
      const it = floor.items.list[i]; dropRemove(floor.items, i); S.granted.set(m.id, { d: it.d, q: it.q, pl: it.pl }); coop.send({ k: 'dy', id: m.id, d: it.d });
      break;
    }
    case 'pd': {                                                                  // host: the guest dropped an item from its pack
      if (!coop.host) return;
      if (m.fk !== coopFloorKey()) { coop.send({ k: 'dy', id: 1e9, d: m.d }); return; }   // we changed floor meanwhile: hand it back (no drop has that id)
      if (!coopDropAllowed(m.d, m)) { coop.send({ k: 'dy', id: 1e9, d: m.d }); return; }   // refused: handed back (it is the guest's own pack item as far as this machine can tell)
      const ok = Math.hypot(m.x - rp.x, m.z - rp.z) < 4;                           // loose range check: else it lands where they stand
      S.putBack = true; dropSpawn(m.d, (ok ? m.x : rp.x) - 0.25, ok ? m.z : rp.z, false, () => 0, true); S.putBack = false;
      break;
    }
    case 'dy': {                                                                  // guest: it is yours
      if (m.id === 1e9) S.sent.shift();
      const i = coopDropIdx(m.id); if (i >= 0) dropRemove(floor.items, i);
      const text = inv.add(m.d);
      if (text) { flash('Found ' + text); Sfx.play('pickup'); } else { flash('Pack full: it stays on the floor'); coop.send({ k: 'du', id: m.id }); }
      break;
    }
    case 'du': {                                                                  // host: the guest's pack was full, put it back down where they stand
      const g = S.granted.get(m.id); if (!g) return;                             // only something the host itself handed over, and only once
      S.granted.delete(m.id);
      S.rng = S.rng || makeRng(0x5eed); S.putBack = true; dropSpawn(g.d, rp.x, rp.z, g.q, S.rng, g.pl); S.putBack = false;
      break;
    }
    case 'dg': {                                                                  // a drop is gone (taken), or (no: 1) the host refused my claim
      const i = coopDropIdx(m.id); if (i < 0) break;
      if (!m.no && coop.guest) dropRemove(floor.items, i);                         // refused: ask again after the pend time-out
      break;
    }
    case 'op': {
      if (m.fk !== coopFloorKey()) return;
      const o = coopProp(m.i); if (!o || o.p.opened || (o.p.kind === 'door') !== !!m.d) return;   // (a door's gid: world.js copies it onto the door prop)
      if (coop.host) {                                                            // from the guest only a door: containers are the host's
        if (!m.d || !coopNearProp(o)) return;
        openDoor(o); questDoorOpened(o);                                          // (openDoor puffs the Cellar's spore seal itself; the guest runs its own openDoor, so no cloud is sent)
      } else if (m.d) { openDoor(o); questDoorOpened(o); } else coopMarkOpened(o);   // (a cell door frees the prisoner on both)
      break;
    }
    case 'sa': S.stairPeer = !!m.v; break;
    case 'go': if (coop.guest) coopGoIn(m); break;
    case 'ga': {                                                                  // host: the guest confirms the floor change (item 6)
      const g = S.goPend;
      if (!coop.host || !g || m.fk !== g.m.nk) break;                             // (an ack of an older go: the newer one is still owed)
      if (m.fp !== g.m.fp) return coopRefuse('fp');                               // it built a different floor
      S.goPend = null; S.stats.goAcked++; break;
    }
    case 'rs': {                                                                  // host: the guest has not seen my floor change: say it again
      if (!coop.host || !S.lastGo || m.fk === S.lastGo.nk) break;
      S.stats.resyncAnswered++; coop.send(S.lastGo); break;
    }
    case 'dn': { rp.down = true; if (coop.down) { coopEnd(); } break; }
    case 'rv': if (coop.down) coopRevived(); break;
    case 'end': coopEnd(); break;
  }
}

// ---- HUD: the partner's HP, their state, and the revive progress. Written to the DOM only when the text changes. ----
function coopHud(reset) {
  const S = coopS;
  if (reset === true || !S.hudEl) {
    if (!S.hudEl) {
      const d = document.createElement('div'); d.className = 'hud'; d.id = 'partner'; d.style.cssText = 'top:78px;left:14px;font-size:13px;display:none';
      d.innerHTML = '<span id="partnerTxt"></span><span style="display:block;width:120px;height:5px;margin-top:3px;background:#0008;border:1px solid #fff5"><span id="partnerBar" style="display:block;height:100%;width:0;background:#4cc36a"></span></span>';
      document.body.appendChild(d); S.hudEl = d; S.hudTxt = d.firstChild; S.hudBar = d.lastChild.firstChild;
    }
    S.hudNum = -1; S.hudEl.style.display = coop.on ? 'block' : 'none';
    if (!coop.on) return;
  }
  if (!coop.on) return;
  const rp = S.rp, hp = Math.round(rp.hp * 100), rv = Math.round(S.revive.frac * 100);
  const near = coopNearBody();
  const mine = Math.round(S.mine.frac * 100);
  const num = hp + rv * 128 + (rp.on ? 1 << 20 : 0) + (rp.down ? 1 << 21 : 0) + (coop.down ? 1 << 22 : 0) + (S.stairMe ? 1 << 23 : 0) + (near ? 1 << 24 : 0) + (S.stairPeer ? 1 << 25 : 0) + mine * (1 << 26);
  if (num === S.hudNum) return;                                                   // nothing changed: no strings built, no DOM write
  S.hudNum = num;
  const txt = !rp.on ? `${COOP.names[1 - S.role]}: elsewhere` : rp.down ? (coop.down ? 'Both down' : near ? `Hold ${keyName(KEYS.interact)} to revive ${COOP.names[1 - S.role]} ${rv}%` : `${COOP.names[1 - S.role]} is down: go to them`) : `${COOP.names[1 - S.role]} ${hp}%`;
  S.hudTxt.textContent = txt + (coop.down ? (mine ? `  (being revived ${mine}%)` : '  (you are down: wait for a revive)') : S.stairMe ? '  (waiting at the stairs)' : S.stairPeer ? '  (partner is at the stairs)' : '');
  S.hudTxt.style.color = COOP.hex[1 - S.role]; S.hudBar.style.width = (rp.down ? 0 : hp) + '%';
}

// ---- menu: the lobby (Host / Join with a room code, manual codes as the no-server option, the network notice) lives in js/ui/screens.js as `coopMenu`, over index.html's #coop panel.
// It is called from here only through open / hide / opened / ready / joined / closed.
