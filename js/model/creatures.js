// ============================================================================
//  CREATURES THAT ARE NOT GOBLIN-SHAPED
// ----------------------------------------------------------------------------
//  Rats, wolves and big cats walk on four legs; animated books and floating
//  orbs have no legs at all. Both reuse the biped's seven bone slots rather
//  than asking for a rig of their own, because a bone slot is a uniform-array
//  entry and there are only 48 for a whole floor.
//
//  The slots simply mean different things:
//
//      biped                     quadruped               floater
//      1  upper body             1  spine / body         1  body
//      2  right arm              2  front left leg       2  left page
//      3  left arm               3  front right leg      3  right page
//      4  right leg              4  back left leg        4  (unused)
//      5  left leg               5  back right leg       5  (unused)
//      6  weapon                 6  head and jaw         6  (unused)
//      7  awareness marker       7  awareness marker     7  awareness marker
//
//  Everything is built facing -Z, standing on y = 0, in the creature's own
//  units; Enemy scales the whole mesh afterwards. Keeping the models in unit
//  space is what lets one rat recipe serve a rat, a giant rat and a jaguar.
// ============================================================================

// ---------------------------------------------------------------------------
//  Quadruped: rat, wolf, jaguar, spore puffer
// ---------------------------------------------------------------------------
//  `height` is the back height in metres before the type's scale, so the body
//  sits where the hit zones expect it. Proportions come from that: a low, long
//  rat and a tall, deep-chested wolf are the same recipe with different
//  numbers, which is why they read as different animals rather than as the
//  same animal resized.
function buildQuad(b, st, opt) {
  const h = opt.height || 0.9;
  const furHex = opt.fur || 0x7a7e86;
  const fur = rgb(furHex), furDark = rgb(furHex, 0.62), furLight = rgb(furHex, 1.18);
  const black = rgb(0x120c08), eyeCol = rgb(opt.eye || 0xffcc44);
  const len = h * (opt.lean ? 1.75 : 1.5);          // nose to tail-root
  const bodyR = h * 0.30;

  // --- bone 1: the body. A tapered barrel, deepest at the shoulder, so the
  // silhouette falls away toward the hips the way a running animal's does.
  b.bone_(1);
  b.push(0, h * 0.72, 0);
  b.wedge(bodyR * 2.1, bodyR * 1.5, len * 0.52, 0.86, st.skin, fur, 0, 0, -len * 0.14);
  b.wedge(bodyR * 1.75, bodyR * 1.35, len * 0.46, 0.80, st.skin, furDark, 0, -0.01, len * 0.20);
  b.box(bodyR * 1.3, bodyR * 0.5, len * 0.8, st.skin, furDark, 0, -bodyR * 0.62, 0);   // belly, in shade
  // Tail: three tapering segments, slung low and curving away.
  let tz = len * 0.42, ty = 0, tr = bodyR * 0.34;
  for (let i = 0; i < 3; i++) {
    b.cyl(tr * 0.7, tr, len * 0.17, 5, st.skin, i & 1 ? fur : furDark, 0, ty, tz, 0, 0, Math.PI / 2);
    tz += len * 0.15; ty -= h * 0.055; tr *= 0.68;
  }
  b.pop();

  // --- bone 6: head. Pushed forward and down off the shoulder rather than
  // perched on top, which is what makes an animal look like it is going
  // somewhere instead of standing to attention.
  b.bone_(6);
  b.push(0, h * 0.80, -len * 0.42);
  b.wedge(bodyR * 1.35, bodyR * 1.1, bodyR * 1.5, 0.78, st.skin, fur, 0, 0, 0);
  b.wedge(bodyR * 0.85, bodyR * 0.62, bodyR * 1.5, 0.62, st.skin, furLight, 0, -bodyR * 0.26, -bodyR * 1.2);  // muzzle
  b.box(bodyR * 0.3, bodyR * 0.2, bodyR * 0.16, st.skin, black, 0, -bodyR * 0.16, -bodyR * 1.95);             // nose
  for (const s of [-1, 1]) {
    b.box(bodyR * 0.2, bodyR * 0.2, bodyR * 0.12, st.flameHot || st.bone, eyeCol, s * bodyR * 0.42, bodyR * 0.18, -bodyR * 0.78);
    if (opt.ears === 'long') {        // a rat's: tall, thin, upright
      b.wedge(bodyR * 0.14, bodyR * 0.95, bodyR * 0.55, 0.45, st.skin, furLight, s * bodyR * 0.55, bodyR * 0.55, bodyR * 0.1);
    } else {                          // a wolf's: a folded triangle, swept back
      b.wedge(bodyR * 0.5, bodyR * 0.7, bodyR * 0.16, 0.18, st.skin, furDark, s * bodyR * 0.55, bodyR * 0.6, bodyR * 0.2, 0, 0.25 * s);
    }
  }
  // Teeth, only where a thing is meant to look dangerous.
  if (opt.fangs) for (const s of [-1, 1]) {
    b.wedge(bodyR * 0.1, bodyR * 0.3, bodyR * 0.1, 0.1, st.bone, rgb(0xe6e0c8), s * bodyR * 0.3, -bodyR * 0.42, -bodyR * 1.55);
  }
  b.pop();

  // --- bones 2/3 front, 4/5 back. Front legs sit under the shoulder, back
  // legs behind the hip with a visible haunch, so the animal is clearly built
  // to push from behind.
  const leg = (bone, sx, sz, haunch) => {
    b.bone_(bone);
    const x = sx * bodyR * 0.72, z = sz;
    b.push(x, 0, z);
    if (haunch) b.wedge(bodyR * 0.9, h * 0.34, bodyR * 1.0, 0.62, st.skin, furDark, 0, h * 0.46, bodyR * 0.14);
    b.wedge(bodyR * 0.46, h * 0.52, bodyR * 0.46, 0.74, st.skin, furDark, 0, h * 0.14, 0);
    b.box(bodyR * 0.52, h * 0.1, bodyR * 0.8, st.skin, furLight, 0, h * 0.045, -bodyR * 0.14);   // paw
    for (let c = -1; c <= 1; c++) {
      b.wedge(bodyR * 0.1, bodyR * 0.08, bodyR * 0.22, 0.3, st.bone, rgb(0xd8d0b8), c * bodyR * 0.16, h * 0.02, -bodyR * 0.52);
    }
    b.pop();
  };
  leg(2, -1, -len * 0.26, false);
  leg(3,  1, -len * 0.26, false);
  leg(4, -1,  len * 0.22, true);
  leg(5,  1,  len * 0.22, true);

  return { height: h, len };
}

