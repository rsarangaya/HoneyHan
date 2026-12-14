// ============================================================================
//  PROJECTILES: arrows, hexes, darts and bolts
// ----------------------------------------------------------------------------
//  Everything in flight shares one mesh and one draw call, drawn with the same
//  master surface shader as the rest of the world.
//
//  Bones are the wrong tool here. A bone is a slot in a uniform array and
//  there are 48 of them for the whole floor, already spent on chest lids and
//  doors; a quiver of arrows would exhaust them on its own. So projectiles use
//  the other way of moving geometry: one buffer, written on the CPU each
//  frame. Each kind's shape is built once at the origin, and a live projectile
//  is that shape copied into its slot with the flight rotation baked in.
//
//  A slot that is not in use writes every one of its vertices to the same
//  point. The triangles are then zero-area and the rasteriser discards them,
//  which costs nothing and avoids rebuilding the index buffer every frame.
// ============================================================================

const PROJ_POOL = 64;       // live shots plus the arrows lying about to be picked up (BOW.maxStuck = 40 of them)

// How each kind is drawn. `glow` is emission: an arrow is a stick of wood and
// lights nothing, while a hex is its own small lamp and reads in a dark
// corridor long before it reaches you. `grav` of 0 means it flies flat.
const PROJ_KINDS = {
  arrow: { len: 0.72, r: 0.022, head: 0x9aa0a8, shaft: 0x8a6a3a, fletch: 0xded4c0, glow: 0,    grav: 5 },
  dart:  { len: 0.38, r: 0.016, head: 0x7fa040, shaft: 0x5a4a30, fletch: 0xa8c070, glow: 0.15, grav: 3.5 },
  bolt:  { len: 0.52, r: 0.026, head: 0xc8ccd4, shaft: 0x5a5042, fletch: 0xbfc4cc, glow: 0,    grav: 4 },
  hex:   { len: 0.30, r: 0.13,  head: 0xb070ff, shaft: 0x7a3ad8, fletch: 0xd8b0ff, glow: 1.0,  grav: 0 },
  fire:  { len: 0.30, r: 0.14,  head: 0xff9a44, shaft: 0xff5a20, fletch: 0xffd090, glow: 1.0,  grav: 0 },
  frost: { len: 0.30, r: 0.12,  head: 0x9fe4ff, shaft: 0x4cc3e8, fletch: 0xdff4ff, glow: 0.85, grav: 0 },
  spore: { len: 0.26, r: 0.15,  head: 0x9ad06a, shaft: 0x6a9a4a, fletch: 0xc8e8a0, glow: 0.55, grav: 1.2 },
  lightning: { len: 0.30, r: 0.11, head: 0xffe84a, shaft: 0xfff4a0, fletch: 0xffffff, glow: 1.0, grav: 0 },
  force: { len: 0.30, r: 0.17,  head: 0xc58aff, shaft: 0x8a4ad8, fletch: 0xe0c0ff, glow: 0.9,  grav: 0 },
  sleep: { len: 0.30, r: 0.13,  head: 0x8a9aff, shaft: 0x4a5ad8, fletch: 0xc0c8ff, glow: 0.8,  grav: 0 },
  bust:  { len: 0.30, r: 0.15,  head: 0xf4f4ee, shaft: 0xd8d8d0, fletch: 0xffffff, glow: 0.6,  grav: 0 },
  bottle: { len: 0.34, r: 0.07, head: 0x6aa04a, shaft: 0x4a7a3a, fletch: 0x6aa04a, glow: 0.1,  grav: 6 },
  // What the enemies and bosses throw that has no spell of its own. `grav` here only picks the shape
  // (0 = a glowing orb, else a shaft); the arc a shot really flies is set when it is fired (arms.js,
  // spawnEnemyShot: BOSS_SHOT's g for a boss kind, 4 for an arrow, flat otherwise).
  thorn: { len: 0.30, r: 0.12,  head: 0x4ac84a, shaft: 0x2a8a2a, fletch: 0x9aff9a, glow: 0.8,  grav: 0 },
  curse: { len: 0.30, r: 0.13,  head: 0x9adaff, shaft: 0x4a8ac8, fletch: 0xdff4ff, glow: 0.8,  grav: 0 },
  crow:  { len: 0.30, r: 0.16,  head: 0x221a1a, shaft: 0x3a2e34, fletch: 0x554444, glow: 0.2,  grav: 0 },
  page:  { len: 0.30, r: 0.15,  head: 0xe8e0c0, shaft: 0xb8a878, fletch: 0xffffff, glow: 0.4,  grav: 0 },
  shard: { len: 0.30, r: 0.14,  head: 0x9ad8ff, shaft: 0x4aa8e8, fletch: 0xdff4ff, glow: 0.7,  grav: 0 },
  axe:   { len: 0.55, r: 0.04,  head: 0xa0a0aa, shaft: 0x6a4a2a, fletch: 0xa0a0aa, glow: 0,    grav: 4 },
  // A dropped bomb: never flies, only lies where it fell until it goes off.
  bomb:  { len: 0.30, r: 0.17,  head: 0x151515, shaft: 0xffa030, fletch: 0xffa030, glow: 0.6,  grav: 0 },
};
const PROJ_ORDER = Object.keys(PROJ_KINDS);

