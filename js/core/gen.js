// ============================================================================
//  THE FLOOR GENERATOR
// ----------------------------------------------------------------------------
//  Pure grid logic: no THREE, no meshes, no globals written. Given a seed it
//  returns the same floor every time, which is what lets two machines in co-op
//  generate the same dungeon from one number instead of shipping it over
//  the wire, and what lets the next floor be built in idle time.
//
//  Two axes, kept deliberately apart:
//    a FLOOR STYLE (below) carves tiles - how rooms are shaped and connected;
//    a ROOM ARCHETYPE (roomlayouts.js) furnishes one once it exists.
//  So a barracks looks like a barracks whether it is in a tavern or a jungle,
//  while the tavern's warren and the jungle's clearings feel nothing alike.
//
//  makeRng and the tile constants live in base.js.
// ============================================================================

// ---- Theme schema: one object per theme. THEMES, THEME_GIMMICK, THEME_NATIVES and THEME_BOSS below are views of it. ----
//   pal: colours (wall/floor/ceil base, fog, torch light).  fog.density: FogExp2.  tex: keys into main.js TEX_GENERATORS.
//   sky: 'night' | 'day' = no ceiling plane; one unlit sky dome (night: Orchard, day: Jungle) follows the camera instead.
//   wallStyle: 'box' (one InstancedMesh of boxes), or a round style in main.js WALL_GEO: 'shrub' (Orchard hedges and apple-tree trunks), 'tree' (Jungle), 'rock' (Cellar caves): lumpy blobs, visual only (collision stays tiles). At most 3 wall meshes.  layout.style: 'rooms' is the original generator (no extra rng calls).
//   doors: style ('plank' | later 'cave', 'ice', 'spore', 'gate'), keyNames per locked room type, openAnim.  natives/boss: see js/enemytypes.js.
//   mechanic: kind (the floor decal; no n = no decals), n: how many per floor, hush: noise multiplier, hint: the first-floor log line.
// Layout styles (layoutFloor reads these; the style 'rooms' is the original generator, byte for byte). span: the biggest room side, roomCountMul: x the room target,
// extChance: odds of a second rectangle (L/T shape, or a side chapel in halls), loops: extra corridors (0 = the original rule), loopMax: longest loop corridor, maxShop: biggest room the shop may take.
// clearings (Jungle): big rooms with eroded corners and sparse tree pillars, wide corridors.  halls (Frozen Chapel): long naves with a colonnade and side chapels.
const FLOOR_STYLES = {
  rooms:     { style: 'rooms',     roomMin: 4, roomMax: 8, span: 8,  roomCountMul: 1,    extChance: 0.3, wideChance: 0.3,  loops: 0, loopMax: 16, pillarChance: 0.75, maxShop: 60 },
  // caves (Mushroom Cellar): small eroded chambers (2 more than usual), one-tile corridors that wobble.  aisles (Clockwork Library): ordinary rooms where aisleChance of them get parallel shelf rows (one open aisle tile between the rows) and sliding shelves.
  caves:     { style: 'caves',     roomMin: 4, roomMax: 5, span: 5,  roomCountMul: 0.6,  roomExtra: 2, extChance: 0.2, wideChance: 0, loops: 2, loopMax: 20, pillarChance: 0, jitter: 0.3, maxShop: 60,
               typeW: { big: [2, 1, 0, 2, 0.3, 4, 0.5], small: [3, 0.5, 0, 2, 0.3, 4, 0.5] } },   // storerooms and breweries, no mess halls (too small for their pantry): a cellar
  aisles:    { style: 'aisles',    roomMin: 5, roomMax: 8, span: 8,  roomCountMul: 1,    extChance: 0.3, wideChance: 0.3,  loops: 0, loopMax: 16, pillarChance: 0, maxShop: 60, aisleChance: 0.6,
               typeW: { big: [2, 1, 1, 1.5, 4, 1, 1], small: [3, 0.5, 0.3, 2, 3, 1, 1] } },
  // warren (Sunken Tavern): one big taproom hub (hub: its width and height ranges) in the middle of the map, small cellar rooms round it, short crooked corridors (jitter) and a few loops.
  // orchard (Moonlit Orchard): big open rectangular rooms laid out in rows of trees (grid: a trunk every 3 tiles across and every 2 down), wide lanes between them.
  warren:    { style: 'warren',    roomMin: 4, roomMax: 5, span: 5,  roomCountMul: 0.7,  roomExtra: 2, extChance: 0.25, wideChance: 0, loops: 3, loopMax: 22, pillarChance: 0.45, jitter: 0.4, maxShop: 60, hub: [9, 11, 7, 9],
               typeW: { big: [1, 1, 3, 1, 0.3, 2, 0.3], small: [2, 1, 0.5, 1.5, 0.3, 3, 0.3] } },   // taprooms and cellars: mess halls and storerooms
  orchard:   { style: 'orchard',   roomMin: 7, roomMax: 10, span: 10, roomCountMul: 0.6, extChance: 0.15, wideChance: 0.8, loops: 2, loopMax: 24, pillarChance: 0.9, grid: [3, 2], maxShop: 140,
               typeW: { big: [2, 3, 1, 0.5, 0.5, 1.5, 1], small: [3, 1, 0.3, 1, 1, 2, 1.5] } },
  // bazaar (Goblin Market): big market squares crossed by an open three tile lane through the middle; stallChance of the four quadrants of each square (7 or more tiles a side) hold a stall cluster (a block of 2 to 4 by 2 to 3 wall tiles, one tile in from the walls). Wide, busy corridors, many loops.
  bazaar:    { style: 'bazaar',    roomMin: 8, roomMax: 11, span: 11, roomCountMul: 0.55, extChance: 0.2, wideChance: 0.6, loops: 3, loopMax: 22, pillarChance: 0, maxShop: 120, stallChance: 0.8,
               typeW: { big: [3, 2, 2, 1, 0.5, 4, 0.2], small: [3, 1, 1, 1.5, 0.5, 4, 0.2] } },   // stores, barracks and mess halls: a market, no shrines
  clearings: { style: 'clearings', roomMin: 6, roomMax: 11, span: 11, roomCountMul: 0.6,  extChance: 0.3, wideChance: 0.7,  loops: 3, loopMax: 24, pillarChance: 0.3,  maxShop: 140 },
  halls:     { style: 'halls',     roomMin: 7, roomMax: 9, span: 12, roomCountMul: 0.75, extChance: 0.7, wideChance: 0.15, loops: 1, loopMax: 20, pillarChance: 0.9,  maxShop: 140,
               typeW: { big: [2, 2, 0.5, 0.5, 1.5, 1, 5], small: [2, 0.5, 0.2, 1, 1, 1, 4] } },   // room type weights: shrines (the pews and altar) dominate
};
const keysOf = n => ({ armory: n, vault: n, brewery: n, lair: n, cell: n });   // one key name for every locked room type of a theme
const KEYS_DEFAULT = { armory: 'Armory Key', vault: 'Vault Key', brewery: 'Brewery Key', lair: 'Lair Key', cell: 'Cell Key' };
const mkTheme = (name, id, pal, o) => ({
  name, id, pal, fog: { density: 0.085 }, tex: { wall: 'stone', floor: 'tile', ceil: 'beams' }, wallStyle: 'box', layout: FLOOR_STYLES.rooms,
  doors: { style: 'plank', keyNames: KEYS_DEFAULT, openAnim: 'slide' }, sky: false, props: {}, natives: null, boss: null, mechanic: { kind: null }, audio: null, ...o,
});
const THEME_DEFS = [
  mkTheme('The Sunken Tavern', 'tavern', { wall: '#6b4a2f', floor: '#4a3524', ceil: '#2b1f16', fog: 0x120c08, light: 0xffb060 }, {
    fog: { density: 0.095 }, tex: { wall: 'planks', floor: 'wetwood', ceil: 'beams' }, layout: { ...FLOOR_STYLES.warren },
    doors: { style: 'hatch', keyNames: keysOf('Cask Key'), openAnim: 'barred', noise: 5 },
    props: { edge: [['keg', 1, 3], ['hearth', 0, 1]], inner: [['longtable', 1, 2]], floor: [['lantern', 1, 2]], locked: [['keg', 1, 2], ['lantern', 1, 1]] },
    natives: { commons: ['cook', 'bandit', 'rat'], elite: 'bouncer', prefer: { cook: 'messhall', bandit: 'barracks', rat: 'storeroom' } },
    boss: { name: 'Giant Innkeeper', dress: 'innkeeper' },
    // Flooded warren: a big taproom, tight cellars, crooked passages. Locked rooms are BARRED HATCHES (barrel-stave doors with iron hoops and a crossbar; the Cask Key). Mechanic WATER: flooded patches
    // slow you (x slow) and anyone else (enemySlow); a walking step splashes splash m, a sprinting one splashRun m; creeping through is silent.
    mechanic: { kind: 'puddle', n: [8, 12], hint: 'The cellars are flooded: wading slows you, and walking or running through the water splashes. Creep and it is silent.',
      TUNE: { slow: 0.75, splash: 6, splashRun: 10, enemySlow: 0.7 } } }),   // slow: your speed x in water, splash/splashRun: noise metres walking/sprinting (crouched: none), enemySlow: a guard's speed x in water
  mkTheme('The Moonlit Orchard', 'orchard', { wall: '#3d5a3a', floor: '#2f4a2a', ceil: '#0e1626', fog: 0x070b14, light: 0xa8c0ff }, {
    fog: { density: 0.06 }, tex: { wall: 'hedge', floor: 'grass', ceil: 'starry' }, wallStyle: 'shrub', sky: 'night', layout: { ...FLOOR_STYLES.orchard },
    doors: { style: 'garden', keyNames: keysOf('Garden Key'), openAnim: 'fold', noise: 4 },
    props: { noCeil: true, edge: [['hedge', 2, 4]], inner: [['appletree', 2, 4], ['well', 0, 1]], floor: [['fruit', 2, 4], ['fireflies', 2, 3]], locked: [['fireflies', 1, 2], ['fruit', 1, 1]] },
    natives: { commons: ['bandit'], signature: 'scarecrow', elite: 'warden', bonus: { wolf: 1, archer: 1 }, prefer: { bandit: 'barracks' } },
    boss: { name: 'Harvest King', dress: 'king', skin: 0xb88a3a },
    // Open night orchard: rows of apple trees, hedge walls, a starry sky, pale blue moonlight. Locked rooms are IRON GARDEN GATES (vine-wound; the Garden Key; they fold aside). Mechanic MOONLIGHT: bright
    // moonlit patches show you (guards see you x moon as far), shade under the trees hides you (x shade). No rustle, no noise rule: pure sight.
    mechanic: { kind: 'moon', n: [7, 10], also: [{ kind: 'shade', n: [7, 10] }], hint: 'Moonlit patches show you up to guards; the shade under the trees hides you. Scarecrows are not all scenery.',
      TUNE: { moon: 1.3, shade: 0.6 } } }),   // moon: guards see you x this on a moonlit patch, shade: x this in the shade
  // Clockwork Library: dark wood and brass, bookshelf walls, a parquet floor, warm light. Layout 'aisles': parallel shelf rows with an open aisle between, and shelf blocks that slide on a timer.
  // Locked rooms are CLOCKWORK GATES (brass bars and spinning cogs, the gate slides up; the Gear Key). Mechanic: the hush (a rule, not a decal) and MOVING SHELVES: a 2 tile shelf block slides 2 tiles every
  // shelfEvery seconds. It grinds for shelfSlide seconds first (a shelfRing m noise), blocks sight and movement while it moves (tiles become walls), and shoves anyone in its way out of it.
  mkTheme('The Clockwork Library', 'library', { wall: '#5a4636', floor: '#3a2d28', ceil: '#241c1a', fog: 0x0e0a08, light: 0xffd890 }, {
    tex: { wall: 'shelf', floor: 'parquet', ceil: 'beams' }, layout: { ...FLOOR_STYLES.aisles },
    doors: { style: 'gate', keyNames: { armory: 'Gear Key', vault: 'Gear Key', brewery: 'Gear Key', lair: 'Gear Key', cell: 'Gear Key' }, openAnim: 'gate', noise: 7 },
    props: { edge: [['ladder', 1, 2], ['clock', 0, 1], ['bookshelf', 0, 2]], inner: [['orrery', 0, 1], ['scrolltable', 1, 2], ['globe', 0, 1]], locked: [['globe', 0, 1], ['scrolltable', 0, 1]] },
    natives: { commons: ['book', 'scholar'], signature: 'golem', elite: 'librarian', prefer: { scholar: 'library', book: 'library' } },
    boss: { name: 'Librarian Lich', dress: 'golem', skin: 0x8a8a90 },
    mechanic: { kind: 'hush', hush: 1.4, hint: 'The library is eerily silent: every sound you make carries 40% farther. Whole shelves grind across the floor now and then: listen for them.',
      TUNE: { shelfMin: 1, shelfMax: 2, shelfEvery: 6, shelfSlide: 1, shelfRing: 6, shelfPush: 0.4 } } }),   // shelfMin/Max: shelf blocks per large room (at generation), shelfEvery: seconds per cycle, shelfSlide: seconds a slide (and its grinding) lasts, shelfRing: noise metres, shelfPush: metres you are shoved clear of the shelf
  // Mushroom Cellar: cap-stone and wine rack walls, a damp dark floor, purple-teal light. Layout 'caves': small eroded chambers and one-tile winding passages. Locked rooms are SPORE SEALS (a fungus
  // mound that shrinks away with the Spore Key and puffs spores: Daze for puffDaze s, within puffR m, for puffDur s). Mechanic: glowcap patches (guards see you glow x farther), dark pockets (stealth x dark,
  // footsteps x darkFoot) and the spore puffer's death cloud, which lingers cloudDur s and dazes whoever stands in it.
  mkTheme('The Mushroom Cellar', 'cellar', { wall: '#4a4458', floor: '#2f2a3c', ceil: '#1a1624', fog: 0x0a0812, light: 0x8ae8d0 }, {
    fog: { density: 0.09 }, tex: { wall: 'cave', floor: 'damp', ceil: 'beams' }, wallStyle: 'rock', layout: { ...FLOOR_STYLES.caves },
    doors: { style: 'spore', keyNames: { armory: 'Spore Key', vault: 'Spore Key', brewery: 'Spore Key', lair: 'Spore Key', cell: 'Spore Key' }, openAnim: 'wither', noise: 6 },
    props: { edge: [['winerack', 1, 3], ['barrels', 0, 1]], inner: [['mushroom', 0, 1]], floor: [['glowmoss', 1, 2], ['stalactites', 1, 2]], locked: [['glowmoss', 1, 2], ['stalactites', 1, 1]] },
    natives: { commons: ['skeleton', 'rat'], signature: 'puffer', elite: 'fungbrute', prefer: { rat: 'storeroom', skeleton: 'storeroom' } },
    boss: { name: 'Fungal Warden', dress: 'fungus', skin: 0x6a5a8a },
    mechanic: { kind: 'glowcap', n: [5, 8], also: [{ kind: 'dark', n: [4, 6] }], hint: 'Glowing spores light you up, but dark pockets hide you and muffle your steps. Spore puffers leave a lingering cloud when they burst.',
      TUNE: { glow: 1.4, dark: 0.7, darkFoot: 0.8, cloudDur: 6, cloudR: 3, cloudDaze: 1, puffDur: 2, puffR: 3, puffDaze: 1 } } }),   // glow: guards see you x this on a glowcap, dark: x on a dark pocket, darkFoot: footstep noise x there, cloudDur/cloudR/cloudDaze: the puffer cloud (s, m, s of Daze), puff*: the same for the seal's spore puff
  // Goblin Market: a crowded bazaar. Canvas-and-timber walls, a cobbled floor strewn with straw, a patchwork cloth ceiling, warm lantern light. Layout 'bazaar': market squares full of stall blocks and alleys.
  // Locked rooms are SHUTTERED STALLS (a rolling slatted shutter under a striped awning; the Stall Key; it clatters up, 5 m). Mechanic CROWD: busy patches where the din masks your footsteps (x din) and you blend
  // in (guards see you x blend); tripwire bells as ever; thieves are twice as common; and a guard watching (within watchR, in sight) when you rifle a chest or barrel is put on notice (awareness watchAware).
  mkTheme('The Goblin Market', 'market', { wall: '#7a5a3a', floor: '#54402a', ceil: '#3a2418', fog: 0x140c06, light: 0xffa040 }, {
    fog: { density: 0.08 }, tex: { wall: 'canvas', floor: 'cobble', ceil: 'patchwork' }, layout: { ...FLOOR_STYLES.bazaar },
    doors: { style: 'shutter', keyNames: keysOf('Stall Key'), openAnim: 'shutter', noise: 5 },
    props: { noBeam: true, edge: [['crates', 1, 3], ['barrels', 1, 2], ['awning', 1, 2], ['stall', 0, 1]], inner: [['stall', 1, 2]], floor: [['lantern', 1, 2], ['festoon', 1, 2]], locked: [['lantern', 1, 1], ['festoon', 1, 1]] },
    natives: { commons: ['mguard', 'boar'], signature: 'thief', elite: 'captain', bonus: { thief: 1 }, prefer: { mguard: 'barracks', boar: 'storeroom' } },
    boss: { name: 'Goblin Warlord', dress: 'warlord', skin: 0x7a9a3a },
    mechanic: { kind: 'crowd', n: [14, 20], also: [{ kind: 'bell', n: [3, 5] }], hint: 'The market din covers your footsteps and hides you in the crowd, but a stallkeeper who sees you rifle a chest raises the alarm. Tripwire bells, and thieves in the crowd.',
      TUNE: { blend: 0.8, din: 0.6, watchR: 10, watchAware: 0.5 } } }),   // blend: guards see you x this on a crowd patch, din: footstep noise x this there, watchR: metres a watching guard sees you rifle a container, watchAware: the awareness it gains (0.35 = suspicious)
  // Frozen Chapel: ice-blue blocks, a frosted nave, long halls with colonnades and side chapels. Locked rooms are ICE SEALS (a glassy slab that shatters down, 8 m noise, the Frost Seal).
  // Mechanic: ice patches (slide, and the slide carries on a moment after you leave them), footprints in the snow that guards follow, and wind that muffles a crouching player.
  mkTheme('The Frozen Chapel', 'chapel', { wall: '#8aa6c0', floor: '#6a7e94', ceil: '#2a3a4e', fog: 0x0a1018, light: 0xc8e4ff }, {
    fog: { density: 0.07 }, tex: { wall: 'iceblock', floor: 'frost', ceil: 'vault' }, layout: { ...FLOOR_STYLES.halls },
    doors: { style: 'ice', keyNames: { armory: 'Frost Seal', vault: 'Frost Seal', brewery: 'Frost Seal', lair: 'Frost Seal', cell: 'Frost Seal' }, openAnim: 'sink', noise: 8 },
    props: { edge: [['candlestand', 1, 2], ['shaft', 1, 2]], inner: [['pew', 2, 4], ['brokenaltar', 0, 1]], floor: [['icicles', 1, 2], ['snowdrift', 1, 3]], locked: [['icicles', 1, 2], ['snowdrift', 0, 1]] },
    natives: { commons: ['skeleton', 'cultist'], signature: 'wisp', elite: 'iceknight', prefer: { cultist: 'shrine', skeleton: 'shrine' } },
    boss: { name: 'Frost Giant', dress: 'frost', skin: 0x9ac4e0 },
    mechanic: { kind: 'ice', n: [5, 8], prints: true, hint: 'Ice makes you slide, and your footprints in the snow lead guards to you. The wind muffles a crouching player.',
      TUNE: { slip: 2.2, carry: 0.6, printAge: 10, printSusp: 0.5, printGap: 1.2, printSight: 5, wind: 0.8 } } }),   // slip: steering rate on ice (14 normally), carry: seconds the slide lasts after leaving it, printAge: seconds a print lasts, printSusp: awareness a print gives, printGap: metres between prints, printSight: how near a guard must be, wind: noise x while crouched
  // Jungle: vine stone, a canopy ceiling, a moss floor, dappled green-gold light, rough walls. Locked rooms are CAVE MOUTHS (boulders and a vine curtain over a dark hole, rolling up with the Cave Key;
  // the room behind is a dark cave). Mechanic: brush patches hide a player (a stealth bonus only, enemies still see through it) but rustle; enemies standing in brush are drawn faint.
  mkTheme('The Overgrown Ruin', 'jungle', { wall: '#55703f', floor: '#3b4a26', ceil: '#1c3a1a', fog: 0x08140a, light: 0xffe8a0 }, {
    fog: { density: 0.075 }, tex: { wall: 'vine', floor: 'moss', ceil: 'canopy' }, wallStyle: 'tree', sky: 'day', layout: { ...FLOOR_STYLES.clearings },
    doors: { style: 'cave', keyNames: { armory: 'Cave Key', vault: 'Cave Key', brewery: 'Cave Key', lair: 'Cave Key', cell: 'Cave Key' }, openAnim: 'roll' },
    props: { noCeil: true, edge: [['hammock', 0, 1]], inner: [['log', 0, 1], ['idol', 0, 1]], floor: [['fern', 3, 5], ['glowmoss', 0, 2], ['vines', 2, 3]], locked: [['glowmoss', 1, 2], ['bones', 1, 2]] },
    natives: { commons: ['dartgoblin', 'strangler'], signature: 'jaguar', elite: 'tribal', prefer: { dartgoblin: 'library', strangler: 'storeroom' } },
    boss: { name: 'Moonfang', dress: 'warlord', skin: 0x5a8a3a },   // the werewolf (js/bossmodels.js) draws its own fur: dress and skin are only the fallback
    mechanic: { kind: 'brush', n: [10, 14], hint: 'Thick brush hides you from guards (more if you crouch) but rustles when you move through it. Jaguars lie in wait.',
      TUNE: { stealth: 0.5, stealthCrouch: 0.35, rustle: 3, fade: 0.45 } } }),   // stealth: guards see you x this in brush, stealthCrouch: crouched, rustle: extra noise metres while moving in brush, fade: opacity of an enemy standing in brush
];
const THEMES = THEME_DEFS;                                  // the stage theme pool (the Final Chamber is not in it)
const THEME_BY_NAME = {}; for (const t of THEME_DEFS) THEME_BY_NAME[t.name] = t;

