// ============================================================================
//  BOSS TELEGRAPHS AND GROUND HAZARDS
// ----------------------------------------------------------------------------
//  A boss fight is only fair if you can read it. Every move that is going to
//  hurt paints its shape on the floor first - the disc it will slam, the cone
//  it will sweep, the lane it will charge down - and that mark grows as the
//  wind-up runs, so the fill tells you how long you have left to be elsewhere.
//
//  All of it is one mesh and one draw call, built the same way as the
//  projectile pool: a fixed set of slots, each holding the biggest shape it
//  might need, rewritten on the CPU when it changes and collapsed to a point
//  when it is not in use. A telegraph that allocated would stutter the frame
//  at exactly the moment the player most needs a steady one.
//
//  The marks lie a few centimetres above the floor and are fully emissive, so
//  they read in a pitch-dark arena without lighting anything around them -
//  they are a warning, not a lamp.
// ============================================================================

const FX_SLOTS = 10;        // telegraphs live at once (one move, plus its fan of projectile markers)
const FX_PATCH = 20;        // round patches left on the ground: fire, ale, spores
const FX_ICE = 4;           // ice lanes
const FX_SEG = 28;          // segments around a disc or across a cone: smooth at 3 m, cheap at any size
const FX_LIFT = 0.045;      // metres above the floor, so it never z-fights the flagstones

// Vertices per slot: a fan of FX_SEG triangles needs FX_SEG + 2, and the ring
// that outlines it needs two rows of FX_SEG + 1.
const FX_VERTS = (FX_SEG + 2) + (FX_SEG + 1) * 2;
const FX_IDX = FX_SEG * 3 + FX_SEG * 6;