// ---------------------------------------------------------------------------
//  Floater: animated book, drifting orb
// ---------------------------------------------------------------------------
//  No legs and no contact with the ground, so the only thing that sells it as
//  alive is motion: the body bobs and the two covers beat like slow wings.
//  Built around y = 0 and lifted by `hover` so the bob can swing either way
//  without ever dipping through the floor.
function buildFloat(b, st, opt) {
  const hover = opt.hover || 1.1;
  const c = opt.fur || 0x7a4a2a;
  const cover = rgb(c), coverDark = rgb(c, 0.6), paper = rgb(0xe8dcc0);
  const gild = rgb(0xd8b45a);

  // --- bone 1: the spine of the book, and the block of pages inside it.
  b.bone_(1);
  b.push(0, hover, 0);
  b.box(0.08, 0.42, 0.30, st.leather, coverDark, 0, 0, 0);
  b.box(0.22, 0.36, 0.26, st.paper, paper, 0, 0, 0);
  b.box(0.085, 0.07, 0.31, st.gold, gild, 0, 0.14, 0);        // a band of tooling on the spine
  b.box(0.085, 0.07, 0.31, st.gold, gild, 0, -0.14, 0);
  if (opt.eye !== false) {                                     // the one eye between the covers
    b.blob(0.075, st.flameHot || st.bone, rgb(opt.eye || 0xffd23a), 0, 0, -0.1, 5, 0.8);
  }
  b.pop();

  // --- bones 2/3: the covers. Hinged at the spine, they open and close.
  for (const [bone, s] of [[2, -1], [3, 1]]) {
    b.bone_(bone);
    b.push(s * 0.05, hover, 0);
    b.box(0.03, 0.44, 0.32, st.leather, cover, s * 0.16, 0, 0);
    b.box(0.012, 0.40, 0.28, st.paper, paper, s * 0.145, 0, 0);
    b.box(0.034, 0.05, 0.05, st.gold, gild, s * 0.16, 0.16, -0.12);   // corner boss
    b.box(0.034, 0.05, 0.05, st.gold, gild, s * 0.16, -0.16, -0.12);
    b.pop();
  }
  return { height: hover };
}

