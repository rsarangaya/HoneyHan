// ============================================================================
//  FLOOR DROPS: loot lying on the floor, and bodies that go after 30 s.
//  Data model and numbers are the upgrades branch's (main.js drop*, goneBodies,
//  updateDrops): at most DROPS.cap live per floor, walk within DROPS.pick m to
//  take one, a full pack leaves it, quest loot is never evicted. Items have no
//  timer. This file only defines things at load time; the floor, the player and
//  the stage are read inside functions (main.js loads after it).
//
//  Drawing: upgrades used an InstancedMesh per shape. Reforged has one material
//  and one dynamic CPU-written pool instead (the way js/gfx/projectiles.js
//  does it): one slot per live item holding that item's shape plus a flat ring
//  of the item's colour under it. One mesh, one draw call (none while nothing
//  lies on the floor), the same program as the rest of the world.
//  Pool slot i always shows list[i]; a floor's list lives on floor.items, so the
//  floor cache carries it, and dropSync() repaints the pool on a floor change.
// ============================================================================

const DROPS = { cap: 60, max: 80, pick: 1.5, retry: 0.5, bodyT: 30, y: 0.26, toss: 1.1 };   // metres, seconds
const DROP_SHAPE = { gem: [0.12, 0.12, 0.12] };                                      // fallback gem scale
const DROP_SCALE = { dagger: 0.75, spear: 1.6, arrows: 0.8, rage: 0.8, lockpick: 0.5, shield: 1.2, rechargewand: 0.9 };   // per-kind size on top of the shared shape
const DROP_WEAPON = { dagger: 'blade', sword: 'blade', mace: 'mace', bow: 'bow', spear: 'stick' };
const DROP_HALO_Y = 0.03, DROP_HALO_DIM = 0.6;

function dropShape(d) {                                                              // item -> shape id (cheap; only on spawn)
  switch (d.type) {
    case 'gold': return 'coins';
    case 'potion': return 'potion';
    case 'food': return 'food';
    case 'key': return 'key';
    case 'wand': case 'rechargewand': case 'bust': return 'stick';
    case 'weapon': return DROP_WEAPON[d.base] || 'blade';
    case 'armor': return d.slot === 'helmet' ? 'helm' : 'plate';
    case 'shield': return 'plate';
    case 'lockpick': case 'rage': case 'arrows': return 'scroll';
    default: return 'gem';
  }
}
function dropScale(d) { return d.type === 'key' ? 1.5 : DROP_SCALE[d.type === 'weapon' ? d.base : d.type] || 1; }
function dropColor(d) {
  if (d.type === 'gold') return '#ffd23a';
  if (d.type === 'arrows') return '#c8b070';
  if (d.type === 'rage') return '#ff5a30';
  if (d.type === 'bust') return '#e8e0b0';
  try { return itemColor(d) || '#ffffff'; } catch (err) { return '#ffffff'; }
}

