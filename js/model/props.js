// ============================================================================
//  PROP AND FURNITURE RECIPES
// ----------------------------------------------------------------------------
//  Every one of these used to build a THREE.Group of Meshes with its own
//  materials. Now they are pure drawing instructions into a shared batch: no
//  object allocation, no material, no draw call of their own. A chest is a
//  list of boxes and a style name, nothing more.
//
//  Anything that needs to move later (a chest lid, a door) takes a bone index
//  and is animated by the vertex shader inside the same single draw call.
// ============================================================================

const PROP_R = { chest: 0.6, barrel: 0.45, rubble: 0.5, rack: 0.7, potions: 0.7, vaultchest: 0.65,
                 anvil: 0.6, cage: 0.75, sarcophagus: 0.8, well: 0.95, crate: 0.6, pantry: 0.7 };
const DECOR_R = { bed: 0.85, bookshelf: 0.8, weaponrack: 0.55, barrels: 0.8, crates: 0.8, table: 0.9,
                  longtable: 0.95, bench: 0.55, prepbench: 0.7, hearth: 0.9, furnace: 0.95, cauldron: 0.75,
                  quench: 0.5, sacks: 0.45, altar: 0.85, statue: 0.45, candles: 0.2, brazier: 0.45,
                  urn: 0.28, cellbars: 0.9, pillar: 0.6, boulder: 0.7,
                  rug: 0, bones: 0, banner: 0, chandelier: 0, beam: 0, moss: 0, shroom: 0, straw: 0,
                  chain: 0, cobweb: 0, water: 0,
                  // theme dressing (decor_themes.js)
                  counter: 0.95, keg: 0.7, appletree: 0.55, hedge: 0.8, well: 0.85, log: 0.9, idol: 0.5, pew: 0.8,
                  brokenaltar: 0.8, candlestand: 0.2, winerack: 0.8, mushroom: 0.6, orrery: 0.7, clock: 0.45,
                  scrolltable: 0.9, globe: 0.5, stall: 0.9, rpillar: 0.7 };
const EDGE_SHIFT = { chest: 0.85, barrel: 0.8, rubble: 0.6, rack: 1.05, potions: 1.1, vaultchest: 0.85,
  cage: 1.1, sarcophagus: 0.8, crate: 0.7, pantry: 1.1,
  hammock: 1.2, shaft: 1.45, candlestand: 1.1, winerack: 1.2, clock: 1.2, ladder: 1.35, awning: 1.4, stall: 0.55,
  bed: 0.85, bookshelf: 1.2, weaponrack: 1.3, barrels: 0.7, crates: 0.6, hearth: 1.05, furnace: 1.1,
  cauldron: 0.6, prepbench: 1.1, sacks: 0.8, statue: 0.8, banner: 1.46, candles: 0.9, brazier: 0.8,
  urn: 1.0, cellbars: 1.4, chain: 1.42 };

// What glows, and how. The light map bakes these; the light pool flickers the
// nearest few. One table, instead of a PointLight per object.
const DECOR_LIGHT = {
  hearth:     { color: 0xff8a30, y: 0.95, power: 2.6, range: 11, kind: 'fire' },
  furnace:    { color: 0xff6418, y: 1.10, power: 4.0, range: 14, kind: 'fire' },
  cauldron:   { color: 0x50ff80, y: 1.05, power: 1.5, range: 8,  kind: 'brew' },
  candles:    { color: 0xffcc70, y: 0.55, power: 0.8, range: 5,  kind: 'candle' },
  brazier:    { color: 0xff9a3a, y: 1.15, power: 2.4, range: 10, kind: 'fire' },
  altar:      { color: 0xffd070, y: 1.35, power: 1.2, range: 7,  kind: 'candle' },
  chandelier: { color: 0xffc060, y: 2.45, power: 2.6, range: 11, kind: 'candle' },
  shroom:     { color: 0x7affd0, y: 0.35, power: 0.7, range: 5,  kind: 'glow' },
  quench:     { color: 0xff5020, y: 0.55, power: 0.5, range: 4,  kind: 'glow' },
};

// ---------------------------------------------------------------------------
//  Shared palettes derived from the theme, so a floor is colour-coherent
//  without anyone writing a hex code twice.
// ---------------------------------------------------------------------------
function palette(theme) {
  return {
    wood:   rgb(theme.wall, 0.80),
    wood2:  rgb(theme.floor, 1.50),
    dark:   rgb(theme.wall, 0.45),
    stone:  rgb(0x75726c),
    dstone: rgb(0x4a4844),
    iron:   rgb(0x2a2a30),
    steel:  rgb(0x9aa0aa),
    gold:   rgb(0xc9a23a),
    bone:   rgb(0xe6e0c8),
    straw:  rgb(0xb89a58),
    leather:rgb(0x3a2616),
    clay:   rgb(0x8a5a3a),
    moss:   rgb(0x4a6a38),
    cloths: [0x8a2a2a, 0x2a3a7a, 0x2a6a4a, 0x7a5a1a, 0x5a2a6a],
    trim:   rgb(theme.trim),
  };
}

// body, lid, trim per chest grade
const CHEST_LOOK = [[0x6a4422, 0x8a5a2c, 0xc9a23a], [0x5a4030, 0x6a4a34, 0x5a5e68], [0x2a3a5c, 0x34486e, 0xc8d0e0],
                    [0x4a2a6a, 0x5a3480, 0xe0b040], [0xc89a28, 0xd8aa38, 0xfff0a0]];

const S = {};   // style cache, built once
function styles() {
  if (S.ready) return S;
  for (const k of Object.keys(SURF)) S[k] = surf(k);
  S.flameHot  = surf('flat', 1.0);
  S.flameWarm = surf('flat', 0.72);
  S.ember     = surf('flat', 0.45);
  S.brew      = surf('glass', 0.55);
  S.glowSoft  = surf('flat', 0.30);
  S.eye       = surf('flat', 0.85);
  S.ready = true;
  return S;
}