// The final stage's look (the Cinder Wyrm's arena): a darker, colder chamber (not part of the theme pool; the run never picks it as a stage 1 to 4 theme).
// Dark purple stone under an open night sky (no ceiling), rune pillars ringing the arena, a dais under the boss and a glowing rune circle on the floor (layoutBoss builds them when it is told it is the final arena).
// Mechanic RUNES: the circle swells (a warning of flareWarn s) and flares for flareLen s every flareEvery s; while it flares, anyone standing within flareR m of its centre is seen flareSeen x as far.
const FINAL_THEME = mkTheme('The Final Chamber', 'final', { wall: '#2e2440', floor: '#1c1626', ceil: '#08060e', fog: 0x040208, light: 0xb070ff }, {
  fog: { density: 0.07 }, tex: { wall: 'voidstone', floor: 'obsidian', ceil: 'void' }, sky: 'night',
  mechanic: { kind: 'runes', hint: 'The rune circle swells and flares now and then: stay out of it when it does, or everything sees you.',
    TUNE: { flareEvery: 9, flareLen: 1.6, flareWarn: 1.4, flareR: 21, flareSeen: 1.4 } } });   // flareEvery/flareLen/flareWarn: seconds per cycle, the flare, the build-up before it; flareR: metres from the circle's centre; flareSeen: guards see you x this inside it
THEME_BY_NAME[FINAL_THEME.name] = FINAL_THEME;

// ---- fold in how each theme is DRAWN --------------------------------------
// The declarations above are the theme's RULES: its layout style, its stealth
// mechanic, its creatures, its boss. THEME_LOOK (base.js) is its palette. They
// are written apart because they change for different reasons - a tuning pass
// touches one, an art pass the other - and joined here so the rest of the game
// only ever sees one object. `key` is the short id the renderer indexes by.
for (const t of [...THEME_DEFS, FINAL_THEME]) {
  Object.assign(t, THEME_LOOK[t.id] || THEME_LOOK.tavern, { key: t.id });
}

