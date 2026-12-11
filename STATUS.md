# STATUS — HoneyHan Reforged

Last updated: 2026-12-11

**Where it stands:** Phases 1–7 and 5b are complete, and the hazards and enemy tricks
that were drawn but did nothing now work. What remains is the theme stealth mechanics,
co-op and art.

See [PLANS.md](PLANS.md) for the plan and [PORT-PLAN.md](PORT-PLAN.md) for the
system-by-system analysis.

---

## The three trees

| Folder | What it is | Use |
|---|---|---|
| `HoneyHan-main/` | Stale copy of the repo's `main` branch, 11 JS files | **Reference only. Not the source.** |
| `HoneyHan-upgrades/` | The real source: the `upgrades` branch, 27 JS files, ~12,065 lines | Port *from* this |
| `HoneyHan-Reforged/` | The rewrite being re-baselined, 43 loaded scripts | Port *into* this |

---

## Verified

Each of these was actually run and the result observed.

- **Syntax.** `node --check` passes on every JS file, 0 failures. No top-level name
  is declared twice across the 42 loaded scripts.
- **Hazards and enemy tricks, in the browser** (seed 7, `frameBody`-driven,
  `programs: 2`): boss flames burn, the Frost Giant's ice lane slides, bottles leave
  slowing ale puddles, fireballs land in their rings; puffers burst into clouds, bomb
  goblins rush or drop their bomb, spore doors puff, boss summons arrive; mimics sit
  disguised, bite when searched and drop gear. 25 floors over 5 stages afterwards: 0
  errors.
- **Phase 7, in the browser** (seed 7, `frameBody`-driven, `window.__errs` empty,
  `programs: 2`):
  - Quests: all six were built and driven (mini-boss, shrine, wanted guard, sack
    thief, prisoner, ally). The wanted reward, prisoner reward and ally recruit,
    follow and stair travel worked.
  - Weapons: all six wands, Hanahan's Rage, a bow shot, the dash, eating, spending
    stat and skill points.
  - World: buying and selling, smashing a locked chest, the three trap effects, a
    boss dying, the rock door opening and walking through to the next stage, death
    by burning leaving a corpse and XP, the death screen.
  - Screens: the pack, the character tab, the codex tabs and the shop were looked at
    or counted; Esc closes the shop.
- **Soak.** 21 floors across all 5 stages with enemies forced into alert and rage and
  the stairs taken both ways: 0 errors.
- **Render budget held.** At most 16 world draw calls and 77k triangles (152k
  vertices) per floor, over every floor of all 7 themes and the final arena
  (measured with Phase 6 dressing in, seed 11 derived).
  `programs: 2`, including boss fights with telegraphs live on all 5 stages.
- **No leak.** Textures sit at 5 across 8 floor restarts, 3 boss floors and a resize.
  Stair travel adds one light map per cached floor (seen up to 14) and trimming old
  stages releases them (back to 10). Cached floors verified intact (stage 4 held 5
  floors, 9–16 meshes each, all with position attributes, `inScene=true`, `visible=false`).
- **Winding.** Every triangle of box, wedge, cyl, cone, plate, face and both rings
  faces outward (blob not fully: see Traps).
- **Generator.** All 7 stage themes plus boss and final arenas produce valid floors
  (e.g. `tavern 36x36 open=369 rooms=13 props=28 decor=132 torch=50 foes=10
  gidMax=222 shop=true`).
- **Enemies.** 21 distinct types spawn across 4 stages; all sane (`scale>0.2`,
  `hp>0`, `r>0`, `reach>0`, `chase>0`). Rig distribution `{biped:197, quad:48,
  float:22}` — no empty meshes.
- **Audio.** Context starts, mode goes `ambient` → `battle` on alert, all 21 SFX
  recipes produce voices.
- **Ranged combat.** A dartgoblin at 5 m fired 2 darts for 9.75 damage and held its
  distance band. Pool built and cleaned up.