// Place the batch cursor on a tile, facing into the room, shifted toward the
// wall if this thing hangs on one. Returns the world position it settled at.
function placeTile(b, tx, ty, yaw, shift) {
  const x0 = (tx + 0.5) * TILE, z0 = (ty + 0.5) * TILE;
  const x = x0 - Math.sin(yaw) * shift, z = z0 - Math.cos(yaw) * shift;
  b.push(x, 0, z, yaw);
  return { x, z };
}

// ---------------------------------------------------------------------------
//  Lootable props
// ---------------------------------------------------------------------------
// Where a prop stands and which way it faces (its front is its local +z).
function propPlace(p) {
  const shift = p.kind === 'rubble' ? 0.3 : (EDGE_SHIFT[p.kind] || 0);
  const yaw = p.yaw !== undefined ? p.yaw : (p.seed % 4) * Math.PI / 2;
  return { x: (p.x + 0.5) * TILE - Math.sin(yaw) * shift, z: (p.y + 0.5) * TILE - Math.cos(yaw) * shift, yaw, shift };
}
// Returns { x, z, r, bone, tell } ; `bone` is the lid's bone index, or 0; `tell` is the padlock / tripwire's bone in the mechanism mesh (world.mech.bones), or 0.
function drawProp(b, p, theme, bones, tells) {
  const st = styles(), P = palette(theme);
  const rng = makeRng(p.seed);
  const { yaw, shift } = propPlace(p);
  const pos = placeTile(b, p.x, p.y, yaw, shift);
  let bone = 0, tell = 0;

  switch (p.kind) {
    case 'chest': case 'vaultchest': {
      const vault = p.kind === 'vaultchest';
      const s = vault ? 1.18 : 1;
      // five grades (CHEST_NAMES): wood, iron-bound, silver, purple and gold, golden
      const [bodyHex, lidHex, trimHex] = vault ? [0x3a3a4a, 0x4a4a5c, 0xc9a23a] : CHEST_LOOK[p.tier | 0] || CHEST_LOOK[0];
      const body = rgb(bodyHex), lidc = rgb(lidHex), trim = rgb(trimHex);
      b.box(1.0 * s, 0.5 * s, 0.65 * s, st.plank, body, 0, 0.25 * s, 0);
      b.box(0.12 * s, 0.62 * s, 0.7 * s, st.gold, trim, -0.3 * s, 0.3 * s, 0);
      b.box(0.12 * s, 0.62 * s, 0.7 * s, st.gold, trim, 0.3 * s, 0.3 * s, 0);
      b.box(0.14, 0.14, 0.05, st.gold, trim, 0, 0.5 * s, 0.34 * s);
      if (p.holdsKey) b.box(0.06, 0.06, 0.06, st.flameHot, rgb(0xffe060), 0, 0.5 * s + 0.13, 0.34 * s);
      // A padlock and a faint tripwire (upgrades' o.tell): on a bone of the mechanism mesh when `tells` is given, so picking the lock / disarming hides them (js/game/interact.js dropTell).
      if (p.locked || p.trap) {
        const tb = tells && tells.alloc();
        if (tb) { tells.b.push(pos.x, 0, pos.z, yaw); tells.b.bone_(tb); tell = tb; }
        const tc = tb ? tells.b : b;
        if (p.locked) tc.box(0.13, 0.15, 0.07, st.iron, rgb(0xb8bec8), 0, 0.38 * s, 0.36 * s);
        if (p.trap) tc.box(0.92 * s, 0.014, 0.014, st.cloth, rgb(0x7a2a20), 0, 0.09, 0.4 * s);
        if (tb) { tells.b.bone_(0); tells.b.pop(); }
      }
      if ((p.tier | 0) === 4) { b.alpha_(0.16); b.cyl(0, 0.55, 1.3, 14, surf('flat', 0.6), rgb(0xffd060), 0, 0.95, 0); b.alpha_(1); }   // a golden hoard glows (upgrades: an open cone at 0.16)
      // the lid gets its own bone so it can swing open without a new draw call
      bone = bones.alloc(pos.x, 0, pos.z, yaw, { hinge: [0, 0.5 * s, -0.325 * s], max: -1.2 });
      b.bone_(bone);
      b.box(1.04 * s, 0.18 * s, 0.69 * s, st.plank, lidc, 0, 0.59 * s, 0);          // sits on the body; hinges at its back edge
      b.box(1.06 * s, 0.05 * s, 0.1 * s, st.iron, P.iron, 0, 0.69 * s, 0);
      b.bone_(0);
      break;
    }
    case 'barrel': {
      b.cyl(0.4, 0.34, 0.95, 12, st.plank, P.wood, 0, 0.475, 0);
      for (const y of [0.2, 0.7]) b.cyl(0.42, 0.42, 0.06, 12, st.iron, P.iron, 0, y, 0);
      b.cyl(0.36, 0.36, 0.03, 12, st.plank, rgb(0x2a1a10), 0, 0.96, 0);
      break;
    }
    case 'crate': {
      b.box(0.95, 0.85, 0.95, st.plank, P.wood, 0, 0.42, 0);
      for (const y of [0.14, 0.7]) b.box(0.99, 0.07, 0.99, st.plank, P.wood2, 0, y, 0);
      b.box(0.3, 0.06, 0.3, st.iron, P.iron, 0, 0.86, 0);
      break;
    }
    case 'rubble': {
      for (let i = 0; i < 5; i++)
        b.blob(0.34 + rng() * 0.2, st.rock, rgb(0x77726a, 0.8 + rng() * 0.4),
               (rng() - 0.5) * 0.9, 0.16 + rng() * 0.12, (rng() - 0.5) * 0.9, p.seed + i, 0.7);
      break;
    }
    case 'rack': {
      if (rng() < 0.5) {
        for (const y of [1.5, 0.55]) b.box(1.5, 0.08, 0.1, st.plank, P.wood, 0, y, -0.2);
        for (const x of [-0.75, 0.75]) b.box(0.08, 1.6, 0.1, st.plank, P.wood, x, 0.8, -0.2);
        for (let i = 0; i < 4; i++) {
          const sx = -0.55 + i * 0.37, tall = i % 2;
          b.box(0.07, tall ? 1.25 : 0.95, 0.025, st.steel, P.steel, sx, 0.95, -0.12, 0, (rng() - 0.5) * 0.12);
          b.box(0.2, 0.05, 0.05, st.gold, P.gold, sx, tall ? 0.45 : 0.55, -0.12);
        }
      } else {
        b.cyl(0.05, 0.05, 1.6, 6, st.plank, P.wood, 0, 0.8, -0.1);
        b.box(0.5, 0.6, 0.28, st.steel, rgb(0x6a6e78), 0, 1.2, -0.1);
        b.box(0.7, 0.12, 0.28, st.steel, P.steel, 0, 1.45, -0.1);
        b.box(0.3, 0.3, 0.3, st.steel, P.steel, 0, 1.72, -0.1);
        b.box(0.52, 0.26, 0.26, st.steel, rgb(0x4a4e58), 0, 0.82, -0.1);
        b.box(0.6, 0.08, 0.6, st.plank, P.wood, 0, 0.04, -0.1);
      }
      break;
    }
    case 'potions': {
      b.box(1.7, 1.7, 0.45, st.plank, P.wood, 0, 0.85, -0.15);
      const cols = Object.values(POTIONS).map(q => q.hex);
      for (let row = 0; row < 3; row++) {
        b.box(1.6, 0.05, 0.5, st.plank, rgb(0x2a1c10), 0, 0.35 + row * 0.5, -0.1);
        for (let i = 0; i < 6; i++) {
          const c = cols[Math.floor(rng() * cols.length)];
          b.cyl(0.065, 0.08, 0.2 + rng() * 0.08, 8, st.brew, rgb(c), -0.65 + i * 0.26, 0.48 + row * 0.5, 0);
          b.cyl(0.025, 0.025, 0.07, 6, st.cloth, rgb(0x8a7a5a), -0.65 + i * 0.26, 0.62 + row * 0.5, 0);
        }
      }
      break;
    }
    case 'pantry': {
      // food shelf: bread, cheese, apples and hanging sausages
      b.box(1.7, 1.7, 0.45, st.plank, P.wood, 0, 0.85, -0.15);
      for (let row = 0; row < 3; row++) {
        b.box(1.6, 0.05, 0.5, st.plank, rgb(0x2a1c10), 0, 0.35 + row * 0.5, -0.1);
        for (let i = 0; i < 5; i++) {
          const pick = Math.floor(rng() * 4), x = -0.6 + i * 0.3, y = 0.46 + row * 0.5;
          if (pick === 0) b.ell(0.27, 0.14, 0.17, st.cloth, rgb(0xc79a58), x, y, 0.1, (rng() - 0.5) * 0.4);
          else if (pick === 1) b.cyl(0.1, 0.1, 0.12, 10, st.clay, rgb(0xf0d060), x, y, 0.1);
          else if (pick === 2) b.ell(0.15, 0.15, 0.15, st.clay, rgb(0xc8493a), x, y + 0.02, 0.1);
          else b.cyl(0.03, 0.03, 0.22, 6, st.leather, rgb(0x8a4030), x, y + 0.05, 0.12);
        }
      }
      break;
    }
    case 'anvil': {
      b.box(0.55, 0.45, 0.55, st.plank, rgb(0x3a2a18), 0, 0.22, 0);          // stump
      b.box(0.85, 0.16, 0.38, st.iron, rgb(0x33333a), 0, 0.52, 0);           // face
      b.box(0.4, 0.2, 0.3, st.iron, rgb(0x2a2a30), 0, 0.37, 0);              // waist
      b.cyl(0.11, 0.14, 0.3, 8, st.iron, rgb(0x33333a), -0.5, 0.52, 0, 0, Math.PI / 2);   // horn
      b.box(0.1, 0.5, 0.1, st.plank, P.wood, 0.45, 0.72, 0.2, 0, 0.6);       // hammer haft
      b.box(0.22, 0.14, 0.14, st.iron, P.iron, 0.63, 0.92, 0.2);
      b.box(0.3, 0.06, 0.2, st.flameWarm, rgb(0xff7a30), 0, 0.61, 0);        // hot blank still glowing
      break;
    }
    case 'cage': {
      b.box(1.5, 0.12, 1.3, st.plank, rgb(0x3a2a18), 0, 0.06, 0);
      for (let i = 0; i < 7; i++) b.box(0.07, 2.1, 0.07, st.iron, P.iron, -0.65 + i * 0.216, 1.05, 0.6);
      for (const y of [0.35, 1.1, 1.85]) b.box(1.45, 0.07, 0.07, st.iron, P.iron, 0, y, 0.6);
      b.box(0.2, 0.26, 0.1, st.iron, rgb(0x1a1a20), 0.2, 1.0, 0.66);
      b.box(1.3, 0.1, 1.1, st.straw, P.straw, 0, 0.13, -0.1);
      for (let i = 0; i < 3; i++) b.box(0.05, 0.04, 0.22, st.bone, P.bone, (rng() - 0.5) * 0.8, 0.2, (rng() - 0.5) * 0.7, rng() * 3);
      break;
    }
    case 'sarcophagus': {
      b.box(1.1, 0.75, 2.1, st.slab, P.stone, 0, 0.38, 0);
      b.box(1.2, 0.1, 2.2, st.slab, P.dstone, 0, 0.8, 0);
      bone = bones.alloc(pos.x, 0, pos.z, yaw, { slide: [0, 0, 1], max: 1.3 });
      b.bone_(bone);
      b.box(1.16, 0.2, 2.16, st.slab, rgb(0x8a8680), 0, 0.92, 0);
      b.box(0.5, 0.06, 0.9, st.gold, P.gold, 0, 1.03, -0.4);                 // carved figure
      b.box(0.3, 0.06, 0.3, st.gold, P.gold, 0, 1.03, 0.45);
      b.bone_(0);
      break;
    }
    case 'well': {
      b.cyl(1.0, 1.05, 0.8, 14, st.stone, P.stone, 0, 0.4, 0);
      b.cyl(0.82, 0.82, 0.06, 14, st.flat, rgb(0x0a0e12), 0, 0.78, 0);       // black water far below
      for (const x of [-0.9, 0.9]) b.box(0.14, 1.6, 0.14, st.plank, P.wood, x, 1.4, 0);
      b.box(2.1, 0.5, 0.9, st.plank, P.wood, 0, 2.3, 0);                     // little roof
      b.cyl(0.08, 0.08, 1.7, 8, st.plank, P.wood2, 0, 1.9, 0, 0, Math.PI / 2);  // winch
      b.box(0.34, 0.34, 0.34, st.plank, rgb(0x5a3a20), 0, 1.3, 0);           // bucket
      b.box(0.02, 0.5, 0.02, st.iron, P.iron, 0, 1.65, 0);
      break;
    }
  }
  b.pop();
  return { x: pos.x, z: pos.z, r: PROP_R[p.kind] || 0.5, bone, tell };
}

