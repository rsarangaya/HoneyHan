// ============================================================================
//  BOSS DATA, AND THE PURE MATHS THAT READS IT
// ----------------------------------------------------------------------------
//  A boss is a table, not a class. Every move names a SHAPE (cone, circle,
//  line, leap, dive, charge, sweep, blink, projectile, summon, land) and the
//  numbers that shape needs; the state machine in js/boss.js runs whatever it
//  is handed, so a new boss is a new table and no new code.
//
//  Everything in this file is pure. moveHits() decides whether a move landed
//  from plain objects, which is what lets a fight be reasoned about without a
//  renderer - and validateBossDef() is a free regression harness: it refuses
//  a move that would hit with too short a telegraph to read.
// ============================================================================

//   lands flight s after it is fired, spread m apart, each with a ground ring of radius r; kind fire), phases[].gcdMul (more attacks).
const BOSS_DEFS = {};
const BOSS_SHAPES = ['cone', 'circle', 'line', 'leap', 'projectile', 'summon', 'blink', 'charge', 'dive', 'sweep', 'land'];
const BOSS_BASE_ID = 'cave';

BOSS_DEFS.cave = {
  id: 'cave', name: 'Cave Warlord', theme: null, color: '#e0a070', model: null, scale: null, r: null, hpMul: 1, dmgMul: 1, speedMul: 1, resist: null, summonCap: 4, bands: null, meleeAlt: 2.5, phases: [],
  moves: [{ id: 'swing', name: 'Swing', shape: 'cone', wind: 0, dmg: 1, zone: 'rand', reach: 0, arc: 0, cd: 0, gcd: -1, rec: 0, minD: 0, maxD: 0, weight: 1, parry: true, ground: false }],
};
// Any theme without its own def shares the cave fight; each keeps its own name and look.
if (typeof THEME_DEFS !== 'undefined') for (const t of THEME_DEFS) if (t.boss) BOSS_DEFS[t.id] = { ...BOSS_DEFS.cave, id: t.id, name: t.boss.name, theme: t.name };

// Damage multiplier on a hit to the boss: a Spore Burst leaves its cap deflated for a moment (body hits x expMul), a Shatter Nova opens the Frost Giant's core (any hit, expAll). Pure.
function bossTakeMul(e, zone) { const bs = e.bs; return bs && bs.exp > 0 && (zone === 'body' || bs.expAll) ? bs.expMul : 1; }

// Fill in move defaults and the id lookup (idempotent). Returns the def.
function bossNormalize(def) {
  def.byId = {}; def.phases = def.phases || [];
  for (const mv of def.moves) {
    if (mv.wind === undefined) mv.wind = 0.8; if (mv.dmg === undefined) mv.dmg = 1; if (mv.zone === undefined) mv.zone = 'body';
    if (mv.cd === undefined) mv.cd = 0; if (mv.gcd === undefined) mv.gcd = -1; if (mv.rec === undefined) mv.rec = 0;
    if (mv.weight === undefined) mv.weight = 1; if (!mv.phase) mv.phase = [0, 99]; if (mv.parry === undefined) mv.parry = !mv.ground && mv.shape === 'cone';
    mv.ground = !!mv.ground; if (mv.lock === undefined) mv.lock = 'start';
    def.byId[mv.id] = mv;
  }
  return def;
}

