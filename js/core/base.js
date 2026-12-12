// ============================================================================
//  Seeded randomness, world constants, themes, key bindings, glossary memory.
//  Loaded first; everything else assumes these exist.
// ============================================================================

const TILE = 3;                  // metres per tile
let WALL_H = 3.8;                // ceiling height, set per floor
const STEP = 1 / 120;
const SMALL_PROP = 0.25;

// A run is four themed stages of five floors each, then a fifth stage that is
// one arena. floorNum counts WITHIN a stage; floor 5 of a stage is its boss.
const MAX_FLOOR = 5;
const STAGES = 4, FINAL_STAGE = 5;

// T_DOOR: a locked door, solid until unlocked.
// T_SAFEDOOR: the opened safe-room door - open to the player, a wall to every
// enemy, and to sight and arrows too, so the rest room after a boss is safe.
const T_WALL = 0, T_FLOOR = 1, T_STAIRS = 2, T_START = 3, T_DOOR = 4, T_SAFEDOOR = 5;

// ---- mulberry32 -----------------------------------------------------------
function makeRng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (a, b) => a + Math.floor(next() * (b - a + 1));
  next.pick = arr => arr[Math.floor(next() * arr.length)];
  next.chance = p => next() < p;
  next.range = (a, b) => a + next() * (b - a);
  next.shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  next.weighted = (items, weights) => {
    let r = next() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r < 0) return items[i]; }
    return items[items.length - 1];
  };
  return next;
}
// `weighted(rng, weights) -> index` lives in core/loot.js, beside the tables
// that use it most. makeRng's own .weighted above picks an ITEM, not an index.

// ---- how each theme is DRAWN ----------------------------------------------
// The theme's rules - its layout style, its stealth mechanic, which creatures
// live there, which boss - are declared in gen.js. This table is only its
// look, and gen.js folds the two together at load.
//
// Colours are starting points: the grade in stage.js does most of the work, so
// a theme is a palette plus a mood rather than a wall of hex codes.
// `fire` is what a burning thing emits and is always warm - fire does not care
// what floor it is on. `light` is the floor's own unnatural glow (moonlight,
// spore-light, ice) and is used for accents, never for flame. Keeping the two
// apart is what stops a themed floor reading as one flat colour wash.
const THEME_LOOK = {
  tavern:  { wall: 0x6b4a2f, wallAlt: 0x543922, floor: 0x4a3524, ceil: 0x241a12, trim: 0x8a5a2c,
             light: 0xffb060, fire: 0xff9a44, torchPower: 2.4, surfWall: 'plank', surfFloor: 'plank', damp: true },
  orchard: { wall: 0x3d5a3a, wallAlt: 0x2e4630, floor: 0x33492c, ceil: 0x0e1626, trim: 0x6a7a4a,
             light: 0xa8c0ff, fire: 0xffa858, torchPower: 2.2, surfWall: 'stone', surfFloor: 'dirt', damp: false },
  library: { wall: 0x5a4636, wallAlt: 0x463528, floor: 0x3a2d28, ceil: 0x241c1a, trim: 0xc9a23a,
             light: 0xffd890, fire: 0xffb45c, torchPower: 2.5, surfWall: 'stone', surfFloor: 'slab', damp: false },
  cellar:  { wall: 0x4a4458, wallAlt: 0x37324a, floor: 0x2f2a3c, ceil: 0x1a1624, trim: 0x6a7a8a,
             light: 0x9affc8, fire: 0xff9c50, torchPower: 2.3, surfWall: 'rock', surfFloor: 'dirt', damp: true },
  market:  { wall: 0x7a5a3a, wallAlt: 0x63462c, floor: 0x54402a, ceil: 0x3a2418, trim: 0xd8a040,
             light: 0xffa040, fire: 0xff8c38, torchPower: 2.6, surfWall: 'plank', surfFloor: 'dirt', damp: false },
  chapel:  { wall: 0x6c7e90, wallAlt: 0x56677a, floor: 0x4a5868, ceil: 0x202a36, trim: 0xa8c0d8,
             light: 0xc8e4ff, fire: 0xffc07a, torchPower: 2.2, surfWall: 'slab', surfFloor: 'slab', damp: false },
  // The Overgrown Ruin: hot, green and overlit by a day sky, so its fire is
  // the least important light on the floor and its trim is bone, not gold.
  jungle:  { wall: 0x55703f, wallAlt: 0x415a30, floor: 0x3b4a26, ceil: 0x1c3a1a, trim: 0xb8b090,
             light: 0xffe8a0, fire: 0xffa050, torchPower: 2.0, surfWall: 'rock', surfFloor: 'dirt', damp: true },
  // The Final Chamber: no theme colour of its own to speak of. Near-black
  // stone, a violet glow off the rune circle, and the dragon's own fire.
  final:   { wall: 0x2e2440, wallAlt: 0x241c33, floor: 0x1c1626, ceil: 0x08060e, trim: 0x7a5ab8,
             light: 0xb070ff, fire: 0xff7a30, torchPower: 2.8, surfWall: 'slab', surfFloor: 'slab', damp: false },
};