const MAP_W = 45, MAP_H = 45;               // the boss arena's size
const SAFE_PAD = 12;                        // rock added north of the arena (the map grows to 57 x 57) for the safe room behind the boss's hidden door
// Ordinary floors start small and grow a little: floor 1 is a compact 32 x 32 so the first minutes are not a long walk.
const mapSizeFor = floorNum => [32, 36, 40, 44][Math.min(floorNum, 4) - 1];
const weightedPick = (rng, w) => { let r = rng() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; } return 0; };   // a seeded weighted choice by index
// Chest grade by depth: wooden mostly early, Silver and Ornate more often deeper, Golden rare (and never on floor 1 early).
let genDepth = 0;                           // extra loot depth of the stage being generated (generateFloor sets it from opts.depth, js/main.js effFloor)
const chestTierWeights = floorNum => (floorNum += genDepth, [Math.max(22, 62 - 8 * floorNum), 26 + 2 * floorNum, 8 + 3 * floorNum, 1.5 + 1.4 * floorNum, 0.1 + 0.3 * floorNum]);
const CHEST_ODDS = { locked: 0.12, trap: 0.10 };   // share of ordinary chests that are locked (floor 1 on) or trapped (floor 2 on); never both, never a mimic, same exclusions as mimics
const MIMIC_CHANCE = 0.08;   // share of ordinary chests (floor 2 on) that are mimics; never vault chests, key holders, locked rooms, the shop or the arena
const roomTargetFor = floorNum => [8, 9, 10, 11][Math.min(floorNum, 4) - 1];

// What each theme does to the floor. kind: the decal that marks it. n: how many per floor.
//   puddle: moving steps splash (8 m, 4 m crouched).  grass: a crouched player is half as visible.  glowcap: spore light, you are seen 40% farther.
//   bell: a tripwire that rings a 14 m alarm once.  ice: you slide.  The Library has no decal: all noise carries 40% farther.
const THEME_GIMMICK = {}; for (const t of THEME_DEFS) if (t.mechanic.n) THEME_GIMMICK[t.name] = { kind: t.mechanic.kind, n: t.mechanic.n };   // view of the schema
const THEME_NATIVES = {}, THEME_BOSS = {}; for (const t of THEME_DEFS) { THEME_NATIVES[t.name] = t.natives; THEME_BOSS[t.name] = t.boss; }   // views (js/enemytypes.js reads them)

// What each room type is furnished with: [kind, min, max] per group.
//   edge: against a wall. inner: in the room's interior. floor: flat or small decals.
//   special: lootable props that define the room (always placed).
//   props: [min, max] ordinary loot props (chest, barrel, rubble).
// The key's name and the door's style come from the floor's theme (plank themes keep the classic names).
const keyNameFor = (type, themeName) => { const t = THEME_BY_NAME[themeName]; return (t && t.doors.keyNames[type]) || LOCKED_ROOMS[type].key; };
const doorStyleFor = themeName => { const t = THEME_BY_NAME[themeName]; return t ? t.doors.style : 'plank'; };
// Guards path around these: anything with a collision circle bigger than a
// candle. The first row is the themed furniture, the second the generic
// archetype furniture the room layouts place.
const BLOCKING_DECOR = new Set([
  'stall', 'rpillar', 'keg', 'longtable', 'appletree', 'hedge', 'well', 'bed', 'bookshelf', 'barrels',
  'crates', 'table', 'hearth', 'cauldron', 'altar', 'sacks', 'statue', 'log', 'idol', 'pew',
  'brokenaltar', 'winerack', 'mushroom', 'orrery', 'clock', 'scrolltable', 'globe',
  'furnace', 'cellbars', 'prepbench', 'pillar', 'quench', 'bench', 'boulder', 'weaponrack', 'brazier']);
// Flat or hanging: no collision, and two of them may share a tile with a prop.
const DECALS = new Set([
  'rug', 'bones', 'candles', 'banner', 'fern', 'glowmoss', 'vines', 'icicles', 'snowdrift', 'shaft',
  'stalactites', 'ladder', 'dark', 'lantern', 'fruit', 'fireflies', 'awning', 'festoon',
  'moss', 'shroom', 'straw', 'chain', 'cobweb', 'water']);
const WALLDEC = new Set(['banner', 'shaft', 'ladder', 'awning']);                                                                       // hung on a wall: they share an edge tile and face the room                                                     // never fill a tile alone
const LOCKED_ROOMS = {
  armory:     { w: 7, h: 6, theme: 'armory',     name: 'armory',  key: 'Armory Key' },
  vault:      { w: 5, h: 5, theme: 'vault',      name: 'vault',   key: 'Vault Key' },
  brewery:    { w: 6, h: 5, theme: 'lockedbrew', name: 'brewery', key: 'Brewery Key' },
  lair:       { w: 6, h: 5, theme: 'lair',       name: 'lair',    key: 'Lair Key' },       // the mini-boss room (opts.quest = 'miniboss'), never rolled as a plain locked room
  cell:       { w: 4, h: 4, theme: 'cell',       name: 'cell',    key: 'Cell Key' },       // the prisoner's cell (opts.quest = 'prisoner'), likewise
};
const NEIGH8 = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]];

// A free tile next to a room's centre, used for guard spawns and patrol waypoints. k picks which one.
function roomPoint(f, r, k) {
  for (let j = 0; j < 8; j++) {
    const [dx, dy] = NEIGH8[(k + j) % 8], i = (r.cy + dy) * f.w + r.cx + dx;
    if (f.tiles[i] === T_FLOOR && !f.blocked[i]) return { x: r.cx + dx, y: r.cy + dy };
  }
  return { x: r.cx, y: r.cy - 1 };
}

// opts.armory: this floor must contain the armory (retries with new layouts until it fits). opts.quest: an encounter
// type from js/quests.js ('miniboss', 'shrine', 'wanted', 'thief', 'prisoner' or 'ally'); the layout is retried until it fits, and floor.quest describes it.
// ---- stable ids ------------------------------------------------------------
// Every prop, decor piece, door, torch and spawn gets a `gid` here, at
// generation, in the generator's own order.
//
// This matters more than it looks. Co-op used to send array indices, and the
// receiving machine looked the thing up by position in its own arrays - which
// only works while both machines build those arrays in exactly the same order.
// One extra decor piece, one prop discovered in a different order because the
// renderer walks the floor chunk by chunk, and every index after it points at
// the wrong object: you shoot a barrel and your partner's chest explodes.
//
// A gid is assigned by the generator, which both machines run identically from
// the shared seed, and never by the builder. So the renderer is free to build
// in whatever order suits it, and co-op is decoupled from it for good.
//
// It is IDEMPOTENT and runs twice: once at the end of layout, and again after
// every spawn pass (assignEnemyTypes, spreadEnemies, questSpawn) because those
// add rats, wolves, books, quest enemies. Only what has no gid yet is stamped,
// continuing from f.gidMax, so the ids already handed out never move. A mimic
// chest is also an enemy: its prop keeps its own gid and gets `mgid` for the
// enemy, so a wire id never names two different objects. Nothing here draws a
// random number: the ids are a function of the lists' order, which is seeded.
//
// Things made DURING play (a summon, a boss hazard, a body) take their ids from
// newGid(f): a host-side counter that starts at f.gidMax, so a mid-game id can
// never equal a generated one. Only the host calls it; the guest is told.
function stampIds(f) {
  let n = f.gidMax || 1;
  for (const list of [f.props, f.decor, f.doors, f.torches, f.enemies, f.movers]) {
    if (!list) continue;
    for (const o of list) if (o.gid === undefined) o.gid = n++;
  }
  if (f.props) for (const p of f.props) if (p.mimic && p.mgid === undefined) p.mgid = n++;
  f.gidMax = n;
  return f;
}
const newGid = f => { if (f.gidNext === undefined) f.gidNext = f.gidMax; return f.gidNext++; };

