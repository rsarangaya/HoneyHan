// ============================================================================
//  THEME DRESSING
// ----------------------------------------------------------------------------
//  The decor and door looks of the seven stage themes and the Final Chamber,
//  ported from the upgrades branch's js/props.js as batch instructions.
//
//  Reforged has one opaque material, so what upgrades drew see-through (water,
//  ice, moonlight, shade, window light) is drawn here as solid shapes.
//
//  A decor recipe is  (b, d, k)  with the cursor already on the tile, facing
//  into the room (+z) with the wall at -z.
// ============================================================================

// emissive "this is its own light" surface. e: 0..1
const glowSt = e => surf('flat', e);

// A cylinder that can also lean forward or back (Batch.cyl only turns on y and z).
function tcyl(b, rt, rb, h, seg, st, col, x, y, z, rx = 0, rz = 0, ry = 0) {
  b.push(x, y, z, ry, rz, rx);
  b.cyl(rt, rb, h, seg, st, col, 0, 0, 0);
  b.pop();
}

const BARREL_PTS = [[0, 0], [0.3, 0], [0.35, 0.12], [0.4, 0.4], [0.4, 0.55], [0.35, 0.83], [0.3, 0.95], [0, 0.95]];

const THEME_DECOR = {
  // ---- Jungle ----
  brush(b, d, { st, rng }) {
    const g = [rgb(0x2f6a22), rgb(0x3f7a2a), rgb(0x24561c)];
    for (let i = 0; i < 30; i++) {
      const h = 0.9 + rng() * 0.7;
      b.box(0.14, h, 0.03, st.cloth, g[i % 3], (rng() - 0.5) * 2.5, h / 2, (rng() - 0.5) * 2.5, rng() * 3, (rng() - 0.5) * 0.35);
    }
    for (let i = 0; i < 4; i++) b.ell(0.8, 0.55, 0.8, st.cloth, g[i % 3], (rng() - 0.5) * 2, 0.2, (rng() - 0.5) * 2);
  },
  fern(b, d, { st, rng }) {
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7 + rng() * 0.3;
      b.box(0.1, 0.55, 0.02, st.cloth, rgb(i % 2 ? 0x2f7424 : 0x3f8a30), Math.sin(a) * 0.25, 0.25, Math.cos(a) * 0.25, a, 0.9);
    }
  },
  vines(b, d, { st, rng, top }) {
    for (let i = 0; i < 5; i++) {
      const len = 1.2 + rng() * 1.8, x = (rng() - 0.5) * 2.2, z = (rng() - 0.5) * 2.2;
      b.cyl(0.025, 0.03, len, 5, st.cloth, rgb(i % 2 ? 0x3f7a2a : 0x2f6a22), x, top - len / 2, z);
      for (let k = 0; k < 3; k++) b.box(0.2, 0.05, 0.1, st.cloth, rgb((i + k) % 2 ? 0x3f7a2a : 0x2f6a22), x + 0.06, top - rng() * len, z, rng() * 3);
    }
  },
  glowmoss(b, d, { st, rng }) {
    for (let i = 0; i < 3; i++) {
      const r = 0.4 * (0.5 + rng() * 0.8);
      b.disc(r, r, glowSt(0.35), rgb(0x3ad868), (rng() - 0.5) * 1.6, 0.016 + i * 0.001, (rng() - 0.5) * 1.6, 0, 9, 0.25, rng);
    }
    for (let i = 0; i < 4; i++) {
      const x = (rng() - 0.5) * 1.6, z = (rng() - 0.5) * 1.6;
      b.cyl(0.02, 0.03, 0.12, 5, st.cloth, rgb(0xd8f0d0), x, 0.06, z);
      b.box(0.12, 0.05, 0.12, st.flameWarm, rgb(0x7affa0), x, 0.14, z);
    }
  },
  hammock(b, d, { st }) {
    for (const s of [-1, 1]) {
      b.cyl(0.05, 0.06, 1.5, 6, st.plank, rgb(0x5a3e24), s * 0.85, 0.75, 0);
      b.cyl(0.01, 0.01, 0.4, 4, st.cloth, rgb(0x3a2a18), s * 0.75, 0.95, 0, 0, s * 0.5);
    }
    b.ell(1.6, 0.12, 0.5, st.cloth, rgb(0x8a6a3a), 0, 0.75, 0);
    b.ell(0.4, 0.1, 0.34, st.cloth, rgb(0xc8b890), -0.45, 0.82, 0);
  },
  log(b, d, { st, rng }) {
    b.cyl(0.38, 0.42, 2.3, 10, st.plank, rgb(0x5a3e24), 0, 0.4, 0, 0, Math.PI / 2);
    b.ell(1.6, 0.2, 0.5, st.cloth, rgb(0x3f7a2a), 0, 0.78, 0);
    for (const s of [-1, 1]) b.cyl(0.3, 0.3, 0.05, 10, st.plank, rgb(0x7a5a38), s * 1.15, 0.4, 0, 0, Math.PI / 2);
    for (let i = 0; i < 3; i++) b.ell(0.3, 0.15, 0.3, st.clay, rgb(0xb8a070), (rng() - 0.5) * 1.4, 0.8, 0.3);
  },
  idol(b, d, { st }) {
    const stone = rgb(0x6a6a5c), moss = rgb(0x3f7a2a);
    b.lathe([[0, 0], [0.42, 0], [0.38, 0.1], [0.34, 0.3], [0, 0.3]], 10, st.stone, stone);
    b.box(0.6, 0.8, 0.5, st.stone, stone, 0, 0.7, 0);
    b.box(0.7, 0.55, 0.55, st.stone, stone, 0, 1.38, 0);
    for (const s of [-1, 1]) {
      b.ell(0.1, 0.08, 0.06, st.flameHot, rgb(0x7aff60), s * 0.16, 1.45, 0.29);
      b.box(0.14, 0.4, 0.1, st.stone, stone, s * 0.38, 0.75, 0.1);
    }
    b.box(0.3, 0.06, 0.08, st.flat, rgb(0x1a1a16), 0, 1.25, 0.29);
    b.ell(0.5, 0.15, 0.4, st.cloth, moss, 0, 1.68, 0);
    b.ell(0.2, 0.3, 0.1, st.cloth, moss, 0.25, 0.7, 0.28);
  },

  // ---- Frozen Chapel ----
  pew(b, d, { st }) {
    const wood = rgb(0x5a5e6c), frost = rgb(0xdce8f4);
    b.box(1.7, 0.08, 0.45, st.plank, wood, 0, 0.45, 0.1);
    b.box(1.7, 0.55, 0.07, st.plank, wood, 0, 0.8, -0.1);
    for (const s of [-1, 1]) b.box(0.08, 0.95, 0.55, st.plank, wood, s * 0.85, 0.47, 0);
    b.box(1.7, 0.03, 0.4, st.glass, frost, 0, 0.5, 0.1);
    b.box(1.6, 0.03, 0.07, st.glass, frost, 0, 1.09, -0.1);
  },
  brokenaltar(b, d, { st, rng }) {
    const stone = rgb(0x8a929e), frost = rgb(0xdce8f4);
    b.box(1.5, 0.85, 0.8, st.stone, stone, 0, 0.43, 0);
    b.box(1.0, 0.1, 0.9, st.slab, stone, -0.3, 0.9, 0, 0, 0.18);
    b.box(0.7, 0.1, 0.9, st.slab, stone, 0.55, 0.15, 0.7, 0.6);
    for (let i = 0; i < 4; i++) b.ell(0.25 + rng() * 0.2, 0.15, 0.25, st.rock, stone, (rng() - 0.5) * 1.8, 0.07, 0.6 + rng() * 0.4);
    b.ell(1.2, 0.12, 0.7, st.glass, frost, 0, 0.9, 0);
    b.ell(0.12, 0.3, 0.12, st.flameWarm, rgb(0xaee4ff), 0.2, 1.1, 0);
  },
  candlestand(b, d, { st, P, candle }) {
    b.cyl(0.03, 0.05, 1.4, 6, st.iron, P.iron, 0, 0.7, 0);
    b.lathe([[0, 0], [0.22, 0], [0.12, 0.08], [0.03, 0.14], [0, 0.14]], 8, st.iron, P.iron);
    b.ring(0.17, 0.02, 14, 4, st.iron, P.iron, 0, 1.4, 0);
    for (let i = 0; i < 3; i++) candle(Math.sin(i * 2.1) * 0.14, 1.42, Math.cos(i * 2.1) * 0.14, 0.2, 0.9);
  },
  icicles(b, d, { st, rng, top }) {
    b.alpha_(0.75);   // upgrades: icicle opacity 0.75
    for (let i = 0; i < 7; i++) {
      const len = 0.4 + rng() * 0.9, r = 0.07 * (0.6 + rng() * 0.8);
      b.cyl(r, 0.002, len, 5, st.glass, rgb(0xcfeaff), (rng() - 0.5) * 2.4, top - len / 2, (rng() - 0.5) * 2.4);
    }
    b.alpha_(1);
  },
  snowdrift(b, d, { st, rng }) {
    for (let i = 0; i < 3; i++)
      b.ell(1.0 + rng() * 0.8, 0.22 + rng() * 0.15, 0.8 + rng() * 0.6, st.cloth, rgb(0xe8f0f8), (rng() - 0.5) * 1.2, 0.04, (rng() - 0.5) * 1.2, rng() * 3);
  },
  shaft(b, d, { st, P }) {
    b.box(1.0, 1.9, 0.06, glowSt(0.15), rgb(0x9fc4e8), 0, 1.9, 0.02);
    for (const x of [-0.55, 0.55]) b.box(0.1, 2.1, 0.1, st.iron, P.iron, x, 1.9, 0.03);
    for (const y of [2.9, 0.95]) b.box(1.2, 0.1, 0.1, st.iron, P.iron, 0, y, 0.03);
    b.box(0.06, 1.9, 0.08, st.iron, P.iron, 0, 1.9, 0.03);
    // upgrades also draws a 0.08 light-shaft beam here. Skipped on purpose: at 0.08 the dither keeps about 1 pixel in 12, which reads as a column of dots, not light (see KNOWN-GAPS).
  },
  ice(b, d, { st, rng }) {
    for (let i = 0, n = 3 + (rng() < 0.4 ? 1 : 0); i < n; i++) {
      const sx = i < 3 ? 0.55 + rng() * 0.5 : 0.16 + rng() * 0.1, sz = sx * (0.55 + rng() * 0.5);
      const spread = i < 3 ? 1.3 : 2.2, x = (rng() - 0.5) * spread, z = (rng() - 0.5) * spread, yaw = rng() * 6.28;
      b.alpha_(0.58);   // upgrades: shard 0.58, bright edge 0.8
      b.disc(sx, sz, st.glass, rgb(0xa0d4f2), x, 0.014 + i * 0.002, z, yaw, 11, 0.45, rng);
      b.alpha_(0.8);
      b.box(sx * 1.2, 0.002, 0.014, glowSt(0.2), rgb(0xeaf8ff), x, 0.017 + i * 0.002, z, yaw);
      b.alpha_(1);
    }
  },

  // ---- Mushroom Cellar ----
  winerack(b, d, { st, rng }) {
    const frame = rgb(0x4a3220), glass = [rgb(0x2a4a3a), rgb(0x3a2a5a), rgb(0x2a3a4a), rgb(0x4a2a3a)];
    b.box(1.9, 2.1, 0.5, st.plank, rgb(0x1c1210), 0, 1.05, 0);
    for (let i = 0; i <= 5; i++) b.box(0.05, 2.1, 0.52, st.plank, frame, -0.85 + i * 0.34, 1.05, 0);
    for (let j = 0; j <= 4; j++) b.box(1.9, 0.05, 0.52, st.plank, frame, 0, 0.1 + j * 0.5, 0);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++)
      if (rng() > 0.15) tcyl(b, 0.1, 0.1, 0.1, 8, st.glass, glass[(i + j) % 4], -0.68 + i * 0.34, 0.35 + j * 0.5, 0.26, Math.PI / 2);
  },
  mushroom(b, d, { st, rng }) {
    const cap = [rgb(0x7a4a9a), rgb(0x5a3a8a)], stem = rgb(0xd8d0f0);
    b.cyl(0.28, 0.4, 1.8, 10, st.cloth, stem, 0, 0.9, 0);
    b.ell(2.3, 0.9, 2.3, st.clay, cap[0], 0, 2.1, 0);
    b.ell(1.9, 0.5, 1.9, st.clay, cap[1], 0, 1.8, 0);
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + rng(), r = 0.5 + rng() * 0.5;
      b.ell(0.22, 0.1, 0.22, st.flameWarm, rgb(0x6affd0), Math.cos(a) * r, 2.45 - r * 0.12, Math.sin(a) * r);
    }
    for (let i = 0; i < 3; i++) {
      const x = (rng() - 0.5) * 1.4, z = 0.5 + rng() * 0.4;
      b.cyl(0.03, 0.04, 0.2, 6, st.cloth, stem, x, 0.1, z);
      b.ell(0.2, 0.1, 0.2, st.clay, cap[i % 2], x, 0.22, z);
    }
  },
  stalactites(b, d, { st, rng, top }) {
    for (let i = 0; i < 8; i++) {
      const len = 0.5 + rng() * 1.2, r = 0.12 * (0.6 + rng() * 0.9);
      b.cyl(r, 0.002, len, 6, st.rock, rgb(0x5a5468), (rng() - 0.5) * 2.4, top - len / 2, (rng() - 0.5) * 2.4);
    }
  },
  dark(b, d, { st, rng }) { b.alpha_(0.5).disc(1.5, 1.5, st.cloth, rgb(0x030305), 0, 0.018, 0, 0, 20, 0.15, rng).alpha_(1); },   // upgrades: 0.5

  // ---- Clockwork Library ----
  ladder(b, d, { st }) {
    const wood = rgb(0x6a4a2a);
    b.push(0, 0, 0.45, 0, 0, -0.18);
    for (const s of [-1, 1]) b.box(0.07, 3.1, 0.07, st.plank, wood, s * 0.32, 1.55, 0);
    for (let i = 0; i < 9; i++) b.box(0.64, 0.05, 0.05, st.plank, wood, 0, 0.3 + i * 0.31, 0);
    b.box(0.8, 0.04, 0.06, st.gold, rgb(0xb8923a), 0, 3.05, 0.04);
    b.pop();
  },
  orrery(b, d, { st, rng }) {
    const brass = rgb(0xb8923a);
    b.lathe([[0, 0], [0.55, 0], [0.45, 0.1], [0.2, 0.2], [0.12, 0.9], [0, 0.9]], 14, st.plank, rgb(0x3a2a1c));
    b.cyl(0.025, 0.025, 0.4, 6, st.gold, brass, 0, 1.05, 0);
    b.ell(0.3, 0.3, 0.3, st.flameWarm, rgb(0xffd070), 0, 1.35, 0);
    for (const [R, tilt, c] of [[0.5, 0.2, 0xc8c8d0], [0.8, -0.35, 0xb8923a], [1.1, 0.5, 0x6a9ac8]]) {
      const a = rng() * 6.28;
      b.push(0, 1.35, 0, 0, tilt, tilt);
      b.ring(R, 0.015, 28, 4, st.gold, brass);
      b.ell(0.13, 0.13, 0.13, st.metal, rgb(c), Math.cos(a) * R, 0, Math.sin(a) * R);
      b.pop();
    }
  },
  clock(b, d, { st }) {
    const wood = rgb(0x3a2418), brass = rgb(0xb8923a), black = rgb(0x1a1410);
    b.box(0.7, 0.3, 0.5, st.plank, wood, 0, 0.15, 0);
    b.box(0.5, 1.5, 0.4, st.plank, wood, 0, 1.05, 0);
    b.box(0.7, 0.6, 0.5, st.plank, wood, 0, 2.1, 0);
    b.box(0.6, 0.1, 0.55, st.plank, wood, 0, 2.5, 0);
    tcyl(b, 0.22, 0.22, 0.03, 20, st.paper, rgb(0xe6dcc0), 0, 2.1, 0.26, Math.PI / 2);
    b.box(0.03, 0.18, 0.02, st.flat, black, 0, 2.18, 0.285);
    b.box(0.12, 0.03, 0.02, st.flat, black, 0.05, 2.1, 0.285);
    b.box(0.3, 1.0, 0.02, st.flat, black, 0, 1.1, 0.205);
    b.cyl(0.012, 0.012, 0.9, 5, st.gold, brass, 0, 1.2, 0.22);
    tcyl(b, 0.09, 0.09, 0.02, 12, st.gold, brass, 0, 0.75, 0.23, Math.PI / 2);
  },
  scrolltable(b, d, { st, P, rng }) {
    b.box(1.7, 0.1, 0.95, st.plank, P.wood, 0, 0.85, 0);
    for (const x of [-0.75, 0.75]) for (const z of [-0.35, 0.35]) b.lathe([[0, 0], [0.06, 0], [0.045, 0.2], [0.055, 0.8], [0, 0.8]], 8, st.plank, P.wood2, x, 0, z);
    b.box(0.7, 0.01, 0.5, st.paper, rgb(0xd8c898), 0.25, 0.91, 0.05, rng() * 0.6);
    for (let i = 0; i < 4; i++) {
      const len = 0.45 + rng() * 0.3;
      b.cyl(0.05, 0.05, len, 8, st.paper, rgb(0xe6dcb8), -0.6 + i * 0.12 + (rng() - 0.5) * 0.1, 0.96, -0.15 + (rng() - 0.5) * 0.3, rng() * 3, Math.PI / 2);
    }
    b.lathe([[0, 0], [0.05, 0], [0.065, 0.13], [0, 0.12]], 8, st.glass, rgb(0x1a1a22), -0.3, 0.9, 0.3);
  },
  globe(b, d, { st, rng }) {
    const brass = rgb(0xb8923a);
    b.lathe([[0, 0], [0.3, 0], [0.2, 0.1], [0.08, 0.2], [0.08, 0.8], [0, 0.8]], 12, st.plank, rgb(0x3a2418));
    b.ell(0.7, 0.7, 0.7, st.glass, rgb(0x2a5a8a), 0, 1.15, 0);
    for (let i = 0; i < 4; i++) {
      const a = rng() * 6.28, e = (rng() - 0.5) * 1.6;
      b.ell(0.22, 0.14, 0.22, st.clay, rgb(0x4a8a4a), Math.cos(a) * Math.cos(e) * 0.31, 1.15 + Math.sin(e) * 0.31, Math.sin(a) * Math.cos(e) * 0.31);
    }
    b.ring(0.42, 0.02, 24, 4, st.gold, brass, 0, 1.15, 0, false);
    b.cyl(0.015, 0.015, 0.95, 5, st.gold, brass, -0.08, 1.15, 0, 0, 0.4);
  },

  // ---- Goblin Market ----
  stall(b, d, { st }) {
    const wood = rgb(0x6a4a2a), cloth = [rgb(0xa83a2a), rgb(0xe8dcc0)], fruit = [rgb(0xc84a2a), rgb(0xd8a030), rgb(0x6a9a3a)];
    for (const x of [-0.9, 0.9]) for (const z of [-0.45, 0.45]) b.cyl(0.04, 0.05, 2.3, 6, st.plank, wood, x, 1.15, z);
    b.box(1.9, 0.08, 0.95, st.plank, wood, 0, 0.85, 0.05);
    b.box(1.9, 0.5, 0.06, st.plank, rgb(0x8a6a3a), 0, 0.58, 0.5);
    for (let i = 0; i < 6; i++) {
      b.box(0.34, 0.04, 1.3, st.cloth, cloth[i % 2], -0.85 + i * 0.34, 2.4, 0, 0, 0, 0.2);
      b.box(0.34, 0.2, 0.03, st.cloth, cloth[i % 2], -0.85 + i * 0.34, 2.2, 0.64);
    }
    for (let i = 0; i < 9; i++) b.ell(0.2, 0.18, 0.2, st.clay, fruit[i % 3], -0.7 + (i % 5) * 0.2 + (i > 4 ? 0.1 : 0), i > 4 ? 1.1 : 0.97, 0.05 + (i % 2) * 0.12);
    b.ell(0.5, 0.5, 0.4, st.cloth, rgb(0xa08a5a), -0.55, 0.28, 0.75);
    b.box(0.14, 0.2, 0.14, st.flameWarm, rgb(0xffb050), 0.8, 2.05, 0.1);
  },
  awning(b, d, { st }) {
    const cloth = [rgb(0xa83a2a), rgb(0xe8dcc0)];
    for (let i = 0; i < 5; i++) {
      b.box(0.5, 0.04, 1.15, st.cloth, cloth[i % 2], -1 + i * 0.5, 2.5, 0.5, 0, 0, 0.5);
      b.box(0.5, 0.2, 0.03, st.cloth, cloth[i % 2], -1 + i * 0.5, 2.12, 1.0);
    }
  },
  festoon(b, d, { st, P, top }) {
    const cloth = [rgb(0xa83a2a), rgb(0xe8dcc0), rgb(0x2a6a4a), rgb(0xc8a030)];
    b.cyl(0.01, 0.01, 3.0, 4, st.iron, P.iron, 0, top - 0.6, 0, 0, Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const x = -1.3 + i * 0.37, sag = 0.12 * Math.sin((x + 1.5) / 3 * Math.PI);
      b.box(0.2, 0.26, 0.02, st.cloth, cloth[i % 4], x, top - 0.8 - sag, 0, 0, 0.1);
      if (i % 3 === 1) b.box(0.1, 0.12, 0.1, st.flameWarm, rgb(0xffc060), x + 0.18, top - 0.72 - sag, 0);
    }
  },
  crowd(b, d, { st, rng }) {
    b.disc(1.35, 1.35, st.straw, rgb(0x8a7440), 0, 0.014, 0, 0, 18, 0.2, rng);
    for (let i = 0; i < 14; i++) b.disc(0.06, 0.1, st.leather, rgb(0x3a2c1c), (rng() - 0.5) * 2.2, 0.03, (rng() - 0.5) * 2.2, rng() * 3, 7);
    for (let i = 0; i < 3; i++) b.disc(0.035, 0.035, st.gold, rgb(0xe8c860), (rng() - 0.5) * 1.6, 0.035, (rng() - 0.5) * 1.6, 0, 8);
  },
  bell(b, d, { st }) {
    b.box(2.2, 0.012, 0.012, st.metal, rgb(0x777777), 0, 0.14, 0);
    for (const x of [-1.1, 1.1]) b.box(0.05, 0.16, 0.05, st.plank, rgb(0x4a3a22), x, 0.08, 0);
    b.cyl(0.02, 0.09, 0.14, 10, st.gold, rgb(0xd8a030), 0, 0.07, 0);
  },
  counter(b, d, { st, P, candle }) {
    b.box(2.0, 0.95, 0.75, st.plank, P.wood, 0, 0.475, 0);
    b.box(2.1, 0.08, 0.85, st.plank, P.wood2, 0, 0.99, 0);
    b.box(1.9, 0.05, 0.05, st.plank, rgb(0x2a1c10), 0, 0.2, 0.38);
    for (let i = 0; i < 4; i++) b.cyl(0.07, 0.07, 0.025 + i * 0.012, 10, st.gold, rgb(0xe8c860), -0.7 + (i % 2) * 0.12, 1.05 + i * 0.01, 0.18 - (i >> 1) * 0.1);
    b.box(0.5, 0.03, 0.05, st.iron, P.iron, 0.25, 1.35, 0.1);
    b.cyl(0.012, 0.012, 0.3, 5, st.iron, P.iron, 0.25, 1.2, 0.1);
    for (const x of [0.02, 0.5]) b.cyl(0.17, 0.17, 0.02, 14, st.steel, P.steel, x, 1.07, 0.12);
    for (const x of [-0.1, 0.75]) b.box(0.22, 0.2, 0.22, st.plank, rgb(0x6a4a2a), x, 1.13, -0.15);
    candle(-0.95, 1.03, -0.25, 0.16);
  },

  // ---- Sunken Tavern ----
  puddle(b, d, { st, rng }) {
    for (let p = 0, n = rng() < 0.55 ? 2 : 1; p < n; p++) {
      const sx = p ? 0.5 + rng() * 0.35 : 0.95 + rng() * 0.45, sz = sx * (0.6 + rng() * 0.4), yaw = rng() * 6.28;
      const x = (rng() - 0.5) * (p ? 1.8 : 0.5), z = (rng() - 0.5) * (p ? 1.8 : 0.5), y = 0.012 + p * 0.003;
      // upgrades stacks rim 0.55, body 0.6 and a pale middle 0.2; the dither keeps the same pixels for both discs, so the middle carries the stacked value
      b.alpha_(0.6).disc(sx, sz, st.glass, rgb(0x16303f), x, y, z, yaw, 22, 0.28, rng);
      b.alpha_(0.4).disc(sx * 0.45, sz * 0.4, st.glass, rgb(0x3f6c84), x + (rng() - 0.5) * 0.2 * sx, y + 0.001, z, yaw, 14, 0.2, rng).alpha_(1);
    }
  },
  keg(b, d, { st, P }) {
    const wood = rgb(0x6a4426);
    b.lathe(BARREL_PTS.map(([r, h]) => [r * 1.15, h * 1.2]), 12, st.plank, wood, -0.45, 0, -0.1);
    for (const [y, r] of [[0.25, 0.4], [0.9, 0.42]]) b.ring(r, 0.025, 16, 4, st.iron, P.iron, -0.45, y, -0.1);
    tcyl(b, 0.4, 0.4, 0.95, 12, st.plank, wood, 0.5, 0.42, 0.1, Math.PI / 2);
    for (const z of [-0.25, 0.45]) tcyl(b, 0.415, 0.415, 0.05, 12, st.iron, P.iron, 0.5, 0.42, 0.1 + z * 0.9, Math.PI / 2);
    tcyl(b, 0.03, 0.03, 0.2, 6, st.gold, P.gold, 0.5, 0.35, 0.65, Math.PI / 2);
  },
  lantern(b, d, { st, P, top }) {
    b.cyl(0.012, 0.012, 0.9, 5, st.iron, P.iron, 0, top - 0.45, 0);
    b.box(0.26, 0.04, 0.26, st.iron, P.iron, 0, top - 0.95, 0);
    b.box(0.2, 0.3, 0.2, st.flameWarm, rgb(0xffb050), 0, top - 1.12, 0);
    b.box(0.28, 0.04, 0.28, st.iron, P.iron, 0, top - 1.3, 0);
  },

  // ---- Moonlit Orchard ----
  appletree(b, d, { st, rng }) {
    const leaf = [rgb(0x2f5a34), rgb(0x386a3a), rgb(0x27502e)];
    b.cyl(0.17, 0.26, 1.9, 8, st.plank, rgb(0x4a3422), 0, 0.95, 0);
    for (const [x, y, z, s] of [[0, 2.5, 0, 2.3], [0.55, 2.3, 0.2, 1.5], [-0.5, 2.35, -0.3, 1.6], [0.1, 2.9, -0.2, 1.4]])
      b.ell(s, s * 0.8, s, st.cloth, leaf[Math.floor(rng() * 3)], x, y, z, rng() * 3);
    for (let i = 0; i < 7; i++) {
      const a = rng() * 6.28;
      b.ell(0.14, 0.14, 0.14, st.clay, rgb(0xb02a2a), Math.cos(a) * 1.0, 2.0 + rng() * 0.5, Math.sin(a) * 1.0, 0, 3, 6);
    }
  },
  hedge(b, d, { st, rng }) {
    const g = [rgb(0x2f5a2e), rgb(0x386a36)];
    for (let i = 0; i < 5; i++) b.ell(0.85, 0.7 + (i % 2) * 0.12, 0.8, st.cloth, g[i % 2], -0.95 + i * 0.475, 0.5 + (i % 2) * 0.06, (rng() - 0.5) * 0.12);
    for (let i = 0; i < 4; i++) b.ell(0.7, 0.5, 0.65, st.cloth, g[(i + 1) % 2], -0.7 + i * 0.47, 0.95, (rng() - 0.5) * 0.1);
  },
  well(b, d, { st, P }) {
    b.lathe([[0.75, 0], [0.75, 0.8], [0.6, 0.8], [0.6, 0.55]], 14, st.stone, P.stone);
    b.disc(0.6, 0.6, st.glass, rgb(0x1a3a52), 0, 0.6, 0, 0, 14);
    for (const s of [-1, 1]) b.box(0.1, 1.7, 0.1, st.plank, P.wood, s * 0.65, 1.5, 0);
    for (const t of [0.12, -0.12]) b.box(1.6, 0.1, 0.5, st.plank, rgb(0x4a3220), 0, 2.4, 0, 0, t);
    b.cyl(0.12, 0.1, 0.2, 8, st.plank, P.wood2, 0.2, 1.1, 0);
  },
  fruit(b, d, { st, rng }) {
    for (let i = 0; i < 5; i++) b.ell(0.15, 0.13, 0.15, st.clay, rgb(i % 2 ? 0xb02a2a : 0xc8b030), (rng() - 0.5) * 2.2, 0.07, (rng() - 0.5) * 2.2, 0, 3, 6);
  },
  fireflies(b, d, { rng }) {
    for (let i = 0; i < 7; i++) b.box(0.05, 0.05, 0.05, glowSt(1), rgb(0xd8ff70), (rng() - 0.5) * 2.4, 0.5 + rng() * 1.6, (rng() - 0.5) * 2.4);
  },
  moon(b, d, { rng }) {
    // upgrades: two pale blue discs (r 1.5 and 0.9) at opacity 0.22 each; the inner one carries the stacked 0.4
    b.alpha_(0.22).disc(1.5, 1.5, glowSt(0.12), rgb(0xb4c8ff), 0, 0.016, 0, 0, 28);
    b.alpha_(0.4).disc(0.9, 0.9, glowSt(0.12), rgb(0xb4c8ff), 0, 0.017, 0, 0, 20, 0.25, rng).alpha_(1);
  },
  shade(b, d, { st, rng }) { b.alpha_(0.5).disc(1.5, 1.5, st.cloth, rgb(0x04080a), 0, 0.018, 0, 0, 20, 0.2, rng).alpha_(1); },   // upgrades: 0.5
  glowcap(b, d, { st, rng }) {
    for (let i = 0; i < 5; i++) {
      const x = (rng() - 0.5) * 2, z = (rng() - 0.5) * 2, h = 0.25 + rng() * 0.35;
      b.cyl(0.04, 0.05, h, 6, st.cloth, rgb(0xd8d0f0), x, h / 2, z);
      b.cyl(0.02, 0.2 + rng() * 0.1, 0.1, 8, st.flameWarm, rgb(0x6affc0), x, h + 0.04, z);
    }
  },

  // ---- Final Chamber ----
  rpillar(b) {
    const st = styles(), H = WALL_H, stone = rgb(0x3a2e4c), dark = rgb(0x2a2038), lit = rgb(0xa060ff);
    b.box(1.5, 0.45, 1.5, st.slab, stone, 0, 0.225, 0);
    b.box(1.25, 0.2, 1.25, st.slab, dark, 0, 0.55, 0);
    b.cyl(0.5, 0.58, H - 1.5, 14, st.stone, dark, 0, 0.65 + (H - 1.5) / 2, 0);
    for (const y of [1.5, 3.4, H * 0.55]) b.cyl(0.62, 0.62, 0.12, 14, st.flameWarm, lit, 0, y, 0);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.4;
      b.box(0.07, 2.4, 0.05, st.flameWarm, lit, Math.sin(a) * 0.56, 2.5, Math.cos(a) * 0.56, a);
    }
    b.box(1.5, 0.4, 1.5, st.slab, stone, 0, H - 0.2, 0);
  },
  dais(b) {
    const st = styles();
    for (const [r, h, c] of [[6.9, 0.06, 0x2a2036], [6.0, 0.12, 0x352844], [5.0, 0.18, 0x1e1630]])
      b.cyl(r, r + 0.1, h, 48, st.slab, rgb(c), 0, h / 2, 0);
    for (const [r0, r1, y] of [[5.9, 6.2, 0.125], [4.9, 5.1, 0.185]]) b.disc(r1, r1, glowSt(0.5), rgb(0xb070ff), 0, y, 0, 0, 64, 0, null, r0);
  },
  runes(b) {
    const lit = glowSt(0.5);
    for (const [r0, r1, c] of [[20.4, 21.0, 0x9a5aff], [18.6, 18.9, 0x6a3ab8], [12.0, 12.3, 0x9a5aff], [9.0, 9.15, 0x6a3ab8]])
      b.disc(r1, r1, lit, rgb(c), 0, 0.022, 0, 0, 96, 0, null, r0);
    const bar = (len, wid, c, a, rad, rot) => b.plate(len, wid, lit, rgb(c), Math.cos(a) * rad, 0.024, Math.sin(a) * rad, rot || 1e-6);
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; bar(9.2, 0.2, 0x6a3ab8, a, 13.8, -a); }
    for (let i = 0; i < 48; i++) { const a = i * Math.PI / 24 + 0.03; bar(i % 2 ? 0.9 : 0.4, 0.12, 0xd8b0ff, a, 19.7, -a); }
    for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) {
      const a = (i * 120 + k * 60) * Math.PI / 180;
      bar(27.7, 0.22, 0xb070ff, a, 8, -(a + Math.PI / 2));
    }
  },
};

