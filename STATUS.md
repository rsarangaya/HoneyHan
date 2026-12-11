# STATUS — HoneyHan Reforged

Last updated: 2026-12-10

**Where it stands:** the engine is sound and the port is roughly two-thirds done.
Phases 1–5 and 5b are complete; the game runs a full 21-floor run with no errors.
What remains is mostly mechanical: prop/decor geometry, UI wiring for four
already-ported systems, and co-op.

See [PLANS.md](PLANS.md) for the plan and [PORT-PLAN.md](PORT-PLAN.md) for the
system-by-system analysis.

---

## The three trees

| Folder | What it is | Use |
|---|---|---|
| `HoneyHan-main/` | Stale copy of the repo's `main` branch, 11 JS files | **Reference only. Not the source.** |
| `HoneyHan-upgrades/` | The real source: the `upgrades` branch, 27 JS files, ~12,065 lines | Port *from* this |
| `HoneyHan-Reforged/` | The rewrite being re-baselined, 34 JS files, ~10,700 lines | Port *into* this |

---

## Verified

Each of these was actually run and the result observed.

- **Syntax.** `node --check` passes on all 34 JS files, 0 failures.
- **Load.** 0 load-time errors with the `window.__errs` trap installed in
  `index.html`. All 35 script tags parse.
- **Full run.** 21 floors, seed 11, 420 simulated frames, **0 errors**. Depth
  1.0 → 9.5, themes cellar → jungle → chapel → library → final.
- **Render budget held.** 6–16 draw calls, 15k–52k triangles per floor.
  `programs: 2`, 2 textures, measured at load / floor entry only. Later in a run
  programs reached 3 and textures 5-6, cause unknown (see Not verified).
- **No leak (at floor entry).** Two full passes through all 5 stages stabilise at
  `tex:4, geo:2` at floor entry; later in a run textures reached 5-6, cause unknown.
  Cached floors verified intact (stage 4 held 5 floors, 9–16 meshes each, all with
  position attributes, `inScene=true`, `visible=false`).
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

## Not verified

- **Real play-through.** The preview pane gives no pointer lock, so mouse-look play
  has never been tested. This is the biggest gap — everything above is simulated
  frames, not a human playing.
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
- **Program/texture growth.** In the boss-model run, shader programs went 2 to 3
  and textures 4 to 5/6 later in the run. Cause unidentified; not clearly from boss
  models (the cave biped also showed 6). The "programs: 2" and "tex:4" figures under
  Verified were taken at load / floor entry only. OPEN and uninvestigated: a
  read-only investigation was started and stopped on request before finishing.

---

## Known gaps

| Gap | Detail |
|---|---|
| **Props and decor** | ~900 lines not yet ported: 60 decor kinds, 8 door styles. |
| **XP and levelling** | `prog` and `PD` exist and `derive()` runs, but `addXp` is never called from `main.js` and there is no level-up UI. |
| **Hunger** | `hunger.js` is loaded and referenced only by `loot.js`. Never ticked — 0 references in `main.js`. |
| **Wands** | Loaded; `castWand` is called only from inside `wands.js`. Not bound to input. |
| **Shop** | Loaded and generated into floors, but never opens. |
| **Co-op** | `js/net/coop.js` is an unadapted verbatim copy, 920 lines, never started from `main.js` (0 references). |
| **Codex** | Stale in `screens.js`: 2 enemy cards against 37 types and 9 bosses; no food, wand or stone cards. |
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
- **`Batch.cyl` winds inward.** Its faces are back-face culled, so cylinders render
  inside-out. `bossmodels.js` works around it with `bmCylRaw`. Props and quad tails
  are likely affected; needs a separate fix in `batch.js`. OPEN: a fix was started
  and stopped on request; `batch.js` is unmodified, nothing is half-done.
- **Boss model items not ported:** Lich Bookmark fade dropped (no per-boss
  opacity); `tagY`, `iconY`, `shadow`, `flyShadow` not ported.
- **Marker bar renders as a dark block when `markerAlpha` is 0** (cave goblin too).
- **`preview_eval` times out when the Browser pane is hidden** — `rAF` does not fire.
  Drive the loop manually with `frameBody(t)` and synthetic timestamps instead; it is
  also more deterministic.

## Bugs fixed during the port

`DIR4` was undefined, so `findPath` had **never completed a path** in either
codebase. `player.update` received unclamped `dt`, so a backgrounded tab could fling
the player through a wall in one step. `discoverItem` was called from two files but
defined in none. Bloom was a texture feedback loop producing pure black. Plus
`BOSS_SCALE`, `BOSS_TELE_MAT`, `gameRng`, `Enemy.all`, `PD`, a `pickZone` signature
mismatch, and statuses that were ported but never attached to anything.

---

## Next step

Both items are open and untouched: fix `Batch.cyl` winding in `batch.js`, and
investigate the third shader program and texture growth. Then Phase 6 (props and
decor). The user may choose to skip straight to Phase 6.
