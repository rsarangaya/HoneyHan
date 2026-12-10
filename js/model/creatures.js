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