// The rune circle's two mist rings (upgrades: r 12 to 22 at 0.35 m and r 5 to 14 at 0.9 m, violet 0.3 0.12 0.5 in the middle fading to nothing at both edges).
// Upgrades blends them additively; here each ring is 8 concentric bands whose see-through share (Batch.alpha_) is a triangle across the ring, so the
// screen-door dither fades the edges out; the whole mesh's opacity (uOpacity) is pulsed by js/game/mechanics.js (updateRunes). Drawn at the origin of `b`.
const MIST_RINGS = [[12, 22, 0.35], [5, 14, 0.9]], MIST_BANDS = 8;
function drawRuneMist(b) {
  const st = glowSt(0.5), col = rgb(0x4d1f80);
  for (const [r0, r1, y] of MIST_RINGS) for (let j = 0; j < MIST_BANDS; j++) {
    const u = (j + 0.5) / MIST_BANDS;
    b.alpha_(1 - Math.abs(2 * u - 1)).disc(r0 + (r1 - r0) * (j + 1) / MIST_BANDS, r0 + (r1 - r0) * (j + 1) / MIST_BANDS, st, col, 0, y, 0, 0, 72, 0, null, r0 + (r1 - r0) * j / MIST_BANDS);
  }
  b.alpha_(1);
}

