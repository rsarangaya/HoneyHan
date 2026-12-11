// ============================================================================
//  WORLD BUILD
// ----------------------------------------------------------------------------
//  Turns a generated floor into geometry. The whole level becomes a handful of
//  chunk meshes - 16 of them, one per 12x12 tile block - all sharing a single
//  material. Chunking is purely so the frustum can throw away the half of the
//  dungeon behind you; within a chunk everything from the ceiling beams to the
//  bones on the floor is one buffer.
//
//  Then the floor's emitters are traced into the baked light map, which is the
//  only reason any of this reads as a lit space.
// ============================================================================

const CHUNK = 12;          // tiles per chunk edge

// ---------------------------------------------------------------------------
//  Animated parts live in the vertex shader, not the scene graph.
// ---------------------------------------------------------------------------
class BoneTable {
  constructor() { this.reset(); }
  reset() {
    this.n = 1;
    this.parts = [null];
    this.mats = [];           // materials sharing this table
  }
  attach(mat) {
    this.mats.push(mat);
    // slot 0 is identity, white, no emission - static geometry points here
    mat.uniforms.uBones.value[0].identity();
    mat.uniforms.uBoneTint.value[0].set(1, 1, 1, 0);
  }
  // origin is the object's base in world space; anim describes how it moves.
  alloc(x, y, z, yaw, anim) {
    if (this.n >= MAX_BONES) return 0;
    const i = this.n++;
    this.parts[i] = { x, y, z, yaw, anim, t: 0, target: 0, tint: [1, 1, 1], emis: 0 };
    this.write(i);
    return i;
  }
  open(i, speed = 1) { if (this.parts[i]) { this.parts[i].target = 1; this.parts[i].speed = speed; } }

  tint(i, r, g, b, e = 0) {
    const p = this.parts[i];
    if (!p) return;
    p.tint = [r, g, b]; p.emis = e;
    for (const m of this.mats) m.uniforms.uBoneTint.value[i].set(r, g, b, e);
  }
  write(i) {
    const p = this.parts[i];
    if (!p) return;
    const m = new THREE.Matrix4();
    const a = p.anim;
    const ca = Math.cos(p.yaw), sa = Math.sin(p.yaw);
    const toWorld = (lx, ly, lz) => [p.x + lx * ca + lz * sa, p.y + ly, p.z - lx * sa + lz * ca];
    const ease = p.t * p.t * (3 - 2 * p.t);
    if (a.hinge) {
      const [px, py, pz] = toWorld(a.hinge[0], a.hinge[1], a.hinge[2]);
      const axis = new THREE.Vector3(ca, 0, -sa);           // the object's own +x
      const q = new THREE.Quaternion().setFromAxisAngle(axis, (a.max || -1.15) * ease);
      m.makeTranslation(px, py, pz)
       .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
       .multiply(new THREE.Matrix4().makeTranslation(-px, -py, -pz));
    } else if (a.pose) {
      // any movement written in the object's own frame (the theme doors)
      const frame = new THREE.Matrix4().makeRotationY(p.yaw).setPosition(p.x, p.y, p.z);
      m.copy(frame).multiply(a.pose(p.t)).multiply(frame.clone().invert());
    } else if (a.slide) {
      const d = a.max || 1;
      const v = new THREE.Vector3(a.slide[0], a.slide[1], a.slide[2]);
      const wx = v.x * ca + v.z * sa, wy = v.y, wz = -v.x * sa + v.z * ca;
      m.makeTranslation(wx * d * ease, wy * d * ease, wz * d * ease);
    }
    for (const mm of this.mats) mm.uniforms.uBones.value[i].copy(m);
  }
  update(dt) {
    for (let i = 1; i < this.n; i++) {
      const p = this.parts[i];
      if (!p || p.t === p.target) continue;
      p.t = Math.min(1, p.t + dt * (p.speed || 1.6));
      this.write(i);
    }
  }
}