// ---- Harvest King (Moonlit Orchard): a scarecrow on a pole. Tall and thin; the wind-up lifts the pitchfork. ----
BOSS_DEFS.scarecrow = {
  id: 'scarecrow', name: 'Harvest King', theme: 'The Moonlit Orchard', color: '#e0c060', model: 'scarecrow', scale: 1.8, r: 0.55, hpMul: 0.9, dmgMul: 1, speedMul: 1,
  resist: { head: 0.75, body: 0.65, legs: 0.8 }, summonCap: 4, bands: [1.1, 2.3, 3.6], meleeAlt: 2.5,
  blurb: 'A scarecrow on a pole, stuffed with straw and rot. Tall and thin, with a long reach and a murder of crows.',
  phases: [{ at: 0.5, dur: 1.4 }],   // Murder: volleys of 7 crows and the Hay Toss
  moves: [
    { id: 'jab', name: 'Pitchfork Jab', shape: 'cone', wind: 0.7, dmg: 1.1, zone: 'body', reach: 3.4, arc: 50, weight: 3, parry: true },
    { id: 'sweep', name: 'Hay Sweep', shape: 'circle', wind: 0.9, dmg: 1.0, zone: 'legs', r: 3.2, ground: true, knock: 2, maxD: 3.6, cd: 3, weight: 2 },
    { id: 'crows', name: 'Crow Swarm', shape: 'projectile', kind: 'crow', n: 5, arc: 40, speed: 9, wind: 0.8, dmg: 0.35, zone: 'body', minD: 4, maxD: 18, cd: 3.5, weight: 2, phase: [0, 0] },
    { id: 'murder', name: 'Murder', shape: 'projectile', kind: 'crow', n: 7, arc: 55, speed: 9, wind: 0.8, dmg: 0.35, zone: 'body', minD: 4, maxD: 18, cd: 3, weight: 2, phase: [1, 99] },
    { id: 'toss', name: 'Hay Toss', shape: 'circle', at: 'target', r: 2, wind: 1.0, dmg: 0.8, zone: 'body', ground: true, next: 'toss2', minD: 3, maxD: 14, cd: 6, weight: 2, phase: [1, 99] },   // three bales, each landing where you stood when it was thrown
    { id: 'toss2', name: 'Hay Toss', shape: 'circle', at: 'target', r: 2, wind: 0.8, dmg: 0.8, zone: 'body', ground: true, next: 'toss3', chain: true, phase: [1, 99] },
    { id: 'toss3', name: 'Hay Toss', shape: 'circle', at: 'target', r: 2, wind: 0.8, dmg: 0.8, zone: 'body', ground: true, chain: true, rec: 0.4, phase: [1, 99] },
  ],
};
// ---- Fungal Warden (Mushroom Cellar): an evil mushroom with a face. Slow; its cap deflates after a Spore Burst (a window to hit it). ----
BOSS_DEFS.mushroom = {
  id: 'mushroom', name: 'Fungal Warden', theme: 'The Mushroom Cellar', color: '#c080e0', model: 'mushroom', scale: 1.6, r: 1.0, hpMul: 1.2, dmgMul: 1, speedMul: 0.7,
  resist: { head: 0.85, body: 0.7, legs: 0.7 }, summonCap: 4, bands: [0.8, 1.8, 3.1], meleeAlt: 2.5,
  blurb: 'A huge mushroom with a face, slow and heavy. It slams its cap, lobs spore clouds and bursts them around itself, then its cap sags and its body is easier to hit.',
  phases: [{ at: 0.5, dur: 1.4, add: ['puffer', 'puffer', 'puffer'] }],   // Mycelium roots and three spore puffers
  moves: [
    { id: 'slam', name: 'Cap Slam', shape: 'circle', wind: 1.0, dmg: 1.2, zone: 'body', r: 3.0, ground: true, knock: 2, maxD: 3.8, cd: 2, weight: 3 },
    { id: 'lob', name: 'Spore Lob', shape: 'circle', at: 'target', r: 3.5, wind: 0.9, dmg: 0, zone: 'body', ground: true, cloud: { dur: 6, daze: 2.5 }, minD: 5, maxD: 16, cd: 7, weight: 2 },
    { id: 'burst', name: 'Spore Burst', shape: 'circle', wind: 1.2, dmg: 0.8, zone: 'body', r: 6, ground: true, knock: 3, status: 'daze', statusDur: 2.5, rec: 1.5, expose: { t: 1.5, mul: 1.3 }, maxD: 6.4, cd: 8, weight: 2 },
    { id: 'roots', name: 'Mycelium Roots', shape: 'line', wind: 1.0, dmg: 0.9, zone: 'legs', len: 10, width: 1.2, n: 3, spread: 28, ground: true, knock: 1, minD: 2, maxD: 11, cd: 5, weight: 2, phase: [1, 99] },
  ],
};
// ---- Librarian Lich (Clockwork Library): a robed skeleton with a floating tome. It blinks behind you; no ground moves, so the answer is a block and a parry. ----
BOSS_DEFS.lich = {
  id: 'lich', name: 'Librarian Lich', theme: 'The Clockwork Library', color: '#80e0b0', model: 'lich', scale: 1.7, r: 0.6, hpMul: 0.9, dmgMul: 1, speedMul: 1,
  resist: { head: 0.7, body: 0.6, legs: 0.8 }, summonCap: 4, bands: [1.1, 2.6, 3.6], meleeAlt: 2.5,
  blurb: 'A robed skeleton with a glowing skull and a floating tome. It slams the book, fires fans of pages, and blinks to appear behind you; when it opens the tome it rains pages and calls books to its side.',
  phases: [{ at: 0.5, dur: 1.4, add: ['book', 'book'] }],   // Open Tome: the Tome Barrage and two books
  moves: [
    { id: 'slam', name: 'Book Slam', shape: 'cone', wind: 0.8, dmg: 1.2, zone: 'head', reach: 2.8, arc: 70, weight: 3, parry: true },
    { id: 'pages', name: 'Page Volley', shape: 'projectile', kind: 'page', n: 3, arc: 24, speed: 14, wind: 0.7, dmg: 0.5, zone: 'body', minD: 4, maxD: 18, cd: 3, weight: 2 },
    { id: 'bookmark', name: 'Bookmark', shape: 'blink', tele: true, behind: 3.2, wind: 0.8, dmg: 0, zone: 'body', lock: 'end', next: 'bookslam', minD: 4, maxD: 16, cd: 7, weight: 2 },   // it vanishes (fades) and reappears behind you (3.2 m: just inside a slam)
    { id: 'bookslam', name: 'Book Slam', shape: 'cone', wind: 0.6, dmg: 1.2, zone: 'head', reach: 2.8, arc: 70, chain: true, parry: true },
    { id: 'barrage', name: 'Tome Barrage', shape: 'projectile', kind: 'page', n: 8, ring: true, speed: 12, wind: 1.0, dmg: 0.4, zone: 'body', next: 'spiral', minD: 3, maxD: 18, cd: 7, weight: 2, phase: [1, 99] },   // a ring of 8 pages, then a spiral behind it
    { id: 'spiral', name: 'Tome Barrage', shape: 'projectile', kind: 'page', n: 4, ring: true, off: 22, speed: 12, wind: 0.5, dmg: 0.4, zone: 'body', chain: true, phase: [1, 99] },
  ],
};
// ---- Frost Giant (Frozen Chapel): a hovering mass of ice shards round a glowing core. Its Ground Freeze leaves a lane of ice; its Shatter Nova opens the core. ----
BOSS_DEFS.giant = {
  id: 'giant', name: 'Frost Giant', theme: 'The Frozen Chapel', color: '#9adcff', model: 'giant', scale: 2.0, r: 1.0, hpMul: 1.1, dmgMul: 1, speedMul: 0.85,
  resist: { head: 0.75, body: 0.6, legs: 0.8 }, summonCap: 4, bands: [1.0, 2.4, 4.2], meleeAlt: 2.5,
  blurb: 'A giant made of ice shards, hovering round a pale blue core. It punches with a shard fist, throws lines of icicles that slow you and freezes a lane of the floor to slide on. Below half health it shatters and a nova opens its core to be hit.',
  phases: [{ at: 0.5, dur: 1.4 }],   // Shatter: four shards orbit it and the Shatter Nova starts
  moves: [
    { id: 'fist', name: 'Shard Fist', shape: 'cone', wind: 0.85, dmg: 1.15, zone: 'body', reach: 3.2, arc: 70, weight: 3, parry: true },
    { id: 'icicles', name: 'Icicle Volley', shape: 'projectile', kind: 'shard', n: 3, arc: 4, gap: 2, speed: 16, wind: 0.7, dmg: 0.45, zone: 'body', status: 'slow', statusDur: 3, minD: 4, maxD: 18, cd: 3.5, weight: 2 },
    { id: 'freeze', name: 'Ground Freeze', shape: 'line', wind: 1.0, dmg: 0.8, zone: 'legs', len: 14, width: 2.4, ground: true, knock: 1, status: 'slow', statusDur: 3, lane: { dur: 6 }, minD: 2, maxD: 15, cd: 6, weight: 2 },
    { id: 'nova', name: 'Shatter Nova', shape: 'circle', wind: 1.3, dmg: 1.3, zone: 'body', r: 7, ground: true, knock: 4, rec: 2, expose: { t: 2, mul: 1.25, all: true }, maxD: 7.4, cd: 8, weight: 3, phase: [1, 99] },
  ],
};
// ---- Moonfang (Overgrown Ruin): a werewolf. Fast and hunched, it leaps from far away; the 1.2 s after a pounce is the time to hit it. ----
BOSS_DEFS.werewolf = {
  id: 'werewolf', name: 'Moonfang', theme: 'The Overgrown Ruin', color: '#d8a060', model: 'werewolf', scale: 1.7, r: 0.7, hpMul: 1, dmgMul: 1, speedMul: 1.05,
  resist: { head: 0.75, body: 0.62, legs: 0.7 }, summonCap: 4, bands: [0.9, 1.9, 2.9], meleeAlt: 2.5,
  blurb: 'A werewolf, hunched and shaggy, quick on its feet. It rakes with both claws, bites at the head, pounces from across the room and howls for wolves. After a pounce it is open for a moment; below half health it goes into a moon rage.',
  phases: [{ at: 0.5, speedMul: 1.2, dur: 1.4 }],   // Moon rage: faster, two pounces in a row, a howl every cycle
  moves: [
    { id: 'rake', name: 'Claw Rake', shape: 'cone', wind: 0.55, dmg: 0.7, zone: 'body', reach: 2.6, arc: 100, next: 'rake2', weight: 3, parry: true },   // two claws in a row
    { id: 'rake2', name: 'Claw Rake', shape: 'cone', wind: 0.4, dmg: 0.7, zone: 'body', reach: 2.6, arc: 100, chain: true, parry: true },
    { id: 'bite', name: 'Bite', shape: 'cone', wind: 0.7, dmg: 1.4, zone: 'head', reach: 2.0, arc: 70, weight: 2, parry: true },
    { id: 'pounce', name: 'Pounce', shape: 'leap', wind: 0.9, dmg: 1.3, zone: 'body', r: 2.2, dur: 0.7, h: 2.6, lock: 'end', stop: 1.2, ground: true, knock: 3, minD: 3.5, maxD: 10, cd: 3, rec: 1.2, next: 'pounce2', weight: 3 },   // the landing spot locks as the crouch ends
    { id: 'pounce2', name: 'Pounce', shape: 'leap', wind: 0.8, dmg: 1.3, zone: 'body', r: 2.2, dur: 0.7, h: 2.6, lock: 'end', stop: 1.2, ground: true, knock: 3, maxD: 10, rec: 1.2, chain: true, phase: [1, 99] },
    { id: 'howl', name: 'Howl', shape: 'summon', spawn: 'wolf', n: 2, cap: 4, wind: 1.2, dmg: 0, zone: 'head', rec: 1.5, minD: 3, maxD: 20, cd: 14, weight: 1, phase: [0, 0] },
    { id: 'howl2', name: 'Howl', shape: 'summon', spawn: 'wolf', n: 2, cap: 4, wind: 1.2, dmg: 0, zone: 'head', rec: 1.5, minD: 3, maxD: 20, cd: 6, weight: 3, phase: [1, 99] },
  ],
};
// ---- Giant Innkeeper (Sunken Tavern): a fat bartender with a tankard and a keg on his back. Combos, bottles that leave slowing puddles, a rolling keg. ----
BOSS_DEFS.innkeeper = {
  id: 'innkeeper', name: 'Giant Innkeeper', theme: 'The Sunken Tavern', color: '#e0b070', model: null, scale: 1.7, r: 0.8, hpMul: 1, dmgMul: 1, speedMul: 1,
  resist: { head: 0.8, body: 0.65, legs: 0.8 }, summonCap: 4, bands: null, meleeAlt: 2.5,
  blurb: 'A huge bartender in an apron, a tankard in one fist and a keg on his back. He smashes the mug down, brawls in combos, lobs bottles that leave slippery puddles and rolls the keg across the floor. Below half health he calls last orders and two drunks join in.',
  phases: [{ at: 0.5, speedMul: 1.15, dur: 1.4, add: ['bandit', 'bandit'] }],   // Last Call: faster, a 4th hit in the combo, two bandits
  moves: [
    { id: 'smash', name: 'Mug Smash', shape: 'cone', wind: 0.7, dmg: 1.1, zone: 'head', reach: 3.0, arc: 70, weight: 3, parry: true },
    { id: 'combo', name: 'Brawl Combo', shape: 'cone', wind: 0.55, dmg: 0.6, zone: 'body', reach: 2.5, arc: 100, next: 'combo2', weight: 3, parry: false },   // body, body, (body,) head: only the head finisher can be parried, and that staggers the whole combo
    { id: 'combo2', name: 'Brawl Combo', shape: 'cone', wind: 0.4, dmg: 0.7, zone: 'body', reach: 2.5, arc: 100, next: ['combo3', 'fin'], chain: true, parry: false },
    { id: 'combo3', name: 'Brawl Combo', shape: 'cone', wind: 0.4, dmg: 0.7, zone: 'body', reach: 2.5, arc: 100, next: 'fin', chain: true, parry: false, phase: [1, 99] },
    { id: 'fin', name: 'Brawl Combo', shape: 'cone', wind: 0.8, dmg: 1.3, zone: 'head', reach: 2.6, arc: 90, chain: true, parry: true },
    { id: 'bottles', name: 'Bottle Toss', shape: 'projectile', kind: 'bottle', n: 3, arc: 22, speed: 12, wind: 0.7, dmg: 0.5, zone: 'body', splash: 1.2, puddle: { dur: 5, r: 1.2, slow: 0.7 }, minD: 4, maxD: 16, cd: 5, weight: 2 },
    { id: 'keg', name: 'Keg Roll', shape: 'line', wind: 1.0, dmg: 1.2, zone: 'legs', len: 12, width: 1.4, ground: true, knock: 3, minD: 3, maxD: 13, cd: 6, weight: 2 },
  ],
};
// ---- Goblin Warlord (Goblin Market): the old goblin look, its own moves. A shield charge that stuns it against a wall, thrown cleavers, a banner that calls guards. ----
BOSS_DEFS.warlord = {
  id: 'warlord', name: 'Goblin Warlord', theme: 'The Goblin Market', color: '#a0d060', model: null, scale: null, r: null, hpMul: 1.1, dmgMul: 1, speedMul: 1,
  resist: { head: 0.7, body: 0.65, legs: 0.75 }, summonCap: 4, bands: null, meleeAlt: 2.5,
  blurb: 'A goblin warlord in plate and a red cape. He cleaves, charges behind his shield (and stuns himself if he hits a wall or a pillar), throws cleavers and rallies guards with his banner. Below half health he spins in a whirlwind.',
  phases: [{ at: 0.5, dur: 1.4 }],   // the Whirlwind joins
  moves: [
    { id: 'cleave', name: 'War Cleave', shape: 'cone', wind: 0.75, dmg: 1.1, zone: 'head', reach: 3.2, arc: 80, weight: 3, parry: true },
    { id: 'charge', name: 'Shield Charge', shape: 'charge', wind: 0.9, dmg: 1.3, zone: 'legs', speed: 11, len: 18, width: 1.6, r: 1.3, lock: 'end', ground: true, knock: 3, selfStun: 1.2, rec: 0.6, minD: 6, maxD: 14, cd: 7, weight: 3 },
    { id: 'cleaver', name: 'Cleaver Throw', shape: 'projectile', kind: 'axe', n: 1, speed: 15, wind: 0.8, dmg: 0.9, zone: 'body', minD: 4, maxD: 18, cd: 3.5, weight: 2 },
    { id: 'rally', name: 'Banner Rally', shape: 'summon', spawn: 'goblin', n: 2, cap: 4, wind: 1.2, dmg: 0, zone: 'head', rec: 0.6, minD: 3, maxD: 20, cd: 14, weight: 1 },
    { id: 'whirl', name: 'Whirlwind', shape: 'circle', wind: 1.0, dmg: 0.5, zone: 'body', r: 3.4, ticks: 3, spin: 1.6, ground: true, knock: 3, maxD: 4, cd: 6, weight: 3, phase: [1, 99] },
  ],
};
// ---- Cinder Wyrm (the Final Chamber): a dragon. It flies in circles (arrows, wands and spells hit it up there at full damage, melee cannot reach), strafes, sweeps fire and lobs fireballs, then lands for 12 s of
// bites, claws, tail sweeps and breath. Hp = bossHp x hpMul x finalBossHp (3x the first boss). Cycle (air s / land s) by phase: 12/12, 10/12, 8/14; below a third it is enraged (x1.2 speed). ----
BOSS_DEFS.dragon = {
  id: 'dragon', name: 'Cinder Wyrm', theme: 'The Final Chamber', color: '#ff8a3a', model: 'dragon', scale: 1.7, r: 2.2, hpMul: 1, dmgMul: 1, speedMul: 1,
  resist: { head: 0.75, body: 0.62, legs: 0.75 }, summonCap: 4, bands: [1.2, 2.6, 4.6], lowBands: [0.9, 1.6, 2.4], meleeAlt: 2.5,
  fly: { radii: [16.75, 16.5, 17, 17.25, 20, 23, 14.5], alt: 6.4, bob: 0.6, speed: 9, cyc: [[12, 12], [10, 12], [8, 14]], early: 0.18 },
  blurb: 'A huge dragon of charcoal and ember. It circles the chamber under the open sky, strafes you along a line of shadow, sweeps a stream of fire and lobs fireballs, then lands in a shockwave to bite, claw, lash its tail and breathe fire. Arrows and spells hit it in the air at full damage; melee reaches it on the ground or when it dives low. It takes off again if you hurt it badly while it is down. Below two thirds and a third of its health it fights harder.',
  phases: [{ at: 0.66, dur: 1.4, gcdMul: 0.7 }, { at: 0.33, dur: 1.4, gcdMul: 0.7, enrage: 1.2 }],   // the air time shortens (10 s, 8 s) and the land time stretches (14 s); the last third is enraged
  moves: [
    { id: 'bite', name: 'Bite', shape: 'cone', wind: 0.8, dmg: 1.4, zone: 'head', reach: 4.5, arc: 40, lowHead: true, rec: 0.5, maxD: 5.2, cd: 1.5, weight: 3, parry: true },   // the head drops while it bites: that is the counter window
    { id: 'claw', name: 'Claw Swipe', shape: 'cone', wind: 0.7, dmg: 1.0, zone: 'body', reach: 5, arc: 120, rec: 0.3, maxD: 5.7, weight: 3, parry: true },
    { id: 'tail', name: 'Tail Sweep', shape: 'circle', wind: 1.0, dmg: 1.0, zone: 'legs', r: 6, ground: true, knock: 5, rec: 0.4, maxD: 6.4, cd: 5, weight: 2 },   // low guard (legs), a block still hurts
    { id: 'breath', name: 'Close Breath', shape: 'cone', wind: 1.1, dmg: 1.1, zone: 'body', reach: 12, arc: 50, ground: true, knock: 3, status: 'bleed', statusDur: 3, rec: 0.6, minD: 4, maxD: 12.5, cd: 6, weight: 2 },   // go behind it
    { id: 'buffet', name: 'Takeoff Buffet', shape: 'circle', wind: 0.9, dmg: 0.5, zone: 'body', r: 7, ground: true, knock: 3, after: 'fly', chain: true },
    { id: 'strafe', name: 'Strafe Run', shape: 'dive', air: true, wind: 1.0, dmg: 1.3, zone: 'body', width: 3, r: 2.2, speed: 22, low: 1.6, exit: 12, ground: true, knock: 3, gcd: 1.3, rec: 0.5, minD: 9, maxD: 80, cd: 4, weight: 3 },   // a shadow strip for 1.0 s, then it dives along it: sidestep
    { id: 'sweep', name: 'Fire Sweep', shape: 'sweep', air: true, wind: 1.2, dmg: 0.45, zone: 'body', reach: 24, arc: 40, sweep: 70, spin: 2.0, tick: 0.4, flame: { dur: 4, r: 1.8, n: 6 }, ground: true, gcd: 1.3, rec: 0.6, minD: 5, maxD: 30, cd: 6, weight: 2 },
    { id: 'volley', name: 'Fireball Volley', shape: 'projectile', kind: 'fire', air: true, n: 3, spread: 5, flight: 1.1, r: 2.5, muzzle: 3.2, front: 2.6, wind: 0.8, dmg: 1.0, zone: 'body', lock: 'end', ground: true, knock: 2, status: 'bleed', statusDur: 3, gcd: 1.3, rec: 1.2, minD: 6, maxD: 60, cd: 5, weight: 3 },
    { id: 'land', name: 'Landing', shape: 'land', air: true, at: 'target', wind: 1.5, dmg: 1.2, zone: 'body', r: 7, ground: true, knock: 5, rec: 0.6, chain: true },   // a shadow circle grows for 1.5 s, then the shockwave
  ],
};
// The Orchard, Cellar, Library, Chapel, Tavern, Market and Jungle fight their own bosses (bossId is the theme id); the final arena fights the dragon (its bossId is 'final').
BOSS_DEFS.final = BOSS_DEFS.dragon;
BOSS_DEFS.orchard = BOSS_DEFS.scarecrow; BOSS_DEFS.cellar = BOSS_DEFS.mushroom; BOSS_DEFS.library = BOSS_DEFS.lich; BOSS_DEFS.chapel = BOSS_DEFS.giant;
BOSS_DEFS.jungle = BOSS_DEFS.werewolf; BOSS_DEFS.tavern = BOSS_DEFS.innkeeper; BOSS_DEFS.market = BOSS_DEFS.warlord;
for (const k in BOSS_DEFS) bossNormalize(BOSS_DEFS[k]);