// ---------------------------------------------------------------------------
//  The open sky (theme.sky: 'night' = Orchard and the Final Chamber, 'day' = Jungle)
// ---------------------------------------------------------------------------
// Upgrades paints a 512 px canvas (gradient, haze, stars, moon or sun, leaf clumps) onto a 60 m hemisphere that follows the camera. Here the same sky is vertex colour on a
// hemisphere of the same size (ring colours are the canvas gradient's stops) plus flat patches laid on it: stars, the moon and its glow, the sun and its glow, and leaf clumps
// (upgrades' random blobs, same seeds of idea, not the same pixels). It is geometry on ONE bone of the floor's batch; that bone's tint alpha is -1 (the shader draws it unlit and
// unfogged) and main.js moves the bone to the camera every frame. Glows are see-through by the dither. Thin cloud streaks and the moon's small crater are left out.
const SKY_R = 60;
function drawSky(b, kind, ceilHex) {
  const st = surf('flat'), rng = makeRng(kind === 'day' ? 4021 : 1913), lerp = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
  const stops = kind === 'day' ? [[0, rgb(0x5f9a86)], [0.7, rgb(0xa9cf9a)], [1, rgb(0xe6e2a0)]]
                               : [[0, rgb(ceilHex, 0.7)], [0.7, rgb(ceilHex, 1.5)], [1, rgb(ceilHex, 2.6)]];   // upgrades: shade(base, 0.7 / 1.5 / 2.6)
  const colAt = f => { for (let i = 1; i < stops.length; i++) if (f <= stops[i][0]) return lerp(stops[i - 1][1], stops[i][1], (f - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0])).map(v => v | 0); return stops[stops.length - 1][1]; };
  b.dome(SKY_R, 8, 24, colAt, st);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), n = new THREE.Vector3(), ax = new THREE.Vector3(), tg = new THREE.Vector3(), q = new THREE.Quaternion(), M = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  // a flat disc laid on the dome facing its centre, at azimuth az and elevation el (radians), `dist` out (layers are set 2 m apart: the render target's depth buffer is 16 bit, about 1.3 m a step at 58 m); flat: its long axis along the horizon
  const patch = (az, el, dist, rx, rz, col, seg, flat) => {
    dir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)); n.copy(dir).negate();
    q.setFromUnitVectors(up, n);
    let rot = 0;
    if (flat) { ax.set(1, 0, 0).applyQuaternion(q); tg.set(-Math.sin(az), 0, Math.cos(az)); rot = Math.atan2(n.dot(new THREE.Vector3().crossVectors(ax, tg)), ax.dot(tg)); }
    b.pushMat(M.compose(new THREE.Vector3().copy(dir).multiplyScalar(dist), q, one));
    b.disc(rx * dist / SKY_R, rz * dist / SKY_R, st, col, 0, 0, 0, rot, seg);   // (sizes are given as at the dome; a patch nearer in keeps its angular size)
    b.pop();
  };
  if (kind === 'day') {
    for (let i = 0; i < 100; i++) {                                       // leaf clumps, thickest at the horizon (upgrades: 150 blobs at y = S * rng^0.6)
      const f = Math.pow(rng(), 0.6), g = 14 + (rng() * 20 | 0), gr = 46 + (rng() * 36 | 0), bl = 14 + (rng() * 16 | 0);
      patch(rng() * Math.PI * 2, (1 - f) * Math.PI / 2, 50 - (i % 5) * 2, 3 + rng() * 9, 0.8 + rng() * 2.2, [g, gr, bl], 8, true);
    }
    const sunAz = 0.3 * Math.PI * 2, sunEl = (1 - 0.4) * Math.PI / 2;      // the warm sun glow at u 0.3, v 0.4 of upgrades' canvas
    b.alpha_(0.12); patch(sunAz, sunEl, 58, 17, 17, rgb(0xffe69a), 20); b.alpha_(0.3); patch(sunAz, sunEl, 56, 9, 9, rgb(0xffeeb0), 20); b.alpha_(0.6); patch(sunAz, sunEl, 54, 4.5, 4.5, rgb(0xfff2b8), 16); b.alpha_(1); patch(sunAz, sunEl, 52, 2.4, 2.4, rgb(0xfff8c8), 16);
  } else {
    for (let i = 0; i < 260; i++) {                                        // stars (upgrades: 260 at 0.35-1 brightness in the upper 85 %)
      const k = 0.35 + rng() * 0.65, s = 0.09 * (1 + (rng() < 0.15 ? 1 : 0));
      patch(rng() * Math.PI * 2, (1 - rng() * 0.85) * Math.PI / 2, 58, s, s, rgb(0xe6ecff, k), 4);
    }
    const mAz = 0.3 * Math.PI * 2, mEl = (1 - 0.42) * Math.PI / 2;         // the pale moon and its glow at u 0.3, v 0.42
    b.alpha_(0.15); patch(mAz, mEl, 56, 7, 7, rgb(0xd2e1ff), 20); b.alpha_(0.35); patch(mAz, mEl, 54, 4, 4, rgb(0xdce8ff), 20); b.alpha_(1); patch(mAz, mEl, 52, 2, 2, rgb(0xeef3ff), 20);
  }
}