// ---------------------------------------------------------------------------
//  Locked doors
// ---------------------------------------------------------------------------
function drawDoor(b, dr, theme, bones) {
  const st = styles(), P = palette(theme);
  const rng = makeRng(dr.x * 131 + dr.y);
  const dh = WALL_H - 0.1;
  const x = (dr.x + 0.5) * TILE, z = (dr.y + 0.5) * TILE;
  const yaw = dr.axis === 'x' ? Math.PI / 2 : 0;
  const look = DOOR_STYLES[dr.style];              // 'plank' (and anything unknown) is drawn here
  const ctx = { st, P, rng, dh };
  const bone = bones.alloc(x, 0, z, yaw, look ? { pose: look.pose } : { slide: [0, 1, 0], max: WALL_H });
  const extra = [];
  b.push(x, 0, z, yaw);
  if (look && look.fixed) look.fixed(b, ctx);
  b.bone_(bone);
  if (look) look.build(b, ctx);
  else {
    for (let i = 0; i < 5; i++)
      b.box(0.6, dh, 0.3, st.plank, rgb(0x5a3c20, 0.85 + rng() * 0.3), -1.2 + i * 0.6, dh / 2, 0);
    for (const y of [0.5, 1.4, 2.3, dh - 0.3]) b.box(3.0, 0.14, 0.34, st.iron, P.iron, 0, y, 0);
    b.box(0.4, 0.5, 0.12, st.gold, P.gold, 0, 1.3, 0.2);
    b.box(0.07, 0.14, 0.1, st.flat, rgb(0x120c08), 0, 1.3, 0.28);
    b.ring(0.16, 0.03, 10, 5, st.iron, P.iron, 0.9, 1.1, 0.22, false);
  }
  for (const part of (look && look.extra) || []) {
    const n = bones.alloc(x, 0, z, yaw, { pose: part.pose });
    extra.push(n);
    b.bone_(n);
    part.build(b, ctx);
  }
  b.bone_(0);
  b.alpha_(1);
  b.pop();
  return { x, z, bone, extra };
}