// Problems with a def (empty = valid): unique move ids, known shapes, a telegraph of at least 0.5 s for a hit of 1.0 or more (0.8 s for ground moves), phases in order.
function validateBossDef(def) {
  const err = [], ids = {};
  if (!def.name) err.push('no name');
  if (!def.moves || !def.moves.length) err.push('no moves');
  for (const mv of def.moves || []) {
    if (ids[mv.id]) err.push('duplicate move id ' + mv.id); ids[mv.id] = 1;
    if (!BOSS_SHAPES.includes(mv.shape)) err.push(mv.id + ': unknown shape ' + mv.shape);
    if (mv.wind > 0 && mv.dmg >= 1.0 && mv.wind < 0.5) err.push(mv.id + ': wind ' + mv.wind + ' < 0.5 s for a hit of ' + mv.dmg);   // wind 0 = the TUNE formula (the cave swing, 0.48 s)
    if (mv.ground && mv.wind > 0 && mv.wind < 0.8) err.push(mv.id + ': ground telegraph ' + mv.wind + ' < 0.8 s');
    for (const nx of [].concat(mv.next || [])) if (!def.moves.some(m => m.id === nx)) err.push(mv.id + ': next ' + nx + ' does not exist');
    if (mv.phase && mv.phase[0] > mv.phase[1]) err.push(mv.id + ': phase range reversed');
  }
  if (def.fly) {
    if (!def.byId || !def.byId.land || !def.byId.buffet) err.push('a flying boss needs land and buffet moves');
    if (!def.fly.cyc || def.fly.cyc.length !== (def.phases || []).length + 1) err.push('fly.cyc needs one [air, land] pair per phase');
    if (!def.bands || !def.lowBands) err.push('a flying boss needs bands and lowBands');
  }
  let prev = 1;
  for (const p of def.phases || []) { if (!(p.at > 0 && p.at < prev)) err.push('phases must have descending at in (0, 1): ' + p.at); prev = p.at; }
  return err;
}

