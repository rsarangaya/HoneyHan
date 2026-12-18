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
const LEAF_OUT = 0.13;       // most a leaf wall's blob or trunk may stand out from the wall plane: player radius 0.35 (0.21 leaning) minus a margin, see buildWorld
const UP_RISE = 1.4;        // the way back up rises 1.4 m (upgrades); the way down sinks STAIR_DEPTH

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
  const material = stage.makeMaterial({ env: true });
  bones.attach(material);
  // Open air (theme.sky): no ceiling, and a sky dome on a bone of its own that main.js keeps at the camera (reserved first so a crowded floor never runs it out of bones).
  const skyBone = theme.sky ? bones.alloc(0, 0, 0, 0, {}) : 0;
  if (skyBone) bones.tint(skyBone, 1, 1, 1, -1);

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
    // Open-air themes (Orchard 'shrub', Jungle 'tree'): the wall is a leaf wall, not masonry. One dark leaf quad per exposed face (so no stone shows and no sky gap)
    // with a few blobs poking through it and over the top; deterministic from the tile, no rng. ~60 triangles a face, no stone courses.
    if (theme.wallStyle === 'shrub' || theme.wallStyle === 'tree') {
      const tree = theme.wallStyle === 'tree';
      const leafCore = rgb(tree ? 0x2a5a20 : 0x2a5028), leaf = tree ? [0x2f6a22, 0x3f7a2a, 0x4a8a30, 0x27581c] : [0x2f5a2e, 0x386a36, 0x27502e, 0x3f7440];
      let di = 0;
      for (const [dx, dy, nx, nz] of [[1, 0, 1, 0], [-1, 0, -1, 0], [0, 1, 0, 1], [0, -1, 0, -1]]) {
        const hs = (x * 7 + y * 13 + di++ * 5) >>> 0;
        if (solid(x + dx, y + dy)) continue;
        const px = cx + nx * TILE / 2, pz = cz + nz * TILE / 2, ax = -nz, az = nx;   // plane centre; ax,az run along the wall
        const at = (out, along) => [px + nx * out + ax * along, pz + nz * out + az * along];
        b.face(TILE, WALL_H, st.cloth, leafCore, px, WALL_H / 2, pz, nx, 0, nz);
        // Nothing here may stand more than LEAF_OUT m proud of the wall plane (and nothing may overhang the tile's ends): the player's camera can get no closer to a wall than
        // radius 0.35 (0.21 when leaning), so a clipped blob or a trunk this close can never reach the near plane. Blobs are squeezed into that slab (Batch.blob clip); the
        // bulk of each lump sits above and inside the wall, which is what makes the top line lumpy.
        const clip = { nx, nz, px, pz, lim: LEAF_OUT, back: TILE - LEAF_OUT, half: TILE / 2 };
        // canopy roll over the top (reaches above the wall): a wide blob on every other face, so neighbours overlap and the top line stays continuous but lumpy; a mid-height bulge on one face in four
        if ((x + y + di) % 2 === 0) {
          const [bx, bz] = at(-0.9, ((hs % 5) - 2) * 0.3);
          b.blob(1.9, st.cloth, rgb(leaf[hs % 4], 1.05), bx, WALL_H - 0.2, bz, hs * 31 + 1, 0.5, clip, 2, 5);
        }
        if (hs % 8 === 1) {
          const [bx, bz] = at(-0.8, (((hs >> 3) % 5) - 2) * 0.3);
          b.blob(1.4, st.cloth, rgb(leaf[(hs + 1) % 4], 0.92), bx, Math.max(1.2, WALL_H * 0.4), bz, hs * 31 + 2, 0.75, clip, 2, 5);
        }
        if (!tree && hs % 10 === 3) {   // an apple tree standing in the hedge: trunk and a big canopy above
          let [bx, bz] = at(-0.15, 0.3);
          b.cyl(0.2, 0.28, WALL_H * 0.7, 5, st.plank, rgb(0x4a3422), bx, WALL_H * 0.35, bz);
          [bx, bz] = at(0.0, 0.3);
          b.blob(1.7, st.cloth, rgb(leaf[(hs + 2) % 4], 1.1), bx, WALL_H + 0.3, bz, hs * 31 + 3, 0.6, clip, 2, 5);
        }
        if (tree) {
          if (hs % 4 === 0) { const [bx, bz] = at(-0.15, (((hs >> 2) % 5) - 2) * 0.4); b.cyl(0.2, 0.28, WALL_H * 0.85, 4, st.plank, rgb(0x4a3422, 0.9), bx, WALL_H * 0.425, bz); }
          if (hs % 3 !== 1) { const [bx, bz] = at(0.04, (((hs >> 4) % 5) - 2) * 0.5); b.face(0.14, 1.8, st.cloth, rgb(hs % 2 ? 0x3f7a2a : 0x2f6a22), bx, WALL_H - 1.6, bz, nx, 0, nz); }   // a hanging vine, one flat strip
        }
      }
      continue;
    }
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
      b.ledge(TILE, OUT_P, st.slab, rgb(theme.wall, 0.78),
             cx + nx * (TILE / 2 + OUT_P / 2), PLINTH, cz + nz * (TILE / 2 + OUT_P / 2), nx, nz, 1);

      // the field, split at the string course
      b.face(TILE, BAND_Y - PLINTH, wallSt, tint, px, (BAND_Y + PLINTH) / 2, pz, nx, 0, nz);
      b.face(TILE, WALL_H - LIP - BAND_Y - BAND_H, wallSt, rgb(theme.wallAlt, 1.06),
             px, (BAND_Y + BAND_H + WALL_H - LIP) / 2, pz, nx, 0, nz);

      // string course: the one horizontal line the eye follows round a room
      b.face(TILE, BAND_H, st.slab, bandCol, bx, BAND_Y + BAND_H / 2, bz, nx, 0, nz);
      b.ledge(TILE, OUT_B, st.slab, rgb(theme.wall, 0.34),
             cx + nx * (TILE / 2 + OUT_B / 2), BAND_Y, cz + nz * (TILE / 2 + OUT_B / 2), nx, nz, -1);

      // cornice: catches the torchlight and stops the wall dead at the ceiling
      b.ledge(TILE, LIP, st.slab, rgb(theme.trim, 0.5),
             cx + nx * (TILE / 2 - LIP / 2), WALL_H - LIP / 2, cz + nz * (TILE / 2 - LIP / 2), nx, nz, -1);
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
    if (!theme.sky) b.face(TILE, TILE, ceilSt, rgb(theme.ceil, 0.9 + ((x + y) % 3) * 0.08), cx, WALL_H, cz, 0, -1, 0);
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

  // ---- the stairs back up (every floor but floor 1 of stage 1): a flight of steps on the start tile, rising from its open side. Upgrades' numbers. ----
  floor.up = upStairsOf(floor, floor.floorNum | 0, floor.stageNum | 0);
  let upBox = null;
  if (floor.up) {
    const { dir } = floor.up, b = chunkOf(floor.up.x, floor.up.y);
    const ux = (floor.up.x + 0.5) * TILE, uz = (floor.up.y + 0.5) * TILE;
    upBox = { x0: ux - STAIR_HALF_W, x1: ux + STAIR_HALF_W, z0: uz - STAIR_HALF_L, z1: uz + STAIR_HALF_L, dir };
    const base = dir > 0 ? upBox.z1 : upBox.z0, steps = 6, ulen = STAIR_HALF_L * 2, uw = STAIR_HALF_W * 2;
    for (let i = 0; i < steps; i++) {
      const hgt = (i + 1) * UP_RISE / steps, zc = base - dir * ((i + 0.5) * ulen / steps);
      b.box(uw, hgt, ulen / steps, st.slab, rgb(0x8a8478, 1 - i * 0.04), ux, hgt / 2, zc);
      b.box(uw + 0.06, 0.05, 0.1, st.slab, rgb(0xa8a294), ux, hgt + 0.01, zc + dir * (ulen / steps / 2 - 0.05));   // a lighter nosing on each step
    }
    for (const side of [-1, 1])                                                                        // low stone cheeks on both sides
      b.box(0.16, UP_RISE + 0.5, ulen, st.stone, rgb(0x8a8478, 0.8), ux + side * (STAIR_HALF_W + 0.08), (UP_RISE + 0.5) / 2, uz);
    b.box(uw + 0.3, 0.3, 0.3, st.stone, rgb(0x15120e), ux, UP_RISE + 0.6, base - dir * ulen);           // a dark opening at the top
    emitters.push({ x: ux, z: uz, y: 1.8, color: 0xa8c8ff, power: 1.2, range: 7, kind: 'glow', phase: 0.3 });   // a cool light from above
  }
  // ---- props, decor, doors, torches -------------------------------------
  const propObjs = [];
  const mechB = new Batch(2048); let mechN = 1, runeB = null, mistB = null;
  // A chest's padlock / tripwire is drawn into the mechanism mesh on a bone of its own, so it can be scaled to nothing once the lock is picked or the trap disarmed.
  const tells = { b: mechB, alloc: () => (mechN < MAX_BONES ? mechN++ : 0) };
  for (const p of floor.props) {
    if (p.mimic) {                       // drawn by its enemy (main.js); here it is only the thing you search
      const m = propPlace(p);
      propObjs.push({ p, x: m.x, z: m.z, r: PROP_R.chest, bone: 0, yaw: m.yaw });
      continue;
    }
    const b = chunkOf(p.x, p.y);
    const r = drawProp(b, p, theme, bones, tells);
    propObjs.push({ p, x: r.x, z: r.z, r: r.r, bone: r.bone, tell: r.tell });
  }
  // The parts the theme mechanics move or pulse are not in the chunk meshes. They live in a few small meshes of their own, drawn by the same program
  // (stage.makeMaterial: no new material kind): ONE mechanism mesh with a bone each for the Library's sliding shelves and the Market's tripwire bells (a shelf
  // slides by its bone matrix, a spent bell is scaled to nothing), and one mesh each for the Final Chamber's rune circle and its mist, whose material
  // opacity (uOpacity, dithered) is pulsed by js/game/mechanics.js. Bones here are this material's own: the world's 48 are not touched.
  const decorObjs = [];
  for (const d of floor.decor) {
    let b = chunkOf(clamp(d.x, 0, w - 1), clamp(d.y, 0, h - 1)), bone = 0;
    if (d.kind === 'bell' && mechN < MAX_BONES) { b = mechB; mechB.bone_(bone = mechN++); }   // (out of bones: the bell stays in its chunk, drawn for good)
    else if (d.kind === 'runes') {
      b = runeB = new Batch(4096);
      mistB = new Batch(8192); mistB.push((d.x + 0.5) * TILE, 0, (d.y + 0.5) * TILE); drawRuneMist(mistB); mistB.pop();
    }
    const r = drawDecor(b, d, theme, emitters);
    if (bone) mechB.bone_(0);
    decorObjs.push({ kind: d.kind, x: r.x, z: r.z, r: r.r, src: d, bone });
  }
  // The Overgrown Ruin's cave mouths: the room behind one is a dark cave, a black film over its floor (upgrades: 0.45, by the dither here).
  if (theme.doors && theme.doors.style === 'cave') for (const r of floor.rooms || []) if (r.locked) {
    chunkOf(clamp(r.x + (r.w >> 1), 0, w - 1), clamp(r.y + (r.h >> 1), 0, h - 1)).alpha_(0.45).plate(r.w * TILE, r.h * TILE, st.flat, rgb(0x000000), (r.x + r.w / 2) * TILE, 0.02, (r.y + r.h / 2) * TILE).alpha_(1);
  }
  const rune = decorObjs.find(o => o.kind === 'runes');
  floor.runes = rune ? { x: rune.x, z: rune.z } : null;                      // the Final Chamber's rune circle (its centre): the flare reads it
  const movers = floor.movers || [], shelfBone = [];
  for (const m of movers) {                                                   // a 2 tile shelf block drawn on the first half of its 4 tile strip, moved by its bone
    mechB.bone_(shelfBone[shelfBone.length] = mechN++);
    const cx = (m.x + 0.5) * TILE + m.dx * TILE / 2, cz = (m.y + 0.5) * TILE + m.dy * TILE / 2, along = 2 * TILE * 0.98, across = TILE * 0.86, H = WALL_H * 0.86;   // (upgrades: a little lower and slimmer than a wall)
    mechB.box(m.dx ? along : across, H, m.dx ? across : along, wallSt, wallCol, cx, H / 2, cz);
    mechB.box(m.dx ? along + 0.1 : across + 0.1, 0.16, m.dx ? across + 0.1 : along + 0.1, st.slab, rgb(theme.trim, 0.5), cx, H - 0.08, cz);   // a brass-edged cap
    mechB.bone_(0);
  }
  const doorObjs = [];
  for (const dr of floor.doors) {
    const b = chunkOf(dr.x, dr.y);
    const r = drawDoor(b, dr, theme, bones);
    doorObjs.push({ p: { kind: 'door', opened: false, x: dr.x, y: dr.y, lock: dr.lock, room: dr.room, keyLabel: dr.keyLabel, gid: dr.gid },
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

  // the sky rides in the start tile's chunk (that mesh is never frustum culled, so the dome is always drawn: no extra draw call)
  const skyBatch = skyBone ? chunkOf(stx, sty) : null;
  if (skyBone) { skyBatch.bone_(skyBone); drawSky(skyBatch, theme.sky, theme.ceil); skyBatch.bone_(0); }

  // ---- hand it all to the GPU ------------------------------------------
  const group = new THREE.Group();
  let verts = 0, tris = 0;
  for (let i = 0; i < batches.length; i++) {
    const b = batches[i];
    if (!b.n) continue;
    verts += b.n; tris += b.idx.length / 3;
    const mesh = new THREE.Mesh(b.finish(), material);
    mesh.frustumCulled = b !== skyBatch;
    group.add(mesh);
  }
  // the mechanism, rune and mist meshes: own material each (same program), never frustum culled (a bone moves the shelf away from its drawn spot)
  const extraMesh = (b, onMat) => {
    const mat = stage.makeMaterial({ env: true }), mesh = new THREE.Mesh(b.finish(), mat);
    mesh.frustumCulled = false; mesh.userData.ownMat = true; group.add(mesh); verts += b.n; tris += b.idx.length / 3;
    if (onMat) onMat(mat);
    return mat;
  };
  const mech = { mat: null, bones: null, shelf: shelfBone, runeMat: null, mistMat: null };
  if (mechN > 1) { mech.mat = extraMesh(mechB, m => { mech.bones = m.uniforms.uBones.value; }); movers.forEach((m, j) => mech.bones[shelfBone[j]].makeTranslation(m.dx * m.k * 2 * TILE, 0, m.dy * m.k * 2 * TILE)); }
  if (runeB) { mech.runeMat = extraMesh(runeB); mech.mistMat = extraMesh(mistB); }

  // ---- bake the light map ----------------------------------------------
  // Light is blocked by walls and by a door that is still shut (T_DOOR; the lock's rock in a boss floor too): when the door opens, openDoor re-bakes the region
  // around it (LightMap.rebake), so a room behind a locked door is dark until it is opened and then lit. A shelf is NOT in the bake (the strip counts as open):
  // upgrades' shelves do not occlude light either, and a moving block would need a re-bake every few seconds for a faint shadow.
  const strip = new Set(); for (const m of movers) for (let k = 0; k < 4; k++) strip.add((m.y + m.dy * k) * w + m.x + m.dx * k);
  const lightSolid = (x, y) => x < 0 || y < 0 || x >= w || y >= h || ((tiles[y * w + x] === T_WALL && !strip.has(y * w + x)) || tiles[y * w + x] === T_DOOR);
  const lm = new LightMap(w * TILE, h * TILE);
  lm.bake(emitters, lightSolid, TILE);
  for (const m of movers) for (let i = 2 * m.k; i < 2 * m.k + 2; i++) tiles[(m.y + m.dy * i) * w + m.x + m.dx * i] = T_WALL;   // the shelf stands on its half now (after the walls and the light were found with the whole strip open)

  // ---- collision for guards --------------------------------------------
  const solids = [{ x: sx, z: sz, r: 1.5 }];
  if (floor.up) solids.push({ x: (floor.up.x + 0.5) * TILE, z: (floor.up.y + 0.5) * TILE, r: 1.5 });   // guards do not walk over the stairs up either
  for (const o of propObjs) if (o.r > 0) solids.push(o.solid = { x: o.x, z: o.z, r: o.r });   // kept, so a waking mimic can clear it
  for (const o of decorObjs) if (o.r > 0.3) solids.push({ x: o.x, z: o.z, r: o.r });

  // small clutter still blocks the player a little, so he slides round it
  const blockers = [...propObjs, ...decorObjs.filter(o => o.r > 0)];

  return {
    group, material, bones, sky: skyBone, emitters, lightMap: lm, mech,
    propObjs, decorObjs, doorObjs, blockers, solids, stairBox, upBox, safeBone, npcs: [],
    stats: { verts, tris, draws: group.children.length },
  };
}

// ---------------------------------------------------------------------------
//  First-person models (W15). Upgrades' detailed weapons, shield and wands, built from the batch emitters into ONE mesh (one draw call) on the one
//  material: each hand-held thing is a bone, so the pose is a matrix written per frame (main.js updateViewmodel) and nothing is rebuilt to swing, block or zap.
//    bone 1 weapon (sword, dagger, mace, spear, bow)   bone 2 off-hand shield   bones 3-8 Ian's Hog's limp chain (5 shaft joints + the tip)
//    bones 10-15 one wand per kind (fire, frost, lightning, force, sleep, bust): only the one being zapped has a matrix, the rest are scaled to nothing
//  Sizes in metres, the model's +y is the blade, +z toward the player; the numbers are upgrades' (js/combat.js WM_BUILD / buildWeaponModel).
// ---------------------------------------------------------------------------
const VM_BONE = { weapon: 1, shield: 2, chain: [3, 4, 5, 6, 7, 8], wand: 10 };   // wand kind i (Object.keys(WANDS)) is bone 10 + i
const VM_WEAPONS = ['sword', 'dagger', 'mace', 'spear', 'bow'];
const _vmM1 = new THREE.Matrix4(), _vmM2 = new THREE.Matrix4(), _vmE = new THREE.Euler(), _vmQ = new THREE.Quaternion(), _vmUp = new THREE.Vector3(0, 1, 0), _vmV = new THREE.Vector3(), _vmP = new THREE.Vector3(), _vmS = new THREE.Vector3(1, 1, 1);
const VM_HIDE = new THREE.Matrix4().makeScale(0, 0, 0);

// A leather-wrapped grip: a lathe with n raised wraps between y0 and y1 (upgrades' gripGeo).
function vmGrip(b, r, y0, y1, n, st, col, x = 0, y = 0, z = 0) {
  const pts = [[0, y0]];
  for (let i = 0; i <= n * 2; i++) pts.push([r + (i % 2 ? 0.004 : 0), y0 + (y1 - y0) * i / (n * 2)]);
  pts.push([0, y1]);
  b.lathe(pts, 8, st, col, x, y, z);
}
// A ball (full sizes, not radii).
const vmBall = (b, d, st, col, x, y, z, dy = d) => b.ell(d, dy, d, st, col, x, y, z);

// Ian's Hog's veins (upgrades' VEIN_TEX, a 64 x 256 canvas of branching reddish-purple lines on beige, here as vertex colour): thin dark strips laid on the shaft
// with the same random walk, once per segment so a limp shaft repeats them as the texture did. u runs round the shaft, v along the segment.
function vmVeins(b, limp, len, st, col) {
  const r = makeRng(limp ? 11 : 7), R = 0.0315, per = limp ? 6 : 9, steps = limp ? 5 : 7;
  const at = (u, v) => { const a = u / 64 * Math.PI * 2; return [Math.cos(a) * R, (v / 256 * len) % len, Math.sin(a) * R]; };
  for (let i = 0; i < per; i++) {
    let u = r() * 64, v = r() * 256, p = at(u, v);
    const strip = (q, wd) => {
      const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], L = Math.hypot(dx, dy, dz);
      if (L < 1e-4 || Math.abs(dy) > len * 0.5) return;           // (a vein that wraps past the segment's end is not drawn across it)
      _vmQ.setFromUnitVectors(_vmUp, _vmV.set(dx / L, dy / L, dz / L));
      b.pushMat(_vmM1.compose(_vmP.set((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2), _vmQ, _vmS));
      b.box(wd, L, wd * 0.6, st, col, 0, 0, 0); b.pop();
    };
    for (let k = 0; k < steps; k++) {
      u += (r() - 0.5) * 16; v += 14 + r() * 22; const q = at(u, v);
      strip(q, 0.007 + r() * 0.004); p = q;
      if (r() < 0.4) strip(at(u + (r() - 0.5) * 22, v + 8 + r() * 10), 0.006);
    }
  }
}

function vmWeapon(b, id, tier, limp, st, C) {
  b.bone_(VM_BONE.weapon);
  const acc = C.tier(tier);
  if (id === 'sword') {
    b.blade(0.042, 0.011, 0.82, 0.18, 0.72, st.steel, C.steel, 0, 0.1, 0);
    for (const z of [0.0125, -0.0125]) b.box(0.012, 0.5, 0.003, st.iron, C.dark, 0, 0.4, z);                       // the fuller: a darker groove down each face
    vmGrip(b, 0.024, -0.14, 0.085, 4, st.leather, C.leather);
    b.cyl(0.016, 0.016, 0.34, 6, st.gold, C.brass, 0, 0.1, 0, 0, Math.PI / 2);                                   // crossguard with ball ends, and the pommel
    for (const x of [-0.17, 0.17]) vmBall(b, 0.052, st.gold, C.brass, x, 0.1, 0);
    b.box(0.07, 0.05, 0.05, st.gold, C.brass, 0, 0.1, 0); vmBall(b, 0.08, st.gold, C.brass, 0, -0.16, 0);
    vmBall(b, 0.04, st.gem, acc, 0, 0.1, 0.03); vmBall(b, 0.036, st.gem, acc, 0, -0.16, 0.036);
  } else if (id === 'dagger') {
    b.blade(0.03, 0.009, 0.36, 0.13, 0.8, st.steel, C.steel, 0, 0.08, 0);
    for (const z of [0.0095, -0.0095]) b.box(0.008, 0.2, 0.003, st.iron, C.dark, 0, 0.2, z);
    vmGrip(b, 0.021, -0.1, 0.07, 4, st.leather, C.leather);
    b.cyl(0.013, 0.013, 0.15, 6, st.gold, C.brass, 0, 0.08, 0, 0, Math.PI / 2);
    for (const x of [-0.075, 0.075]) vmBall(b, 0.036, st.gold, C.brass, x, 0.08, 0);
    vmBall(b, 0.06, st.gold, C.brass, 0, -0.12, 0); vmBall(b, 0.028, st.gem, acc, 0, -0.12, 0.026);
  } else if (id === 'mace') {
    b.cyl(0.022, 0.026, 0.8, 7, st.wood, C.wood, 0, 0.3, 0);
    vmGrip(b, 0.03, -0.14, 0.2, 4, st.leather, C.leather);
    vmBall(b, 0.2, st.iron, C.dark, 0, 0.72, 0);                                                                   // the head, a flanged collar and two rings
    b.cyl(0.075, 0.032, 0.07, 8, st.iron, C.dark, 0, 0.6, 0); b.cyl(0.05, 0.05, 0.02, 8, st.iron, C.dark, 0, 0.535, 0); b.cyl(0.044, 0.044, 0.02, 8, st.iron, C.dark, 0, 0.5, 0);
    const T = (1 + Math.sqrt(5)) / 2;                                                                              // spikes along the 12 corners of an icosahedron
    for (const [a, c, d] of [[-1, T, 0], [1, T, 0], [-1, -T, 0], [1, -T, 0], [0, -1, T], [0, 1, T], [0, -1, -T], [0, 1, -T], [T, 0, -1], [T, 0, 1], [-T, 0, -1], [-T, 0, 1]]) {
      _vmV.set(a, c, d).normalize(); _vmQ.setFromUnitVectors(_vmUp, _vmV);
      b.pushMat(_vmM1.compose(_vmP.set(_vmV.x * 0.135, 0.72 + _vmV.y * 0.135, _vmV.z * 0.135), _vmQ, _vmS)); b.cyl(0, 0.026, 0.1, 5, st.steel, C.steel, 0, 0, 0); b.pop();
    }
    vmBall(b, 0.068, st.gold, C.brass, 0, -0.16, 0); vmBall(b, 0.032, st.gem, acc, 0, -0.16, 0.03); vmBall(b, 0.028, st.gem, acc, 0, 0.535, 0.05);
  } else if (id === 'spear') {
    // Ian's Hog: held pointing forward (the pose tilts it). Ready: a straight veined shaft on bone 1, a long leaf blade and a red tassel. Limp: the same spear in 5 joints
    // (bones 3-8) that sag and flop (limpStep) to a hanging, greyed-out tip.
    const skin = rgb(limp ? 0xcbbfa8 : 0xe6d4ae), vein = rgb(limp ? 0xa88d88 : 0xae5a63), blade = rgb(limp ? 0x8e8a92 : 0xd8dce4), gold = rgb(limp ? 0x8a8068 : 0xd9a830), red = rgb(limp ? 0x8a6068 : 0xc02a2a);
    const SEGS = limp ? 5 : 1, LEN = 2.0 / SEGS, chain = VM_BONE.chain, base = limp ? 0 : -0.1;   // (a limp segment's bone sits at its own base; the ready shaft starts 0.1 m below the grip origin)
    for (let i = 0; i < SEGS; i++) {
      b.bone_(limp ? chain[i] : VM_BONE.weapon);
      b.cyl(0.028, 0.03, LEN, 8, st.skin, skin, 0, base + LEN / 2, 0);
      b.push(0, base, 0); vmVeins(b, limp, LEN, st.flat, vein); b.pop();
    }
    const ty = limp ? 0 : base + 2.0;
    b.bone_(limp ? chain[5] : VM_BONE.weapon);                                                                     // the tip: collar, leaf blade, tassel
    b.cyl(0.045, 0.045, 0.06, 8, st.gold, gold, 0, ty + 0.02, 0);
    b.blade(0.06, 0.016, 0.5, 0.24, 0.62, st.steel, blade, 0, ty + 0.05, 0);
    b.cyl(0.05, 0, 0.22, 6, st.cloth, red, 0, ty - 0.1, 0);
    b.bone_(VM_BONE.weapon);
    vmGrip(b, 0.036, 0, 0.3, 8, st.leather, C.leather, 0, 0.05, 0);
    b.cyl(0.03, 0, 0.12, 6, st.steel, blade, 0, -0.16, 0);
  } else {                                                                                                         // bow
    b.push(0, 0, 0, -0.75);                                                                                        // turned a little so its curve shows from behind
    const zOf = t => -0.17 * (1 - t * t) + 0.02 * Math.abs(t) ** 4, N = 16;
    for (let i = 0; i < N; i++) {
      const t0 = -1 + 2 * i / N, t1 = -1 + 2 * (i + 1) / N, y0 = 0.52 * t0, y1 = 0.52 * t1, z0 = zOf(t0), z1 = zOf(t1);
      b.push(0, (y0 + y1) / 2, (z0 + z1) / 2, 0, 0, Math.atan2(z1 - z0, y1 - y0));                                 // a limb segment, turned about x along the curve
      b.cyl(0.017, 0.017, Math.hypot(y1 - y0, z1 - z0) + 0.004, 5, st.wood, C.wood, 0, 0, 0); b.pop();
    }
    vmGrip(b, 0.03, -0.09, 0.09, 4, st.leather, C.leather, 0, 0, -0.17);
    for (const y of [0.52, -0.52]) vmBall(b, 0.044, st.gold, C.brass, 0, y, zOf(1));
    b.cyl(0.004, 0.004, 1.04, 3, st.cloth, C.string, 0, 0, zOf(1));
    b.cyl(0.034, 0.034, 0.02, 8, st.gem, acc, 0, 0.1, -0.17);
    b.pop();
  }
}

// The round shield, built facing +y and turned to face -z: what the player sees is the BACK (planks with dark seams, a steel-bound rim, a leather forearm strap
// and a grip bar on brackets). The face is the tier's colour.
function vmShield(b, tier, st, C) {
  b.bone_(VM_BONE.shield);
  b.push(0, 0, 0, 0, 0, -Math.PI / 2);
  b.cyl(0.3, 0.3, 0.05, 16, st.wood, C.wood, 0, -0.025, 0);
  b.cyl(0.09, 0.285, 0.06, 16, st.face, C.tier(tier), 0, 0.03, 0);
  b.ring(0.288, 0.03, 20, 5, st.steel, C.steel, 0, -0.02, 0, true);
  vmBall(b, 0.17, st.steel, C.steel, 0, 0.055, 0, 0.094);
  for (const x of [-0.09, 0.09]) b.box(0.03, 0.05, 0.05, st.steel, C.steel, x, -0.065, 0.02);
  b.box(0.56, 0.012, 0.045, st.iron, C.dark, 0, 0.058, 0); b.box(0.045, 0.012, 0.56, st.iron, C.dark, 0, 0.058, 0);
  for (const x of [-0.14, 0, 0.14]) b.box(0.008, 0.004, 0.5, st.iron, C.dark, x, -0.052, 0);
  for (const z of [0.15, -0.15]) b.box(0.24, 0.026, 0.06, st.leather, C.leather, 0, -0.07, z);
  b.cyl(0.017, 0.017, 0.2, 6, st.leather, C.leather, 0, -0.085, 0.02, 0, Math.PI / 2);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; vmBall(b, 0.036, st.gold, C.brass, Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.2); }
  b.pop();
}

// A wand: slim shaft, grip, brass bands and cup, and a glowing crystal in the wand's colour (with its faint halo, a see-through ball by the dither).
function vmWand(b, kind, bone, st, C) {
  b.bone_(bone);
  const c = rgb(parseInt(WANDS[kind].color.slice(1), 16));
  b.cyl(0.008, 0.014, 0.55, 7, st.wood, C.wood, 0, 0.22, 0);
  vmGrip(b, 0.018, -0.06, 0.1, 3, st.leather, C.leather);
  b.cyl(0.02, 0.02, 0.022, 8, st.gold, C.brass, 0, -0.07, 0); b.cyl(0.017, 0.017, 0.014, 8, st.gold, C.brass, 0, 0.12, 0); b.cyl(0.026, 0, 0.06, 6, st.gold, C.brass, 0, 0.5, 0);
  vmBall(b, 0.06, st.glow, c, 0, 0.55, 0, 0.108);
  b.alpha_(0.16); vmBall(b, 0.108, st.glow, c, 0, 0.55, 0, 0.156); b.alpha_(1);
  if (kind === 'bust') for (const [d, y] of [[0.09, 0.42], [0.06, 0.34], [0.044, 0.27]]) vmBall(b, d, st.flat, rgb(0xffffff), 0.025, y, 0.02);   // drips of white goo
}

// The whole first-person mesh for a weapon: bone 1 the weapon, bone 2 the shield (opts.shield = its tier, or omit), bones 10+ every wand. opts.limp: Ian's Hog gone soft.
// opts.mat reuses a material (the viewmodel keeps one for good, so swapping weapons compiles nothing and leaks nothing); the geometry is the mesh's own.
function buildViewModel(stage, id, tier, opts = {}) {
  const limp = !!opts.limp && id === 'spear', shield = opts.shield === undefined ? -1 : opts.shield | 0;
  const st = { ...styles(), gem: surf('gold', 0.22), face: surf('metal', 0.1), glow: surf('flat', 1) };
  const C = { steel: rgb(0xc6ccd8), dark: rgb(0x4a4e58), leather: rgb(0x4a2c16), wood: rgb(0x7a5230), brass: rgb(0xd2a634), string: rgb(0xe8e2c4), tier: t => rgb((TIERS[t] || TIERS[0]).hex) };
  const b = new Batch(4096); b.held = true;
  vmWeapon(b, id, tier | 0, limp, st, C);
  if (shield >= 0) vmShield(b, shield, st, C);
  Object.keys(WANDS).forEach((k, i) => vmWand(b, k, VM_BONE.wand + i, st, C));
  const verts = {}; for (let i = 0; i < b.n; i++) verts[b.bone[i]] = (verts[b.bone[i]] || 0) + 1;
  const mat = opts.mat || stage.makeMaterial(), U = mat.uniforms.uBones.value;
  for (let i = 1; i < 16; i++) U[i].copy(i === VM_BONE.weapon ? _vmM1.identity() : VM_HIDE);
  const mesh = new THREE.Mesh(b.finish(), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.userData.vm = { id, tier: tier | 0, limp, shield, verts, wands: Object.keys(WANDS) };
  return mesh;
}

// Ian's Hog's limp chain: bone 3 is the shaft's base (0.1 m below the grip origin); each joint is placed one segment up its parent and turned by the spring chain's
// angles (x, then z, as upgrades' Group rotation did). W is the weapon's pose matrix; U the material's bone table.
function vmChain(U, W) {
  const LEN = 2.0 / LIMP_N, c = VM_BONE.chain;
  U[c[0]].copy(W).multiply(_vmM1.makeTranslation(0, -0.1, 0));
  for (let i = 0; i < LIMP_N; i++) {
    _vmM1.makeTranslation(0, LEN, 0); _vmM2.makeRotationFromEuler(_vmE.set(LIMP.ax[i], 0, LIMP.az[i], 'XYZ'));
    U[c[i + 1]].copy(U[c[i]]).multiply(_vmM1).multiply(_vmM2);
  }
}