// Build one kind's shape at the origin, lying along -Z, which is the direction
// the flight rotation points it.
function projTemplate(kind) {
  const st = styles(), K = PROJ_KINDS[kind];
  const b = new Batch(256);
  if (kind === 'bomb') {
    // A black ball with its spark on top. Not the spell shape below: that
    // shell is opaque and would swallow the ball.
    b.blob(K.r, st.iron, rgb(K.head), 0, 0, 0, 3, 1);
    b.blob(0.06, st.flameHot, rgb(K.shaft), 0, K.r + 0.05, 0, 9, 1);
  } else if (K.grav === 0) {
    // A spell is a bright core inside a dimmer shell, so it reads as a light
    // rather than as a painted ball.
    b.blob(K.r, st.flameHot, rgb(K.head), 0, 0, 0, 3, 1);
    b.blob(K.r * 1.7, st.glowSoft, rgb(K.shaft), 0, 0, 0, 9, 0.85);
  } else {
    b.cyl(K.r, K.r, K.len, 6, st.wood, rgb(K.shaft), 0, 0, 0, 0, 0, Math.PI / 2);
    b.cyl(0.001, K.r * 2.0, 0.11, 6, st.steel, rgb(K.head), 0, 0, -K.len / 2 - 0.05, 0, 0, Math.PI / 2);
    for (let f = 0; f < 3; f++) {
      b.box(0.004, K.r * 3.4, 0.14, st.cloth, rgb(K.fletch), 0, 0, K.len / 2 - 0.08, 0, 0, (f * Math.PI * 2) / 3);
    }
  }
  return b;
}