const bossDefOf = spec => BOSS_DEFS[spec.bossId] || BOSS_DEFS[BOSS_BASE_ID];
const bossDefByTheme = themeName => { const t = typeof THEME_BY_NAME !== 'undefined' && THEME_BY_NAME[themeName]; return t && BOSS_DEFS[t.id] || null; };

// The per-boss state, built once (enemy.bs). cd: seconds left on each move's own cooldown; cand: scratch list for move selection.
function bossState(def) {
  const cd = {}; for (const mv of def.moves) cd[mv.id] = 0;
  return { st: 'idle', t: 0, mv: null, nx: null, combo: 0, phase: 0, spd: 1, windMul: 1, gcdMul: 1, tx: 0, tz: 0, dx: 0, dz: -1, ox: 0, oz: 0, exp: 0, expMul: 1, expAll: false, cd, cand: new Array(def.moves.length).fill(0),
    air: false, cyc: 0, hp0: 0, hx: 0, hz: 0, R: def.fly ? def.fly.radii[0] : 0, cw: 1, fp: 0, a0: 0, dd: 0, dl: 0, hit: false, lowT: 0, y0: 0, sg: 1, tk: 0, run: 0, hit2: false };   // air .. fp: a flying boss (cycle clock, home point, orbit radius and direction, flap clock); a0 .. hit: a dive or a landing; lowT: head down; y0, sg, tk: a sweep
}