// ---------------------------------------------------------------------------
//  Furniture and dressing
// ---------------------------------------------------------------------------
function drawDecor(b, d, theme, emitters) {
  const st = styles(), P = palette(theme);
  const rng = makeRng(d.seed);
  const sc = d.scale || 1;
  const shift = d.edge ? (EDGE_SHIFT[d.kind] || 0) : 0;
  const yaw = d.yaw + (d.edge ? 0 : (d.seed % 7 - 3) * 0.03);
  const pos = placeTile(b, d.x, d.y, yaw, shift);
  if (sc !== 1) b.push(0, 0, 0, 0, 0, 0, sc);

  const cloth = () => rgb(P.cloths[Math.floor(rng() * P.cloths.length)]);
  const flame = (x, y, z, s = 1) => {
    b.wedge(0.14 * s, 0.1 * s, 0.14 * s, 0.4, st.flameWarm, rgb(0xff8a30), x, y - 0.05 * s, z);
    b.wedge(0.08 * s, 0.15 * s, 0.08 * s, 0.14, st.flameHot, rgb(0xffd080), x, y + 0.02 * s, z);
  };
  const candle = (x, y, z, h = 0.2, s = 1) => {
    b.cyl(0.035 * s, 0.042 * s, h, 6, st.cloth, P.bone, x, y + h / 2, z);
    flame(x, y + h + 0.07 * s, z, 0.75 * s);
  };

  const themed = THEME_DECOR[d.kind];
  if (themed) { themed(b, d, { st, P, rng, top: WALL_H / sc, candle }); b.alpha_(1); }   // (a see-through recipe never leaks into the next piece)
  else switch (d.kind) {
    case 'bed':
      b.box(2.0, 0.35, 1.1, st.plank, P.wood, 0, 0.18, 0);
      b.box(1.9, 0.16, 1.0, st.straw, P.straw, 0, 0.43, 0);
      b.box(1.25, 0.09, 1.04, st.cloth, cloth(), 0.35, 0.56, 0);
      b.box(0.5, 0.13, 0.7, st.cloth, rgb(0xd8d0b8), -0.7, 0.58, 0);
      b.box(0.1, 0.78, 1.1, st.plank, P.wood, -1.0, 0.46, 0);
      for (const z of [0.5, -0.5]) b.box(0.08, 0.5, 0.08, st.plank, P.wood, 1.0, 0.25, z);
      if (rng() < 0.5) b.box(0.4, 0.15, 0.5, st.leather, P.leather, 1.35, 0.08, 0.3);
      break;

    case 'bookshelf':
      b.box(1.8, 2.3, 0.45, st.plank, P.wood, 0, 1.15, 0);
      b.box(1.86, 0.08, 0.5, st.plank, P.wood2, 0, 2.3, 0);
      for (let row = 0; row < 4; row++) {
        const y = 0.35 + row * 0.55;
        b.box(1.7, 0.05, 0.42, st.plank, P.wood2, 0, y, 0.02);
        for (let i = 0, x = -0.75; i < 9 && x < 0.8; i++) {
          const wd = 0.09 + rng() * 0.1;
          if (rng() < 0.12) { x += 0.2; continue; }
          // book spines: bound leather and dyed cloth, not a sweet shop
          b.box(wd, 0.36 + rng() * 0.08, 0.28, st.paper, rgbHSL(0.03 + rng() * 0.17, 0.26 + rng() * 0.22, 0.17 + rng() * 0.14),
                x + wd / 2, y + 0.22, 0.05, 0, rng() < 0.1 ? 0.3 : 0);
          x += wd + 0.02;
        }
      }
      break;

    case 'weaponrack':
      b.box(1.4, 1.5, 0.08, st.plank, P.wood, 0, 0.9, 0);
      b.box(1.4, 0.07, 0.2, st.plank, P.wood2, 0, 0.55, 0.1);
      for (let i = 0; i < 4; i++)
        b.box(0.06, 0.9 + rng() * 0.5, 0.03, st.steel, P.steel, -0.5 + i * 0.33, 1.0, 0.12, 0, (rng() - 0.5) * 0.2);
      b.cyl(0.21, 0.21, 0.05, 10, st.iron, P.wood2, 0.45, 1.35, 0.12, 0, Math.PI / 2);
      break;

    case 'barrels': {
      for (const [x, z] of [[-0.5, -0.2], [0.35, -0.3], [0.0, 0.35]]) {
        b.cyl(0.35, 0.3, 0.85, 10, st.plank, P.wood, x, 0.425, z);
        for (const y of [0.18, 0.65]) b.cyl(0.37, 0.37, 0.05, 10, st.iron, P.iron, x, y, z);
      }
      b.box(0.5, 0.05, 0.5, st.plank, rgb(0x3a2a18), 0.35, 0.88, -0.3, 0.4);
      break;
    }

    case 'crates':
      b.box(1.0, 1.0, 1.0, st.plank, P.wood, -0.25, 0.5, 0);
      b.box(0.8, 0.8, 0.8, st.plank, P.wood, 0.5, 0.4, 0.15, 0.3);
      b.box(0.7, 0.7, 0.7, st.plank, P.wood, -0.15, 1.35, 0.05, 0.5);
      for (const [x, y, z] of [[-0.25, 0.5, 0.505], [0.5, 0.4, 0.57]]) b.box(0.9, 0.08, 0.02, st.plank, P.wood2, x, y, z);
      b.box(0.3, 0.2, 0.3, st.straw, P.straw, 0.5, 0.86, 0.15);
      break;

    case 'table':
      b.box(1.7, 0.1, 0.95, st.plank, P.wood, 0, 0.85, 0);
      for (const sx of [-0.75, 0.75]) for (const sz of [-0.35, 0.35]) b.box(0.1, 0.85, 0.1, st.plank, P.wood2, sx, 0.425, sz);
      for (const x of [-0.45, 0.35]) {
        b.cyl(0.13, 0.13, 0.02, 10, st.clay, rgb(0xb0a890), x, 0.91, 0.18);
        b.box(0.12, 0.06, 0.1, st.cloth, rgb(0x9a6a3a), x + 0.04, 0.95, 0.18);
      }
      b.cyl(0.06, 0.05, 0.13, 8, st.clay, rgb(0x8a7a5a), -0.1, 0.96, -0.2);
      candle(0.1, 0.9, 0.0, 0.14);
      for (const [x, z, ry] of [[-0.5, 0.85, 0.15], [0.55, 0.9, -0.3], [0.1, -0.9, 3.2]]) {
        b.box(0.4, 0.06, 0.4, st.plank, P.wood2, x, 0.46, z, ry);
        for (const [lx, lz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]])
          b.box(0.05, 0.43, 0.05, st.plank, P.wood2, x + lx, 0.22, z + lz, ry);
      }
      break;

    case 'longtable':
      b.box(2.6, 0.12, 1.0, st.plank, P.wood, 0, 0.84, 0);
      for (const sx of [-1.15, 0, 1.15]) b.box(0.14, 0.84, 0.8, st.plank, P.wood2, sx, 0.42, 0);
      for (let i = 0; i < 4; i++) {
        const x = -0.9 + i * 0.62;
        if (rng() < 0.7) b.cyl(0.12, 0.12, 0.02, 10, st.clay, rgb(0xb0a890), x, 0.91, (rng() - 0.5) * 0.4);
        if (rng() < 0.5) b.cyl(0.06, 0.05, 0.13, 8, st.clay, rgb(0x8a7a5a), x + 0.1, 0.96, -0.25);
      }
      if (rng() < 0.6) candle(0, 0.9, 0.1, 0.17);
      break;

    case 'bench':
      b.box(2.4, 0.1, 0.42, st.plank, P.wood2, 0, 0.45, 0);
      for (const sx of [-1.0, 1.0]) b.box(0.12, 0.45, 0.38, st.plank, P.wood2, sx, 0.22, 0);
      break;

    case 'prepbench':
      b.box(1.8, 0.1, 0.7, st.plank, P.wood2, 0, 0.92, 0);
      for (const sx of [-0.8, 0.8]) b.box(0.12, 0.92, 0.6, st.plank, P.wood, sx, 0.46, 0);
      b.box(0.5, 0.06, 0.4, st.plank, rgb(0x6a4a28), -0.4, 0.98, 0);
      b.box(0.22, 0.03, 0.05, st.steel, P.steel, -0.4, 1.02, 0.1, 0.3);      // cleaver
      for (let i = 0; i < 3; i++) b.blob(0.1 + rng() * 0.05, st.cloth, rgb(0xb07a3a), 0.3 + i * 0.22, 1.0, (rng() - 0.5) * 0.3, d.seed + i, 0.8);
      b.box(1.7, 0.05, 0.05, st.iron, P.iron, 0, 1.75, -0.28);               // pot rail
      for (let i = 0; i < 3; i++) {
        const x = -0.6 + i * 0.6;
        b.box(0.02, 0.2, 0.02, st.iron, P.iron, x, 1.63, -0.28);
        b.cyl(0.14, 0.11, 0.2, 10, st.iron, rgb(0x3a3a40), x, 1.42, -0.28);
      }
      break;

    case 'hearth':
      b.box(1.9, 1.5, 0.7, st.stone, P.stone, 0, 0.75, 0);
      b.box(1.1, 0.75, 0.4, st.flat, rgb(0x0a0806), 0, 0.5, 0.18);
      b.box(2.1, 0.12, 0.85, st.slab, P.dstone, 0, 1.55, 0.02);
      b.box(0.7, 0.4, 0.04, st.ember, rgb(0xff6a20), 0, 0.42, 0.3);
      b.wedge(0.52, 0.58, 0.26, 0.3, st.flameWarm, rgb(0xffa040), 0, 0.5, 0.25);
      b.wedge(0.3, 0.42, 0.2, 0.2, st.flameHot, rgb(0xffe8b0), 0, 0.46, 0.28);
      b.box(0.7, 0.09, 0.09, st.plank, rgb(0x4a3018), 0, 0.1, 0.3, 0.2);
      b.box(0.6, 0.09, 0.09, st.plank, rgb(0x3a2410), 0, 0.2, 0.28, -0.3);
      candle(-0.7, 1.61, 0.1, 0.2);
      break;

    case 'furnace':
      b.box(2.2, 2.6, 1.0, st.stone, rgb(0x5a554e), 0, 1.3, 0);
      b.box(1.0, 0.9, 0.3, st.flat, rgb(0x0a0604), 0, 0.75, 0.42);
      b.box(0.9, 0.7, 0.18, st.flameHot, rgb(0xffb050), 0, 0.72, 0.5);
      b.box(0.6, 0.45, 0.1, st.flameHot, rgb(0xfff0c0), 0, 0.68, 0.56);
      b.cyl(0.42, 0.52, 1.4, 10, st.stone, rgb(0x4a4540), 0, 3.3, 0);        // chimney
      b.box(0.1, 0.9, 0.1, st.iron, P.iron, 0.75, 0.9, 0.5, 0, 0.35);        // tongs
      for (const [x, y] of [[-0.8, 1.9], [0.8, 1.9]]) b.box(0.3, 0.3, 0.2, st.iron, rgb(0x3a3a40), x, y, 0.45);
      break;

    case 'cauldron':
      for (const a of [0, 2.1, 4.2]) b.box(0.08, 0.35, 0.08, st.iron, P.iron, Math.sin(a) * 0.4, 0.17, Math.cos(a) * 0.4);
      b.cyl(0.55, 0.45, 0.7, 14, st.iron, P.iron, 0, 0.62, 0);
      b.cyl(0.6, 0.6, 0.07, 14, st.iron, P.iron, 0, 0.98, 0);
      b.cyl(0.5, 0.5, 0.03, 14, st.brew, rgb(0x40ff70), 0, 0.97, 0);
      for (let i = 0; i < 5; i++) b.cyl(0.05 + rng() * 0.04, 0.05, 0.04, 6, st.brew, rgb(0x8affaa), (rng() - 0.5) * 0.7, 1.0, (rng() - 0.5) * 0.7);
      b.box(0.05, 0.9, 0.05, st.plank, P.wood2, 0.3, 1.2, 0.1, 0, -0.4);
      for (let i = 0; i < 3; i++) b.box(0.12, 0.08, 0.1, st.plank, rgb(0x4a3018), 0.75, 0.05 + i * 0.07, 0.4 - i * 0.1);
      break;

    case 'quench':
      b.cyl(0.42, 0.38, 0.8, 12, st.plank, P.wood, 0, 0.4, 0);
      for (const y of [0.18, 0.65]) b.cyl(0.44, 0.44, 0.05, 12, st.iron, P.iron, 0, y, 0);
      b.cyl(0.36, 0.36, 0.02, 12, st.glass, rgb(0x203038), 0, 0.78, 0);
      b.box(0.06, 0.5, 0.06, st.steel, P.steel, 0.1, 0.9, 0, 0, 0.3);
      break;

    case 'rug': {
      const c = P.cloths[Math.floor(rng() * P.cloths.length)];
      b.plate(2.3, 1.6, st.cloth, rgb(c), 0, 0.02, 0);
      b.plate(1.8, 1.1, st.cloth, rgb(c, 0.6), 0, 0.03, 0);
      b.plate(1.0, 0.5, st.gold, P.gold, 0, 0.04, 0);
      break;
    }

    case 'bones':
      for (let i = 0; i < 4 + rng() * 3; i++)
        b.box(0.04 + rng() * 0.04, 0.03, 0.2 + rng() * 0.25, st.bone, P.bone, (rng() - 0.5) * 1.2, 0.03, (rng() - 0.5) * 1.2, rng() * 3);
      if (rng() < 0.7) {
        const sx = (rng() - 0.5) * 0.6, sz = (rng() - 0.5) * 0.6, sr = rng() * 3;
        b.box(0.2, 0.18, 0.22, st.bone, P.bone, sx, 0.1, sz, sr);
        b.box(0.07, 0.05, 0.03, st.flat, rgb(0x0a0806), sx, 0.12, sz - 0.1, sr);
      }
      break;

    case 'straw':
      for (let i = 0; i < 9; i++)
        b.box(0.04, 0.02, 0.3 + rng() * 0.3, st.straw, P.straw, (rng() - 0.5) * 1.4, 0.02 + rng() * 0.04, (rng() - 0.5) * 1.4, rng() * 3);
      break;

    case 'moss':
      for (let i = 0; i < 6; i++)
        b.plate(0.4 + rng() * 0.5, 0.4 + rng() * 0.5, st.cloth, rgb(0x3a5a2c, 0.7 + rng() * 0.6),
                (rng() - 0.5) * 1.6, 0.015 + i * 0.002, (rng() - 0.5) * 1.6, rng() * 3);
      break;

    case 'shroom':
      for (let i = 0; i < 3 + rng() * 3; i++) {
        const x = (rng() - 0.5) * 1.4, z = (rng() - 0.5) * 1.4, hgt = 0.18 + rng() * 0.45;
        b.cyl(0.045, 0.07, hgt, 6, st.cloth, rgb(0xd8d0c0), x, hgt / 2, z);
        b.cyl(0.22 + rng() * 0.12, 0.05, 0.14, 8, surf('flat', 0.42 + rng() * 0.3), rgb(0x7affd0), x, hgt + 0.05, z);
      }
      break;

    case 'sacks':
      for (let i = 0; i < 2; i++) {
        const x = (i - 0.5) * 0.55;
        b.box(0.5, 0.55, 0.4, st.cloth, rgb(0xa08a5a), x, 0.28, (rng() - 0.5) * 0.2, rng() * 0.8);
        b.box(0.22, 0.12, 0.2, st.cloth, rgb(0xa08a5a), x, 0.6, 0);
        b.box(0.24, 0.04, 0.22, st.leather, rgb(0x6a5230), x, 0.54, 0);
      }
      break;

    case 'candles':
      for (let i = 0; i < 3; i++) {
        const x = (i - 1) * 0.22 + (rng() - 0.5) * 0.1, z = (rng() - 0.5) * 0.25;
        candle(x, 0.0, z, 0.14 + rng() * 0.2);
        b.cyl(0.08, 0.08, 0.015, 8, st.cloth, rgb(0xe6d9a8), x, 0.01, z);
      }
      break;

    case 'brazier':
      for (const a of [0, 2.1, 4.2]) b.box(0.07, 0.95, 0.07, st.iron, P.iron, Math.sin(a) * 0.3, 0.47, Math.cos(a) * 0.3, 0, Math.sin(a) * 0.12);
      b.cyl(0.42, 0.3, 0.32, 12, st.iron, P.iron, 0, 1.05, 0);
      b.cyl(0.36, 0.36, 0.06, 12, st.ember, rgb(0xff5a18), 0, 1.2, 0);
      flame(0, 1.34, 0, 1.6);
      flame(0.1, 1.42, -0.08, 1.0);
      break;

    case 'chandelier': {
      const top = WALL_H / sc, y = top - 1.1;
      b.cyl(0.018, 0.018, 1.1, 6, st.iron, P.iron, 0, top - 0.55, 0);
      b.ring(0.55, 0.035, 18, 6, st.iron, P.iron, 0, y, 0);
      b.box(1.1, 0.03, 0.03, st.iron, P.iron, 0, y, 0);
      b.box(1.1, 0.03, 0.03, st.iron, P.iron, 0, y, 0, Math.PI / 2);
      b.box(0.12, 0.12, 0.12, st.gold, P.gold, 0, y, 0);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        candle(Math.cos(a) * 0.55, y + 0.02, Math.sin(a) * 0.55, 0.16);
      }
      break;
    }

    case 'beam':
      b.box(d.len, 0.28, 0.3, st.plank, P.wood, 0, WALL_H - 0.14, 0, d.alongZ ? Math.PI / 2 : 0);
      break;

    case 'cobweb': {
      // Gossamer, tucked into the angle where the ceiling meets the wall. It
      // used to be four 1.6 m slabs of dark grey hanging in mid-air, which read
      // as a tent. Small, pale and nearly flat is what reads as a web: it is
      // meant to catch a passing torch, not to block the view.
      const web = rgb(0xcfcdbe);
      const corner = rng() * Math.PI * 2;
      for (let i = 0; i < 3; i++) {
        const a = corner + i * 0.5 - 0.5;
        const s = 0.34 + rng() * 0.22;
        b.face(s, s, surf('cloth'), web,
               Math.cos(a) * 1.18, WALL_H - 0.18 - rng() * 0.16, Math.sin(a) * 1.18,
               -Math.cos(a) * 0.6, -0.8, -Math.sin(a) * 0.6);
      }
      break;
    }

    case 'chain':
      for (let i = 0; i < 7; i++) b.ring(0.045, 0.012, 6, 4, st.iron, P.iron, 0, 2.1 - i * 0.1, 0, i % 2 === 0);
      b.box(0.1, 0.1, 0.06, st.iron, P.iron, 0, 2.2, 0);
      b.ring(0.08, 0.02, 8, 5, st.iron, rgb(0x3a3a42), 0, 1.4, 0, false);
      break;

    case 'cellbars':
      for (let i = 0; i < 7; i++) b.box(0.07, WALL_H - 0.2, 0.07, st.iron, P.iron, -1.3 + i * 0.433, (WALL_H - 0.2) / 2, 0);
      for (const y of [0.4, 1.5, 2.6]) b.box(2.95, 0.08, 0.08, st.iron, P.iron, 0, y, 0);
      b.box(0.9, 2.1, 0.03, st.iron, rgb(0x33333a), 0.7, 1.05, 0.05);
      b.box(0.18, 0.24, 0.1, st.iron, rgb(0x1a1a20), 1.1, 1.1, 0.08);
      break;

    case 'pillar':
      b.box(0.9, 0.3, 0.9, st.slab, P.dstone, 0, 0.15, 0);
      b.cyl(0.33, 0.38, WALL_H - 0.6, 10, st.slab, P.stone, 0, WALL_H / 2, 0);
      b.box(0.9, 0.3, 0.9, st.slab, P.dstone, 0, WALL_H - 0.15, 0);
      break;

    case 'boulder':
      b.blob(0.75, st.rock, rgb(0x6a675f), 0, 0.5, 0, d.seed, 0.8);
      b.blob(0.35, st.rock, rgb(0x5a574f), 0.6, 0.25, 0.4, d.seed + 1, 0.8);
      break;

    case 'water':
      // A flat, glossy, almost-black plate a little below floor level. The
      // specular highlight from a passing torch is the whole effect.
      b.plate(TILE, TILE, st.glass, rgb(0x0b1418), 0, 0.03, 0);
      break;

    case 'urn':
      b.cyl(0.28, 0.2, 0.55, 10, st.clay, P.clay, 0, 0.28, 0);
      b.cyl(0.14, 0.26, 0.16, 10, st.clay, P.clay, 0, 0.62, 0);
      b.cyl(0.17, 0.15, 0.05, 10, st.clay, rgb(0x5a3a24), 0, 0.72, 0);
      b.box(0.4, 0.04, 0.4, st.iron, P.iron, 0, 0.3, 0, 0.4);
      break;

    case 'banner': {
      b.cyl(0.025, 0.025, 1.1, 6, st.iron, P.iron, 0, 2.35, 0, 0, Math.PI / 2);
      const c = cloth();
      b.box(0.9, 1.4, 0.03, st.cloth, c, 0, 1.6, 0.02);
      b.box(0.28, 0.28, 0.04, st.gold, P.gold, 0, 1.75, 0.045, 0.78);
      b.box(0.9, 0.08, 0.04, st.gold, P.gold, 0, 0.92, 0.035);
      break;
    }

    case 'altar':
      b.box(1.5, 0.85, 0.8, st.stone, P.stone, 0, 0.43, 0);
      b.box(1.7, 0.1, 0.95, st.slab, P.dstone, 0, 0.9, 0);
      b.box(0.5, 0.02, 0.95, st.cloth, rgb(d.shrine ? 0x5a2a8a : 0x8a2a2a), 0, 0.96, 0);
      if (d.shrine) {   // the altar that strikes a bargain: a floating violet orb in two rings
        b.ell(0.17, 0.17, 0.17, st.flameWarm, rgb(0xc8a0ff), 0, 1.5, 0);
        b.ring(0.24, 0.012, 16, 4, st.flameWarm, rgb(0xc8a0ff), 0, 1.5, 0);
        b.ring(0.3, 0.008, 18, 4, st.flameWarm, rgb(0x8a5ae8), 0, 1.5, 0);
      }
      for (const x of [-0.6, 0.6]) candle(x, 0.97, 0, 0.3);
      b.cyl(0.07, 0.05, 0.18, 8, st.gold, P.gold, 0, 1.05, 0.1);
      b.box(0.18, 0.3, 0.18, st.gold, P.gold, 0, 1.12, -0.2);
      break;

    case 'statue':
      b.box(0.7, 0.5, 0.7, st.slab, P.dstone, 0, 0.25, 0);
      b.box(0.38, 1.0, 0.28, st.stone, P.stone, 0, 1.0, 0);
      b.box(0.28, 0.3, 0.28, st.stone, P.stone, 0, 1.65, 0);
      b.box(0.12, 0.6, 0.12, st.stone, P.stone, -0.28, 1.1, 0.1, 0, 0.3);
      b.box(0.12, 0.6, 0.12, st.stone, P.stone, 0.28, 1.1, 0.1, 0, -0.3);
      b.box(0.06, 0.8, 0.06, st.steel, P.steel, 0.3, 1.0, 0.25, 0, -0.1);
      break;
  }

  if (sc !== 1) b.pop();
  b.pop();

  // register its light, if it has one
  const L = DECOR_LIGHT[d.kind];
  if (L && emitters) {
    emitters.push({
      x: pos.x + Math.sin(yaw) * 0.45, z: pos.z + Math.cos(yaw) * 0.45,
      y: d.kind === 'chandelier' ? WALL_H - 1.4 * sc : L.y * sc,
      color: L.color, power: L.power * (sc > 1 ? 1.5 : 1), range: L.range * (sc > 1 ? 1.4 : 1),
      kind: L.kind, phase: (d.seed % 628) / 100,
    });
  }
  return { x: pos.x, z: pos.z, r: (DECOR_R[d.kind] || 0) * sc };
}