- **Bosses.** All 9 defs run without error. Dragon reaches `alt=6.4` and leaves 6
  live flame patches; lich fires 5 simultaneous projectiles; Moonfang killed a
  standing player in ~7 s via a howl/rake/rake2 chain.
- **Boss models (Phase 5b).** `js/model/bossmodels.js` now has real models for
  scarecrow, mushroom, lich, giant, werewolf and dragon. Cave, innkeeper and warlord
  stay dressed bipeds. New `boss` rig in `js/enemy.js`: bone slots 1-6 and 8+, slot 7
  stays the marker; 5-13 bones per boss (limit 48). `sync` applies `e.alt` to
  `mesh.position.y` for bosses (dragon flight). Checked in the real `index.html`
  (headless Chrome, swiftshader, `frameBody`-driven): `window.__errs` empty; all 9
  boss defs ran 300 frames through the real state machine, 0 throws, 0 NaN; dragon
  `alt` 6.5 matched mesh y; hit flash leaves marker slot 7 alone; a boss adds 1 draw
  call (world 16, whole frame 20-23 including post). Screenshots of the 6 model
  bosses viewed (static, on the ground). Scripts: `tools/bossmodel_realpage_test.js`
  and `tools/bossmodel_realpage_test2.js`.

- **Phase 6 dressing.** Every decor kind the generator emits on those floors has a
  recipe; the 43 new kinds, the pantry and all 8 door styles build with no NaN; 38
  doors opened in real floors, `window.__errs` empty, `programs: 2`. Looked at in a
  test room: most kinds and all door styles, closed and part-open.

## Not verified

- **Hazards and enemy tricks by hand.** All driven from script. Not checked: the boom
  sound, blocking a bottle with the shield, a blast killing a boss, bombs chaining,
  blasts and clouds on a recruited ally, the Warden's Spore Lob through its own move
  and the Frost Giant's Freeze after the lane became ice (the lane was added directly).
- **Dressing in play.** Not walked through by a person: collision with the newly
  solid furniture, how it reads under real floor lighting, and some small or hanging
  kinds (lantern, festoon, vines, stalactites, icicles, keg detail) up close.

- **Real play-through.** The preview pane gives no pointer lock, so mouse-look play
  has never been tested. This is the biggest gap — everything above is simulated
  frames, not a human playing.
- **Phase 7 balance and feel.** XP pace, prices, hunger drain, wand strength and
  trap damage are the `upgrades` numbers and have not been played.
- **Phase 7, driven only partly.** Lockpicking with a pick, the shrine's Accept
  button, shield block and bash, the unique helmet's two effects, thief goblins
  stealing gold, the thief noticing you on its own (it was alerted by a hit).
- **Console logs.** `preview_console_logs` always returns "No console logs" in this
  pane, so runtime warnings are invisible.
- **`cave 0/1` boss move.** The Cave Warlord's only move never fired in the last
  batch. Almost certainly a test artefact — its one move is a melee swing with zero
  range and the test orbits the player 5–12 m out — but **not confirmed**.
- **Co-op.** Never run. No two-client test has been attempted.
- **Performance on real hardware.** Draw-call and triangle counts are measured;
  frame time is not.
- **Boss models, not yet checked:** airborne dragon screenshot, real GPU, real
  input, co-op boss sync, killed-boss death pose, and visual quality under real
  lighting (giant and dragon may need a pass).

---

## Known gaps