// ---- shapes: parts as in upgrades, [kind, args, x, y, z, rx, ry, rz]; each shape lies flat, centred on the origin, <= 60 triangles ----
const DH = Math.PI / 2;
const DROP_BUILD = {
  coins: () => [['cyl', [0.12, 0.03, 5], 0, -0.04, 0], ['cyl', [0.12, 0.03, 5], 0.01, 0, 0.01, 0, 0.6], ['cyl', [0.09, 0.03, 5], -0.03, 0.04, 0, 0, 1.1]],
  potion: () => [['cyl', [0.08, 0.12, 6], 0, -0.04, 0], ['cyl', [0.03, 0.1, 5], 0, 0.07, 0], ['box', [0.05, 0.03, 0.05], 0, 0.14, 0]],
  food: () => [['box', [0.26, 0.1, 0.13], 0, -0.02, 0], ['box', [0.2, 0.06, 0.1], 0, 0.05, 0]],
  key: () => [['cyl', [0.06, 0.02, 6], -0.12, 0, 0, DH], ['box', [0.22, 0.025, 0.03], 0.02, 0, 0], ['box', [0.03, 0.025, 0.07], 0.1, 0, 0.04]],
  scroll: () => [['cyl', [0.05, 0.26, 6], 0, 0, 0, 0, 0, DH], ['cyl', [0.058, 0.04, 6], 0, 0, 0, 0, 0, DH]],
  blade: () => [['box', [0.26, 0.015, 0.07], 0.08, 0, 0], ['box', [0.03, 0.03, 0.15], -0.07, 0, 0], ['cyl', [0.02, 0.1, 5], -0.14, 0, 0, 0, 0, DH]],
  mace: () => [['cyl', [0.02, 0.3, 5], 0, 0, 0, 0, 0, DH], ['oct', [0.08], 0.15, 0, 0]],
  stick: () => [['cyl', [0.015, 0.34, 5], 0, 0, 0, 0, 0, DH], ['oct', [0.045], 0.19, 0, 0]],
  bow: () => { const a = []; for (const t of [-0.75, -0.25, 0.25, 0.75]) a.push(['box', [0.02, 0.025, 0.16], -0.2 + 0.2 * Math.cos(t), 0, 0.2 * Math.sin(t), 0, -t]); return a; },
  plate: () => [['box', [0.2, 0.05, 0.22], 0, 0, 0], ['box', [0.12, 0.05, 0.1], 0, 0.05, 0], ['box', [0.06, 0.04, 0.26], 0, 0.01, 0]],
  helm: () => [['oct', [0.1], 0, 0.02, 0], ['box', [0.22, 0.02, 0.22], 0, -0.03, 0]],
  gem: () => [['oct', [1], 0, 0, 0]],
};
const DROP_IDS = Object.keys(DROP_BUILD);

// One shape as a Batch template: the item (white, glowing) then the flat halo ring (unit radius). t.nItem splits them.
const dropTmpl = {};
function dropTemplate(id) {
  if (dropTmpl[id]) return dropTmpl[id];
  const st = styles(), W = [255, 255, 255], b = new Batch(256);
  let seed = 1;
  for (const [kind, a, x, y, z, rx = 0, ry = 0, rz = 0] of DROP_BUILD[id]()) {
    b.push(x, y, z, ry, rz, rx);
    if (kind === 'cyl') b.cyl(a[0], a[0], a[1], a[2], st.flameWarm, W);
    else if (kind === 'box') b.box(a[0], a[1], a[2], st.flameWarm, W);
    else b.blob(a[0], st.flameWarm, W, 0, 0, 0, seed++, 1);
    b.pop();
  }
  const nItem = b.n;
  b.disc(1, 1, st.glowSoft, W, 0, 0, 0, 0, 12, 0, null, 0.6);                       // the ring on the floor that makes a pile read from across a room
  b.col.fill(255, 0, b.n * 4);                                                      // flat full colour, no baked contact shadow: these are glowing markers
  b.nItem = nItem; b.tris = b.idx.length / 3;
  b.itemTris = b.idx.filter((v, k) => k % 3 === 0 && v < nItem).length;             // the shape alone (the ring under it is extra)
  return (dropTmpl[id] = b);
}