// ---- hit tests (pure: plain objects with x, z, yaw, zone, reach, bs; no globals) ----
// Does move mv, striking now, hit the player? Returns the zone or null. Projectiles and summons never hit directly.
function moveHits(mv, boss, player) {
  const bs = boss.bs || BOSS_NO_BS, pr = player.radius || 0.35;
  const zone = mv.zone && mv.zone !== 'rand' ? mv.zone : boss.zone;
  switch (mv.shape) {
    case 'cone': case 'sweep': {
      const dx = player.x - boss.x, dz = player.z - boss.z, d = Math.hypot(dx, dz);
      if (d > (mv.reach || boss.reach) + (mv.slack === undefined ? 0.5 : mv.slack)) return null;
      if (mv.arc > 0 && mv.arc < 360 && d > 0.5 && (dx * -Math.sin(boss.yaw) + dz * -Math.cos(boss.yaw)) / d < Math.cos(mv.arc * Math.PI / 360)) return null;
      return zone;
    }
    case 'charge': return Math.hypot(player.x - boss.x, player.z - boss.z) <= mv.r + pr ? zone : null;   // the shield and the body ploughing into you
    case 'circle': case 'leap': case 'land': {
      const target = mv.shape === 'leap' || mv.shape === 'land' || mv.at === 'target', cx = target ? bs.tx : boss.x, cz = target ? bs.tz : boss.z;
      return Math.hypot(player.x - cx, player.z - cz) <= mv.r + pr ? zone : null;
    }
    case 'line': {
      const target = mv.at === 'target', rx = player.x - boss.x, rz = player.z - boss.z;
      if (mv.n > 1) {                                                                   // n lines fanned `spread` degrees apart, centred on the facing
        const base = target ? Math.atan2(-bs.dx, -bs.dz) : boss.yaw;
        for (let i = 0; i < mv.n; i++) {
          const a = base + (i - (mv.n - 1) / 2) * mv.spread * Math.PI / 180, dx = -Math.sin(a), dz = -Math.cos(a), along = rx * dx + rz * dz;
          if (along >= 0 && along <= mv.len && Math.abs(rx * dz - rz * dx) <= mv.width / 2 + pr) return zone;
        }
        return null;
      }
      const dx = target ? bs.dx : -Math.sin(boss.yaw), dz = target ? bs.dz : -Math.cos(boss.yaw), along = rx * dx + rz * dz, across = Math.abs(rx * dz - rz * dx);
      return along >= 0 && along <= mv.len && across <= mv.width / 2 + pr ? zone : null;
    }
    default: return null;
  }
}
const BOSS_NO_BS = { tx: 0, tz: 0, dx: 0, dz: -1 };
// A dive (Strafe Run) from (ox, oz) along the unit line (dx, dz), the boss run m along it at height alt: hits when it passes over you (within mv.r along the line, inside the strip width) and is low enough. Pure.
function diveHit(mv, ox, oz, dx, dz, run, alt, player) {
  const rx = player.x - ox, rz = player.z - oz, along = rx * dx + rz * dz, across = Math.abs(rx * dz - rz * dx);
  return alt <= (mv.hitAlt || 3.4) && Math.abs(run - along) <= (mv.r || 2.2) && across <= mv.width / 2 + (player.radius || 0.35) ? (mv.zone || 'body') : null;
}