// ---------------------------------------------------------------------------
//  Wall torches
// ---------------------------------------------------------------------------
function drawTorch(b, t, theme, emitters, high) {
  const st = styles(), P = palette(theme);
  const x = (t.x + 0.5) * TILE + t.dx * 1.42, z = (t.y + 0.5) * TILE + t.dy * 1.42;
  const y = high ? 3.6 : 2.15;
  b.push(x, y, z, Math.atan2(-t.dx, -t.dy));
  b.wedge(0.11, 0.46, 0.11, 0.78, st.iron, P.iron, 0, -0.1, 0, 0, 0.22);   // bracket, tapering up
  b.wedge(0.19, 0.12, 0.19, 0.72, st.iron, rgb(0x3a332c), 0, 0.14, 0.03);  // the cup
  // A flame is a teardrop, not a stack of bricks: three nested cones, each
  // hotter and narrower than the one under it.
  b.wedge(0.24, 0.17, 0.24, 0.34, st.flameWarm, rgb(0xff8c34), 0, 0.25, 0.04);
  b.wedge(0.15, 0.21, 0.15, 0.22, st.flameHot, rgb(0xffcf8a), 0, 0.32, 0.04);
  b.wedge(0.085, 0.16, 0.085, 0.12, st.flameHot, rgb(0xfff2d0), 0, 0.42, 0.04);
  b.pop();
  emitters.push({
    x: x - t.dx * 0.6, z: z - t.dy * 0.6, y: y + 0.25,
    color: theme.fire || 0xff9c50, power: theme.torchPower, range: 12, kind: 'torch',
    phase: (t.x * 7 + t.y * 13) % 628 / 100,
  });
}