// ---- the pool: one mesh, DROPS.max slots, written on the CPU ----
let dropPool = null;
function dropPoolGet() {
  if (dropPool) return dropPool;
  let stride = 0, maxIdx = 0;
  for (const id of DROP_IDS) { const t = dropTemplate(id); stride = Math.max(stride, t.n); maxIdx = Math.max(maxIdx, t.idx.length); }
  const N = DROPS.max, total = N * stride;
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3);
  const col = new Uint8Array(total * 4), mtl = new Uint8Array(total * 4), dtA = new Uint8Array(total * 4), dtB = new Uint8Array(total * 4);
  const bone = new Uint8Array(total), idx = new Uint32Array(N * maxIdx);
  const geo = new THREE.BufferGeometry();
  const dyn = (arr, n, norm) => { const a = new THREE.BufferAttribute(arr, n, norm); a.setUsage(THREE.DynamicDrawUsage); return a; };
  geo.setAttribute('position', dyn(pos, 3)); geo.setAttribute('normal', dyn(nrm, 3));
  geo.setAttribute('aCol', dyn(col, 4, true)); geo.setAttribute('aMat', dyn(mtl, 4, true));
  geo.setAttribute('aDetA', dyn(dtA, 4, true)); geo.setAttribute('aDetB', dyn(dtB, 4, true));
  geo.setAttribute('aBone', new THREE.BufferAttribute(bone, 1, false));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const mat = stage.makeMaterial();                                                 // front-sided and opaque: the same program as the world (no new shader)
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.visible = false;
  stage.scene.add(mesh);
  let dirty = false, dress = false;                                                 // dress: colours, material bytes or indices changed too, not only positions

  const collapse = i => {                                                           // an unused slot: every vertex at one point, no triangle has area
    const base = i * stride;
    for (let v = 0; v < stride; v++) { pos[(base + v) * 3] = 0; pos[(base + v) * 3 + 1] = -9999; pos[(base + v) * 3 + 2] = 0; }
    const o = i * maxIdx; for (let k = 0; k < maxIdx; k++) idx[o + k] = base;
    dirty = dress = true;
  };
  for (let i = 0; i < N; i++) collapse(i);
  const rgbOf = it => { if (!it.rgb) { _dcol.set(it.col); it.rgb = [(_dcol.r * 255) | 0, (_dcol.g * 255) | 0, (_dcol.b * 255) | 0]; } return it.rgb; };

  // Slot i shows item `it`: colours, material bytes and indices (the slot's look), then the geometry.
  function set(i, it) {
    const t = dropTemplate(it.sh), base = i * stride, n = t.n, rgb = rgbOf(it);
    for (let v = 0; v < n; v++) {
      const k = it.sh && v >= t.nItem ? DROP_HALO_DIM : 1, o = (base + v) * 4;
      col[o] = rgb[0] * k; col[o + 1] = rgb[1] * k; col[o + 2] = rgb[2] * k; col[o + 3] = 255;
    }
    mtl.set(t.mat.subarray(0, n * 4), base * 4); dtA.set(t.dtA.subarray(0, n * 4), base * 4); dtB.set(t.dtB.subarray(0, n * 4), base * 4);
    const o = i * maxIdx;
    for (let k = 0; k < t.idx.length; k++) idx[o + k] = base + t.idx[k];
    for (let k = t.idx.length; k < maxIdx; k++) idx[o + k] = base;
    const c = Math.cos(it.yaw), s = Math.sin(it.yaw), P = t.pos, Nn = t.nrm, hk = it.hs * 0.5;
    for (let v = 0; v < n; v++) {
      const w = (base + v) * 3, r = v * 3;
      if (v < t.nItem) {
        const x = P[r] * it.sx, y = P[r + 1] * it.sy, z = P[r + 2] * it.sz;
        pos[w] = it.x + x * c + z * s; pos[w + 1] = DROPS.y + y; pos[w + 2] = it.z - x * s + z * c;
        nrm[w] = Nn[r] * c + Nn[r + 2] * s; nrm[w + 1] = Nn[r + 1]; nrm[w + 2] = -Nn[r] * s + Nn[r + 2] * c;
      } else {
        pos[w] = it.x + P[r] * hk; pos[w + 1] = DROP_HALO_Y + P[r + 1] * hk; pos[w + 2] = it.z + P[r + 2] * hk;
        nrm[w] = Nn[r]; nrm[w + 1] = Nn[r + 1]; nrm[w + 2] = Nn[r + 2];
      }
    }
    for (let v = n; v < stride; v++) { const w = (base + v) * 3; pos[w] = pos[base * 3]; pos[w + 1] = pos[base * 3 + 1]; pos[w + 2] = pos[base * 3 + 2]; }
    dirty = dress = true;
  }
  return (dropPool = {
    mesh, material: mat, stride, maxIdx, set, collapse,
    show(n) { mesh.visible = n > 0; },                                              // nothing on the floor, nothing drawn
    flush() {                                                                       // one upload, and only after a change
      if (!dirty) return;
      const A = geo.attributes; A.position.needsUpdate = A.normal.needsUpdate = true;
      if (dress) { A.aCol.needsUpdate = A.aMat.needsUpdate = A.aDetA.needsUpdate = A.aDetB.needsUpdate = true; geo.index.needsUpdate = true; dress = false; }
      dirty = false;
    },
    dispose() { stage.scene.remove(mesh); geo.dispose(); mat.dispose(); dropPool = null; },
  });
}
const _dcol = new THREE.Color();