// ---------------------------------------------------------------------------
//  Held items on the co-op partner's avatar (a biped Enemy with spec.avatar)
// ---------------------------------------------------------------------------
//  The partner's weapon, shield and wand are baked into the avatar's own batch on spare bones (this creature has its own 48-slot table, and uses 1-7, 8-22 and 47):
//    8-12   weapon body: sword, dagger, mace, spear, bow      13-17  the same weapon's accent (gems), baked white so the bone TINT carries the tier colour
//    18     shield back, rim, bosses   19  shield face (white, tinted by tier)    20 wand shaft   21 wand crystal   22 wand halo (both white, tinted by the wand's colour)
//  Only the equipped ones have a matrix (Enemy.writeHeld); the rest are scaled to nothing, so nothing is rebuilt when the partner swaps. No mesh, no material.
//  The shapes are the first-person ones (world.js vmWeapon / vmShield / vmWand, upgrades' buildWeaponModel): +y is the blade, in metres, origin at the grip.
const HELD_WEAPONS = ['sword', 'dagger', 'mace', 'spear', 'bow'];
const HELD_BONE = { weapon: { sword: 8, dagger: 9, mace: 10, spear: 11, bow: 12 }, acc: { sword: 13, dagger: 14, mace: 15, spear: 16, bow: 17 }, shield: 18, face: 19, wand: 20, crystal: 21, halo: 22 };
function buildHeld(b, st0) {
  const st = { ...st0, gem: surf('gold', 0.22), face: surf('metal', 0.1), glow: surf('flat', 1) };
  const C = { steel: rgb(0xc6ccd8), dark: rgb(0x4a4e58), leather: rgb(0x4a2c16), wood: rgb(0x7a5230), brass: rgb(0xd2a634), string: rgb(0xe8e2c4), white: [255, 255, 255] };
  const ball = (d, s, col, x, y, z, dy = d) => b.ell(d, dy, d, s, col, x, y, z);
  const grip = (r, y0, y1, n, x = 0, y = 0, z = 0) => {                                  // leather wraps: a lathe with n raised rings
    const pts = [[0, y0]]; for (let i = 0; i <= n * 2; i++) pts.push([r + (i % 2 ? 0.004 : 0), y0 + (y1 - y0) * i / (n * 2)]); pts.push([0, y1]);
    b.lathe(pts, 8, st.leather, C.leather, x, y, z);
  };
  b.held = true;                                                                          // no floor darkening: the parts are built at the hand, not on the ground
  const W = HELD_BONE.weapon, A = HELD_BONE.acc;
  b.bone_(W.sword);
  b.blade(0.08, 0.02, 0.92, 0.18, 0.72, st.steel, C.steel, 0, 0.1, 0);
  for (const z of [0.023, -0.023]) b.box(0.024, 0.56, 0.004, st.iron, C.dark, 0, 0.4, z);
  grip(0.024, -0.14, 0.085, 4);
  b.cyl(0.016, 0.016, 0.34, 6, st.gold, C.brass, 0, 0.1, 0, 0, Math.PI / 2);
  for (const x of [-0.17, 0.17]) ball(0.052, st.gold, C.brass, x, 0.1, 0);
  b.box(0.07, 0.05, 0.05, st.gold, C.brass, 0, 0.1, 0); ball(0.08, st.gold, C.brass, 0, -0.16, 0);
  b.bone_(A.sword); ball(0.04, st.gem, C.white, 0, 0.1, 0.03); ball(0.036, st.gem, C.white, 0, -0.16, 0.036);

  b.bone_(W.dagger);
  b.blade(0.056, 0.017, 0.42, 0.13, 0.8, st.steel, C.steel, 0, 0.08, 0);
  for (const z of [0.019, -0.019]) b.box(0.016, 0.24, 0.004, st.iron, C.dark, 0, 0.2, z);
  grip(0.021, -0.1, 0.07, 4);
  b.cyl(0.013, 0.013, 0.15, 6, st.gold, C.brass, 0, 0.08, 0, 0, Math.PI / 2);
  for (const x of [-0.075, 0.075]) ball(0.036, st.gold, C.brass, x, 0.08, 0);
  ball(0.06, st.gold, C.brass, 0, -0.12, 0);
  b.bone_(A.dagger); ball(0.028, st.gem, C.white, 0, -0.12, 0.026);

  b.bone_(W.mace);
  b.cyl(0.04, 0.046, 0.8, 7, st.wood, C.wood, 0, 0.3, 0);
  grip(0.03, -0.14, 0.2, 4);
  ball(0.2, st.iron, C.dark, 0, 0.72, 0);
  b.cyl(0.075, 0.032, 0.07, 8, st.iron, C.dark, 0, 0.6, 0); b.cyl(0.05, 0.05, 0.02, 8, st.iron, C.dark, 0, 0.535, 0); b.cyl(0.044, 0.044, 0.02, 8, st.iron, C.dark, 0, 0.5, 0);
  const PHI = (1 + Math.sqrt(5)) / 2, up = new THREE.Vector3(0, 1, 0);
  for (const [x, y, z] of [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]]) {   // spikes on the 12 icosahedron corners
    const v = new THREE.Vector3(x, y, z).normalize(), q = new THREE.Quaternion().setFromUnitVectors(up, v);
    b.pushMat(new THREE.Matrix4().compose(new THREE.Vector3(v.x * 0.135, 0.72 + v.y * 0.135, v.z * 0.135), q, new THREE.Vector3(1, 1, 1)));
    b.cyl(0, 0.026, 0.1, 5, st.steel, C.steel, 0, 0, 0); b.pop();
  }
  ball(0.068, st.gold, C.brass, 0, -0.16, 0);
  b.bone_(A.mace); ball(0.032, st.gem, C.white, 0, -0.16, 0.03); ball(0.028, st.gem, C.white, 0, 0.535, 0.05);

  b.bone_(W.spear);                                                                       // Ian's Hog, ready (the avatar never shows it limp)
  const skin = rgb(0xe6d4ae), blade = rgb(0xd8dce4), red = rgb(0xc02a2a);
  b.cyl(0.05, 0.054, 2.0, 8, st.skin, skin, 0, 0.9, 0);
  b.cyl(0.045, 0.045, 0.06, 8, st.gold, rgb(0xd9a830), 0, 1.92, 0);
  b.blade(0.11, 0.03, 0.6, 0.24, 0.62, st.steel, blade, 0, 1.95, 0);
  b.cyl(0.05, 0, 0.22, 6, st.cloth, red, 0, 1.8, 0);
  grip(0.036, 0, 0.3, 8, 0, 0.05, 0);
  b.cyl(0.03, 0, 0.12, 6, st.steel, blade, 0, -0.16, 0);
  b.bone_(A.spear); b.cyl(0.05, 0.05, 0.02, 8, st.gem, C.white, 0, 1.86, 0);

  b.bone_(W.bow);
  b.push(0, 0, 0, -0.75);
  const zOf = t => -0.17 * (1 - t * t) + 0.02 * Math.abs(t) ** 4, N = 16;
  for (let i = 0; i < N; i++) {
    const t0 = -1 + 2 * i / N, t1 = -1 + 2 * (i + 1) / N, y0 = 0.52 * t0, y1 = 0.52 * t1, z0 = zOf(t0), z1 = zOf(t1);
    b.push(0, (y0 + y1) / 2, (z0 + z1) / 2, 0, 0, Math.atan2(z1 - z0, y1 - y0));
    b.cyl(0.03, 0.03, Math.hypot(y1 - y0, z1 - z0) + 0.004, 5, st.wood, C.wood, 0, 0, 0); b.pop();
  }
  grip(0.03, -0.09, 0.09, 4, 0, 0, -0.17);
  for (const y of [0.52, -0.52]) ball(0.044, st.gold, C.brass, 0, y, zOf(1));
  b.cyl(0.009, 0.009, 1.04, 3, st.cloth, C.string, 0, 0, zOf(1));
  b.bone_(A.bow); b.cyl(0.034, 0.034, 0.02, 8, st.gem, C.white, 0, 0.1, -0.17);
  b.pop();

  b.bone_(HELD_BONE.shield);                                                              // the round shield: face -z, planks and strap behind
  b.push(0, 0, 0, 0, 0, -Math.PI / 2);
  b.cyl(0.3, 0.3, 0.05, 16, st.wood, C.wood, 0, -0.025, 0);
  b.ring(0.288, 0.03, 20, 5, st.steel, C.steel, 0, -0.02, 0, true);
  ball(0.17, st.steel, C.steel, 0, 0.055, 0, 0.094);
  for (const x of [-0.09, 0.09]) b.box(0.03, 0.05, 0.05, st.steel, C.steel, x, -0.065, 0.02);
  b.box(0.56, 0.012, 0.045, st.iron, C.dark, 0, 0.058, 0); b.box(0.045, 0.012, 0.56, st.iron, C.dark, 0, 0.058, 0);
  for (const z of [0.15, -0.15]) b.box(0.24, 0.026, 0.06, st.leather, C.leather, 0, -0.07, z);
  b.cyl(0.017, 0.017, 0.2, 6, st.leather, C.leather, 0, -0.085, 0.02, 0, Math.PI / 2);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ball(0.036, st.gold, C.brass, Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.2); }
  b.bone_(HELD_BONE.face); b.cyl(0.09, 0.285, 0.06, 16, st.face, C.white, 0, 0.03, 0);
  b.pop();

  b.bone_(HELD_BONE.wand);                                                                // a wand: shaft, grip, brass bands; the crystal and halo are the wand's colour by tint
  b.cyl(0.008, 0.014, 0.55, 7, st.wood, C.wood, 0, 0.22, 0);
  grip(0.018, -0.06, 0.1, 3);
  b.cyl(0.02, 0.02, 0.022, 8, st.gold, C.brass, 0, -0.07, 0); b.cyl(0.017, 0.017, 0.014, 8, st.gold, C.brass, 0, 0.12, 0); b.cyl(0.026, 0, 0.06, 6, st.gold, C.brass, 0, 0.5, 0);
  b.bone_(HELD_BONE.crystal); ball(0.06, st.glow, C.white, 0, 0.55, 0, 0.108);
  b.bone_(HELD_BONE.halo); b.alpha_(0.16); ball(0.108, st.glow, C.white, 0, 0.55, 0, 0.156); b.alpha_(1);
  b.held = false; b.bone_(0);
}