// Hit zone for a non-biped boss: y is the world height of the swing or arrow (e.alt lifts the body), d the melee distance (omit for arrows).
// Returns 'head' | 'body' | 'legs' or null. A swing cannot reach a body flying above def.meleeAlt.
function bossZone(y, e, d) {
  const B = e.bs && e.bs.lowT > 0 && e.def.lowBands || e.def.bands, a = e.alt || 0;   // lowBands: the head is down for a Bite (a counter window)
  if (d !== undefined && a > (e.def.meleeAlt || 2.5)) return null;
  const h = y - a;
  if (h < 0 || h > B[2]) return null;
  return h > B[1] ? 'head' : h > B[0] ? 'body' : 'legs';
}

// ---- projectiles a boss throws (the shape and arc; the draw is js/gfx/projectiles.js) ----
// r: size, g: gravity (m/s^2; 0 flies flat). The net code and the co-op tables validate a boss shot's kind against this.
const BOSS_SHOT = { crow: { color: 0x221a1a, r: 0.16, g: 0, bird: true }, page: { color: 0xe8e0c0, r: 0.15, g: 0, geo: 'page', both: true }, shard: { color: 0x9ad8ff, r: 0.14, g: 0, geo: 'shard' }, bottle: { color: 0x6aa04a, r: 0.14, g: 6, geo: 'bottle', spin: true }, axe: { color: 0xa0a0aa, r: 0.17, g: 4, geo: 'axe', spin: true }, fire: { color: 0xff7a20, r: 0.45, g: 5 } };

