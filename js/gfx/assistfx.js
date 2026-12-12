// ============================================================================
//  EASY-MODE ASSISTS (W11): the vision fans over guards and the hearing ring round the player
// ----------------------------------------------------------------------------
//  Upgrades drew these as MeshBasicMaterial meshes (a fan per guard, one ring). Reforged has two shader programs and no room for a third, so they are
//  built like the boss telegraphs (gfx/bossfx.js): ONE mesh, ONE draw call, the same surface material, geometry rewritten on the CPU. Every vertex is
//  fully emissive (aMat.g) and see-through by the shader's screen-door dither (aMat.a = 255 * (1 - opacity)), so no blending and no sorting: upgrades'
//  opacities carry over (fan 0.28, ring 0.55). Depth-tested and depth-written, so a wall hides the fan behind it as it did upgrades' fan.
//  Slots: FAN_SLOTS fans (an apex and a row of arc points, 18 segments as upgrades) and one ring (two rows of 64 segments, 0.97R to 1.0R as upgrades).
//  A slot not in use is collapsed to a point (zero-area triangles); nothing is built or uploaded until Easy mode asks for it (assist.js builds it lazily).
// ============================================================================

const AFX_FANS = 16;           // guards shown at once (the nearest ones within 25 m, upgrades' range)
const AFX_SEG = 18;            // fan segments (upgrades: 18)
const AFX_RSEG = 64;           // ring segments (upgrades: 64)
const AFX_FAN_V = AFX_SEG + 2, AFX_FAN_I = AFX_SEG * 3;
const AFX_RING_V = (AFX_RSEG + 1) * 2, AFX_RING_I = AFX_RSEG * 6;
const AFX_FAN_Y = 0.04, AFX_RING_Y = 0.07, AFX_FAN_OPACITY = 0.28, AFX_RING_OPACITY = 0.55, AFX_RING_COLOR = 0x4ac0ff;