| Gap | Detail |
|---|---|
| **Theme mechanics** | `main.js` runs none of them: water, moonlight/shade, brush, ice, crowd, bells, runes, library moving shelves. Their floor art is drawn (moving shelves excepted). |
| **Dressing left out** | The rune circle's pulse and mist, the final arena's open sky, light-shaft beams. |
| **See-through effects** | One opaque material, so water, ice, ice door, moonlight and shade are solid shapes. |
| **Left out** | Loot scattered on the floor (it stays in the body), knockback (so the fireball does not push you), boss weak-point windows, floating names over named enemies, the Trained Boar's charge. |
| **Boss melee numbers** | Melee ignores the move's `dmg` and the enemy's `hitMul` (`resolveEnemyAttack` reads neither). Not yet balanced. |
| **Co-op** | `js/net/coop.js` is an unadapted verbatim copy, 920 lines, never started from `main.js` (0 references). |
| **Unused files** | `js/` still holds pre-`core/` copies (`combat.js`, `gen.js`, `loot.js`, `player.js`, …) that `index.html` does not load. |
| **Art** | Contact shadows and the surface-detail fix were approved before the re-baseline and never built. |

---

## Traps found in this codebase

Worth knowing before touching it again.

- **`const`/`let`/`class` at top level do NOT become `window` properties.** Probe
  them with `eval(name)`, not `window[name]`. `function` declarations *do*.
- **`window.game` is the DOM element with `id="game"`**, not the game object. A
  misleading probe.
- **`MAX_BONES` is 48** (`shaders.js:28`). This is why projectiles and FX use
  dynamic CPU-written geometry instead of bones.
- **`ENEMY_TYPES` normalizes `scale` to 0**, meaning "roll one from the seed" — not
  to 1. Most other fields normalize to 1 as multipliers. This asymmetry caused
  invisible enemies once.
- **A throw inside `requestAnimationFrame` silently kills the loop** — the screen
  just freezes. `frameBody` is now wrapped in a try/catch that reports once and
  reschedules.
- **PowerShell `Set-Content -Encoding utf8 -NoNewline` normalizes line endings to
  LF**, after which `\r\n` patterns in `.Replace()` silently miss. Use the `Edit`
  tool for multi-line edits.
- **Any non-default material setting compiles another shader program.** The third
  program was `bossfx.js` setting `DoubleSide` (fixed: its flat marks face up).
  Textures growing 4 → 5/6 and beyond was cached floors' light maps, not a leak.
- **Load order.** `js/game/*` and `js/ui/shop.js` load before `main.js`, so their
  top level must not read anything `main.js` declares (`params`, `stage`, …).
- **Posed folk are real `Enemy` objects** kept out of `enemies` and listed in
  `world.npcs`; `makeNPC` builds them and `disposeWorld` frees their materials.
- **`wands.js` and `ranged.js` still hold unused Three.js helpers** that make their own
  materials. Calling one adds a shader program.
- **`Batch.blob`** jitters each pole point separately, leaving a few folded slivers
  at the top and bottom. Minor, left as is.
- **Boss model items not ported:** Lich Bookmark fade dropped (no per-boss
  opacity); `tagY`, `iconY`, `shadow`, `flyShadow` not ported.
- **A zero colour is not invisible.** The one material is opaque, so an unlit part
  draws black; hide it by zero-scaling its bone (the awareness marker does this).
- **`preview_eval` times out when the Browser pane is hidden** — `rAF` does not fire.
  Drive the loop manually with `frameBody(t)` and synthetic timestamps instead; it is
  also more deterministic.

## Bugs fixed during the port

`DIR4` was undefined, so `findPath` had **never completed a path** in either
codebase. `player.update` received unclamped `dt`, so a backgrounded tab could fling
the player through a wall in one step. `discoverItem` was called from two files but
defined in none. Bloom was a texture feedback loop producing pure black. Plus
the boss safe room never opening (so a boss floor's stairs could not be reached,
fixed in Phase 7), every chest lid drawn on the floor in front of its chest, a black
marker shape over every unaware enemy and corpse, `BOSS_SCALE`, `BOSS_TELE_MAT`, `gameRng`, `Enemy.all`, `PD`, a `pickZone` signature
mismatch, and statuses that were ported but never attached to anything.

---

## Next step

A real play-through with a mouse, then Phase 8 (co-op) or the theme mechanics.