// ---------------------------------------------------------------------------
//  Build
// ---------------------------------------------------------------------------
function buildWorld(stage, floor, theme) {
  const st = styles(), P = palette(theme);
  const { w, h, tiles } = floor;
  const solid = (x, y) => x < 0 || y < 0 || x >= w || y >= h || tiles[y * w + x] === T_WALL;

  const bones = new BoneTable();
  const material = stage.makeMaterial();
  bones.attach(material);

  const cw = Math.ceil(w / CHUNK), ch = Math.ceil(h / CHUNK);
  const batches = [];
  for (let i = 0; i < cw * ch; i++) batches.push(new Batch(8192));
  const chunkOf = (tx, ty) => batches[Math.min(ch - 1, (ty / CHUNK) | 0) * cw + Math.min(cw - 1, (tx / CHUNK) | 0)];

  const emitters = [];
  const wallCol = rgb(theme.wall), wallAlt = rgb(theme.wallAlt);
  const floorCol = rgb(theme.floor), ceilCol = rgb(theme.ceil);
  const wallSt = st[theme.surfWall] || st.stone;
  const floorSt = st[theme.surfFloor] || st.slab;
  const ceilSt = st.rock;

  // ---- walls: only the faces that touch open air ------------------------
  // The old build drew a whole 3x3x3.6 box for every wall tile. Four fifths of
  // those triangles were buried inside other walls.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (tiles[y * w + x] !== T_WALL) continue;
    const b = chunkOf(x, y);
    const cx = (x + 0.5) * TILE, cz = (y + 0.5) * TILE;
    const tint = ((x * 7 + y * 13) % 5 === 0) ? wallAlt : wallCol;
    // A wall is not one slab. It is a plinth, a field, a string course and a
    // cornice, and the two projecting courses are what give a flat surface a
    // horizontal shadow line to read by. Each projection is a front face plus
    // the single face that catches the dark underneath it: seven quads for a
    // wall that looks built, against three for a wall that looks extruded.
    const PLINTH = 0.46, BAND_Y = WALL_H * 0.62, BAND_H = 0.16, LIP = 0.2;
    const OUT_P = 0.075, OUT_B = 0.05;
    const plinthCol = rgb(theme.wall, 0.5);
    const bandCol = rgb(theme.trim, 0.42);
    for (const [dx, dy, nx, nz] of [[1, 0, 1, 0], [-1, 0, -1, 0], [0, 1, 0, 1], [0, -1, 0, -1]]) {
      if (solid(x + dx, y + dy)) continue;
      const px = cx + nx * TILE / 2, pz = cz + nz * TILE / 2;      // the wall plane
      const qx = cx + nx * (TILE / 2 + OUT_P), qz = cz + nz * (TILE / 2 + OUT_P);
      const bx = cx + nx * (TILE / 2 + OUT_B), bz = cz + nz * (TILE / 2 + OUT_B);

      // plinth: a battered base course, grimier and proud of the wall
      b.face(TILE, PLINTH, wallSt, plinthCol, qx, PLINTH / 2, qz, nx, 0, nz);
      b.face(TILE, OUT_P, st.slab, rgb(theme.wall, 0.78),
             cx + nx * (TILE / 2 + OUT_P / 2), PLINTH, cz + nz * (TILE / 2 + OUT_P / 2), 0, 1, 0);

      // the field, split at the string course
      b.face(TILE, BAND_Y - PLINTH, wallSt, tint, px, (BAND_Y + PLINTH) / 2, pz, nx, 0, nz);
      b.face(TILE, WALL_H - LIP - BAND_Y - BAND_H, wallSt, rgb(theme.wallAlt, 1.06),
             px, (BAND_Y + BAND_H + WALL_H - LIP) / 2, pz, nx, 0, nz);

      // string course: the one horizontal line the eye follows round a room
      b.face(TILE, BAND_H, st.slab, bandCol, bx, BAND_Y + BAND_H / 2, bz, nx, 0, nz);
      b.face(TILE, OUT_B, st.slab, rgb(theme.wall, 0.34),
             cx + nx * (TILE / 2 + OUT_B / 2), BAND_Y, cz + nz * (TILE / 2 + OUT_B / 2), 0, -1, 0);

      // cornice: catches the torchlight and stops the wall dead at the ceiling
      b.face(TILE, LIP, st.slab, rgb(theme.trim, 0.5),
             cx + nx * (TILE / 2 - LIP / 2), WALL_H - LIP / 2, cz + nz * (TILE / 2 - LIP / 2), 0, -1, 0);
    }
  }

  // ---- floor and ceiling, one quad per open tile ------------------------
  const stx = floor.stairs.x, sty = floor.stairs.y;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = tiles[y * w + x];
    if (t === T_WALL) continue;
    const b = chunkOf(x, y);
    const cx = (x + 0.5) * TILE, cz = (y + 0.5) * TILE;
    if (!(x === stx && y === sty)) {
      const v = 0.82 + ((x * 11 + y * 5) % 7) * 0.05;
      b.plate(TILE, TILE, floorSt, rgb(theme.floor, v), cx, 0, cz);
    }
    b.face(TILE, TILE, ceilSt, rgb(theme.ceil, 0.9 + ((x + y) % 3) * 0.08), cx, WALL_H, cz, 0, -1, 0);
  }

  // ---- stairwell --------------------------------------------------------
  const sx = (stx + 0.5) * TILE, sz = (sty + 0.5) * TILE;
  const STAIR_HALF_W = 1.1, STAIR_HALF_L = 1.3, STAIR_DEPTH = 1.6;
  const stairBox = { x0: sx - STAIR_HALF_W, x1: sx + STAIR_HALF_W, z0: sz - STAIR_HALF_L, z1: sz + STAIR_HALF_L };
  {
    const b = chunkOf(stx, sty);
    const len = STAIR_HALF_L * 2, wid = STAIR_HALF_W * 2, N = 8, rise = STAIR_DEPTH / N;
    for (let i = 0; i < N; i++) {
      const top = -(i + 1) * rise;
      b.box(wid, rise, len / N, st.slab, rgb(0x9a9284, 1 - i * 0.07),
            sx, top - rise / 2, stairBox.z0 + (i + 0.5) * len / N);
    }
    for (const side of [-1, 1])
      b.box(0.14, STAIR_DEPTH + 0.5, len + 0.2, st.stone, rgb(0x1a1612),
            sx + side * (STAIR_HALF_W + 0.07), -STAIR_DEPTH / 2 - 0.25, sz);
    b.box(wid + 0.3, STAIR_DEPTH + 0.5, 0.14, st.stone, rgb(0x14100c), sx, -STAIR_DEPTH / 2 - 0.25, stairBox.z1 + 0.07);
    // a frame around the mouth so it reads as a way down, not a hole
    for (const side of [-1, 1])
      b.box(0.22, 0.5, len + 0.5, st.slab, rgb(theme.trim, 0.55), sx + side * (STAIR_HALF_W + 0.11), 0.25, sz);
    b.box(wid + 0.7, 0.5, 0.22, st.slab, rgb(theme.trim, 0.55), sx, 0.25, stairBox.z1 + 0.11);
    emitters.push({ x: sx, z: sz - 0.6, y: 0.8, color: 0xffe0a0, power: 1.4, range: 9, kind: 'glow', phase: 1.1 });
  }

  // ---- props, decor, doors, torches -------------------------------------
  const propObjs = [];
  for (const p of floor.props) {
    if (p.mimic) {                       // drawn by its enemy (main.js); here it is only the thing you search
      const m = propPlace(p);
      propObjs.push({ p, x: m.x, z: m.z, r: PROP_R.chest, bone: 0, yaw: m.yaw });
      continue;
    }
    const b = chunkOf(p.x, p.y);
    const r = drawProp(b, p, theme, bones);
    propObjs.push({ p, x: r.x, z: r.z, r: r.r, bone: r.bone });
  }
  const decorObjs = [];
  for (const d of floor.decor) {
    const b = chunkOf(clamp(d.x, 0, w - 1), clamp(d.y, 0, h - 1));
    const r = drawDecor(b, d, theme, emitters);
    decorObjs.push({ kind: d.kind, x: r.x, z: r.z, r: r.r, src: d });
  }
  const doorObjs = [];
  for (const dr of floor.doors) {
    const b = chunkOf(dr.x, dr.y);
    const r = drawDoor(b, dr, theme, bones);
    doorObjs.push({ p: { kind: 'door', opened: false, x: dr.x, y: dr.y, lock: dr.lock, room: dr.room, keyLabel: dr.keyLabel },
                    x: r.x, z: r.z, r: 0, bone: r.bone, extra: r.extra });
  }
  // The rock that closes the safe room behind a boss: a slab on its own bone,
  // which sinks into the floor when the boss dies (openSafeDoor).
  let safeBone = 0;
  if (floor.safe) {
    const d = floor.safe.door, x = (d.x + 0.5) * TILE, z = (d.y + 0.5) * TILE, b = chunkOf(d.x, d.y);
    safeBone = bones.alloc(x, 0, z, 0, { slide: [0, -1, 0], max: WALL_H + 0.05 });
    b.bone_(safeBone);
    b.box(TILE, WALL_H, TILE * 0.5, st.rock, rgb(theme.wall, 0.85), x, WALL_H / 2, z);
    b.box(TILE * 0.7, 0.18, TILE * 0.56, st.slab, rgb(theme.trim, 0.5), x, 2.2, z);
    b.bone_(0);
  }
  for (const t of floor.torches) drawTorch(chunkOf(t.x, t.y), t, theme, emitters, !!floor.boss);

  // ---- hand it all to the GPU ------------------------------------------
  const group = new THREE.Group();
  let verts = 0, tris = 0;
  for (let i = 0; i < batches.length; i++) {
    const b = batches[i];
    if (!b.n) continue;
    verts += b.n; tris += b.idx.length / 3;
    const mesh = new THREE.Mesh(b.finish(), material);
    mesh.frustumCulled = true;
    group.add(mesh);
  }

  // ---- bake the light map ----------------------------------------------
  const lm = new LightMap(w * TILE, h * TILE);
  lm.bake(emitters, solid, TILE);

  // ---- collision for guards --------------------------------------------
  const solids = [{ x: sx, z: sz, r: 1.5 }];
  for (const o of propObjs) if (o.r > 0) solids.push(o.solid = { x: o.x, z: o.z, r: o.r });   // kept, so a waking mimic can clear it
  for (const o of decorObjs) if (o.r > 0.3) solids.push({ x: o.x, z: o.z, r: o.r });

  // small clutter still blocks the player a little, so he slides round it
  const blockers = [...propObjs, ...decorObjs.filter(o => o.r > 0)];

  return {
    group, material, bones, emitters, lightMap: lm,
    propObjs, decorObjs, doorObjs, blockers, solids, stairBox, safeBone, npcs: [],
    stats: { verts, tris, draws: group.children.length },
  };
}