function buildProjectiles(stage) {
  const templates = {};
  let stride = 0, maxIdx = 0;
  for (const k of PROJ_ORDER) {
    const t = projTemplate(k);
    templates[k] = t;
    stride = Math.max(stride, t.n);
    maxIdx = Math.max(maxIdx, t.idx.length);
  }

  const total = PROJ_POOL * stride;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  const col = new Uint8Array(total * 4);
  const mtl = new Uint8Array(total * 4);
  const dtA = new Uint8Array(total * 4);
  const dtB = new Uint8Array(total * 4);
  const bone = new Uint8Array(total);          // all zero: projectiles are never boned
  const idx = new Uint32Array(PROJ_POOL * maxIdx);

  const geo = new THREE.BufferGeometry();
  const attr = (arr, n, Type, norm) => {
    const a = new THREE.BufferAttribute(arr, n, norm);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
  };
  geo.setAttribute('position', attr(pos, 3));
  geo.setAttribute('normal', attr(nrm, 3));
  geo.setAttribute('aCol', new THREE.BufferAttribute(col, 4, true));
  geo.setAttribute('aMat', new THREE.BufferAttribute(mtl, 4, true));
  geo.setAttribute('aDetA', new THREE.BufferAttribute(dtA, 4, true));
  geo.setAttribute('aDetB', new THREE.BufferAttribute(dtB, 4, true));
  geo.setAttribute('aBone', new THREE.BufferAttribute(bone, 1, false));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);   // never culled: small, fast, everywhere

  const mat = stage.makeMaterial();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  stage.scene.add(mesh);

  const slots = [];
  for (let i = 0; i < PROJ_POOL; i++) slots.push({ i, kind: null, live: false });

  // Copy a kind's per-vertex appearance into a slot. Only done when the slot
  // changes kind, which is rare - the shape of an arrow does not change in
  // flight, only where it is.
  function dress(s, kind) {
    const t = templates[kind], base = s.i * stride;
    col.set(t.col.subarray(0, t.n * 4), base * 4);
    mtl.set(t.mat.subarray(0, t.n * 4), base * 4);
    dtA.set(t.dtA.subarray(0, t.n * 4), base * 4);
    dtB.set(t.dtB.subarray(0, t.n * 4), base * 4);
    // Indices are slot-relative, so they are written once per kind change too.
    const o = s.i * maxIdx;
    for (let k = 0; k < t.idx.length; k++) idx[o + k] = base + t.idx[k];
    for (let k = t.idx.length; k < maxIdx; k++) idx[o + k] = base;   // spare slots: degenerate
    s.kind = kind;
    geo.attributes.aCol.needsUpdate = true;
    geo.attributes.aMat.needsUpdate = true;
    geo.attributes.aDetA.needsUpdate = true;
    geo.attributes.aDetB.needsUpdate = true;
    geo.index.needsUpdate = true;
  }

  const M = new THREE.Matrix4(), NM = new THREE.Matrix3(), V = new THREE.Vector3();

  function write(s, x, y, z, yaw, pitch) {
    const t = templates[s.kind], base = s.i * stride;
    M.makeTranslation(x, y, z)
     .multiply(new THREE.Matrix4().makeRotationY(yaw))
     .multiply(new THREE.Matrix4().makeRotationX(pitch));
    NM.setFromMatrix4(M);
    for (let v = 0; v < t.n; v++) {
      V.set(t.pos[v * 3], t.pos[v * 3 + 1], t.pos[v * 3 + 2]).applyMatrix4(M);
      pos[(base + v) * 3] = V.x; pos[(base + v) * 3 + 1] = V.y; pos[(base + v) * 3 + 2] = V.z;
      V.set(t.nrm[v * 3], t.nrm[v * 3 + 1], t.nrm[v * 3 + 2]).applyMatrix3(NM).normalize();
      nrm[(base + v) * 3] = V.x; nrm[(base + v) * 3 + 1] = V.y; nrm[(base + v) * 3 + 2] = V.z;
    }
    // Unused tail of the slot collapses onto the first vertex.
    for (let v = t.n; v < stride; v++) {
      pos[(base + v) * 3] = pos[base * 3];
      pos[(base + v) * 3 + 1] = pos[base * 3 + 1];
      pos[(base + v) * 3 + 2] = pos[base * 3 + 2];
    }
  }

  function collapse(s) {
    const base = s.i * stride;
    for (let v = 0; v < stride; v++) { pos[(base + v) * 3] = 0; pos[(base + v) * 3 + 1] = -9999; pos[(base + v) * 3 + 2] = 0; }
  }

  for (const s of slots) { dress(s, 'arrow'); collapse(s); }

  let rr = 0;
  return {
    mesh, material: mat, kinds: PROJ_KINDS,

    // Take a slot for `kind`. Prefers a free one; recycles the oldest in use
    // rather than refusing, because a shot that is silently dropped is a hit
    // the player never sees coming.
    take(kind) {
      if (!PROJ_KINDS[kind]) kind = 'arrow';
      let s = slots.find(q => !q.live);
      // A pinned slot (a bomb on the floor) is never recycled; there are far fewer than PROJ_POOL.
      for (let n = 0; !s && n < slots.length; n++) { const q = slots[rr++ % slots.length]; if (!q.pinned) s = q; }
      if (!s) s = slots[rr++ % slots.length];
      s.pinned = false;
      s.live = true;
      if (s.kind !== kind) dress(s, kind);
      return s;
    },
    free(s) { if (s && s.live) { s.live = false; s.pinned = false; collapse(s); } },

    // Point a slot along its flight, so an arrow visibly noses over as it falls.
    place(s, x, y, z, vx, vy, vz) {
      if (!s || !s.live) return;
      write(s, x, y, z, Math.atan2(-vx, -vz), Math.atan2(vy, Math.hypot(vx, vz) || 1e-4));
    },

    // One upload a frame, whatever is in the air.
    flush() { geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true; },

    clear() { for (const s of slots) { s.live = false; s.pinned = false; collapse(s); } this.flush(); },
    dispose() { stage.scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}