// ---- ground hazards, the pure half: who stands where and for how long. The pools of decals that draw them are in js/gfx/bossfx.js ----
// Ice lanes (Ground Freeze): up to 4 strips for mv.lane.dur s. bossLaneAt(x, z) says whether a point is on one (main.js makes the player slide).
// (`m` is the decal slot in upgrades; Reforged draws from gfx/bossfx.js's own list, so it stays null.)
const BOSS_LANE = { n: 0, items: [0, 1, 2, 3].map(() => ({ t: 0, dur: 1, x: 0, z: 0, dx: 0, dz: -1, len: 1, w: 1, m: null })) };
function bossLaneSet(e, mv) {
  const L = BOSS_LANE.items; let it = null;
  for (let i = 0; i < 4 && !it; i++) if (L[i].t <= 0) it = L[i];
  if (!it) { it = L[0]; for (let i = 1; i < 4; i++) if (L[i].t < it.t) it = L[i]; }          // all four in use: replace the one about to melt
  if (it.t <= 0) BOSS_LANE.n++;
  it.t = it.dur = mv.lane.dur; it.x = e.x; it.z = e.z; it.dx = -Math.sin(e.yaw); it.dz = -Math.cos(e.yaw); it.len = mv.len; it.w = mv.width;
  return it;
}
function bossLaneAt(x, z) {
  if (!BOSS_LANE.n) return false;
  const L = BOSS_LANE.items;
  for (let i = 0; i < 4; i++) {
    const l = L[i]; if (l.t <= 0) continue;
    const rx = x - l.x, rz = z - l.z, along = rx * l.dx + rz * l.dz;
    if (along >= 0 && along <= l.len && Math.abs(rx * l.dz - rz * l.dx) <= l.w / 2 + 0.1) return true;
  }
  return false;
}
function bossLanesUpdate(dt) {
  if (!BOSS_LANE.n) return;
  const L = BOSS_LANE.items;
  for (let i = 0; i < 4; i++) { const l = L[i]; if (l.t > 0 && (l.t -= dt) <= 0) { l.t = 0; BOSS_LANE.n--; } }
}
function bossLanesClear() { const L = BOSS_LANE.items; for (let i = 0; i < 4; i++) L[i].t = 0; BOSS_LANE.n = 0; }
// Ale puddles (Bottle Toss): up to 6 for mv.puddle.dur s; bossPuddleMul(x, z) is the speed multiplier you wade at (1 = dry).
const BOSS_PUD_N = 6, BOSS_PUD = { n: 0, k: 0, items: Array.from({ length: BOSS_PUD_N }, () => ({ t: 0, dur: 1, x: 0, z: 0, r: 1, slow: 1, m: null })) };
function bossPuddleSet(x, z, mv) {
  const L = BOSS_PUD.items; let it = null;
  for (let i = 0; i < BOSS_PUD_N && !it; i++) if (L[i].t <= 0) it = L[i];
  if (!it) { it = L[0]; for (let i = 1; i < BOSS_PUD_N; i++) if (L[i].t < it.t) it = L[i]; }       // all in use: replace the one about to dry
  if (it.t <= 0) BOSS_PUD.n++;
  const P = mv.puddle; it.t = it.dur = P.dur; it.x = x; it.z = z; it.r = P.r; it.slow = P.slow; BOSS_PUD.k++;
  return it;
}
function bossPuddleMul(x, z) {
  if (!BOSS_PUD.n) return 1;
  const L = BOSS_PUD.items; let k = 1;
  for (let i = 0; i < BOSS_PUD_N; i++) { const p = L[i]; if (p.t > 0 && (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z) <= (p.r + 0.1) * (p.r + 0.1) && p.slow < k) k = p.slow; }
  return k;
}
function bossPuddlesUpdate(dt) {
  if (!BOSS_PUD.n) return;
  const L = BOSS_PUD.items;
  for (let i = 0; i < BOSS_PUD_N; i++) { const p = L[i]; if (p.t > 0 && (p.t -= dt) <= 0) { p.t = 0; BOSS_PUD.n--; } }
}
function bossPuddlesClear() { const L = BOSS_PUD.items; for (let i = 0; i < BOSS_PUD_N; i++) L[i].t = 0; BOSS_PUD.n = 0; }