// ---------------------------------------------------------------------------
//  First-person weapon. Lives on the camera, drawn by the same shader.
// ---------------------------------------------------------------------------
function buildViewModel(stage, id, tier) {
  const st = styles();
  const b = new Batch(512);
  const steel = rgb(TIERS[tier] ? TIERS[tier].hex : 0xb8bcc4, tier >= 2 ? 1 : 1);
  const bright = tier >= 2 ? surf('gold') : surf('steel');
  const wood = rgb(0x5a3a20);
  if (id === 'sword') {
    b.box(0.075, 0.82, 0.022, bright, steel, 0, 0.5, 0);
    b.box(0.075, 0.1, 0.03, bright, steel, 0, 0.9, 0);
    b.box(0.3, 0.045, 0.055, st.gold, rgb(0xc9a23a), 0, 0.1, 0);
    b.box(0.052, 0.24, 0.052, st.leather, wood, 0, -0.04, 0);
    b.box(0.08, 0.06, 0.08, st.gold, rgb(0xc9a23a), 0, -0.18, 0);
  } else if (id === 'dagger') {
    b.box(0.058, 0.4, 0.02, bright, steel, 0, 0.3, 0);
    b.box(0.17, 0.035, 0.045, st.iron, rgb(0x6a6a72), 0, 0.08, 0);
    b.box(0.048, 0.17, 0.048, st.leather, wood, 0, -0.03, 0);
  } else if (id === 'mace') {
    b.box(0.062, 0.72, 0.062, st.leather, wood, 0, 0.3, 0);
    b.box(0.21, 0.21, 0.21, bright, steel, 0, 0.73, 0);
    for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
      b.box(0.08, 0.08, 0.08, st.steel, rgb(0x8a8e96), ax * 0.13, 0.73, az * 0.13, 0.78);
  } else if (id === 'spear') {
    b.box(0.05, 1.25, 0.05, st.plank, rgb(0x9a6a4a), 0, 0.4, 0);
    b.box(0.11, 0.2, 0.05, bright, steel, 0, 1.12, 0);
    b.box(0.06, 0.1, 0.04, bright, steel, 0, 1.27, 0);
  } else {
    b.box(0.042, 0.95, 0.042, st.plank, wood, 0, 0.35, 0);
    b.box(0.012, 0.95, 0.012, st.cloth, rgb(0xddd8c0), 0.055, 0.35, 0);
  }
  const mat = stage.makeMaterial();
  const mesh = new THREE.Mesh(b.finish(), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.scale.setScalar(0.37);      // held, not brandished at the lens
  return mesh;
}
