// ============================================================================
//  ROOM ARCHETYPES
// ----------------------------------------------------------------------------
//  The floor generator (gen.js) decides where rooms are and how they connect.
//  This file decides what is INSIDE one: beds line up along the wall in a
//  barracks, bookshelves form aisles you walk down in a library, sarcophagi
//  sit in rows in a crypt, the forge has a furnace on one wall and an anvil.
//
//  These are the two axes kept apart deliberately. A floor STYLE (warren,
//  caves, aisles, bazaar...) carves tiles; a room ARCHETYPE furnishes them.
//  A barracks looks like a barracks whether it is in a tavern or a jungle.
//
//  Every arranger is handed a ctx whose put/prop refuse a placement that
//  would cut the floor in two, so furniture can never wall a guard in.
// ============================================================================

const ROOM_THEMES = {
  generic:   { edge: [['crates', 0, 2], ['barrels', 0, 2], ['sacks', 0, 1], ['urn', 0, 2]],
               inner: [], floor: [['bones', 0, 2], ['rug', 0, 1], ['candles', 0, 1]], props: [1, 3] },
  barracks:  { edge: [['banner', 1, 2]], inner: [], floor: [['bones', 0, 1], ['candles', 0, 2]], props: [1, 2], layout: 'barracks' },
  messhall:  { edge: [['barrels', 1, 2], ['sacks', 1, 2], ['urn', 0, 2]], inner: [], floor: [['bones', 1, 3], ['candles', 1, 2]], props: [1, 2], special: [['pantry', 1, 1]], layout: 'messhall' },
  brewery:   { edge: [['bookshelf', 1, 2], ['barrels', 1, 1]], inner: [], floor: [['rug', 0, 1], ['candles', 1, 2]], props: [0, 0], special: [['potions', 1, 3]], layout: 'brewery' },
  library:   { edge: [['urn', 1, 2]], inner: [], floor: [['rug', 1, 1], ['candles', 1, 2]], props: [1, 2], layout: 'library' },
  storeroom: { edge: [['sacks', 1, 2], ['urn', 1, 3]], inner: [], floor: [['bones', 0, 1]], props: [2, 3], special: [['pantry', 0, 1]], layout: 'storeroom' },
  shrine:    { edge: [['urn', 1, 3]], inner: [], floor: [], props: [1, 2], layout: 'shrine' },
  kitchen:   { edge: [['barrels', 1, 2], ['sacks', 1, 2], ['urn', 1, 2]], inner: [], floor: [['bones', 1, 2]], props: [1, 2], layout: 'kitchen' },
  forge:     { edge: [['barrels', 0, 1], ['urn', 0, 2]], inner: [], floor: [['bones', 0, 1]], props: [0, 1], special: [['anvil', 1, 1]], layout: 'forge' },
  prison:    { edge: [], inner: [], floor: [['bones', 2, 4], ['straw', 1, 3]], props: [0, 1], special: [['cage', 2, 3]], layout: 'prison' },
  crypt:     { edge: [['urn', 1, 2]], inner: [], floor: [['bones', 2, 4], ['candles', 2, 3]], props: [0, 1], special: [['sarcophagus', 2, 4]], layout: 'crypt' },
  wellroom:  { edge: [['barrels', 0, 2], ['urn', 0, 2]], inner: [], floor: [['moss', 2, 4]], props: [0, 1], special: [['well', 1, 1]], layout: 'wellroom' },
  grotto:    { edge: [], inner: [], floor: [['shroom', 5, 9], ['moss', 3, 6], ['bones', 0, 2]], props: [1, 2], layout: 'grotto' },
  guardpost: { edge: [['weaponrack', 1, 1], ['banner', 1, 2]], inner: [], floor: [['candles', 1, 2]], props: [1, 2], layout: 'guardpost' },
  cistern:   { edge: [['urn', 0, 2]], inner: [], floor: [['moss', 2, 5]], props: [1, 2], layout: 'cistern' },

  armory:    { edge: [['banner', 2, 3], ['weaponrack', 1, 1]], inner: [], floor: [['candles', 1, 2], ['rug', 0, 1]], props: [0, 0], special: [['rack', 1, 3]], layout: 'armory' },
  vault:     { edge: [['banner', 1, 2], ['statue', 1, 2]], inner: [], floor: [['rug', 1, 1], ['candles', 1, 2]], props: [0, 0], special: [['vaultchest', 2, 3]], layout: 'vault' },
  lockedbrew:{ edge: [['bookshelf', 1, 2], ['barrels', 1, 1]], inner: [], floor: [['rug', 1, 1], ['candles', 1, 2]], props: [0, 0], special: [['potions', 1, 3]], layout: 'brewery' },

  // The merchant's room. Furnished but never given loot props: the counter and
  // the merchant behind it are placed afterwards, and guards never patrol here.
  shop:      { edge: [['bookshelf', 2, 3], ['barrels', 0, 1], ['urn', 0, 1]], inner: [], floor: [['rug', 1, 1], ['candles', 2, 3]], props: [0, 0] },
  // Quest rooms, placed late into solid rock. Deliberately sparse: the thing
  // inside them (a mini-boss, a prisoner) is what the room is for.
  lair:      { edge: [['banner', 1, 2]], inner: [], floor: [['bones', 2, 4], ['rug', 0, 1]], props: [0, 1], layout: 'lair' },
  cell:      { edge: [], inner: [], floor: [['bones', 1, 3], ['straw', 1, 2]], props: [0, 0], layout: 'cell' },
};