// ---- key bindings ---------------------------------------------------------
const DEFAULT_KEYS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
  sprint: 'ShiftLeft', dash: 'Space', crouch: 'KeyC', interact: 'KeyE', inventory: 'Tab',
  attack: 'Mouse0', block: 'Mouse2', lean: 'KeyQ', map: 'KeyM',
  slot1: 'Digit1', slot2: 'Digit2', slot3: 'Digit3', slot4: 'Digit4',
};
const CONTROL_LABELS = [
  ['forward', 'Move forward'], ['back', 'Move back'], ['left', 'Move left'], ['right', 'Move right'],
  ['sprint', 'Sprint (hold)'], ['dash', 'Dash'], ['crouch', 'Crouch (hold)'], ['lean', 'Lean out of cover (hold)'],
  ['interact', 'Interact, search, open (hold)'],
  ['attack', 'Attack'], ['block', 'Block and parry (hold)'],
  ['inventory', 'Inventory'], ['map', 'Expand map'],
  ['slot1', 'Quickslot 1'], ['slot2', 'Quickslot 2'], ['slot3', 'Quickslot 3'], ['slot4', 'Quickslot 4'],
];
const KEYS_STORE = 'honeyhan-reforged-controls-1';
const KEYS = { ...DEFAULT_KEYS };
try { Object.assign(KEYS, JSON.parse(localStorage.getItem(KEYS_STORE)) || {}); } catch (e) {}
function saveKeys() { try { localStorage.setItem(KEYS_STORE, JSON.stringify(KEYS)); } catch (e) {} }

function keyName(code) {
  if (!code) return 'Unbound';
  const mouse = { Mouse0: 'Left Mouse', Mouse1: 'Middle Mouse', Mouse2: 'Right Mouse', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5' };
  if (mouse[code]) return mouse[code];
  let m;
  if ((m = /^Key(.)$/.exec(code))) return m[1];
  if ((m = /^Digit(\d)$/.exec(code))) return m[1];
  if ((m = /^Numpad(.+)$/.exec(code))) return 'Num ' + m[1];
  return { ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl',
    AltLeft: 'Left Alt', AltRight: 'Right Alt', Space: 'Space', Tab: 'Tab', ArrowUp: 'Up', ArrowDown: 'Down',
    ArrowLeft: 'Left', ArrowRight: 'Right', Backquote: '`' }[code] || code;
}

// ---- glossary discovery, remembered between runs --------------------------
const DISC_STORE = 'honeyhan-reforged-discovered-1';
const discovered = new Set();
try { (JSON.parse(localStorage.getItem(DISC_STORE)) || []).forEach(k => discovered.add(k)); } catch (e) {}
function discover(key, name) {
  if (discovered.has(key)) return false;
  discovered.add(key);
  try { localStorage.setItem(DISC_STORE, JSON.stringify([...discovered])); } catch (e) {}
  if (name && typeof flash === 'function') flash(`Glossary updated: ${name}`, 'lore');
  return true;
}

const session = { started: false };

// Assist settings (W11, ported from upgrades' js/controls.js): Easy only unlocks two see-through aids (enemy vision fans, the hearing ring), it changes
// nothing else. Saved in localStorage; ?easy=1 / ?easy=0 overrides Easy for tests. The noise symbol on the HUD is always on, in every mode.
const ASSIST_STORE = 'honeyhan-reforged-assist-1';
const assist = (() => {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new Map();   // (Node tests load this file with no page)
  const a = { easy: false, vision: true, hearing: true };   // easy: the difficulty; vision / hearing: the two toggles (default on)
  try { const o = JSON.parse(localStorage.getItem(ASSIST_STORE) || '{}'); a.easy = !!o.easy; if (o.vision === false) a.vision = false; if (o.hearing === false) a.hearing = false; } catch (e) {}
  if (q.has('easy')) a.easy = q.get('easy') === '1';
  a.save = () => { try { localStorage.setItem(ASSIST_STORE, JSON.stringify({ easy: a.easy, vision: a.vision, hearing: a.hearing })); } catch (e) {} };
  Object.defineProperties(a, { showVision: { get() { return a.easy && a.vision; } }, showHearing: { get() { return a.easy && a.hearing; } } });
  return a;
})();

// ---- tiny shared helpers --------------------------------------------------
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const el = id => document.getElementById(id);
const angleDiff = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const turnToward = (a, b, max) => a + clamp(angleDiff(a, b), -max, max);
