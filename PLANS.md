# PLANS — HoneyHan Reforged

Last updated: 2026-12-10

The plan for re-baselining **HoneyHan-Reforged** onto the real source (the
`upgrades` branch). The detailed system-by-system analysis lives in
[PORT-PLAN.md](PORT-PLAN.md); this file is the running plan and ordering.

---

## The goal

HoneyHan-Reforged is a complete rewrite of the renderer and AI: 2 shader programs,
2 procedurally generated textures, chunked batching, a baked per-floor irradiance
map, and a shared squad brain. It was built from `HoneyHan-main`, which turned out
to be a **stale copy of the repo's `main` branch**.

The real game is on the **`upgrades`** branch (`HoneyHan-upgrades/`, 27 JS files,
~12,065 lines). So Reforged is a good engine wrapped around an old game.

**The goal is to bring every `upgrades` feature onto the Reforged engine**, keeping
Reforged's rendering and AI, and fixing the known `upgrades` defects on the way
rather than porting them.

## Why it is cheaper than it sounds

Most of `upgrades` has **zero renderer coupling** — `gen.js`, `net.js`, `loot.js`,
`enemytypes.js`, `audio.js`, `ui.js`, `menu.js`, `player.js`, `controls.js`,
`progress.js`, `shop.js`, `shopui.js`, `hunger.js` and `status.js` contain no
`THREE` references at all. That is roughly 5,000 lines that port by copying and
re-wiring entry points.

The renderer-bound work is concentrated in four places: prop and decor geometry,
the boss and creature models, floor/texture construction in `main.js`, and the
drop/instancing system.

---

## Architectural decisions (already made)

These were decided under the user's mandate "do what you think is best, as long as
all features are ported properly" and are **settled** — revisit only with a reason.

| Decision | Choice |
|---|---|
| Map sizing | Adopt `upgrades`' variable sizing |
| Run structure | Adopt the 4-stage + final-arena, 21-floor run |
| Room generation | Keep **both** axes — floor STYLE (carves tiles) and room ARCHETYPE (furnishes) |
| Co-op determinism | Generator-assigned stable `gid`s via `stampIds` |
| Projectiles and FX | **No bones** — `MAX_BONES` is 48; use dynamic CPU-written geometry |
| Squad AI | **Keep Reforged's.** `upgrades` has none; each enemy runs independently |
| Corpse discovery | **Keep Reforged's.** `upgrades` lists it as an open issue |
| Legacy seed tests | Delete `tests/gen.layout.test.js` and its frozen fixtures; keep `gen.test.js`'s invariant checks |

---

## Phases

### Done

- **Phase 1 — generator, loot, data layer.** `gen.js` transformed to the 21-floor
  structure; `loot.js`, `enemytypes.js`, `progress.js`, `status.js`, `wands.js`,
  `ranged.js`, `shop.js`, `hunger.js`, `quests.js` copied across and adapted.
- **Phase 2 — audio.** `audio.js` ported verbatim; ~20 `Sfx.play()` call sites
  added; a Sound section added to the settings screen.
- **Phase 3 — stages and run structure.** Stage planning, floor caching (walk back
  up), `effFloor` loot scaling, boss arenas and safe rooms, `enterStage`/`changeFloor`.
- **Phase 4 — enemy types, rigs, ranged.** 21 enemy types spawning; quadruped and
  floater rigs in `creatures.js`; ranged behaviour and the projectile pool.
- **Phase 5 — boss state machine.** All 9 boss defs run without error. Telegraphs
  and ground fire through `gfx/bossfx.js`; boss projectiles through `noise.shoot`.

- **Phase 5b — boss models.** `js/model/bossmodels.js` has real models for
  scarecrow, mushroom, lich, giant, werewolf and dragon; cave, innkeeper and warlord
  stay dressed bipeds. New `boss` rig in `js/enemy.js` (5-13 bones per boss, slot 7
  stays the marker); `sync` applies `e.alt` to mesh y for bosses. Checked in the real
  page (headless Chrome, swiftshader): 9 boss defs x 300 frames, 0 throws, 0 NaN.
  Open: `Batch.cyl` winds inward (worked around with `bmCylRaw`; props and quad tails
  likely affected), Lich fade and tagY/iconY/shadow/flyShadow not ported, third
  shader program and extra textures appeared later in a run (cause unknown), giant
  and dragon may need a visual pass. See STATUS.md.

### In progress

- Nothing is in progress. Two follow-ups were started and stopped on request, both
  still OPEN: fix `Batch.cyl` winding in `batch.js` (file unmodified), and
  investigate the 3rd program and texture growth (uninvestigated). Do these before
  Phase 6, or the user may skip straight to Phase 6.

### Remaining

- **Phase 6 — props and decor geometry.** ~900 lines: 60 decor kinds and 8 door
  styles, rebuilt as batched geometry. Mechanical; delegate.
- **Phase 7 — quests, wands, shop, progression.** All four are loaded but unwired:
  no XP is awarded, there is no level-up UI, hunger never ticks, wands are not bound
  to input, and the shop never opens. Also refresh the stale codex in `screens.js`
  (2 enemy cards against 37 types and 9 bosses; no food/wand/stone cards).
- **Phase 8 — co-op.** `js/net/coop.js` is an unadapted verbatim copy and is never
  started from `main.js`. The **design** question — whether Reforged adopts the
  `upgrades` generator wholesale or keeps its own and syncs more state — is an Opus
  decision; the netcode typing is Sonnet's.
- **Phase 9 — art.** The two items approved before the re-baseline and never built:
  contact shadows, and making the existing 4-channel atlas detail actually read (the
  coarse sample spans ~4.8 m against a 3 m wall tile, so it reads as a gradient, not
  stone). Then: worn floor paths, decals, ceiling ribs, finishing the `wedge` pass on
  props, embers and dust, idle enemy animation.

---

## Defects to fix during the port, not port

From PORT-PLAN.md §5. These are real bugs in `upgrades`:

1. Guest `'hit'` packet has **no rate limit or visibility check** — a guest can clear a floor.
2. Item **dup vector** via the `'sr'` left-behind list.
3. Container search **deadlocks permanently** on a lost `sg`/`sr` packet.
4. `hello` sends a `v:1` version field that nothing reads.
5. Boss and ally packets lack the `& 65535` staleness guard.
6. A lost `go` packet desyncs by a whole floor.
7. Baked light ignores doors opened later.
8. Circular `loot.js ↔ quests.js` dependency.

## Light-map tricks worth stealing from `upgrades`

Independent of the port, and cheap:

- 5-ray-per-tile LOS pre-test — skip all 36 per-texel tests on fully lit tiles.
- Sample at `world.xz + normal.xz * 0.35`, so a wall face reads the floor in front
  of it rather than its own dark texel.
- Soft-clamp quantisation `v / (1 + 0.12v)` for HDR rolloff in an 8-bit texture.

---

## How the work is split

Per `~/.claude/CLAUDE.md`: Opus plans and reviews, Sonnet writes. Phases 5b, 6 and
7 are mechanical and go to Sonnet `developer` agents one scoped task at a time.
Phase 8's determinism decision and Phase 9's art direction stay with Opus.