// A hash of everything a peer must agree on: the tile grid, every gid and what it names (kind, spot, type, route, seed). Two machines that built the same
// floor from the same seed get the same string; any drift (an extra rat, a different type, a moved prop) changes it. Two 32-bit FNV lanes, 16 hex digits.
function floorFingerprint(f) {
  let a = 0x811c9dc5, b = 0x9747b28c;
  const mix = n => { n |= 0; a = Math.imul(a ^ n, 16777619) >>> 0; b = Math.imul(b ^ (n + 0x9e3779b9), 0x85ebca6b) >>> 0; b = (b ^ (b >>> 13)) >>> 0; };
  const str = s => { s = String(s === undefined ? '' : s); mix(s.length); for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i)); };
  mix(f.w); mix(f.h);
  for (let i = 0; i < f.tiles.length; i++) mix(f.tiles[i]);
  if (f.blocked) for (let i = 0; i < f.blocked.length; i++) mix(f.blocked[i]);
  mix(f.gidMax | 0);
  const pt = p => { mix(p.x); mix(p.y); };
  for (const [name, list] of [['props', f.props], ['decor', f.decor], ['doors', f.doors], ['torches', f.torches], ['movers', f.movers]]) {
    str(name); if (!list) continue; mix(list.length);
    for (const o of list) { mix(o.gid); str(o.kind); str(o.lock); pt(o); if (o.mimic) { mix(1); mix(o.mgid); } }
  }
  str('enemies'); mix(f.enemies.length);
  for (const e of f.enemies) {
    mix(e.gid); str(e.type); pt(e); mix(e.seed); mix(e.route ? e.route.length : 0); for (const p of e.route || []) pt(p);
    mix(e.boss ? 1 : 0); mix(e.handler === undefined ? -1 : e.handler); mix(e.grp === undefined ? -1 : e.grp); mix(e.qguard ? 1 : 0); str(e.mini && e.mini.name); mix(e.carry ? 1 : 0);
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

function generateFloor(seed, floorNum, opts = {}) {
  genDepth = opts.depth || 0;
  if (opts.boss) return layoutBoss(seed, floorNum, opts.themeName === FINAL_THEME.name);
  let f;
  for (let attempt = 0; attempt < 24; attempt++) {
    f = layoutFloor(seed + attempt * 7777, floorNum, opts);
    if ((!opts.armory || f.rooms.some(r => r.theme === 'armory')) && (!opts.shop || f.shop) && (!opts.quest || f.quest)) break;
  }
  return f;
}

// Boss floor: no rooms, one big lumpy cave arena. The boss waits in the middle, guards patrol the rim,
// loot and statues sit along the walls and you start at the south end. At the north end a hidden door (opened when the boss dies)
// leads through the rock to the safe room, which holds the stairs down (floor.safe).
// Every blocking object is placed so the open floor stays connected (pillars never touch each other
// or the walls, props are checked with a flood fill).
function layoutBoss(seed, floorNum, final = false) {
  const rng = makeRng(seed * 7919 + floorNum * 104729);
  const w = MAP_W + SAFE_PAD, h = MAP_H + SAFE_PAD, cx = w >> 1, cy = (MAP_H >> 1) + SAFE_PAD;
  const tiles = new Uint8Array(w * h), blocked = new Uint8Array(w * h);
  const at = (x, y) => tiles[y * w + x];
  const wallAt = (x, y) => x < 0 || y < 0 || x >= w || y >= h || at(x, y) === T_WALL;
  const dist = (x, y, px, py) => Math.hypot(x - px, y - py);
  const seedOf = () => (rng() * 4294967296) >>> 0;
  const ph = [rng() * 6.28, rng() * 6.28, rng() * 6.28];
  const edgeR = a => 16.5 + 1.6 * Math.sin(3 * a + ph[0]) + 1.2 * Math.sin(5 * a + ph[1]) + 0.8 * Math.sin(8 * a + ph[2]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (dist(x, y, cx, cy) <= edgeR(Math.atan2(y - cy, x - cx))) tiles[y * w + x] = T_FLOOR;

  let sy = cy + Math.floor(edgeR(Math.PI / 2)) - 2; while (at(cx, sy) !== T_FLOOR) sy--;
  // the safe room: 9 x 7 tiles carved into the rock north of the arena, joined to the arena's north tip by a short passage whose
  // first tile is the hidden door. Planned here, carved after the props are placed (so the flood fills below never see it).
  let topY = 0; while (at(cx, topY) !== T_FLOOR) topY++;                       // the arena's northmost floor tile on the centre column
  let minY = topY;
  for (let x = cx - 5; x <= cx + 5; x++) { let y = 0; while (y < minY && at(x, y) !== T_FLOOR) y++; if (y < minY) minY = y; }
  const rB = minY - 3, rT = rB - 6, rX0 = cx - 4, rX1 = cx + 4;                // two wall rows between the arena and the room
  const gate = { x: cx, y: topY }, door = { x: cx, y: topY - 1 };             // the arena tile in front of the door, and the door tile
  const start = { x: cx, y: sy }, stairs = { x: cx, y: rT + 2 };               // the stairs sit two rows in from the north wall, so you can walk round to their open north side
  tiles[start.y * w + start.x] = T_START;

  // rock pillars scattered over the arena (cover); none beside another pillar, a wall, the boss, the start or the stairs
  const open8 = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (wallAt(x + dx, y + dy)) return false; return true; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (at(x, y) !== T_FLOOR || dist(x, y, cx, cy) < 7 || dist(x, y, start.x, start.y) < 5 || dist(x, y, gate.x, gate.y) < 4.5) continue;
    if (open8(x, y) && rng() < 0.1) tiles[y * w + x] = T_WALL;
  }

  const bq = new Int32Array(w * h);
  const reachCount = () => {
    const seen = new Uint8Array(w * h);
    let n = 0, qe = 0;
    bq[qe++] = start.y * w + start.x; seen[bq[0]] = 1;
    while (n < qe) {
      const i = bq[n++], x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, ni = ny * w + nx;
        if (wallAt(nx, ny) || seen[ni] || blocked[ni] || (nx === stairs.x && ny === stairs.y)) continue;
        seen[ni] = 1; bq[qe++] = ni;
      }
    }
    return qe;
  };
  let reach = reachCount();
  const used = new Set(), props = [], decor = [];
  const wallDir = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => wallAt(x + dx, y + dy)) || [0, 1];
  const edge = [];                                         // open tiles touching a wall: where loot and statues go
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (at(x, y) !== T_FLOOR || dist(x, y, start.x, start.y) < 6 || dist(x, y, cx, cy) < 8 || dist(x, y, gate.x, gate.y) < 4) continue;   // keep the door's front clear
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => wallAt(x + dx, y + dy))) edge.push({ x, y });
  }
  rng.shuffle(edge);
  const claim = c => {                                     // a blocking object: never beside another, never cuts the floor
    const i = c.y * w + c.x;
    if (used.has(i)) return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (blocked[(c.y + dy) * w + c.x + dx]) return false;
    blocked[i] = 1;
    if (reachCount() !== reach - 1) { blocked[i] = 0; return false; }
    reach--; used.add(i); return true;
  };
  const take = (list) => { for (let k = list.length - 1; k >= 0; k--) { const c = list[k]; if (claim(c)) { list.splice(k, 1); return c; } } return null; };
  const addProp = (kind, extra = {}, list = edge) => {
    const c = take(list); if (!c) return;
    const [dx, dy] = wallDir(c.x, c.y);
    props.push({ kind, x: c.x, y: c.y, opened: false, seed: seedOf(), yaw: Math.atan2(-dx, -dy), ...(kind === 'chest' ? { tier: weightedPick(rng, chestTierWeights(floorNum + 1)) } : {}), ...extra });
  };
  addProp('potions', { fixed: 'heal' }, edge.filter(c => dist(c.x, c.y, start.x, start.y) >= 14));   // the one guaranteed healing potion, far from the start
  for (const kind of ['chest', 'chest', 'chest', 'barrel', 'barrel', 'rubble', 'rubble']) addProp(kind);
  for (let i = 0; i < 4; i++) { const c = take(edge); if (!c) break; const [dx, dy] = wallDir(c.x, c.y); decor.push({ kind: 'statue', x: c.x, y: c.y, seed: seedOf(), edge: true, yaw: Math.atan2(-dx, -dy), scale: 2 }); }
  for (let i = 0; i < 8 && edge.length; i++) {             // banners hang on the walls and share their tile
    const c = edge[rng.int(0, edge.length - 1)], [dx, dy] = wallDir(c.x, c.y);
    decor.push({ kind: 'banner', x: c.x, y: c.y, seed: seedOf(), edge: true, yaw: Math.atan2(-dx, -dy), scale: 2.4 });
  }
  // huge iron chandeliers on long chains: one over the boss, a ring around it, and a few toward the start and the stairs
  const hang = (x, y) => decor.push({ kind: 'chandelier', x, y, seed: seedOf(), edge: false, yaw: 0, scale: 3 });
  hang(cx, cy);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; hang(Math.round(cx + Math.cos(a) * 11), Math.round(cy + Math.sin(a) * 11)); }
  hang(cx, Math.round((cy + sy) / 2 + 3)); hang(cx, Math.round((cy + topY + 2) / 2 - 1));
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.3; decor.push({ kind: 'candles', x: Math.round(cx + Math.cos(a) * 5), y: Math.round(cy + Math.sin(a) * 5), seed: seedOf(), edge: false, yaw: rng() * 6.28 }); }
  for (let i = 0; i < 14; i++) {
    const x = rng.int(cx - 14, cx + 14), y = rng.int(cy - 14, cy + 14);
    if (at(x, y) === T_FLOOR && dist(x, y, start.x, start.y) > 4) decor.push({ kind: 'bones', x, y, seed: seedOf(), edge: false, yaw: rng() * 6.28 });
  }

  // The Final Chamber: rune pillars in two rings (14 round the arena, 8 near the boss), a stepped dais under the boss and the rune circle with its mist rings. No rng draws, so the arena is exactly the usual one.
  if (final) {
    for (const [n, R, a0] of [[14, 8.5, 0.2], [8, 4.5, 0.5]]) for (let i = 0; i < n; i++) {
      const a = a0 + i * 2 * Math.PI / n, x = Math.round(cx + Math.cos(a) * R), y = Math.round(cy + Math.sin(a) * R);
      if (at(x, y) !== T_FLOOR || dist(x, y, start.x, start.y) < 5 || dist(x, y, gate.x, gate.y) < 5 || !claim({ x, y })) continue;
      decor.push({ kind: 'rpillar', x, y, seed: 3, edge: false, yaw: 0 });
    }
    decor.push({ kind: 'dais', x: cx, y: cy, seed: 3, edge: false, yaw: 0 }, { kind: 'runes', x: cx, y: cy, seed: 3, edge: false, yaw: 0 });
    for (let i = decor.length - 1; i >= 0; i--) if (decor[i].kind === 'chandelier') decor.splice(i, 1);   // open sky: nothing hangs from a ceiling (those rng draws already happened, so the rest of the arena is unchanged)
  }

  // wall torches around the rim and on the pillars (none on the hidden door)
  const spots = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (wallAt(x, y) || at(x, y) === T_STAIRS) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (wallAt(x + dx, y + dy) && !(x + dx === door.x && y + dy === door.y)) spots.push({ x, y, dx, dy });
  }
  rng.shuffle(spots);
  const torches = [];
  for (const s of spots) { if (torches.length >= 60) break; if (torches.every(t => Math.hypot(t.x - s.x, t.y - s.y) >= 3)) torches.push(s); }

  // carve the safe room and its passage; the door stays T_DOOR (solid) until the boss dies. Furnished for a rest: a hearth, a bench,
  // candles, a rug and banners, plus two low wall torches (the light pool only ever lights the nearest four sources).
  for (let y = rT; y <= rB; y++) for (let x = rX0; x <= rX1; x++) tiles[y * w + x] = T_FLOOR;
  for (let y = rB + 1; y < door.y; y++) tiles[y * w + cx] = T_FLOOR;
  tiles[door.y * w + door.x] = T_DOOR; tiles[stairs.y * w + stairs.x] = T_STAIRS;
  const cosy = (kind, x, y, dx, dy, extra = {}) => decor.push({ kind, x, y, seed: seedOf(), edge: dx !== 0 || dy !== 0, yaw: dx || dy ? Math.atan2(-dx, -dy) : rng() * 6.28, ...extra });   // (dx, dy) = the wall it stands against
  cosy('hearth', cx - 2, rT, 0, -1); cosy('banner', cx + 2, rT, 0, -1); cosy('banner', cx - 3, rT, 0, -1);
  cosy('bench', rX1, rT + 4, 1, 0); cosy('banner', rX0, rT + 4, -1, 0);
  cosy('rug', cx, rB - 1, 0, 0, { yaw: 0 });
  for (const [x, y] of [[cx - 3, rT + 1], [cx + 3, rT + 1], [rX1 - 1, rT + 4], [cx + 2, rB]]) cosy('candles', x, y, 0, 0);
  torches.push({ x: rX0, y: rT + 2, dx: -1, dy: 0, low: true }, { x: rX1, y: rT + 2, dx: 1, dy: 0, low: true });
  const safe = { door, gate, open: false, rect: { x0: rX0, x1: rX1, y0: rT, y1: rB } };

  // the boss in the middle (asleep until you get close) and guards patrolling the rim
  const nearestOpen = (x, y) => {
    for (let r = 0; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const px = x + dx, py = y + dy;
      if (!wallAt(px, py) && !blocked[py * w + px] && at(px, py) === T_FLOOR) return { x: px, y: py };
    }
    return { x, y };
  };
  const rim = a => nearestOpen(Math.round(cx + Math.cos(a) * (edgeR(a) - 5)), Math.round(cy + Math.sin(a) * (edgeR(a) - 5)));
  const enemies = [{ x: cx, y: cy, route: [{ x: cx, y: cy }, { x: cx, y: cy }], seed: seedOf(), boss: true }];
  const a0 = rng() * 6.28;
  for (let i = 0; i < 7; i++) {
    const a = a0 + i * 2 * Math.PI / 7, A = rim(a), B = rim(a + 0.7);
    if (dist(A.x, A.y, start.x, start.y) < 10) continue;
    enemies.push({ x: A.x, y: A.y, route: [A, B], seed: seedOf() });
  }

  const room = { x: cx - 19, y: cy - 19, w: 39, h: 39, cx, cy, theme: 'arena', locked: false };
  return stampIds({ w, h, tiles, blocked, rooms: [room], start, stairs, props, decor, doors: [], torches, enemies, boss: { x: cx, y: cy }, safe, steps: 0 });
}