// ---- the data model ----
function dropStore() { return floor.items || (floor.items = { list: [], seq: 0 }); }

// Repaint the pool from the live floor's list (after a floor change). Cheap: <= DROPS.max slots.
function dropSync() {
  const S = floor && floor.items;
  if (!S || !S.list.length) { if (dropPool) { for (let i = 0; i < DROPS.max; i++) dropPool.collapse(i); dropPool.show(0); dropPool.flush(); } return; }
  const P = dropPoolGet();
  for (let i = 0; i < DROPS.max; i++) { if (i < S.list.length) P.set(i, S.list[i]); else P.collapse(i); }
  P.show(S.list.length); P.flush();
}
function dropRemove(S, i) {                                                          // swap-remove: the last item takes slot i
  const L = S.list, last = L.length - 1, P = dropPoolGet();
  if (i !== last) { L[i] = L[last]; P.set(i, L[i]); }
  L.pop(); P.collapse(last); P.show(L.length);
}
function dropClear() { const S = floor && floor.items; if (S) { S.list.length = 0; dropSync(); } }

// dropped: a player put it there. quest: never evicted. Returns the floor item.
function dropSpawn(d, x, z, quest, rng, dropped) {
  const S = dropStore(), L = S.list, P = dropPoolGet();
  if (L.length >= (coop.guest ? DROPS.max : DROPS.cap)) {                           // past the cap the oldest non-quest, non-player loot goes first; what a player dropped only at DROPS.max (a co-op guest follows the host's evictions)
    let k = L.findIndex(q => !q.q && !q.pl);
    if (k < 0 && L.length >= DROPS.max) k = Math.max(0, L.findIndex(q => !q.q));
    if (k >= 0) { if (coop.host) coop.pickedUp(L[k]); dropRemove(S, k); }
  }
  let px = x, pz = z;
  for (let k = 0; k < 4; k++) {                                                      // scatter a little, onto open floor
    const a = rng() * 6.2832, r = 0.25 + rng() * 0.55, tx = x + Math.cos(a) * r, tz = z + Math.sin(a) * r, ti = Math.floor(tz / TILE) * floor.w + Math.floor(tx / TILE);
    if (floor.tiles[ti] === T_FLOOR && !floor.blocked[ti]) { px = tx; pz = tz; break; }
  }
  const id = dropShape(d), sc = id === 'gem' ? DROP_SHAPE.gem : null, k = dropScale(d), isKey = d.type === 'key';
  const it = { d, x: px, z: pz, q: quest || isKey, col: dropColor(d), yaw: rng() * 6.2832, sh: id, sx: sc ? sc[0] : k, sy: sc ? sc[1] : k, sz: sc ? sc[2] : k, hs: isKey ? 1.5 : 0.9, fail: false, cd: 0, pl: !!dropped };
  it.id = S.seq = (S.seq | 0) + 1;                                                   // floor-unique id
  L.push(it); P.set(L.length - 1, it); P.show(L.length);
  if (coop.host) coop.dropMade(it);                                                  // co-op: the guest gets the same item under the same id
  return it;
}
function dropAll(list, e, quest) {
  const rng = makeRng((e.seed ^ 0xd209) >>> 0);
  for (const d of list) dropSpawn(d, e.x, e.z, quest, rng);
}