// ---------------------------------------------------------------------------
//  Doors
// ---------------------------------------------------------------------------
//  A builder draws a 3 m doorway at the origin, z across the wall, into the
//  bone already selected. pose(t) is that bone's movement as it opens (t 0..1,
//  in the door's own frame); `extra` adds parts that need a bone of their own.
const poseM = (x = 0, y = 0, z = 0, sx = 1, sy = 1, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rz), new THREE.Vector3(sx, sy, 1));
// squash upward into the lintel
const rollPose = q => { const s = 1 - 0.95 * q; return poseM(0, (1 - s) * WALL_H + q * 0.5, 0, 1, s); };

const DOOR_STYLES = {
  cave: {
    pose: rollPose,
    build(b, { st, rng, dh }) {
      const rock = [rgb(0x5a5a50), rgb(0x4a4a42), rgb(0x6a6a5c)], vine = [rgb(0x2f6a22), rgb(0x3f7a2a), rgb(0x24561c)];
      b.box(3.0, dh, 0.3, st.flat, rgb(0x030504), 0, dh / 2, 0);
      b.box(3.2, 0.5, 0.5, st.rock, rock[1], 0, dh - 0.1, 0.05);
      for (const [n, y, r] of [[5, 0.5, 0.5], [4, 1.25, 0.46], [3, 1.9, 0.4]]) for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * (2.7 / n) + (rng() - 0.5) * 0.15, k = r * (0.9 + rng() * 0.3);
        b.ell(k * 2, k * 1.7, k * 1.9, st.rock, rock[Math.floor(rng() * 3)], x, y, 0.3 + rng() * 0.15, rng() * 3);
      }
      for (let i = 0; i < 8; i++) {
        const x = -1.3 + i * 0.37 + (rng() - 0.5) * 0.12, len = dh - 0.5 - rng() * 0.6, c = vine[i % 3];
        b.cyl(0.03, 0.04, len, 5, st.cloth, c, x, dh - 0.3 - len / 2, 0.62 + rng() * 0.05);
        for (let k = 0; k < 3; k++) b.box(0.22, 0.06, 0.12, st.cloth, c, x + (rng() - 0.5) * 0.15, dh - 0.5 - rng() * (len - 0.2), 0.66, rng() * 3);
      }
      b.box(0.3, 0.2, 0.3, st.flameWarm, rgb(0x6aff90), 0.9, 0.12, 0.78);
    },
  },
  ice: {
    pose: t => poseM(0, -t * (WALL_H + 0.2)),
    build(b, { st, rng, dh }) {
      const frame = rgb(0x3a4a60);
      b.alpha_(0.55).box(2.8, dh, 0.3, st.glass, rgb(0x6fb0d4), 0, dh / 2, 0).alpha_(1);   // upgrades: the slab is 0.55, so the room behind shows as a blue haze
      for (const y of [0.1, dh - 0.1]) b.box(3.0, 0.2, 0.4, st.metal, frame, 0, y, 0);
      for (const x of [-1.4, 1.4]) b.box(0.2, dh, 0.4, st.metal, frame, x, dh / 2, 0);
      for (let i = 0; i < 6; i++) b.box(0.03, 0.4 + rng() * 0.9, 0.34, glowSt(0.5), rgb(0xf0faff), (rng() - 0.5) * 2.4, 0.6 + rng() * (dh - 1.4), 0, 0, (rng() - 0.5) * 1.2);
      b.ell(0.4, 0.4, 0.1, st.flameWarm, rgb(0x7ad8ff), 0, 1.4, 0.2);
      b.alpha_(0.55);
      for (const x of [-0.6, -0.2, 0.3, 0.7]) { const len = 0.4 * (0.7 + rng() * 0.8); b.cyl(0.07, 0.002, len, 5, st.glass, rgb(0xcfeaff), x, dh - 0.2 - len / 2, 0.24); }
      b.alpha_(1);
    },
  },
  spore: {
    // shrinks into the floor, ending wholly under it
    pose: t => poseM(0, -0.6 * t, 0, 1, Math.max(0.03, 1 - t)),
    build(b, { st, rng, dh }) {
      const fungus = [rgb(0x5a3a7a), rgb(0x6a4a8a), rgb(0x4a3a6a)];
      b.box(3.0, dh, 0.3, st.dirt, rgb(0x1a1226), 0, dh / 2, 0);
      for (let c = 0; c < 5; c++) for (let r = 0; r < 4; r++) {
        const k = 0.8 + rng() * 0.5;
        b.ell(0.95 * k, k, 0.8 * k, st.clay, fungus[(c + r) % 3], (c - 2) * 0.62 + (rng() - 0.5) * 0.2, Math.min(dh - 0.5 * k, 0.5 + r * 0.9 + (rng() - 0.5) * 0.2), 0.15 + rng() * 0.15, rng() * 3);
      }
      for (let i = 0; i < 10; i++) b.ell(0.14, 0.12, 0.1, st.flameWarm, rgb(0x6affd0), (rng() - 0.5) * 2.4, 0.4 + rng() * (dh - 0.8), 0.5 + rng() * 0.12);
      for (let i = 0; i < 5; i++) {
        const x = (rng() - 0.5) * 2.6, z = 0.5 + rng() * 0.25;
        b.cyl(0.04, 0.05, 0.3, 6, st.cloth, rgb(0xd8d0f0), x, 0.15, z);
        b.ell(0.3, 0.14, 0.3, st.clay, rgb(0x8a5ab0), x, 0.34, z);
      }
      b.ell(0.38, 0.38, 0.3, st.flameHot, rgb(0x8affd8), 0.9, 1.3, 0.6);
    },
  },
  gate: {
    pose: t => poseM(0, t * WALL_H),
    build(b, { st, dh }) {
      const brass = rgb(0xb8923a), dark = rgb(0x2a2018);
      for (const y of [0.1, dh - 0.1]) b.box(3.0, 0.2, 0.4, st.iron, dark, 0, y, 0);
      for (const x of [-1.45, 1.45]) b.box(0.2, dh, 0.4, st.gold, brass, x, dh / 2, 0);
      for (let i = 0; i < 11; i++) b.box(0.07, dh - 0.3, 0.07, st.gold, brass, -1.25 + i * 0.25, dh / 2, 0);
      for (const y of [0.7, 1.5, 2.3]) b.box(2.7, 0.08, 0.1, st.iron, dark, 0, y, 0);
      b.box(0.4, 0.5, 0.12, st.gold, brass, 0.9, 1.3, 0.1);
      b.box(0.07, 0.14, 0.1, st.iron, dark, 0.9, 1.3, 0.17);
    },
    // two meshing cogs on the head: they ride up with the gate while they spin
    extra: [[-0.55, 0.5, 12, 14], [0.3, 0.38, 10, -17]].map(([cx, r, n, spin]) => ({
      pose: t => { const cy = WALL_H - 0.9; return poseM(cx, cy + t * WALL_H, 0, 1, 1, t * spin).multiply(poseM(-cx, -cy)); },
      build(b, { st }) {
        const brass = rgb(0xb8923a), y = WALL_H - 0.9;
        tcyl(b, r, r, 0.08, 16, st.gold, brass, cx, y, 0.26, Math.PI / 2);
        for (let i = 0; i < n; i++) {
          const a = i * 2 * Math.PI / n;
          b.box(0.13, 0.13, 0.08, st.gold, brass, cx + Math.cos(a) * (r + 0.04), y + Math.sin(a) * (r + 0.04), 0.26, 0, a);
        }
      },
    })),
  },
  hatch: {
    pose: t => poseM(0, t * WALL_H, 0, 1, 1, Math.sin(t * 24) * 0.04 * (1 - t)),
    build(b, { st, rng, dh }) {
      const iron = rgb(0x2a2a30);
      for (let i = 0; i < 8; i++) b.box(0.38, dh, 0.28, st.plank, rgb(0x4a3220, 0.8 + rng() * 0.4), -1.31 + i * 0.375, dh / 2, 0);
      for (const y of [0.45, 1.3, 2.15, dh - 0.25]) b.box(3.0, 0.16, 0.34, st.iron, iron, 0, y, 0);
      b.box(3.3, 0.22, 0.16, st.plank, rgb(0x2a1c10), 0, 1.0, 0.25);
      for (const x of [-1.4, 1.4]) b.box(0.2, 0.5, 0.24, st.iron, iron, x, 1.0, 0.2);
      b.cyl(0.1, 0.1, 0.16, 10, st.gold, rgb(0xc9a23a), 0.5, 1.45, 0.32);
      b.box(0.2, 0.2, 0.1, st.gold, rgb(0xc9a23a), 0.5, 1.3, 0.32);
      b.ell(0.9, 0.12, 0.3, st.glass, rgb(0x1a3a4a), 0, 0.06, 0.4);
    },
  },
  garden: {
    // posts and head stay; only the iron leaf moves, folding back to its hinge post
    fixed(b, { st, dh }) {
      const post = rgb(0x3a4034);
      for (const x of [-1.45, 1.45]) b.box(0.2, dh, 0.4, st.stone, post, x, dh / 2, 0);
      b.box(3.0, 0.2, 0.4, st.stone, post, 0, dh - 0.1, 0);
    },
    pose: t => poseM(-1.45).multiply(poseM(0, 0, 0, Math.max(0.05, 1 - t))).multiply(poseM(1.45)),
    build(b, { st, rng, dh }) {
      const iron = rgb(0x20262c), vine = [rgb(0x2f6a22), rgb(0x3f7a2a)];
      b.push(-1.45, 0, 0);
      for (let i = 0; i < 12; i++) b.box(0.05, dh - 0.4, 0.05, st.iron, iron, 0.2 + i * 0.22, dh / 2 - 0.1, 0);
      for (const y of [0.5, 1.6, dh - 0.5]) b.box(2.7, 0.07, 0.08, st.iron, iron, 1.45, y, 0);
      for (let i = 0; i < 6; i++) {
        const turn = Math.PI * 2 * rng();
        b.ell(0.12, 0.3 + rng() * 0.5, 0.1, st.cloth, vine[i % 2], 0.3 + i * 0.5, 0.5 + rng() * 2.2, 0.06, turn);
      }
      for (let i = 0; i < 5; i++) b.ell(0.11, 0.11, 0.08, st.flameWarm, rgb(0xdce8ff), 0.4 + rng() * 2.3, 0.6 + rng() * 2.2, 0.1);
      b.box(0.3, 0.4, 0.1, st.iron, iron, 2.5, 1.3, 0.08);
      b.box(0.06, 0.12, 0.08, st.metal, rgb(0x6a6a50), 2.5, 1.3, 0.14);
      b.pop();
    },
  },
  shutter: {
    pose: t => rollPose(Math.floor(t * 12) / 12),   // rolls up in jerky steps
    build(b, { st, dh }) {
      const post = rgb(0x4a3220), tin = [rgb(0x9a9488), rgb(0x8a8478)], cloth = [rgb(0xa83a2a), rgb(0xe8dcc0)], n = 12, sh = (dh - 0.5) / n;
      for (const x of [-1.45, 1.45]) b.box(0.2, dh, 0.4, st.plank, post, x, dh / 2, 0);
      b.box(3.0, 0.25, 0.4, st.plank, post, 0, dh - 0.12, 0);
      b.box(3.0, 0.14, 0.4, st.plank, post, 0, 0.07, 0);
      for (let i = 0; i < n; i++) b.box(2.7, sh * 0.86, 0.1, st.metal, tin[i % 2], 0, 0.2 + sh * (i + 0.5), 0);
      b.box(0.35, 0.5, 0.12, st.iron, rgb(0x2a2a30), 0.9, 1.1, 0.1);
      b.cyl(0.1, 0.1, 0.14, 10, st.gold, rgb(0xc9a23a), 0.9, 0.78, 0.14);
      b.box(0.5, 0.34, 0.04, st.plank, rgb(0x6a4a2a), -0.9, 1.5, 0.08);
      b.ell(0.16, 0.16, 0.05, st.flameWarm, rgb(0xe8c860), -0.9, 1.5, 0.12);
      for (let i = 0; i < 6; i++) {
        b.box(0.5, 0.04, 1.0, st.cloth, cloth[i % 2], -1.25 + i * 0.5, dh - 0.55, 0.45, 0, 0, 0.5);
        b.box(0.5, 0.2, 0.03, st.cloth, cloth[i % 2], -1.25 + i * 0.5, dh - 0.95, 0.88);
      }
      b.cyl(0.01, 0.01, 0.4, 4, st.iron, rgb(0x2a2a30), -1.2, dh - 0.9, 0.5);
      b.box(0.16, 0.22, 0.16, st.flameWarm, rgb(0xffb050), -1.2, dh - 1.2, 0.5);
    },
  },
};