function layoutFloor(seed, floorNum, opts) {
  const th = THEME_BY_NAME[opts.themeName], layoutStyle = opts.layoutStyle || (th && th.layout.style) || 'rooms';   // 'rooms' is the original path below; the other styles branch where the rooms are made and never add rng calls to 'rooms'
  const L = th && th.layout.style === layoutStyle ? th.layout : FLOOR_STYLES[layoutStyle] || FLOOR_STYLES.rooms, tprops = L.style !== 'rooms' && th ? th.props : null;   // the style's numbers, and the theme's own furniture (new styles only)
  const rng = makeRng(seed * 7919 + floorNum * 104729);
  const w = mapSizeFor(floorNum), h = w;
  const tiles = new Uint8Array(w * h);
  const blocked = new Uint8Array(w * h);        // furniture and prop tiles that guards must path around
  const at = (x, y) => tiles[y * w + x];
  const set = (x, y, v) => { tiles[y * w + x] = v; };
  const wallAt = (x, y) => x < 0 || y < 0 || x >= w || y >= h || at(x, y) === T_WALL;
  const pickWeighted = (items, weights) => { let r = rng() * weights.reduce((a, b) => a + b, 0); for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r < 0) return items[i]; } return items[items.length - 1]; };

  // ---- rooms: separate rectangles with a 2 tile margin, some with an overlapping extension ----
  const rooms = [];
  const mk = (x, y, rw, rh) => ({ x, y, w: rw, h: rh, cx: x + (rw >> 1), cy: y + (rh >> 1), theme: 'generic', locked: false });
  const clash = (a, b) => a.x < b.x + b.w + 2 && a.x + a.w + 2 > b.x && a.y < b.y + b.h + 2 && a.y + a.h + 2 > b.y;
  const fits = r => r.x >= 2 && r.y >= 2 && r.x + r.w <= w - 2 && r.y + r.h <= h - 2 && !rooms.some(o => clash(r, o));
  const target = Math.max(1, Math.round((roomTargetFor(floorNum) + rng.int(0, 1)) * L.roomCountMul)) + (opts.armory ? 0 : L.roomExtra || 0);   // (the armory needs a 7 x 6 block of rock, so an armory floor keeps the usual count)
  const hall = L.style === 'halls', clear = L.style === 'clearings' || L.style === 'caves';   const tiny = L.style === 'caves' || L.style === 'warren';   // (small chambers: the quest spots below use their whole ring)
  if (L.hub) { const hw = rng.int(L.hub[0], L.hub[1]), hh = rng.int(L.hub[2], L.hub[3]); rooms.push(mk((w - hw) >> 1, (h - hh) >> 1, hw, hh)); }   // warren: the taproom first, in the middle (room 0: the start)   // (eroded corners: clearings and caves)
  for (let tries = 0, made = 0; tries < 900 && made < target; tries++) {
    const r = mk(rng.int(2, w - L.span - 3), rng.int(2, h - L.span - 3), rng.int(L.roomMin, L.roomMax), rng.int(L.roomMin, L.roomMax));
    if (hall) { const long = rng.int(9, L.span); if (rng() < 0.5) { r.w = long; r.cx = r.x + (r.w >> 1); } else { r.h = long; r.cy = r.y + (r.h >> 1); } }   // a nave: one long side
    if (!fits(r)) continue;
    const group = [r];
    if (rng() < L.extChance) {                   // L or T shape (halls: a 4 x 4 side chapel on a long side)
      const em = L.style === 'caves' || L.style === 'warren' ? 5 : 6, ew = hall ? 4 : rng.int(4, em), eh = hall ? 4 : rng.int(4, em), ov = hall ? 1 : 2;
      const e = mk(rng() < 0.5 ? r.x + r.w - ov : r.x - ew + ov, r.y + (hall ? rng.int(1, Math.max(1, r.h - 5)) : rng.int(-2, r.h - 2)), ew, eh);
      if (fits(e)) group.push(e);
    }
    if (clear) for (const g of group) { const cap = Math.floor(Math.min(g.w, g.h) / 3); g.cuts = [rng.int(0, cap), rng.int(0, cap), rng.int(0, cap), rng.int(0, cap)]; }   // eroded corners: irregular clearings
    rooms.push(...group); made++;
  }
  if (L.style !== 'rooms') for (let tries = 0; tries < 600 && rooms.length < 5; tries++) {   // big rooms may not fit a small map: fill up with ordinary ones so every floor has a start, a stairs room and a few more
    const r = mk(rng.int(2, w - 11), rng.int(2, h - 11), rng.int(5, 8), rng.int(5, 8)); if (fits(r)) rooms.push(r);
  }
  const cutTile = (r, x, y) => { if (!r.cuts) return false; const dx = x - r.x, dy = y - r.y, ex = r.x + r.w - 1 - x, ey = r.y + r.h - 1 - y; return dx + dy < r.cuts[0] || ex + dy < r.cuts[1] || dx + ey < r.cuts[2] || ex + ey < r.cuts[3]; };
  for (const r of rooms)
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (!cutTile(r, x, y)) set(x, y, T_FLOOR);

  // ---- corridors: each room links to the next (one connected map), plus extra loops.
  // About a third are two tiles wide.
  const carve = (a, b) => {
    const wide = rng() < L.wideChance;
    let x = a.cx, y = a.cy;
    const open = (px, py) => { if (px > 0 && py > 0 && px < w - 1 && py < h - 1 && at(px, py) === T_WALL) set(px, py, T_FLOOR); };
    const jit = L.jitter || 0;                    // caves: now and then a passage steps a tile sideways (odds per tile; 0 draws nothing). Only the first leg wanders: the second walks straight onto the room's centre row or column
    const hLine = (tx, jit) => { while (x !== tx) { x += Math.sign(tx - x); open(x, y); if (wide) open(x, y + 1); if (jit && rng() < jit) { y = Math.max(1, Math.min(h - 2, y + (rng() < 0.5 ? -1 : 1))); open(x, y); } } };
    const vLine = (ty, jit) => { while (y !== ty) { y += Math.sign(ty - y); open(x, y); if (wide) open(x + 1, y); if (jit && rng() < jit) { x = Math.max(1, Math.min(w - 2, x + (rng() < 0.5 ? -1 : 1))); open(x, y); } } };
    if (rng() < 0.5) { hLine(b.cx, jit); vLine(b.cy, 0); } else { vLine(b.cy, jit); hLine(b.cx, 0); }
  };
  // Rooms are linked by a minimum spanning tree over their centres (every room joins its nearest neighbour, so corridors are
  // short and do not criss-cross the map), then one or two short loops so there is more than one way round.
  const gap = (p, q) => Math.abs(p.cx - q.cx) + Math.abs(p.cy - q.cy);
  const joined = [rooms[0]], rest = rooms.slice(1), edges = new Set();
  while (rest.length) {
    let best = null;
    for (const t of joined) for (const r of rest) { const d = gap(t, r); if (!best || d < best.d) best = { t, r, d }; }
    carve(best.t, best.r); edges.add(rooms.indexOf(best.t) + ',' + rooms.indexOf(best.r));
    joined.push(best.r); rest.splice(rest.indexOf(best.r), 1);
  }
  const loops = [];
  for (let i = 0; i < rooms.length; i++) for (let k = i + 1; k < rooms.length; k++) if (!edges.has(i + ',' + k) && !edges.has(k + ',' + i)) loops.push({ a: rooms[i], b: rooms[k], d: gap(rooms[i], rooms[k]) });
  loops.sort((p, q) => p.d - q.d);
  for (const l of loops.slice(0, L.loops || (floorNum >= 2 ? 2 : 1))) if (l.d <= L.loopMax) carve(l.a, l.b);

  // ---- start in room 0, stairs in the room farthest from it by walking distance ----
  const start = { x: rooms[0].cx, y: rooms[0].cy };
  const dist = new Int32Array(w * h).fill(-1);
  const queue = [start.y * w + start.x];
  dist[queue[0]] = 0;
  for (let qi = 0; qi < queue.length; qi++) {
    const i = queue[qi], x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, ni = ny * w + nx;
      if (wallAt(nx, ny) || dist[ni] >= 0) continue;
      dist[ni] = dist[i] + 1;
      queue.push(ni);
    }
  }
  let far = rooms[0];
  for (const r of rooms) if (dist[r.cy * w + r.cx] > dist[far.cy * w + far.cx]) far = r;
  const stairs = { x: far.cx, y: far.cy };
  set(start.x, start.y, T_START);
  set(stairs.x, stairs.y, T_STAIRS);

  // ---- room types for the ordinary rooms (big rooms suit halls and barracks) ----
  rooms.forEach((r, i) => {
    if (i === 0) { r.theme = 'generic'; return; }
    const big = r.w * r.h >= 36;
    const names = ['generic', 'barracks', 'messhall', 'brewery', 'library', 'storeroom', 'shrine'];
    r.theme = pickWeighted(names, big ? (L.typeW ? L.typeW.big : [2, 3, 3, 1.5, 2, 1.5, 1]) : (L.typeW ? L.typeW.small : [3, 1, 0.3, 2, 2, 2, 1.5]));
  });

  // ---- the shop: a mid-size ordinary room that is neither the start nor the stairs room (opts.shop) ----
  let shopRoom = null;
  if (opts.shop) {
    const cands = rooms.filter((r, i) => i > 0 && r !== far && r.w * r.h >= 16 && r.w * r.h <= L.maxShop);
    if (cands.length) { shopRoom = rng.pick(cands); shopRoom.theme = 'shop'; }
  }

  // ---- pillars: in big rooms, every other tile, never beside a room centre (start, stairs and
  // guard waypoints live there) and only where all 8 neighbours are open, so they can never
  // block a path. They block movement and sight, which makes cover.
  const nearCentre = (x, y) => rooms.some(r => Math.abs(x - r.cx) <= 1 && Math.abs(y - r.cy) <= 1);
  const open8 = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (wallAt(x + dx, y + dy)) return false; return true; };
  for (const r of rooms) {
    if (hall) {                                  // a colonnade: two rows of pillars down the nave, two tiles in from each wall
      if (Math.max(r.w, r.h) < 9 || Math.min(r.w, r.h) < 7) continue;
      const tall = r.h >= r.w;
      for (const side of [2, (tall ? r.w : r.h) - 3]) for (let k = 2; k <= (tall ? r.h : r.w) - 3; k += 2) {
        const x = tall ? r.x + side : r.x + k, y = tall ? r.y + k : r.y + side;
        if (!nearCentre(x, y) && open8(x, y) && rng() < L.pillarChance) set(x, y, T_WALL);
      }
      continue;
    }
    if (r.w < 7 || r.h < 7) continue;
    if (L.grid) {                                // orchard: rows of trunks, one every grid[0] tiles across and grid[1] down, two tiles in from the walls
      for (let y = r.y + 2; y <= r.y + r.h - 3; y += L.grid[1]) for (let x = r.x + 2; x <= r.x + r.w - 3; x += L.grid[0])
        if (!nearCentre(x, y) && open8(x, y) && rng() < L.pillarChance) set(x, y, T_WALL);
      continue;
    }
    for (let y = r.y + 2; y <= r.y + r.h - 3; y += 2) for (let x = r.x + 2; x <= r.x + r.w - 3; x += 2)
      if (!nearCentre(x, y) && open8(x, y) && rng() < L.pillarChance) set(x, y, T_WALL);   // (clearings: sparse trees)
  }

  // ---- shelf rows (aisles): some rooms get parallel rows of shelf walls, one open aisle tile between them and the outer ring of the room left open. A room's rows are undone if they would cut any floor off. ----
  const stalls = [];                                      // bazaar: the stall blocks that came out (awnings go on their open sides)
  if (L.aisleChance || L.stallChance) {
    const rq = new Int32Array(w * h), reachAll = () => {
      const seen = new Uint8Array(w * h); let n = 0, qe = 0;
      rq[qe++] = start.y * w + start.x; seen[rq[0]] = 1;
      while (n < qe) { const i = rq[n++], x = i % w, y = (i / w) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ni = (y + dy) * w + x + dx; if (!wallAt(x + dx, y + dy) && !seen[ni]) { seen[ni] = 1; rq[qe++] = ni; } } }
      return qe;
    };
    let base = reachAll();
    if (L.stallChance) for (const r of rooms) {           // bazaar: a stall cluster in each of the four quadrants round the room's open centre cross, one tile in from the walls; a room's stalls are undone if they would cut any floor off
      if (r === shopRoom || r.w < 7 || r.h < 7) continue;
      const placed = [], mine = [];
      for (const sx of [1, -1]) for (const sy of [1, -1]) {
        if (rng() >= L.stallChance) continue;
        const xl = sx > 0 ? r.cx + 2 : r.x + 1, xh = sx > 0 ? r.x + r.w - 2 : r.cx - 2, yl = sy > 0 ? r.cy + 2 : r.y + 1, yh = sy > 0 ? r.y + r.h - 2 : r.cy - 2;   // the quadrant's free span (tiles, inclusive)
        const aw = xh - xl + 1, ah = yh - yl + 1; if (aw < 2 || ah < 2) continue;
        const bw = Math.min(aw, rng.int(2, 4)), bh = Math.min(ah, rng.int(2, 3)), x0 = xl + rng.int(0, aw - bw), y0 = yl + rng.int(0, ah - bh);
        let ok = true; for (let y = y0; y < y0 + bh && ok; y++) for (let x = x0; x < x0 + bw; x++) if (at(x, y) !== T_FLOOR || nearCentre(x, y)) { ok = false; break; }
        if (!ok) continue;
        for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) { set(x, y, T_WALL); placed.push(y * w + x); }
        mine.push({ x: x0, y: y0, w: bw, h: bh });
      }
      const n = reachAll();
      if (n === base - placed.length) { base = n; stalls.push(...mine); } else for (const i of placed) tiles[i] = T_FLOOR;
    } else for (const r of rooms) {
      if (r === shopRoom || r.w < 5 || r.h < 5 || rng() >= L.aisleChance) continue;
      const horiz = rng() < 0.5, placed = [];
      for (let a = (horiz ? r.y : r.x) + 1; a <= (horiz ? r.y + r.h : r.x + r.w) - 2; a += 2)
        for (let b = (horiz ? r.x : r.y) + 1; b <= (horiz ? r.x + r.w : r.y + r.h) - 2; b++) {
          const x = horiz ? b : a, y = horiz ? a : b;
          if (at(x, y) !== T_FLOOR || nearCentre(x, y) || rng() < 0.12) continue;   // (a gap now and then, so a row is a few shelves)
          set(x, y, T_WALL); placed.push(y * w + x);
        }
      const n = reachAll();
      if (n === base - placed.length) base = n; else for (const i of placed) tiles[i] = T_FLOOR;
    }
  }

  // ---- locked rooms: carved into solid rock, joined to the map by a short corridor with a locked
  // door at the vault end. Nothing else connects to them, so the key is the only way in.
  const doors = [];
  const placeLocked = (type, lock, maxTries = 700, avoid = null) => {
    const spec = LOCKED_ROOMS[type];
    for (let tries = 0; tries < maxTries; tries++) {
      const rw = spec.w, rh = spec.h;
      const x = rng.int(3, w - rw - 4), y = rng.int(3, h - rh - 4);
      let clear = true;                                   // the room plus a 1 tile ring must be solid rock
      for (let yy = y - 1; yy <= y + rh && clear; yy++) for (let xx = x - 1; xx <= x + rw; xx++) if (!wallAt(xx, yy)) { clear = false; break; }
      if (!clear) continue;
      const sides = rng.shuffle([
        { dx: -1, dy: 0, ex: x, ey: y + rng.int(1, rh - 2) }, { dx: 1, dy: 0, ex: x + rw - 1, ey: y + rng.int(1, rh - 2) },
        { dx: 0, dy: -1, ex: x + rng.int(1, rw - 2), ey: y }, { dx: 0, dy: 1, ex: x + rng.int(1, rw - 2), ey: y + rh - 1 },
      ]);
      for (const s of sides) {
        // walk outward from the room edge through rock until we meet existing floor
        let k = 1;
        while (k <= 12 && wallAt(s.ex + s.dx * k, s.ey + s.dy * k) && s.ex + s.dx * k > 1 && s.ex + s.dx * k < w - 2 && s.ey + s.dy * k > 1 && s.ey + s.dy * k < h - 2) k++;
        if (k < 2 || k > 12 || wallAt(s.ex + s.dx * k, s.ey + s.dy * k) || at(s.ex + s.dx * k, s.ey + s.dy * k) === T_DOOR) continue;
        const hx = s.ex + s.dx * k, hy = s.ey + s.dy * k;   // never join one locked room to another
        if (rooms.some(o => o.locked && hx >= o.x && hx < o.x + o.w && hy >= o.y && hy < o.y + o.h)) continue;
        if (avoid && avoid(hx, hy)) continue;             // the join tile must be open, reachable floor (late placement: furniture is already down)
        let clean = true;                                 // keep the corridor from touching other floor beside it
        for (let i = 2; i < k && clean; i++) {
          const cx = s.ex + s.dx * i, cy = s.ey + s.dy * i;
          if (!wallAt(cx + s.dy, cy + s.dx) || !wallAt(cx - s.dy, cy - s.dx)) clean = false;
        }
        if (!clean) continue;
        for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) set(xx, yy, T_FLOOR);
        for (let i = 2; i < k; i++) set(s.ex + s.dx * i, s.ey + s.dy * i, T_FLOOR);
        const dx = s.ex + s.dx, dy = s.ey + s.dy;
        set(dx, dy, T_DOOR);
        const room = mk(x, y, rw, rh);
        room.theme = spec.theme; room.locked = true; room.lock = lock; room.entry = { x: s.ex, y: s.ey }; room.join = { x: hx, y: hy };   // join: the open floor tile outside the corridor
        rooms.push(room);
        doors.push({ x: dx, y: dy, axis: s.dx !== 0 ? 'x' : 'z', lock, room: spec.name, keyLabel: keyNameFor(type, opts.themeName), style: doorStyleFor(opts.themeName) });
        return room;
      }
    }
    return null;
  };
  const wanted = [];
  const other = () => rng() < 0.5 ? 'vault' : 'brewery';
  if (opts.armory) { wanted.push('armory'); if (rng() < 0.5) wanted.push(other()); }
  else { const a = other(); wanted.push(a); if (rng() < 0.35) wanted.push(a === 'vault' ? 'brewery' : 'vault'); }
  wanted.forEach((type, i) => placeLocked(type, i + 1));

  // ---- furnish: loot props, themed furniture and decals. Every blocking object must leave the rest
  // of the floor connected (guards path around them and cannot cross the stairwell or a locked door),
  // so a table can never plug a corridor that runs along a wall.
  const open4 = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !wallAt(x + dx, y + dy)).length;
  const bq = new Int32Array(w * h);
  const reachCount = () => {
    const seen = new Uint8Array(w * h);
    let n = 0, qe = 0;
    bq[qe++] = start.y * w + start.x; seen[bq[0]] = 1;
    while (n < qe) {
      const i = bq[n++], x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, ni = ny * w + nx;
        if (wallAt(nx, ny) || seen[ni] || blocked[ni] || at(nx, ny) === T_DOOR || (nx === stairs.x && ny === stairs.y)) continue;
        seen[ni] = 1; bq[qe++] = ni;
      }
    }
    return qe;
  };
  let reach = reachCount();
  const props = [], decor = [], used = new Set(), decalUsed = new Set();
  const wallDir = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => wallAt(x + dx, y + dy)) || [0, 1];
  const seedOf = () => (rng() * 4294967296) >>> 0;

  const furnish = r => {
    const spec = ROOM_THEMES[r.theme] || ROOM_THEMES.generic;
    const isStart = r === rooms[0];                       // the start room gets furniture but no loot
    const checked = !r.locked;                            // locked rooms are not reachable from the start, so no check
    if (r.entry) used.add(r.entry.y * w + r.entry.x);     // keep the doorway clear
    const edge = [], inner = [], any = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const i = y * w + x;
      if (at(x, y) !== T_FLOOR) continue;
      any.push({ x, y });
      if (used.has(i) || nearCentre(x, y)) continue;
      const onEdge = x === r.x || y === r.y || x === r.x + r.w - 1 || y === r.y + r.h - 1;
      if (onEdge && open4(x, y) <= 3) edge.push({ x, y }); else if (!onEdge) inner.push({ x, y });
    }
    rng.shuffle(edge); rng.shuffle(inner); rng.shuffle(any);
    // claim a tile: blocking things must keep the floor connected
    const claim = (c, blocks) => {
      const i = c.y * w + c.x;
      if (used.has(i)) return false;
      if (blocks) {
        blocked[i] = 1;
        if (checked) { if (reachCount() !== reach - 1) { blocked[i] = 0; return false; } reach--; }
      }
      used.add(i); return true;
    };
    const take = (list, blocks) => { while (list.length) { const c = list.pop(); if (claim(c, blocks)) return c; } return null; };
    const addProp = (kind, extra = {}) => {
      const c = take(edge.length ? edge : inner, true); if (!c) return;
      const [dx, dy] = wallDir(c.x, c.y);
      props.push({ kind, x: c.x, y: c.y, opened: false, seed: seedOf(), yaw: Math.atan2(-dx, -dy), ...(kind === 'chest' ? { tier: pickWeighted([0, 1, 2, 3, 4], chestTierWeights(floorNum)) } : {}), ...extra });
    };
    const addDecor = (kind, list) => {
      if (DECALS.has(kind)) {
        let c = null;
        if (WALLDEC.has(kind)) c = [...edge].reverse().find(t => !decalUsed.has(t.y * w + t.x)) || null;   // wall decal: shares an edge tile
        else { while (any.length && !c) { const t = any.pop(); if (!decalUsed.has(t.y * w + t.x)) c = t; } }
        if (!c) return;
        decalUsed.add(c.y * w + c.x);
        const [dx, dy] = wallDir(c.x, c.y);
        decor.push({ kind, x: c.x, y: c.y, seed: seedOf(), edge: WALLDEC.has(kind), yaw: WALLDEC.has(kind) ? Math.atan2(-dx, -dy) : rng() * 6.28 });
        return;
      }
      const c = take(list, BLOCKING_DECOR.has(kind)); if (!c) return;
      const [dx, dy] = list === edge ? wallDir(c.x, c.y) : [0, 0];
      decor.push({ kind, x: c.x, y: c.y, seed: seedOf(), edge: list === edge, yaw: list === edge ? Math.atan2(-dx, -dy) : rng.int(0, 3) * Math.PI / 2 });
    };
    // ---- the room's ARCHETYPE arranges it first ---------------------------
    // Everything below this is the fallback scatter, and it only fills what the
    // arranger left. A barracks that lined its beds up along the long wall has
    // already claimed those tiles, so the scatter cannot drop a barrel on them.
    // The arranger gets the same claim() the scatter uses, so it is held to the
    // same rule: nothing it places may cut the floor in two.
    const arrange = !isStart && spec.layout && ROOM_LAYOUTS[spec.layout];
    if (arrange) {
      const spot = (x, y) => {
        if (at(x, y) !== T_FLOOR || used.has(y * w + x) || nearCentre(x, y)) return null;
        return { x, y };
      };
      const ctx = {
        w, rng, at, wallAt,
        taken: used,
        free: (x, y) => !!spot(x, y),
        facingYaw: (x, y) => { const [dx, dy] = wallDir(x, y); return Math.atan2(-dx, -dy); },
        // Place a decor piece. `ck` false skips the connectivity flood, which is
        // what locked rooms pass: they are not reachable from the start anyway.
        put(kind, x, y, o = {}) {
          const c = spot(x, y); if (!c) return false;
          if (DECALS.has(kind)) {
            if (decalUsed.has(y * w + x)) return false;
            decalUsed.add(y * w + x);
            decor.push({ kind, x, y, seed: seedOf(), edge: !!o.edge, yaw: o.yaw !== undefined ? o.yaw : rng() * 6.28 });
            return true;
          }
          if (!claim(c, BLOCKING_DECOR.has(kind))) return false;
          decor.push({ kind, x, y, seed: seedOf(), edge: !!o.edge, yaw: o.yaw !== undefined ? o.yaw : rng.int(0, 3) * Math.PI / 2 });
          return true;
        },
        // Place a lootable prop. Always blocking, always connectivity-checked.
        prop(kind, x, y, o = {}) {
          const c = spot(x, y); if (!c || !claim(c, true)) return false;
          const [dx, dy] = wallDir(x, y);
          props.push({ kind, x, y, opened: false, seed: seedOf(), yaw: o.yaw !== undefined ? o.yaw : Math.atan2(-dx, -dy),
            ...(kind === 'chest' ? { tier: pickWeighted([0, 1, 2, 3, 4], chestTierWeights(floorNum)) } : {}), ...o });
          return true;
        },
      };
      ROOM_LAYOUTS[spec.layout](r, r, ctx, rng, checked);
      // The arranger claimed tiles as it went; drop them from the scatter lists
      // so the fallback does not try to hand out a tile that is already full.
      const live = l => { for (let i = l.length - 1; i >= 0; i--) if (used.has(l[i].y * w + l[i].x)) l.splice(i, 1); };
      live(edge); live(inner); live(any);
    }

    if (!isStart) for (const [kind, lo, hi] of spec.special || []) for (let i = rng.int(lo, hi); i > 0; i--) addProp(kind);
    for (let i = rng.int(spec.props[0], spec.props[1]); i > 0 && !isStart; i--) {
      const roll = rng();
      addProp(roll < 0.35 ? 'chest' : roll < 0.7 ? 'barrel' : 'rubble');
    }
    for (const [kind, lo, hi] of spec.inner) for (let i = rng.int(lo, hi); i > 0; i--) addDecor(kind, inner);
    for (const [kind, lo, hi] of spec.edge) for (let i = rng.int(lo, hi); i > 0; i--) addDecor(kind, edge);
    for (const [kind, lo, hi] of spec.floor) for (let i = rng.int(lo, hi); i > 0; i--) addDecor(kind, inner);
    if (tprops) {                                         // the theme's own furniture (new layout styles only): locked rooms get just their dressing
      if (r.locked) { for (const [kind, lo, hi] of tprops.locked || []) for (let i = rng.int(lo, hi); i > 0; i--) addDecor(kind, inner); }
      else for (const [list, group] of [[edge, tprops.edge], [inner, tprops.inner], [inner, tprops.floor]]) for (const [kind, lo, hi] of group || []) for (let i = rng.int(lo, hi); i > 0; i--) addDecor(kind, list);
    }
  };
  if (L.style !== 'rooms') for (const lr of rooms) if (lr.locked && lr.join) used.add(lr.join.y * w + lr.join.x);   // keep the doorstep of each locked room free of furniture
  rooms.forEach(furnish);

  // ---- the shop's counter near the middle of its room, with the merchant standing behind it ----
  let shop = null;
  if (shopRoom) {
    const r = shopRoom, cand = [];
    for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) cand.push({ x, y });
    cand.sort((a, b) => (Math.abs(a.x - r.cx) + Math.abs(a.y - r.cy)) - (Math.abs(b.x - r.cx) + Math.abs(b.y - r.cy)));
    for (const c of cand) {
      const i = c.y * w + c.x;
      if (at(c.x, c.y) !== T_FLOOR || blocked[i] || used.has(i)) continue;
      const nb = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy, dx, dy }))
        .find(n => at(n.x, n.y) === T_FLOOR && !blocked[n.y * w + n.x] && !used.has(n.y * w + n.x));
      if (!nb) continue;
      const j = nb.y * w + nb.x;
      blocked[i] = 1; blocked[j] = 1;
      if (reachCount() !== reach - 2) { blocked[i] = 0; blocked[j] = 0; continue; }   // never cut the floor in two
      reach -= 2; used.add(i); used.add(j);
      decor.push({ kind: 'counter', x: c.x, y: c.y, seed: seedOf(), edge: false, yaw: Math.atan2(-nb.dx, -nb.dy) });
      shop = { room: { x: r.x, y: r.y, w: r.w, h: r.h }, counter: { x: c.x, y: c.y }, merchant: { x: nb.x, y: nb.y, yaw: Math.atan2(nb.dx, nb.dy) }, seed: seedOf() };
      break;
    }
  }

  // ---- sliding shelves (aisles): a straight strip of 4 open tiles in a large room; a 2 tile shelf block sits on one half and slides to the other (js/main.js updateMovers). While it is being placed all 4 tiles
  // are blocked and the floor must stay connected, so whichever half the shelf is on (or both, while it slides) nothing is cut off. They are unblocked again at the end: main.js owns them from then on. ----
  const movers = [], TU = th && th.mechanic.TUNE;
  const untouched = () => {                            // how many props cannot be stood beside (reachCount only says no floor tile is cut off); a strip must not add to it
    const seen = new Uint8Array(w * h), q = [start.y * w + start.x]; seen[q[0]] = 1;
    for (let n = 0; n < q.length; n++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = q[n] % w + dx, ny = ((q[n] / w) | 0) + dy, ni = ny * w + nx; if (!wallAt(nx, ny) && !seen[ni] && !strips.has(ni) && at(nx, ny) !== T_DOOR && !(nx === stairs.x && ny === stairs.y)) { seen[ni] = 1; q.push(ni); } }   // (the player walks round furniture: only walls, doors, the stairwell and the strips stop the flood)
    return props.filter(p => !(rooms.some(r => r.locked && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h) || seen[p.y * w + p.x] || seen[p.y * w + p.x + 1] || seen[p.y * w + p.x - 1] || seen[(p.y + 1) * w + p.x] || seen[(p.y - 1) * w + p.x])).length;
  };
  const strips = new Set(), untouched0 = L.aisleChance ? untouched() : 0;
  if (L.aisleChance && TU) for (const r of rooms) {
    if (r.locked || r === rooms[0] || r === shopRoom || r.w < 6 || r.h < 6) continue;
    const cand = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
      let ok = true;
      for (let i = 0; i < 4 && ok; i++) { const tx = x + dx * i, ty = y + dy * i; ok = tx < r.x + r.w && ty < r.y + r.h && at(tx, ty) === T_FLOOR && !blocked[ty * w + tx] && !used.has(ty * w + tx) && !nearCentre(tx, ty); }
      if (ok) cand.push({ x, y, dx, dy });
    }
    rng.shuffle(cand);
    for (let want = rng.int(TU.shelfMin, TU.shelfMax), i = 0; want > 0 && i < Math.min(cand.length, 24); i++) {
      const c = cand[i];
      if ([0, 1, 2, 3].some(k => used.has((c.y + c.dy * k) * w + c.x + c.dx * k))) continue;   // (another shelf took part of it)
      for (let k = 0; k < 4; k++) { const i = (c.y + c.dy * k) * w + c.x + c.dx * k; blocked[i] = 1; strips.add(i); }
      if (reachCount() !== reach - 4 || untouched() > untouched0) { for (let k = 0; k < 4; k++) { const i = (c.y + c.dy * k) * w + c.x + c.dx * k; blocked[i] = 0; strips.delete(i); } continue; }
      reach -= 4; for (let k = 0; k < 4; k++) used.add((c.y + c.dy * k) * w + c.x + c.dx * k);
      movers.push({ x: c.x, y: c.y, dx: c.dx, dy: c.dy, k: rng() < 0.5 ? 0 : 1, t: rng() * TU.shelfEvery });
      want--;
    }
  }

  // ---- each theme's gimmick, as flat floor decals with no collision (the Library's hush is a rule, not a decal). Cellar: a second kind (dark pockets) in the new layout styles ----
  const gim = THEME_GIMMICK[opts.themeName];
  if (gim) {
    const where = rooms.filter(r => !r.locked && r.theme !== 'shop'), taken = new Set();
    for (const g of L.style !== 'rooms' && th && th.mechanic.also ? [gim, ...th.mechanic.also] : [gim])
      for (let i = rng.int(g.n[0], g.n[1]), tries = 0; i > 0 && tries < 120; tries++) {
        const r = rng.pick(where), x = rng.int(r.x, r.x + r.w - 1), y = rng.int(r.y, r.y + r.h - 1), k = y * w + x;
        if (at(x, y) !== T_FLOOR || blocked[k] || taken.has(k) || (x === start.x && y === start.y)) continue;
        taken.add(k); i--;
        decor.push({ kind: g.kind, x, y, seed: seedOf(), edge: false, yaw: rng() * 6.28 });
      }
  }

  // ---- ceiling decor (no collision): a chandelier over the centre of most rooms (always in halls, libraries,
  // shrines and rich locked rooms), a couple more in big rooms, and wooden beams across rooms of 6+ tiles ----
  const always = new Set(['barracks', 'messhall', 'library', 'shrine', 'armory', 'vault', 'shop']);
  for (const r of rooms) {
    if (r.w * r.h < 20 || (tprops && tprops.noCeil)) continue;   // (the Jungle has a canopy, not chandeliers and beams)
    if (always.has(r.theme) || rng() < 0.5) decor.push({ kind: 'chandelier', x: r.cx, y: r.cy, seed: seedOf(), edge: false, yaw: 0 });
    if (r.w * r.h >= 64) for (const [ox, oy] of [[-3, 0], [3, 0], [0, -3], [0, 3]])
      if (rng() < 0.4 && at(r.cx + ox, r.cy + oy) === T_FLOOR && r.cx + ox >= r.x && r.cx + ox < r.x + r.w && r.cy + oy >= r.y && r.cy + oy < r.y + r.h)
        decor.push({ kind: 'chandelier', x: r.cx + ox, y: r.cy + oy, seed: seedOf(), edge: false, yaw: 0 });
    if (r.w >= 6 && r.theme !== 'vault' && !(tprops && tprops.noBeam)) for (let k = 1; k <= Math.floor(r.h / 3); k++)
      decor.push({ kind: 'beam', x: r.cx, y: r.y + k * 3 - 1, seed: seedOf(), edge: false, yaw: 0, len: (r.w - 0.3) * TILE });
  }

  // ---- each locked room's key sits in a chest elsewhere on the floor (a chest is made from a
  // barrel if the floor has too few) ----
  const keyHolders = props.filter(p => {
    const r = rooms.find(r => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h && !r.locked);
    return r && !r.locked && p.kind !== 'rack' && p.kind !== 'vaultchest' && p.kind !== 'potions' && p.kind !== 'pantry';
  });
  rng.shuffle(keyHolders);
  keyHolders.sort((a, b) => (a.kind === 'chest' ? 0 : 1) - (b.kind === 'chest' ? 0 : 1));
  for (const d of doors) {
    let holder = keyHolders.shift();
    if (!holder && L.style !== 'rooms') {                 // big, sparse rooms may leave no prop to hide a key in: set a chest on a free edge tile of an ordinary room (the floor must stay connected)
      for (const r of rng.shuffle(rooms.filter((q, i) => i > 0 && !q.locked && q.theme !== 'shop'))) {
        const tiles2 = []; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (at(x, y) === T_FLOOR && !blocked[y * w + x] && !used.has(y * w + x) && !nearCentre(x, y) && (open4(x, y) <= 3 || tiny) && (!L.aisleChance || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !wallAt(x + dx, y + dy) && !blocked[(y + dy) * w + x + dx]))) tiles2.push({ x, y });   // (aisles: it needs a free neighbour, or a shelf strip could wall it in)
        for (const c of rng.shuffle(tiles2)) {
          blocked[c.y * w + c.x] = 1;
          if (reachCount() !== reach - 1) { blocked[c.y * w + c.x] = 0; continue; }
          reach--; used.add(c.y * w + c.x); const [dx, dy] = wallDir(c.x, c.y);
          holder = { kind: 'chest', x: c.x, y: c.y, opened: false, seed: seedOf(), yaw: Math.atan2(-dx, -dy) }; props.push(holder); break;
        }
        if (holder) break;
      }
    }
    if (!holder) break;
    holder.kind = 'chest'; if (holder.tier === undefined) holder.tier = pickWeighted([0, 1, 2], chestTierWeights(floorNum).slice(0, 3));
    holder.extra = [{ type: 'key', lock: d.lock, label: d.keyLabel }];
    holder.holdsKey = true;
  }

  // ---- wall torches: spaced out, on wall faces next to open floor ----
  const spots = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (wallAt(x, y) || at(x, y) === T_STAIRS || at(x, y) === T_DOOR) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (wallAt(x + dx, y + dy)) spots.push({ x, y, dx, dy });
  }
  rng.shuffle(spots);
  const torches = [];
  for (const s of spots) {
    if (torches.length >= 60) break;
    if (torches.every(t => Math.hypot(t.x - s.x, t.y - s.y) >= 2.5)) torches.push(s);
  }
  for (const r of rooms) {   // locked rooms are always well lit, so the loot reads from the doorway
    if (!r.locked) continue;
    let n = torches.filter(t => t.x >= r.x && t.x < r.x + r.w && t.y >= r.y && t.y < r.y + r.h).length;
    for (const s of spots) {
      if (n >= 3) break;
      if (s.x < r.x || s.x >= r.x + r.w || s.y < r.y || s.y >= r.y + r.h) continue;
      if (torches.every(t => Math.hypot(t.x - s.x, t.y - s.y) >= 3)) { torches.push(s); n++; }
    }
  }

  // ---- guards: 6 + 2 per floor, spread over the unlocked rooms (barracks hold more). Each patrols
  // between two room waypoints beside room centres, so none sit on the stairwell.
  const f = { w, h, tiles, blocked };
  const pool = rooms.filter((r, i) => i > 0 && !r.locked && r.theme !== 'shop');   // no guards live in the shop
  const enemies = [], perRoom = new Map();
  const inShop = p => !!shopRoom && p.x >= shopRoom.x && p.x < shopRoom.x + shopRoom.w && p.y >= shopRoom.y && p.y < shopRoom.y + shopRoom.h;
  for (let i = 0; i < 6 + 2 * floorNum; i++) {
    let a, b;
    for (let tries = 0; tries < 12; tries++) {                    // re-pick when a waypoint falls inside the shop (rooms can overlap)
      const home = pickWeighted(pool, pool.map(r => r.theme === 'barracks' ? 2.5 : 1));
      const k = perRoom.get(home) || 0; perRoom.set(home, k + 1);
      let dest = rng.pick(rooms.filter(r => !r.locked && r.theme !== 'shop'));        // and none patrol into it
      if (dest === home) dest = rooms[0];
      a = roomPoint(f, home, k); b = roomPoint(f, dest, k + 3);
      if (!inShop(a) && !inShop(b)) break;
    }
    enemies.push({ x: a.x, y: a.y, route: [a, b], seed: seedOf() });
  }

  // ---- mimics: drawn last so nothing else on the floor shifts. A flagged chest is built as a mimic enemy in main.js ----
  if (floorNum >= 2) for (const p of props) {
    if (p.kind !== 'chest' || p.holdsKey || inShop(p)) continue;
    const r = rooms.find(r => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);
    if (r && !r.locked && rng() < MIMIC_CHANCE) p.mimic = true;
  }
  // ---- locked and trapped chests: one more roll per eligible chest, after the mimic pass so nothing earlier shifts (the roll is
  // always drawn, even for a mimic, so each chest costs the same). The trap kind comes from the chest's own seed. ----
  for (const p of props) {
    if (p.kind !== 'chest' || p.holdsKey || inShop(p)) continue;
    const r = rooms.find(r => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);
    const roll = rng();
    if (!r || r.locked || p.mimic) continue;
    if (roll < CHEST_ODDS.locked) p.locked = true;
    else if (floorNum >= 2 && roll < CHEST_ODDS.locked + CHEST_ODDS.trap) p.trap = ['dart', 'gas', 'alarm'][Math.floor(makeRng((p.seed ^ 0x7a9) >>> 0)() * 3)];
  }

  // ---- encounters (js/quests.js picks the floor and the type): drawn last, so floors without one are identical to before.
  // miniboss: one more locked room (the lair) whose key goes into an ordinary chest. shrine: one of the shrine rooms' altars. ----
  let quest = null;
  // late placement of a locked room (lair, cell): the join tile must be open floor reachable from the start without keys, with nothing on it
  const lateAvoid = () => {
    const seen = new Uint8Array(w * h), fq = [start.y * w + start.x];   // floor reachable from the start without keys
    seen[fq[0]] = 1;
    for (let n = 0; n < fq.length; n++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = fq[n] % w + dx, ny = ((fq[n] / w) | 0) + dy, ni = ny * w + nx;
      if (!wallAt(nx, ny) && !seen[ni] && !blocked[ni] && at(nx, ny) !== T_DOOR && !(nx === stairs.x && ny === stairs.y)) { seen[ni] = 1; fq.push(ni); }
    }
    return (x, y) => at(x, y) !== T_FLOOR || !seen[y * w + x] || blocked[y * w + x] || used.has(y * w + x) || props.some(p => p.x === x && p.y === y);
  };
  if (opts.quest === 'miniboss') {
    const holder = rng.shuffle(props.filter(p => (p.kind === 'chest' || p.kind === 'barrel' || p.kind === 'rubble') && !p.holdsKey && !p.mimic && !p.locked && !p.trap && !inShop(p) && !rooms.some(r => r.locked && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h)))
      .sort((p, q) => (p.kind === 'chest' ? 0 : 1) - (q.kind === 'chest' ? 0 : 1))[0];   // a chest, or a barrel or rubble pile turned into one
    const avoid = lateAvoid();
    const room = holder && placeLocked('lair', wanted.length + 1, 6000, avoid);   // lock ids 1..wanted.length are taken by the planned locked rooms, even ones that failed to place
    if (room) {
      holder.kind = 'chest'; if (holder.tier === undefined) holder.tier = pickWeighted([0, 1, 2], chestTierWeights(floorNum).slice(0, 3));
      holder.extra = [...(holder.extra || []), { type: 'key', lock: room.lock, label: keyNameFor('lair', opts.themeName) }]; holder.holdsKey = true;
      const lit = [];
      for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (wallAt(x + dx, y + dy)) lit.push({ x, y, dx, dy });
      rng.shuffle(lit);
      for (let n = 0, i = 0; n < 3 && i < lit.length; i++) if (torches.every(t => Math.hypot(t.x - lit[i].x, t.y - lit[i].y) >= 3)) { torches.push(lit[i]); n++; }
      decor.push({ kind: 'rug', x: room.cx, y: room.cy, seed: seedOf(), edge: false, yaw: 0 });
      for (const [x, y] of [[room.x + 1, room.y + 1], [room.x + room.w - 2, room.y + room.h - 2]]) decor.push({ kind: 'bones', x, y, seed: seedOf(), edge: false, yaw: rng() * 6.28 });
      quest = { type: 'miniboss', lock: room.lock, route: [{ x: room.cx - 2, y: room.cy }, { x: room.cx + 2, y: room.cy }], seed: seedOf() };
    }
  } else if (opts.quest === 'shrine') {
    let altar = rng.shuffle(decor.filter(d => d.kind === 'altar'))[0];
    if (!altar) {                                         // no shrine room on this floor: set an altar in the biggest ordinary room that has a spare inner tile (the floor must stay connected)
      for (const r of rooms.filter((r, i) => i > 0 && !r.locked && r.theme !== 'shop' && r.w * r.h >= 20).sort((a, b) => b.w * b.h - a.w * a.h)) {
        const spots = [], m0 = tiny ? 0 : 1;   // (a cave chamber has no inner tile outside the centre block: its ring will do)
        for (let y = r.y + m0; y < r.y + r.h - m0; y++) for (let x = r.x + m0; x < r.x + r.w - m0; x++) if (at(x, y) === T_FLOOR && !blocked[y * w + x] && !used.has(y * w + x) && !nearCentre(x, y)) spots.push({ x, y });
        for (const c of rng.shuffle(spots)) {
          blocked[c.y * w + c.x] = 1;
          if (reachCount() !== reach - 1) { blocked[c.y * w + c.x] = 0; continue; }
          reach--; used.add(c.y * w + c.x);
          altar = { kind: 'altar', x: c.x, y: c.y, seed: seedOf(), edge: false, yaw: rng.int(0, 3) * Math.PI / 2 };
          decor.push(altar); break;
        }
        if (altar) break;
      }
    }
    if (altar) quest = { type: 'shrine', altar: { x: altar.x, y: altar.y }, seed: seedOf() };
  } else if (opts.quest === 'wanted') {
    // the quest-giver stands on an inner tile of the start room (a blocked tile, so the floor must stay connected); the target patrols another ordinary room
    const homes = rooms.filter((r, i) => i > 0 && !r.locked && r.theme !== 'shop' && r.theme !== 'lair'), home = homes.length ? rng.pick(homes) : null;
    const r0 = rooms[0], inner = [], edge = [];
    for (let y = r0.y; y < r0.y + r0.h; y++) for (let x = r0.x; x < r0.x + r0.w; x++) {
      if (at(x, y) !== T_FLOOR || blocked[y * w + x] || used.has(y * w + x) || nearCentre(x, y) || Math.hypot(x - start.x, y - start.y) < 2) continue;
      (x > r0.x && y > r0.y && x < r0.x + r0.w - 1 && y < r0.y + r0.h - 1 ? inner : edge).push({ x, y });
    }
    let npc = null;
    for (const c of [...rng.shuffle(inner), ...rng.shuffle(edge)]) {
      blocked[c.y * w + c.x] = 1;
      if (reachCount() !== reach - 1) { blocked[c.y * w + c.x] = 0; continue; }
      reach--; used.add(c.y * w + c.x); npc = c; break;
    }
    if (home && npc) quest = { type: 'wanted', npc, route: [roomPoint(f, home, 1), roomPoint(f, home, 5)], room: home.theme, seed: seedOf() };
    else if (npc) { blocked[npc.y * w + npc.x] = 0; used.delete(npc.y * w + npc.x); }   // no room for the target: leave the floor as it was
  } else if (opts.quest === 'thief') {
    // a sack thief that wanders between two ordinary rooms
    const homes = rooms.filter((r, i) => i > 0 && !r.locked && r.theme !== 'shop' && r.theme !== 'lair');
    if (homes.length >= 2) {
      const a = rng.pick(homes), b = rng.pick(homes.filter(r => r !== a));
      quest = { type: 'thief', route: [roomPoint(f, a, 2), roomPoint(f, b, 6)], seed: seedOf() };
    }
  } else if (opts.quest === 'ally') {
    // the wounded recruit stands on an inner tile of an ordinary room (not the start room). It is a solid body made in quests.js, not a blocked tile, so the tile is free again once it joins you.
    const homes = rng.shuffle(rooms.filter((r, i) => i > 0 && !r.locked && r.theme !== 'shop' && r.theme !== 'lair' && r.w >= 4 && r.h >= 4));
    for (const r of homes) {
      const spots = [];
      for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++)
        if (at(x, y) === T_FLOOR && !blocked[y * w + x] && !used.has(y * w + x) && !(tiny ? x === r.cx && y === r.cy : nearCentre(x, y)) && !props.some(p => p.x === x && p.y === y)) spots.push({ x, y });   // (a cave chamber is so small that only its exact centre is spared: the recruit is a body, not a blocked tile, so no guard route is closed)
      if (spots.length) { quest = { type: 'ally', npc: rng.pick(spots), room: r.theme, seed: seedOf() }; break; }
    }
  } else if (opts.quest === 'prisoner') {
    // a small locked cell (placed last, like the lair) holding the captive, on the tile farthest from its door. One extra guard patrols
    // between the cell's approach and the nearest ordinary room. quest.holder: a chest that takes the cell key if no other guard can carry it (quests.js).
    const holder = rng.shuffle(props.filter(p => p.kind === 'chest' && !p.holdsKey && !p.mimic && !p.locked && !p.trap && !inShop(p) && !rooms.some(r => r.locked && p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h)))[0];
    const room = placeLocked('cell', wanted.length + 1, 6000, lateAvoid());
    if (room) {
      const e = room.entry, door = doors[doors.length - 1], jn = room.join;
      let npc = { x: room.cx, y: room.cy }, far = -1;
      for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) { const d = Math.hypot(x - e.x, y - e.y); if (d > far) { far = d; npc = { x, y }; } }
      const lit = [];
      for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++)
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (wallAt(x + dx, y + dy) && at(x + dx, y + dy) !== T_DOOR) lit.push({ x, y, dx, dy });
      rng.shuffle(lit);
      for (let i = 0; i < lit.length; i++) if (torches.every(t => Math.hypot(t.x - lit[i].x, t.y - lit[i].y) >= 3)) { torches.push(lit[i]); break; }   // one wall torch (the light pool is unchanged)
      for (const [x, y] of [[room.x, room.y], [room.x + room.w - 1, room.y + room.h - 1]]) if (x !== npc.x || y !== npc.y) decor.push({ kind: 'bones', x, y, seed: seedOf(), edge: false, yaw: rng() * 6.28 });
      const near = rooms.filter(r => !r.locked && r.theme !== 'shop').sort((a, b) => Math.hypot(a.cx - jn.x, a.cy - jn.y) - Math.hypot(b.cx - jn.x, b.cy - jn.y))[0];
      enemies.push({ x: jn.x, y: jn.y, route: [jn, roomPoint(f, near, 3)], seed: seedOf(), qguard: true });
      quest = { type: 'prisoner', lock: room.lock, npc, door: { x: door.x, y: door.y }, holder: holder ? { x: holder.x, y: holder.y } : null, seed: seedOf() };
    }
  }

  for (const s of stalls) {                               // bazaar: a striped awning over two open sides of each stall block (a wall decal facing away from the stall). Last of all, so a late locked room's corridor cannot take the wall away
    const sides = rng.shuffle([[s.x + (s.w >> 1), s.y - 1, 0, 1], [s.x + (s.w >> 1), s.y + s.h, 0, -1], [s.x - 1, s.y + (s.h >> 1), 1, 0], [s.x + s.w, s.y + (s.h >> 1), -1, 0]]);
    for (let i = 0, n = 0; i < 4 && n < 2; i++) {
      const [tx, ty, dx, dy] = sides[i], k = ty * w + tx;
      if (at(tx, ty) !== T_FLOOR || blocked[k] || decalUsed.has(k) || !wallAt(tx + dx, ty + dy)) continue;
      decalUsed.add(k); n++; decor.push({ kind: 'awning', x: tx, y: ty, seed: seedOf(), edge: true, yaw: Math.atan2(-dx, -dy) });
    }
  }
  for (const m of movers) for (let k = 0; k < 4; k++) blocked[(m.y + m.dy * k) * w + m.x + m.dx * k] = 0;   // (the shelves' strips: main.js flips tiles while they move)
  return stampIds({ w, h, tiles, blocked, rooms, start, stairs, props, decor, doors, torches, enemies, shop, quest, ...(L.aisleChance ? { movers } : {}), steps: dist[stairs.y * w + stairs.x] });
}

// The stairs back up: one flight on the START tile of every floor but floor 1 of stage 1 (floor 1 of a later stage leads back to the previous
// stage's safe room; stage 5, the final arena, leads back to stage 4's). dir is the side you step on from: +1 = the tile to the south (+z) is open,
// else -1 (north). Pure data (exactly upgrades' main.js rule); js/world.js draws it and js/main.js stores it as floor.up and upBox.
function upStairsOf(f, floorNum, stageNum) {
  if (floorNum <= 1 && stageNum <= 1) return null;
  const st = f.start, k = (st.y + 1) * f.w + st.x;
  const open = f.tiles[k] === T_FLOOR || f.tiles[k] === T_START;
  return { x: st.x, y: st.y, dir: open && !f.blocked[k] ? 1 : -1 };
}