function buildBossFx(stage) {
  const count = FX_SLOTS + FX_PATCH + FX_ICE;
  const total = count * FX_VERTS;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  const col = new Uint8Array(total * 4);
  const mtl = new Uint8Array(total * 4);
  const dtA = new Uint8Array(total * 4);
  const dtB = new Uint8Array(total * 4);
  const bone = new Uint8Array(total);
  const idx = new Uint32Array(count * FX_IDX);

  // Every vertex points straight up and is fully emissive. The master shader
  // reads emission out of aMat, so no second material is needed.
  for (let v = 0; v < total; v++) {
    nrm[v * 3] = 0; nrm[v * 3 + 1] = 1; nrm[v * 3 + 2] = 0;
    mtl[v * 4] = 160;      // roughness, unused on a fully emissive surface
    mtl[v * 4 + 1] = 255;  // emission: full
    mtl[v * 4 + 2] = 0;    // no base detail: a warning mark is not stone
    mtl[v * 4 + 3] = 255;
    col[v * 4 + 3] = 255;  // AO: none
  }

  // Index layout is fixed: a triangle fan then a ring strip, per slot.
  for (let s = 0; s < count; s++) {
    const base = s * FX_VERTS, o = s * FX_IDX;
    let k = o;
    for (let i = 0; i < FX_SEG; i++) {            // the filled fan
      idx[k++] = base; idx[k++] = base + 1 + i; idx[k++] = base + 2 + i;
    }
    const r0 = base + FX_SEG + 2, r1 = r0 + FX_SEG + 1;
    for (let i = 0; i < FX_SEG; i++) {            // the outline, two rows wide
      idx[k++] = r0 + i; idx[k++] = r1 + i; idx[k++] = r1 + i + 1;
      idx[k++] = r0 + i; idx[k++] = r1 + i + 1; idx[k++] = r0 + i + 1;
    }
  }

  const geo = new THREE.BufferGeometry();
  const dyn = (arr, n) => { const a = new THREE.BufferAttribute(arr, n); a.setUsage(THREE.DynamicDrawUsage); return a; };
  geo.setAttribute('position', dyn(pos, 3));
  geo.setAttribute('normal', dyn(nrm, 3));
  geo.setAttribute('aCol', dyn(col, 4)); geo.attributes.aCol.normalized = true;
  geo.setAttribute('aMat', new THREE.BufferAttribute(mtl, 4, true));
  geo.setAttribute('aDetA', new THREE.BufferAttribute(dtA, 4, true));
  geo.setAttribute('aDetB', new THREE.BufferAttribute(dtB, 4, true));
  geo.setAttribute('aBone', new THREE.BufferAttribute(bone, 1, false));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);

  // Front-sided on purpose: every mark is flat on the floor, wound to face up, and only ever seen from above.
  // A double-sided material would compile a third shader program in the middle of the first boss wind-up.
  const mat = stage.makeMaterial();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  stage.scene.add(mesh);

  const slots = [];
  for (let i = 0; i < FX_SLOTS; i++) slots.push({ i, live: false });
  // Named `flames` from when fire was the only kind; it is the whole patch list.
  const flames = [];
  for (let i = 0; i < FX_PATCH; i++) flames.push({ i: FX_SLOTS + i, kind: 'fire', live: false, t: 0, dur: 0, x: 0, z: 0, r: 0, slow: 1, daze: 0, hitPlayer: false, tick: 0 });
  const lanes = [];
  for (let i = 0; i < FX_ICE; i++) lanes.push({ i: FX_SLOTS + FX_PATCH + i, live: false, t: 0, dur: 0, x: 0, z: 0, dx: 0, dz: -1, len: 0, w: 0 });

  let ring = null;
  const C = new THREE.Color();
  function paint(slot, hex, fill, edge = 1) {
    C.setHex(hex);
    const base = slot * FX_VERTS;
    // The fan is dimmed by how far the wind-up has run; the outline stays
    // bright throughout, so the edge of the danger is always legible even
    // when the fill has barely started.
    for (let v = 0; v < FX_SEG + 2; v++) {
      col[(base + v) * 4] = C.r * 255 * fill;
      col[(base + v) * 4 + 1] = C.g * 255 * fill;
      col[(base + v) * 4 + 2] = C.b * 255 * fill;
    }
    for (let v = FX_SEG + 2; v < FX_VERTS; v++) {
      col[(base + v) * 4] = C.r * 255 * edge;
      col[(base + v) * 4 + 1] = C.g * 255 * edge;
      col[(base + v) * 4 + 2] = C.b * 255 * edge;
    }
    geo.attributes.aCol.needsUpdate = true;
  }

  // Write one slot's geometry. `half` is the half-angle in radians: a full
  // disc is PI, a cone is its arc, a lane is drawn as a very long thin wedge.
  function shape(slot, x, z, yaw, rIn, rOut, half) {
    const base = slot * FX_VERTS;
    const set = (v, px, py, pz) => { pos[(base + v) * 3] = px; pos[(base + v) * 3 + 1] = py; pos[(base + v) * 3 + 2] = pz; };
    set(0, x, FX_LIFT, z);                                    // fan centre
    for (let i = 0; i <= FX_SEG; i++) {
      const a = yaw - half + (2 * half * i) / FX_SEG;
      set(1 + i, x - Math.sin(a) * rOut, FX_LIFT, z - Math.cos(a) * rOut);
    }
    const r0 = FX_SEG + 2, r1 = r0 + FX_SEG + 1;
    const w = Math.max(0.09, rOut * 0.035);                   // outline thickness
    for (let i = 0; i <= FX_SEG; i++) {
      const a = yaw - half + (2 * half * i) / FX_SEG;
      const sa = -Math.sin(a), ca = -Math.cos(a);
      set(r0 + i, x + sa * (rOut - w), FX_LIFT + 0.001, z + ca * (rOut - w));
      set(r1 + i, x + sa * rOut, FX_LIFT + 0.001, z + ca * rOut);
    }
    geo.attributes.position.needsUpdate = true;
  }

  // The ice lane is a true rectangle in the same vertex layout: the rim is
  // walked side by side, FX_SEG / 4 points each, so all four corners are exact.
  // It sits a little lower than the discs, so a patch lying on it still shows.
  function rect(slot, x, z, yaw, len, w) {
    const base = slot * FX_VERTS, side = FX_SEG / 4;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const cx = x + fx * len / 2, cz = z + fz * len / 2;
    const set = (v, lx, ly, y) => { pos[(base + v) * 3] = cx + rx * lx + fx * ly; pos[(base + v) * 3 + 1] = y; pos[(base + v) * 3 + 2] = cz + rz * lx + fz * ly; };
    const rim = (v, i, hw, hl, y) => {
      const s = i % FX_SEG, n = Math.floor(s / side), k = (s % side) / side;
      const c = [[hw, hl], [-hw, hl], [-hw, -hl], [hw, -hl]], a = c[n], b = c[(n + 1) % 4];
      set(v, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, y);
    };
    const y = FX_LIFT - 0.01, r0 = FX_SEG + 2, r1 = r0 + FX_SEG + 1;
    set(0, 0, 0, y);
    for (let i = 0; i <= FX_SEG; i++) {
      rim(1 + i, i, w / 2, len / 2, y);
      rim(r0 + i, i, w / 2 - 0.1, len / 2 - 0.1, y + 0.001);
      rim(r1 + i, i, w / 2, len / 2, y + 0.001);
    }
    geo.attributes.position.needsUpdate = true;
  }

  function collapse(slot) {
    const base = slot * FX_VERTS;
    for (let v = 0; v < FX_VERTS; v++) { pos[(base + v) * 3] = 0; pos[(base + v) * 3 + 1] = -9999; pos[(base + v) * 3 + 2] = 0; }
    geo.attributes.position.needsUpdate = true;
  }

  for (const s of slots) collapse(s.i);
  for (const f of flames) collapse(f.i);
  for (const l of lanes) collapse(l.i);

  // A free record, or else the one closest to running out.
  const claim = list => list.find(q => !q.live) || list.reduce((a, b) => (a.dur - a.t < b.dur - b.t ? a : b));

  return {
    mesh, material: mat,

    // Show telegraph `n` (0..FX_SLOTS-1). `kind` picks the shape, `w`/`h` its
    // size: for a disc both are the radius, for a cone w is the radius and h
    // the half-arc in degrees, for a lane w is the length and h the width.
    show(n, kind, x, z, yaw, w, h, fill = 1, hex = 0xff5a3a) {
      const s = slots[n % FX_SLOTS];
      s.live = true;
      if (kind === 'cone') shape(s.i, x, z, yaw, 0, w, (h || 45) * Math.PI / 180);
      else if (kind === 'lane') {
        // A lane is a wedge so narrow that its arc reads as a straight strip,
        // which is exactly what a charge down a corridor looks like.
        const len = w || 10, wid = h || 2;
        shape(s.i, x, z, yaw, 0, len, Math.atan2(wid / 2, len));
      } else shape(s.i, x, z, yaw, 0, w, Math.PI);
      paint(s.i, hex, fill);
    },
    hideAll() { for (const s of slots) if (s.live) { s.live = false; collapse(s.i); } },

    hideSlot(n) { const s = slots[n % FX_SLOTS]; if (s.live) { s.live = false; collapse(s.i); } },

    // A round patch of dangerous ground: 'fire', 'ale' or 'spore'. It is not a
    // telegraph: it is already active, so it is drawn and tracked separately
    // and fades out on its own clock.
    patch(kind, x, z, r, dur, opt = {}) {
      const f = claim(flames);
      f.kind = kind; f.live = true; f.t = 0; f.dur = dur; f.x = x; f.z = z; f.r = r;
      f.slow = opt.slow === undefined ? 1 : opt.slow; f.daze = opt.daze || 0; f.hitPlayer = !!opt.hitPlayer; f.tick = opt.tick || 0;
      shape(f.i, x, z, 0, 0, kind === 'spore' ? r * 0.4 : r, Math.PI);
      paint(f.i, kind === 'ale' ? 0xe0a238 : kind === 'spore' ? 0xa88ae0 : 0xff8a30, kind === 'ale' ? 0.45 : kind === 'spore' ? 0.4 : 1);
      return f;
    },
    flame(x, z, r, dur) { return this.patch('fire', x, z, r || 1.6, dur || 4); },

    // A frozen strip running `len` m from (x, z) along `yaw`.
    ice(x, z, yaw, len, w, dur) {
      const l = claim(lanes);
      l.live = true; l.t = 0; l.dur = dur; l.x = x; l.z = z; l.dx = -Math.sin(yaw); l.dz = -Math.cos(yaw); l.len = len; l.w = w;
      rect(l.i, x, z, yaw, len, w);
      paint(l.i, 0xbfe8ff, 0.35);
      return l;
    },
    // One expanding disc on its own slot: a shout, a slam, a cloud of gas.
    ping(x, z, r, hex, dur = 0.7) { ring = { x, z, r, hex, dur, t: 0 }; slots[FX_SLOTS - 1].live = true; },

    flames, lanes,
    clearFlames() { for (const f of flames) if (f.live) { f.live = false; collapse(f.i); } },
    clearIce() { for (const l of lanes) if (l.live) { l.live = false; collapse(l.i); } },

    // Fade the patches and lanes and retire the ones that have run out. The
    // fade is in colour rather than size, so a patch stays the same hazard it
    // looks like right up to the moment it stops being one. The mark is opaque,
    // so it never fades below 0.3: any darker reads as a hole in the floor.
    update(dt) {
      if (ring) {
        ring.t += dt;
        const s = slots[FX_SLOTS - 1], k = ring.t / ring.dur;
        if (k >= 1) { ring = null; s.live = false; collapse(s.i); }
        else { shape(s.i, ring.x, ring.z, 0, 0, ring.r * (1 - (1 - k) * (1 - k)) + 0.1, Math.PI); paint(s.i, ring.hex, 0.5 * (1 - k)); }
      }
      for (const f of flames) {
        if (!f.live) continue;
        f.t += dt;
        if (f.t >= f.dur) { f.live = false; collapse(f.i); continue; }
        const k = f.t / f.dur;
        if (f.kind === 'ale') {                                  // dries over its last second
          const dry = clamp(f.dur - f.t, 0.3, 1);
          paint(f.i, 0xe0a238, 0.45 * dry, dry);
        } else if (f.kind === 'spore') {
          // Billows out over the first 0.4 s, thins over the last third.
          if (f.t - dt < 0.4) shape(f.i, f.x, f.z, 0, 0, f.r * (0.4 + 0.6 * Math.min(1, f.t / 0.4)), Math.PI);
          const thin = k < 0.7 ? 1 : Math.max(0.3, (1 - k) / 0.3);
          paint(f.i, 0xa88ae0, 0.4 * thin, thin);
        } else paint(f.i, 0xff8a30, 0.35 + 0.65 * (1 - k));
      }
      for (const l of lanes) {
        if (!l.live) continue;
        l.t += dt;
        if (l.t >= l.dur) { l.live = false; collapse(l.i); continue; }
        const melt = clamp(l.dur - l.t, 0.3, 1);                 // melts over its last second
        paint(l.i, 0xbfe8ff, 0.35 * melt, melt);
      }
    },

    clear() { ring = null; this.hideAll(); this.clearFlames(); this.clearIce(); },
    dispose() { stage.scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}

// ---------------------------------------------------------------------------
//  The interface js/boss.js calls
// ---------------------------------------------------------------------------
//  boss.js is the state machine and knows nothing about rendering; these four
//  functions are the whole of what it asks for. The pool is built on first use
//  so that a run with no boss on screen never pays for it.
let bossFx = null;
const bossFxGet = () => bossFx || (bossFx = (typeof stage !== 'undefined' ? buildBossFx(stage) : null));

// The mark for the move a boss is currently winding up, redrawn each frame so
// the fill tracks the wind-up. `k` is how far through that wind-up it is.
function bossTeleDraw(e, mv, k) {
  const fx = bossFxGet(); if (!fx) return;
  const at = mv.at === 'target' && e.bs.tx !== undefined ? { x: e.bs.tx, z: e.bs.tz } : { x: e.x, z: e.z };
  const hex = mv.dmg >= 1.5 ? 0xff3a2a : 0xff6a3a;        // the heaviest blows are redder
  if (mv.shape === 'cone' || mv.shape === 'sweep') fx.show(0, 'cone', e.x, e.z, e.yaw, mv.reach || mv.r || 3.5, (mv.arc || mv.sweep || 50) / 2, k, hex);
  else if (mv.lane || mv.shape === 'charge') fx.show(0, 'lane', e.x, e.z, e.yaw, mv.len || 14, mv.wide || 2.4, k, hex);
  else fx.show(0, 'disc', at.x, at.z, 0, mv.r || 3, 0, k, hex);
}

// A single extra mark, used for the scattered impacts of a projectile fan.
function bossTeleShow(i, kind, x, z, yaw, w, h) {
  const fx = bossFxGet(); if (!fx) return;
  fx.show(1 + (i % (FX_SLOTS - 1)), kind, x, z, yaw, w, h, 0.5, 0xffa040);
}

function bossTeleHide() { if (bossFx) bossFx.hideAll(); }

function bossFlameAdd(x, z, r, dur) { const fx = bossFxGet(); if (fx) fx.flame(x, z, r, dur); }

// The frozen lane a boss leaves down its facing (the Frost Giant's Ground
// Freeze). It does no damage: you slide on it.
function bossLaneAdd(e, mv) { const fx = bossFxGet(); if (fx) fx.ice(e.x, e.z, e.yaw, mv.len || 14, mv.width || 2.4, mv.lane.dur); }

function bossLaneAt(x, z) {
  if (!bossFx) return false;
  for (const l of bossFx.lanes) {
    if (!l.live) continue;
    const px = x - l.x, pz = z - l.z, along = px * l.dx + pz * l.dz;
    if (along >= 0 && along <= l.len && Math.abs(px * l.dz - pz * l.dx) <= l.w / 2 + 0.1) return true;
  }
  return false;
}

// The ale a thrown bottle leaves (the Innkeeper), and the speed multiplier you
// wade through it at (1 = dry ground).
function bossPuddleAdd(x, z, mv) { const fx = bossFxGet(); if (fx) fx.patch('ale', x, z, mv.puddle.r, mv.puddle.dur, { slow: mv.puddle.slow }); }

function bossPuddleMul(x, z) {
  let k = 1;
  if (!bossFx) return k;
  for (const f of bossFx.flames) if (f.live && f.kind === 'ale' && f.slow < k && (x - f.x) ** 2 + (z - f.z) ** 2 <= (f.r + 0.1) ** 2) k = f.slow;
  return k;
}

// A fireball has landed: its ring on the floor goes out.
function bossTeleOff(i) { if (bossFx) bossFx.hideSlot(1 + (i % (FX_SLOTS - 1))); }

// Does the player stand in burning ground? Returns the patch, so the caller
// can decide what that costs.
function bossFlameAt(x, z) {
  if (!bossFx) return null;
  for (const f of bossFx.flames) {
    if (!f.live || f.kind !== 'fire') continue;
    if ((x - f.x) ** 2 + (z - f.z) ** 2 < f.r * f.r) return f;
  }
  return null;
}