// Drop a pack item (inventory screen): it lands on the floor DROPS.toss m ahead, or at your feet against a wall. The dropper takes it back only by holding
// interact or after stepping away. The descriptor goes through Net.cleanDrop, so tier, charges and stack count survive and nothing unsendable is removed.
// A stack goes whole (capped at 99). Returns a note for the screen.
function dropFromPack(it) {
  if (coop.down) return 'You are down.';
  const n = it.n > 99 ? 99 : it.n;
  let d = false;
  try { d = it.type !== 'key' && Net.cleanDrop(n ? { ...it, n } : it, coopTables()); } catch (err) { d = false; }
  if (!d) return 'That cannot be dropped.';
  let x = player.x - Math.sin(player.yaw) * DROPS.toss, z = player.z - Math.cos(player.yaw) * DROPS.toss;
  const ti = Math.floor(z / TILE) * floor.w + Math.floor(x / TILE);
  if (floor.tiles[ti] !== T_FLOOR || floor.blocked[ti]) { x = player.x; z = player.z; }
  const note = `Dropped ${itemName(it)}.`;
  if (it.n > n) it.n -= n; else inv.remove(it);
  if (coop.guest) coop.dropAsk(d, x, z);                                             // the host puts it on the floor under its own id and answers with 'dr'
  else { const f = dropSpawn(d, x - 0.25, z, false, () => 0, true); f.fail = true; f.cd = DROPS.retry; }   // (rng 0: dropSpawn's 0.25 m scatter lands it exactly at x, z)
  return note;
}

// Walk within DROPS.pick m of an item to take it. A full bag leaves it (one message; holding interact tries again every DROPS.retry s). One pass over <= 80 items, no allocations.
function updateDrops(dt) {
  const S = floor.items; if (!S || !S.list.length) { if (dropPool) dropPool.flush(); return; }
  const L = S.list, px = player.x, pz = player.z, R2 = DROPS.pick * DROPS.pick;
  for (let i = L.length - 1; i >= 0; i--) {
    const it = L[i], dx = it.x - px, dz = it.z - pz;
    if (dx * dx + dz * dz > R2) { it.fail = false; continue; }
    if (it.fail) { if (!player.keys[KEYS.interact] || (it.cd -= dt) > 0) continue; it.cd = DROPS.retry; }
    if (coop.on && !coop.pickup(it)) continue;                                       // co-op: the host decides who gets it (first claim wins, js/net/coop.js ClaimBook)
    const text = inv.add(it.d);
    if (text) { flash('Found ' + text, 'loot'); Sfx.play('pickup'); if (coop.on) coop.pickedUp(it); dropRemove(S, i); }
    else { if (coop.on) coop.pickFail(it); if (!it.fail || player.keys[KEYS.interact]) flash(it.d.type === 'arrows' ? 'Quiver full' : 'Pack full: it stays on the floor', 'info'); it.fail = true; it.cd = DROPS.retry; }
  }
  dropPool.flush();
}

// Dead bodies despawn DROPS.bodyT s after death (deadT counts only while this floor is the live one): out of the scene and the update list, their own geometry and
// material freed. A body is only counted once its loot has dropped (corpseDone). The squad's corpse alarm goes with the body.
function goneBodies() {
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (!e.dead || !e.corpseDone || e.deadT < DROPS.bodyT || e.isAlly) continue;
    if (e.corpseEv) { const k = squad.corpses.indexOf(e.corpseEv); if (k >= 0) squad.corpses.splice(k, 1); }
    disposeEnemies([e]); enemies.splice(i, 1);
  }
}