// ---- glossary text from the defs ----
function bossMoveText(mv) {
  const wind = mv.wind > 0 ? `${mv.wind.toFixed(1)} s warning` : 'short warning';
  const how = mv.ground ? 'a red mark on the floor; blocking still hurts, so dodge' + (mv.lane ? ', and the floor stays icy' : '') + (mv.selfStun ? ', and it stuns itself on a wall or pillar' : '') : mv.shape === 'projectile' ? 'blockable shots' + (mv.puddle ? ' that leave slowing puddles' : '') : mv.shape === 'summon' ? 'calls help' : mv.shape === 'blink' ? 'it vanishes and appears behind you, then strikes' : mv.parry === false ? 'block it, no parry' : 'parry it to stagger';
  return `${mv.name || mv.id} (${wind}, ${how})`;
}
function bossCardLines(def, hp) {
  return [
    def.blurb ? `Boss of floor 5. ${hp} HP. ${def.blurb}` : `Boss of floor 5. ${hp} HP in heavy plate, and it hits much harder than a guard.`,
    'Sleeps in the middle of the arena until you get close. Cannot be sneak-killed and is not staggered by normal hits.',
    'Moves: ' + def.moves.filter(m => !m.chain).map(bossMoveText).join('; ') + '.',
    'A parry still staggers it.',
    'Drops an Epic piece of equipment (with a small chance of Legendary), more equipment and gold. The stairs stay sealed until it falls. The safe room behind it leads to the next stage.'];
}