function buildAssistFx(stage) {
  const total = AFX_FANS * AFX_FAN_V + AFX_RING_V, ringBase = AFX_FANS * AFX_FAN_V;
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3);
  const col = new Uint8Array(total * 4), mtl = new Uint8Array(total * 4), dtA = new Uint8Array(total * 4), dtB = new Uint8Array(total * 4);
  const bone = new Uint8Array(total);
  const idx = new Uint32Array(AFX_FANS * AFX_FAN_I + AFX_RING_I);
  for (let v = 0; v < total; v++) {
    nrm[v * 3 + 1] = 1;                                   // straight up
    mtl[v * 4] = 160; mtl[v * 4 + 1] = 255; mtl[v * 4 + 2] = 0;   // roughness (unused), full emission, no base detail
    mtl[v * 4 + 3] = Math.round((1 - (v >= ringBase ? AFX_RING_OPACITY : AFX_FAN_OPACITY)) * 255);   // see-through share
    col[v * 4 + 3] = 255;                                 // AO: none
    pos[v * 3 + 1] = -9999;                               // collapsed until used
  }
  let k = 0;
  for (let s = 0; s < AFX_FANS; s++) { const b = s * AFX_FAN_V; for (let i = 0; i < AFX_SEG; i++) { idx[k++] = b; idx[k++] = b + 1 + i; idx[k++] = b + 2 + i; } }
  const r0 = ringBase, r1 = r0 + AFX_RSEG + 1;
  for (let i = 0; i < AFX_RSEG; i++) { idx[k++] = r0 + i; idx[k++] = r1 + i; idx[k++] = r1 + i + 1; idx[k++] = r0 + i; idx[k++] = r1 + i + 1; idx[k++] = r0 + i + 1; }

  const geo = new THREE.BufferGeometry();
  const dyn = (arr, n) => { const a = new THREE.BufferAttribute(arr, n); a.setUsage(THREE.DynamicDrawUsage); return a; };
  geo.setAttribute('position', dyn(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('aCol', dyn(col, 4)); geo.attributes.aCol.normalized = true;
  geo.setAttribute('aMat', new THREE.BufferAttribute(mtl, 4, true));
  geo.setAttribute('aDetA', new THREE.BufferAttribute(dtA, 4, true));
  geo.setAttribute('aDetB', new THREE.BufferAttribute(dtB, 4, true));
  geo.setAttribute('aBone', new THREE.BufferAttribute(bone, 1, false));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const mat = stage.makeMaterial();                       // the one surface material: no new program
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.visible = false;
  stage.scene.add(mesh);

  const fans = Array.from({ length: AFX_FANS }, (_, i) => ({ i, live: false, x: 0, z: 0, yaw: 0, r: 0, hex: -1 }));
  const ring = { live: false, x: 0, z: 0, r: 0 };
  const C = new THREE.Color();
  let dirty = false, colDirty = false;
  const paint = (base, n, hex) => {
    C.setHex(hex);
    for (let v = base; v < base + n; v++) { col[v * 4] = C.r * 255; col[v * 4 + 1] = C.g * 255; col[v * 4 + 2] = C.b * 255; }
    colDirty = true;
  };
  const collapse = (base, n) => { for (let v = base; v < base + n; v++) { pos[v * 3] = 0; pos[v * 3 + 1] = -9999; pos[v * 3 + 2] = 0; } dirty = true; };
  paint(ringBase, AFX_RING_V, AFX_RING_COLOR);

  return {
    mesh, material: mat, fans, ring, geo,
    // Show a fan over a guard: apex at (x, z), facing `yaw` (the guard's own: forward is (-sin, -cos)), `half` radians each side, out to r metres.
    fan(s, x, z, yaw, half, r, hex) {
      const base = s.i * AFX_FAN_V, set = (v, px, pz) => { pos[(base + v) * 3] = px; pos[(base + v) * 3 + 1] = AFX_FAN_Y; pos[(base + v) * 3 + 2] = pz; };
      if (hex !== s.hex) { s.hex = hex; paint(base, AFX_FAN_V, hex); }
      if (!s.live || x !== s.x || z !== s.z || yaw !== s.yaw || r !== s.r) {
        set(0, x, z);
        for (let i = 0; i <= AFX_SEG; i++) { const a = yaw - half + 2 * half * i / AFX_SEG; set(1 + i, x - Math.sin(a) * r, z - Math.cos(a) * r); }
        dirty = true;
      }
      s.live = true; s.x = x; s.z = z; s.yaw = yaw; s.r = r;
    },
    hideFan(s) { if (s.live) { s.live = false; collapse(s.i * AFX_FAN_V, AFX_FAN_V); } },
    // The hearing ring: a thin flat annulus 0.97r to r round (x, z).
    showRing(x, z, r) {
      if (ring.live && x === ring.x && z === ring.z && r === ring.r) return;
      for (let i = 0; i <= AFX_RSEG; i++) {
        const a = -Math.PI + 2 * Math.PI * i / AFX_RSEG, sa = -Math.sin(a), ca = -Math.cos(a);
        for (const [row, k] of [[0, 0.97], [1, 1]]) { const v = ringBase + row * (AFX_RSEG + 1) + i; pos[v * 3] = x + sa * r * k; pos[v * 3 + 1] = AFX_RING_Y; pos[v * 3 + 2] = z + ca * r * k; }
      }
      ring.live = true; ring.x = x; ring.z = z; ring.r = r; dirty = true;
    },
    hideRing() { if (ring.live) { ring.live = false; collapse(ringBase, AFX_RING_V); } },
    // Once a frame, after the shows and hides: one upload if anything moved, and the mesh is drawn only while something is live.
    flush() {
      if (dirty) { geo.attributes.position.needsUpdate = true; dirty = false; }
      if (colDirty) { geo.attributes.aCol.needsUpdate = true; colDirty = false; }
      const on = ring.live || fans.some(f => f.live);
      if (mesh.visible !== on) mesh.visible = on;
    },
    hideAll() { for (const f of fans) this.hideFan(f); this.hideRing(); this.flush(); },
    dispose() { stage.scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}