function* wallRun(m, side) {
  if (side === 'n') for (let x = m.x + 1; x < m.x + m.w - 1; x++) yield { x, y: m.y, yaw: Math.PI };
  if (side === 's') for (let x = m.x + 1; x < m.x + m.w - 1; x++) yield { x, y: m.y + m.h - 1, yaw: 0 };
  if (side === 'w') for (let y = m.y + 1; y < m.y + m.h - 1; y++) yield { x: m.x, y, yaw: -Math.PI / 2 };
  if (side === 'e') for (let y = m.y + 1; y < m.y + m.h - 1; y++) yield { x: m.x + m.w - 1, y, yaw: Math.PI / 2 };
}

const ROOM_LAYOUTS = {
  // Beds in a row down the long wall, a footlocker between each pair.
  barracks(r, m, ctx, rng, ck) {
    const horiz = m.w >= m.h;
    const side = horiz ? (rng() < 0.5 ? 'n' : 's') : (rng() < 0.5 ? 'w' : 'e');
    let i = 0;
    for (const t of wallRun(m, side)) {
      if (i % 2 === 0) { if (!ctx.put('bed', t.x, t.y, { edge: true, yaw: t.yaw }, ck)) i++; }
      else if (rng() < 0.5) ctx.prop('chest', t.x, t.y, {}, ck);
      i++;
    }
    const opp = { n: 's', s: 'n', w: 'e', e: 'w' }[side];
    let k = 0;
    for (const t of wallRun(m, opp)) {
      if (k === 1) ctx.put('weaponrack', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
      else if (k % 3 === 2 && rng() < 0.6) ctx.put('bed', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
      k++;
    }
    ctx.put('table', m.x + (m.w >> 1), m.y + (m.h >> 1) + (horiz ? 1 : 0), {}, ck);
  },

  // Two long tables down the middle with benches, hearth on the short wall.
  messhall(r, m, ctx, rng, ck) {
    const horiz = m.w >= m.h;
    const rows = horiz ? Math.min(2, Math.floor((m.h - 2) / 2)) : Math.min(2, Math.floor((m.w - 2) / 2));
    for (let n = 0; n < rows; n++) {
      if (horiz) {
        const y = m.y + 2 + n * Math.max(2, Math.floor((m.h - 3) / rows));
        for (let x = m.x + 1; x < m.x + m.w - 1; x += 2) ctx.put('longtable', x, y, { yaw: 0 }, ck);
        for (let x = m.x + 1; x < m.x + m.w - 1; x += 2) if (rng() < 0.7) ctx.put('bench', x, y + 1, { yaw: 0 }, ck);
      } else {
        const x = m.x + 2 + n * Math.max(2, Math.floor((m.w - 3) / rows));
        for (let y = m.y + 1; y < m.y + m.h - 1; y += 2) ctx.put('longtable', x, y, { yaw: Math.PI / 2 }, ck);
        for (let y = m.y + 1; y < m.y + m.h - 1; y += 2) if (rng() < 0.7) ctx.put('bench', x + 1, y, { yaw: Math.PI / 2 }, ck);
      }
    }
    const t = [...wallRun(m, horiz ? 'w' : 'n')][1];
    if (t) ctx.put('hearth', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
  },

  // Bookshelf aisles you can actually walk down and hide between.
  library(r, m, ctx, rng, ck) {
    const horiz = m.w >= m.h;
    if (horiz) {
      for (let x = m.x + 2; x <= m.x + m.w - 3; x += 3)
        for (let y = m.y + 1; y <= m.y + m.h - 2; y++)
          if (y !== m.y + (m.h >> 1)) ctx.put('bookshelf', x, y, { yaw: Math.PI / 2 }, ck);
    } else {
      for (let y = m.y + 2; y <= m.y + m.h - 3; y += 3)
        for (let x = m.x + 1; x <= m.x + m.w - 2; x++)
          if (x !== m.x + (m.w >> 1)) ctx.put('bookshelf', x, y, { yaw: 0 }, ck);
    }
    for (const side of ['n', 's']) for (const t of wallRun(m, side)) if (rng() < 0.25) ctx.put('bookshelf', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
    ctx.put('table', m.x + (m.w >> 1), m.y + (m.h >> 1), {}, ck);
  },

  // Crate stacks on a grid with aisles between them.
  storeroom(r, m, ctx, rng, ck) {
    for (let y = m.y + 1; y <= m.y + m.h - 2; y += 2)
      for (let x = m.x + 1; x <= m.x + m.w - 2; x += 2)
        if (rng() < 0.65) ctx.put(rng() < 0.6 ? 'crates' : 'barrels', x, y, { yaw: rng.int(0, 3) * Math.PI / 2 }, ck);
  },

  // Altar centred on the far wall, statues flanking, a runner of rug and
  // candles leading up to it. The one room that is deliberately symmetrical.
  shrine(r, m, ctx, rng, ck) {
    const horiz = m.w >= m.h;
    const cx = m.x + (m.w >> 1), cy = m.y + (m.h >> 1);
    const ax = horiz ? m.x + 1 : cx, ay = horiz ? cy : m.y + 1;
    ctx.put('altar', ax, ay, { yaw: horiz ? -Math.PI / 2 : Math.PI }, ck);
    for (const d of [-1, 1]) {
      const sx = horiz ? ax : cx + d * 2, sy = horiz ? cy + d * 2 : ay;
      ctx.put('statue', sx, sy, { yaw: horiz ? -Math.PI / 2 : Math.PI }, ck);
    }
    for (let i = 2; i < (horiz ? m.w : m.h) - 1; i++) {
      const px = horiz ? m.x + i : cx, py = horiz ? cy : m.y + i;
      ctx.put('rug', px, py, { yaw: horiz ? Math.PI / 2 : 0 });
      if (i % 2 === 0) for (const d of [-1, 1]) {
        const qx = horiz ? px : cx + d, qy = horiz ? cy + d : py;
        ctx.put('candles', qx, qy, {});
      }
    }
  },

  // Hearth, prep benches in an L, pots hanging over the fire.
  kitchen(r, m, ctx, rng, ck) {
    const t = [...wallRun(m, 'n')][Math.max(0, (m.w >> 1) - 2)];
    if (t) ctx.put('hearth', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
    if (t) ctx.put('cauldron', t.x + 1, t.y, { edge: true, yaw: t.yaw }, ck);
    for (const s of ['w', 'e']) { let i = 0; for (const u of wallRun(m, s)) { if (i % 2 === 1) ctx.put('prepbench', u.x, u.y, { edge: true, yaw: u.yaw }, ck); i++; } }
    ctx.put('longtable', m.x + (m.w >> 1), m.y + (m.h >> 1), { yaw: 0 }, ck);
    for (const u of wallRun(m, 's')) if (rng() < 0.4) ctx.put('sacks', u.x, u.y, { edge: true, yaw: u.yaw }, ck);
  },

  // Furnace on one wall throwing orange light, anvil in the middle, quench
  // barrel beside it, racks of half-finished blades on the opposite wall.
  forge(r, m, ctx, rng, ck) {
    const t = [...wallRun(m, 'n')][Math.max(0, (m.w >> 1) - 1)];
    if (t) ctx.put('furnace', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
    const cx = m.x + (m.w >> 1), cy = m.y + (m.h >> 1);
    ctx.prop('anvil', cx, cy, {}, ck);
    ctx.put('quench', cx + 1, cy, {}, ck);
    for (const u of wallRun(m, 's')) if (rng() < 0.45) ctx.put('weaponrack', u.x, u.y, { edge: true, yaw: u.yaw }, ck);
    for (const u of wallRun(m, 'e')) if (rng() < 0.3) ctx.put('crates', u.x, u.y, { edge: true, yaw: u.yaw }, ck);
  },

  // Barred cells down one wall, straw and chains inside, a key-less lock.
  prison(r, m, ctx, rng, ck) {
    const horiz = m.w >= m.h;
    const side = horiz ? 'n' : 'w';
    let i = 0;
    for (const t of wallRun(m, side)) {
      if (i % 2 === 0) {
        ctx.put('cellbars', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
        const inx = t.x + (side === 'n' ? 0 : 1), iny = t.y + (side === 'n' ? 1 : 0);
        if (rng() < 0.6) ctx.put('straw', inx, iny, {});
        if (rng() < 0.4) ctx.put('chain', t.x, t.y, { edge: true, yaw: t.yaw });
      }
      i++;
    }
    ctx.put('table', m.x + (m.w >> 1), m.y + (m.h >> 1), {}, ck);
    for (const t of wallRun(m, horiz ? 's' : 'e')) if (rng() < 0.3) ctx.put('bones', t.x, t.y, {});
  },

  // Sarcophagi in two rows, candles between them, cobwebs overhead.
  crypt(r, m, ctx, rng, ck) {
    const horiz = m.w >= m.h;
    for (let n = 0; n < 2; n++) {
      if (horiz) {
        const y = m.y + 1 + n * Math.max(2, m.h - 3);
        for (let x = m.x + 1; x < m.x + m.w - 1; x += 2) if (rng() < 0.7) ctx.prop('sarcophagus', x, y, { yaw: 0 }, ck);
      } else {
        const x = m.x + 1 + n * Math.max(2, m.w - 3);
        for (let y = m.y + 1; y < m.y + m.h - 1; y += 2) if (rng() < 0.7) ctx.prop('sarcophagus', x, y, { yaw: Math.PI / 2 }, ck);
      }
    }
    ctx.put('statue', m.x + (m.w >> 1), m.y + (m.h >> 1), {}, ck);
    ctx.put('cobweb', m.x + 1, m.y + 1, { yaw: 0 });
  },

  // A well dead centre, moss creeping out from it, buckets round the rim.
  wellroom(r, m, ctx, rng, ck) {
    const cx = m.x + (m.w >> 1), cy = m.y + (m.h >> 1);
    ctx.prop('well', cx, cy, { yaw: 0 }, ck);
    for (const [dx, dy] of NEIGH8) if (rng() < 0.5) ctx.put('moss', cx + dx, cy + dy, {});
    for (const s of ['n', 's', 'w', 'e']) for (const t of wallRun(m, s)) if (rng() < 0.2) ctx.put('barrels', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
  },

  // Glowing mushroom clusters, no furniture, a few boulders for cover.
  grotto(r, m, ctx, rng, ck) {
    for (let y = m.y + 1; y < m.y + m.h - 1; y++) for (let x = m.x + 1; x < m.x + m.w - 1; x++) {
      if (rng() < 0.22) ctx.put('shroom', x, y, {});
      else if (rng() < 0.08) ctx.put('boulder', x, y, {}, ck);
    }
  },

  // A table with a map on it, two braziers, a rack. Guards gather here.
  guardpost(r, m, ctx, rng, ck) {
    const cx = m.x + (m.w >> 1), cy = m.y + (m.h >> 1);
    ctx.put('table', cx, cy, { yaw: 0 }, ck);
    ctx.put('bench', cx, cy + 1, { yaw: 0 }, ck);
    for (const d of [-1, 1]) ctx.put('brazier', cx + d * 2, cy, {}, ck);
    for (const t of wallRun(m, 'n')) if (rng() < 0.3) ctx.put('crates', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
  },

  // Standing water, pillars rising out of it. Loud to cross: the guards hear.
  cistern(r, m, ctx, rng, ck) {
    for (let y = m.y + 1; y < m.y + m.h - 1; y++) for (let x = m.x + 1; x < m.x + m.w - 1; x++)
      if ((x + y) % 7 !== 0) ctx.put('water', x, y, { yaw: 0 });
    for (let y = m.y + 2; y <= m.y + m.h - 3; y += 3) for (let x = m.x + 2; x <= m.x + m.w - 3; x += 3)
      ctx.put('pillar', x, y, {}, ck);
  },

  // Locked rooms: everything on display, lit from above.
  armory(r, m, ctx, rng, ck) {
    for (const s of ['n', 's', 'w', 'e']) for (const t of wallRun(m, s)) if (rng() < 0.45) ctx.put('weaponrack', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
    ctx.put('table', m.x + (m.w >> 1), m.y + (m.h >> 1), {}, ck);
  },
  vault(r, m, ctx, rng, ck) {
    for (const d of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) ctx.put('statue', m.x + (m.w >> 1) + d[0], m.y + (m.h >> 1) + d[1], {}, ck);
    ctx.put('rug', m.x + (m.w >> 1), m.y + (m.h >> 1), { yaw: 0 });
  },
  brewery(r, m, ctx, rng, ck) {
    const t = [...wallRun(m, 'n')][1];
    if (t) ctx.put('cauldron', t.x, t.y, { edge: true, yaw: t.yaw }, ck);
    for (const u of wallRun(m, 's')) if (rng() < 0.5) ctx.put('bookshelf', u.x, u.y, { edge: true, yaw: u.yaw }, ck);
  },

  // The mini-boss lair. A trophy rug, bones, and nothing you could hide behind:
  // the room is a ring you fight in, so it is furnished only around the edge.
  lair(r, m, ctx, rng, ck) {
    const cx = m.x + (m.w >> 1), cy = m.y + (m.h >> 1);
    ctx.put('rug', cx, cy, { yaw: 0 });
    for (const d of [[-1, -1], [1, 1]]) ctx.put('bones', cx + d[0] * 2, cy + d[1], {});
    for (const s of ['n', 's']) for (const t of wallRun(m, s)) if (rng() < 0.3) ctx.put('banner', t.x, t.y, { edge: true, yaw: t.yaw });
  },

  // The prisoner's cell. Straw, a bucket, chains on the wall. The captive is
  // placed later, on the tile farthest from the door.
  cell(r, m, ctx, rng, ck) {
    for (const s of ['n', 's', 'w', 'e']) for (const t of wallRun(m, s)) if (rng() < 0.35) ctx.put('chain', t.x, t.y, { edge: true, yaw: t.yaw });
    for (let y = m.y + 1; y < m.y + m.h - 1; y++) for (let x = m.x + 1; x < m.x + m.w - 1; x++)
      if (rng() < 0.35) ctx.put('straw', x, y, {});
  },
};
