# HoneyHan re-baseline: gap analysis and port plan

Written 2026-12-10, after reading all 27 files of `HoneyHan-upgrades/js`, its `DESIGN.md`,
`STATUS.md` and the test suite, against the `HoneyHan-Reforged` rewrite.

---

## 0. The verdict up front

**HoneyHan-Reforged is a good renderer wrapped around the wrong game.**

The rewrite was built from `HoneyHan-main`, a stale copy of the repo's `main` branch. The
real game is `upgrades`: 27 files, ~12,065 lines, with 2-player co-op, 4 themed stages plus
a final arena, 8 bosses, 33 enemy types, 6 quest types, wands, a shop, XP and levels, hunger,
and fully procedural audio. Reforged has none of that. It is, in feature terms, roughly where
the project stood several months ago.

**But the port is far cheaper than that sounds, because the two codebases disagree about
almost nothing architecturally.** The headline number:

> **Only ~6% of the upgrades codebase's lines touch rendering at all.**

| | lines | render-coupled |
|---|---|---|
| `gen.js`, `net.js`, `loot.js`, `enemytypes.js`, `audio.js`, `ui.js`, `menu.js`, `player.js`, `controls.js`, `progress.js`, `shop.js`, `shopui.js`, `hunger.js`, `status.js` | ~4,600 | **zero** |
| `quests.js`, `boss.js`, `tune.js`, `ranged.js`, `coop.js`, `light.js` | ~2,500 | 2–7% |
| `main.js`, `enemy.js`, `props.js`, `bossmodels.js`, `combat.js`, `perf.js`, `wands.js` | ~5,000 | 9–96% |

And the architecture Reforged was built to introduce is **already present in `upgrades`,
one step less far along**:

- `js/light.js` already bakes a per-floor world-space light texture at 0.5 m texels with
  tile line-of-sight, and feeds it to every material through `onBeforeCompile`. Six point
  lights were already cut to one (the lantern). This is Reforged's light map, arrived at
  from the other direction.
- `js/perf.js` `mergeStatic` / `bakeMeshes` / `mergeItems` already merge static decor into
  24 m chunks and collapse each creature into one vertex-coloured mesh per pose group.
  `e.bd = { groups, skip, g }` **is literally a bone list.**

So Reforged's two-program, two-texture, bone-uniform renderer is not a departure from
`upgrades` — it is the next step on the same road. The genuine collisions are elsewhere,
and there are five of them.

---

## 1. Five decisions that must be made before any code is written

### 1.1 Map size — variable 32/36/40/44 and 57×57 arenas, vs Reforged's fixed grid

`mapSizeFor = n => [32, 36, 40, 44][min(n,4)-1]` is deliberately tuned. The test asserts
floor 1 averages 230–420 open tiles ("it was 725") so the first minutes aren't a long walk,
and that floors strictly grow with depth. Worse, `layoutBoss` **derives** its size from
`MAP_W + SAFE_PAD = 57`, with an arena radius of ~16.5 m plus a 9×7 safe room carved north
of it. A fixed 47×47 will not hold the current arena and its safe room without reshaping
both.

**Recommendation: adopt the variable sizing.** The pacing curve is real design work and the
arena geometry is load-bearing. Reforged's chunker doesn't care about map size — it chunks
12×12 tiles regardless.

### 1.2 One theme per run, vs four stages of different themes plus a final

`themesFor(runSeed)` picks 4 of 7 distinct themes, one per stage, plus `FINAL_THEME` for
stage 5. A run is **21 floors**, not 5. Reforged's five-floor single-theme run is one stage
of it.

This matters beyond content: `stageSeedOf`, `stageCaches`, `changeStage`, `effFloor`
(`floorNum + 1.5*(stage-1)`, which drives the entire loot tier curve) and the per-theme
texture churn all key off stage number.

**Recommendation: adopt stages.** It is the game's identity — four biomes in one run — and
Reforged's per-theme grading and emitter colours already support it. The texture-churn
problem that `upgrades` manages carefully (`pruneThemeTextures`) simply doesn't exist in
Reforged, which has one procedural atlas for everything.

### 1.3 Reforged's 15 room archetypes vs upgrades' 8 layout styles × 13 room themes

These are **two different axes**, and conflating them loses content.

- **Layout style** (`warren`, `caves`, `aisles`, `orchard`, `bazaar`, `clearings`, `halls`,
  `rooms`) decides how rooms are *shaped and connected*, and carries real mechanics:
  `aisles` generates the sliding shelves, `bazaar` the stall blocks, `warren` the hub taproom,
  `orchard` the trunk grid.
- **Room theme** (`generic, barracks, messhall, brewery, library, storeroom, shrine, shop,
  armory, vault, lockedbrew, lair, cell`) decides what *furnishes* it.

Reforged's 15 archetypes map onto the **room theme** axis. The style-level tile carving is
separate and has nowhere to go unless it's kept.

**Recommendation: keep both axes.** Reforged's archetypes become room themes (they already
are, in effect); the 8 layout styles port as-is since `layoutFloor` is pure grid code.

### 1.4 Co-op determinism — the decisive technical finding

**The co-op protocol hard-assumes both peers generate byte-identical floors from the shared
seed.** This is not a soft assumption. Enemy ids, prop ids, tile indices and mover indices
all travel over the wire as *array indices into locally generated arrays*:

```js
enemies.forEach((e, i) => { e.nid = i; ... });   // main.js:658
coop.propState(propObjs.indexOf(o), ...)          // coop.js:191
coop.bell(o.p.y * floor.w + o.p.x, ...)           // coop.js:689
```

`propObjs` is four separate generator outputs concatenated in a fixed order (props → decor
with r>0 → doors → altars). Any divergence in count shifts every later index. Only the
index travels; the type, `maxHp`, `def` and model are all whatever the receiver generated
locally — so a mismatch renders the wrong creature at the right coordinates.

A different generator on each end cannot work. **The same new generator on both ends works
fine**, provided it is deterministic and orders stably.

**Recommendation: replace `nid = i` and `propObjs.indexOf(o)` with generator-assigned stable
ids held in a Map.** It touches about a dozen call sites, it is small, and it permanently
decouples co-op from the generator's internals — which matters because Reforged builds
geometry chunk-by-chunk, so props would otherwise be discovered in chunk order. Do this
first, before anything else co-op related.

Note what does **not** need to be deterministic, because it goes over the wire instead:
loot rolls, container contents, drop ids, summoned minions, boss hazards. Replacement
guards are disabled outright in co-op.

### 1.5 Bone budget — 7 is not enough

Reforged allocates 48 bone slots per floor and uses 13–15. But *per creature*, the rigs need:

| rig | bones | note |
|---|---|---|
| biped | 5–6 | |
| quad, mushroom, giant | 5 | |
| scarecrow, lich | 6 | |
| werewolf | **8** | |
| dragon | **11–12** | 3-deep hierarchy (`neck → head → jaw`), **non-uniform scale** channels |

The dragon folds its wings with `wR.scale.set(fs, 1, fz)` and tucks legs with `lFL.scale.y`.
**The bone matrices must be full affine, not rotation+translation.**

**Recommendation: raise the per-creature budget to 12 and make the matrices full affine.**
The uniform array is already 48 entries; a boss floor has one boss and ~7 guards, so the
budget holds.

---

## 2. What Reforged already does better — keep these

`upgrades` has no shared enemy brain. Every enemy runs independently. What coordination
exists is emergent: a shout (`SHOUT_R = 11`) on first alert, the captain's `callAll`, a
wolf copying its handler's `aware`, and a post-hoc positional separation pass. There are
**no attack tokens** (every alerted enemy winds up the moment it's in reach), **no flank
slots** (everyone paths straight to `last` and stacks on one approach line), **no search
plans** (`searching` is "walk to `last`, stand still for 4 s").

And `STATUS.md` lists *"Whether guards react to found bodies"* as an **open issue**.

So keep, unchanged:

- **The Squad brain** — shared belief, shout propagation, `maxEngaged` attack tokens, flank
  slots, separation steering.
- **Corpse discovery** raising a floor-wide alarm.
- **String-pulled paths** — though `upgrades` has this too, in `goTo`.
- **Search plans preferring spots hidden from the believed position.** Note `upgrades`
  contains a miniature prototype of exactly this: `updateFleer` (the sack thief) scores
  candidate spots by two flood fields with hysteresis. That algorithm generalises directly.
- **Stone-throwing**, the **lean**, and the 15 room archetypes (as room themes).
- The **bloom pipeline, split-tone lighting, volumetric haze, wall articulation** — all of
  the art work. `upgrades` has none of it.

`upgrades` keeps `separateBodies` as the final hard-constraint pass (it handles the player
push-out and the `stuck` rule); Reforged's steering sits upstream of it. Keep both.

---

## 3. System-by-system port cost

Sizes are source lines in `upgrades`.

### 3.1 Free — copy, adjust globals, done (~3,500 lines)

| system | file | lines | note |
|---|---|---|---|
| Floor generation | `gen.js` | ~800 | **Zero THREE references.** One reference to `TILE`, for `beam.len`. 8 layout styles, MST corridors, locked rooms, furnishing with rollback-on-disconnect. |
| Netcode | `net.js` | 547 | Zero THREE, zero game globals. Runs under plain Node. SDP codec, binary packers, `ClaimBook`/`Revive`/`StairGate`, full validation layer. |
| Loot | `loot.js` | ~400 | 5 tiers, 5 chest grades, 3 run-uniques, 9 loot tables, `Inventory`. |
| Enemy types + spawn maths | `enemytypes.js` | 281 | 33 types as multipliers on the goblin baseline; `assignEnemyTypes`, `spreadEnemies`, per-room caps. |
| Boss data + pure core | `boss.js` 30–267 | 230 | `BOSS_DEFS`, `bossNormalize`, `validateBossDef` (a free regression harness), `moveHits`, `diveHit`, `bossZone`, `bossTakeMul`. |
| Progression | `progress.js` | 103 | Pure. Node-tested in a bare vm context. XP budget, 20-level curve, 5 stats, 5 skills, dash charges. |
| Statuses | `status.js` | 64 | Pure timers, allocation-free. 8 statuses with immunity windows. |
| Hunger | `hunger.js` | 43 | Pure. 11-minute drain, 4 stages, growls that leak your position. |
| Shop | `shop.js` | 83 | Seeded stock, featured item, buy-back at 35%. Needs ~7 loot helpers. |
| Combat tables + zone resolvers | `combat.js` 1–110 | 110 | `TUNE`, `WSTATS`, `ZONE_MUL`, `aimZone`, `quadZone`, `findMeleeTarget`. |
| Bow / arrows | `ranged.js` 1–60 | 60 | Pure substepped integrator. |
| Wands | `wands.js` 1–58 | 58 | 6 wands, charge system, Hanahan's Rage. |
| Pathing primitives | `enemy.js` 33–92 | 75 | `hasLOS`, `findPath`, `floodDist`, `turnToward`. |
| **Audio** | `audio.js` | **253** | **Copy verbatim.** Closure factory, no game reads, 8-method surface, no-ops without an AudioContext, Node-testable with a 15-line stub. |
| Quest rolling + rewards | `quests.js` (part) | ~180 | |

**`audio.js` is the single highest value-per-hour item in the plan.** It takes the rewrite
from silent to fully scored — per-theme ambient pads, battle music with hysteresis, 21 SFX
recipes, a 16-voice cap and per-sound throttles — with no asset pipeline and no new
dependency. The work is not the file; it is ~20 one-line `Sfx.play(...)` calls at your own
action sites, plus one `alertFn`, one `update(dt)`, one `walk(...)`, one `setTheme`.

### 3.2 Adapts — logic transfers, wiring changes (~2,400 lines)

| system | lines | what changes |
|---|---|---|
| `Enemy.update` state machine | 140 | The branch order (dead → bleed → mimic → sleep → fuse → rage → flee → dormant → perception → noise → prints → handler → foe → switch) is load-bearing. It is really ~10 behaviours, not a clean FSM; merging it with the Squad is a restructure, not a transcription. |
| Enemy sub-behaviours | ~250 | `updateRanged`, `updateBomber`, `updateFleer`, `updateRage`, `fightOther`, `followPrints`, `hurt`, `addStatus`, `enrage`, `die`. |
| `bossUpdate` + ~20 helpers | ~270 | Logic transfers; every `bossTele*` call becomes a call into Reforged's telegraph system, and 6 collider probes need a "query the world at radius r" primitive. |
| Co-op game layer | ~420 | `coop.tick`, host AI routing, snapshots, the 60% of the 190-line message switch that is pure state. |
| Quest runtime | ~220 | `allyStep`/`allyThink` (110), prisoner (50), `questSpawn`/`questBuild` (60). Logic ports; every `new Enemy(...)` needs rewiring. |
| Floor drops | ~160 | The data model (12 shape ids, cap/evict rules, auto-pickup, swap-remove) is renderer-agnostic; the `InstancedMesh` writes become batch calls. |
| Combat resolution | ~110 | `resolveEnemyAttack`, `groundHit`, `hitStatuses`, `blockStats`, `bash`. |
| Adaptive quality | ~45 | Renderer-agnostic: ring-buffer baseline, spike rejection, two-window hysteresis, 12-window step-up lockout, persisted Auto level. |
| Key bindings + glossary + assist | ~83 | The `'Mouse'+button` unification is worth keeping. |
| Dev tuning panel | ~70 of 192 | The machinery ports; the ~120-line `sections` table must be re-declared. ~600 live-editable numbers. |
| Ground-effect state | ~90 | `BOSS_LANE`/`BOSS_PUD`/`BOSS_FLAME` records and `…At(x,z)` queries are pure; split them from the decal halves, which are interleaved today. |

### 3.3 Rewrites against the new renderer (~3,200 lines)

| system | lines | note |
|---|---|---|
| `props.js` geometry | **~900** | 60 decor kinds, 8 door styles, 7 lootable props, decal builders. **The content is the asset and translates mechanically** — the `B/C/RB/LA/SP/TR` helper vocabulary maps almost one-to-one onto Reforged's batch emitters. ~35 lines of placement data (`PROP_R`, `EDGE_SHIFT`, `DECOR_LIGHT`) port verbatim. |
| `bossmodels.js` | **516** | 6 bespoke boss models, ~60 lines of hand-placed primitives each. Pure construction. |
| `Enemy.build()` | **255** | The biped wardrobe, 29 additive dressings, 7 boss dress variants. |
| Creature sync/pose | ~190 | `sync()`, `poseQuad`, `poseMimic`, icon textures, shadows. |
| Boss FX pools | ~170 | Telegraphs, 5 hand-built projectile geometries, 3 decal pools. |
| Partner avatar | ~66 | A full `Enemy` as puppet with `THREE.Group`s parented to arm bones. Also what friendly-fire melee targets, so it needs a real hitbox. |
| Wand FX | ~100 | |
| `perf.js` merge machinery | ~130 | **Discard entirely.** Superseded. |
| Ghost projectiles, ally puppet, effect handlers | ~110 | |
| UI screens (`ui.js`, `menu.js`, `shopui.js`) | ~430 | Plus ~45 lines of **glossary prose worth keeping as a text asset** — it is the game's only documentation of its own mechanics. |

### 3.4 The honest total

| | lines |
|---|---|
| Free | ~3,500 |
| Adapts | ~2,400 |
| Rewrites | ~3,200 |
| UI/DOM/glue that comes along | ~2,900 |
| **Total** | **~12,000** |

**The creature and prop models are the single largest line item — larger than the entire
boss state machine.** 10 distinct rigs, ~44 buildable appearances, 6 bespoke boss models.

Two things make it cheaper than it looks:
1. The biped's 29 dressings are *additive decorations* on one rig, 1–4 lines each. Rebuild
   10 base rigs and the dressing table ports nearly mechanically.
2. `bakeMeshes` already did the conceptual work: geometry bucketed per pose group with
   vertex colours and one material. That bucketing *is* Reforged's bone-index attribute.

One thing makes it more expensive: **the biped's armour geometry is rolled per-enemy from
its seed and determines `this.resist` and `this.gear`.** In a batched world you cannot build
unique geometry per instance. Either bake a fixed set of armour variants and have the seed
pick an index (keeping the item roll separate from the mesh), or move armour to a material
channel. Decide early — it touches loot drops and the zone resist table.

---

## 4. Proposed ordering

**Phase 0 — decisions.** The five in §1. Nothing starts until map size, stages, the archetype
axis, stable ids and the bone budget are settled.

**Phase 1 — the generator and the data layer.** Port `gen.js`, `loot.js`, `enemytypes.js`,
`progress.js`, `status.js`, `hunger.js`, `shop.js`, the `combat.js` tables. Assign stable
generator ids from the start. Keep `tests/gen.test.js`'s *invariant* checks (reachability,
one key per door, locked-room isolation, loot curve bands) — they are generator-agnostic and
are the genuinely valuable half of those 972 lines. **Delete `tests/gen.layout.test.js` and
`tests/fixtures/legacy/`**: they byte-compare against a frozen generator and a new one cannot
satisfy them. Seeds will not transfer. Accept that.

**Phase 2 — audio.** Copy `audio.js`, sprinkle the call sites. Half a day, and the game stops
being silent. Do this early because it is cheap and it changes how everything else feels while
you work on it.

**Phase 3 — stages and the run.** 4 stages × 5 floors plus the final arena, floor caching,
safe rooms, `effFloor` loot depth.

**Phase 4 — enemies.** The 33 types, the rigs, merging `Enemy.update` into the Squad brain.
This is where Reforged's AI and upgrades' content meet, and it is the most delicate merge in
the plan.

**Phase 5 — bosses.** Data and pure core are free; the state machine adapts; the 6 models are
the cost. `validateBossDef` gives you a regression harness for nothing.

**Phase 6 — props and decor.** The 900-line translation. Mechanical but long.

**Phase 7 — quests, wands, the shop UI, the tuning panel.**

**Phase 8 — co-op.** Last, because it depends on stable ids (phase 1), the partner avatar
(phase 4) and dynamic spawns (phase 6) all being in place. The netcode itself is free.

---

## 5. Known defects in `upgrades` worth fixing during the port, not porting

Found while reading; each is a real bug or a real exposure.

1. **A malicious guest can kill anything.** `'hit'` carries damage up to 5000 with no rate
   limit, and the range check applies only to melee. A guest sending one per enemy id clears
   the floor. Needs a per-second damage budget and a visibility check.
2. **Item duplication via `'sr'`.** The guest controls the "what I couldn't carry" list, so
   it can take everything *and* report it all left behind. The container is then lootable
   again. Real dup vector.
3. **Container search can deadlock.** `o.p.busy` is the lock and there is no timeout — a lost
   `sg` or `sr` leaves the prop busy forever and nobody can loot it this floor. Only a
   disconnect repairs it.
4. **No protocol version check.** `hello` sends `v:1` but `cleanMsg` strips it and nothing
   reads it. Two incompatible builds connect and desync silently. **Add a version gate.**
5. **Boss and ally packets have no staleness check**, unlike player and snapshot packets. On
   an unordered channel an out-of-order boss packet rewinds `windT`, `phase` and the
   telegraph. One-line fix: the same `& 65535` guard.
6. **A lost `go` desyncs the run by a whole floor** with no recovery path. It only works in
   practice because `go` rides the reliable channel.
7. **`perf.js` step-down comment is stale.** Code says a flat `avg > 21 ms`; the comment
   claims a 1.6×-baseline AND-term plus a 38 ms absolute; `QABS = 38` is declared and never
   read; STATUS.md records a third value (26 ms). Pick the intended rule deliberately.
8. **Baked light ignores doors opened later** — occlusion is baked at build time, so an
   unlocked door leaves a permanent shadow. Reforged should decide whether `op` triggers a
   regional re-bake.
9. **Circular dependency** `loot.js ↔ quests.js` — harmless with script globals, a real
   problem under modules. Move the two reward tables to a shared constants file.
10. **`spawnEnemyShot` silently drops the shot** when all 12 pool meshes are flying.

## 6. Three ideas in `upgrades` worth stealing into Reforged's renderer regardless

1. **The 5-ray-per-tile LOS pre-test** in `bakeLights`. Shoot 5 rays per tile (centre + 4
   corners); all-seen ⇒ skip all 36 per-texel tests, none ⇒ skip the tile, partial ⇒ pay the
   per-texel cost only at doorway edges, which is exactly where the soft edge is needed. A
   large constant-factor win for identical output.
2. **The normal-offset UV**: sample the light map at `world.xz + normal.xz * 0.35` so a wall
   face reads the open floor in front of it instead of its own occluded texel. Without this,
   walls read wrong at grazing angles.
3. **Soft-clamp quantisation** `v / (1 + 0.12*v)` with `BAKE_SCALE = 2` — HDR-ish rolloff in
   an 8-bit texture, so a torch cluster goes bright without clipping.

---

## 7. What I read, and what I did not verify

**Read in full:** all 27 files of `upgrades/js`; `tests/net.test.js`, `game.coop*.test.js`,
`gen.test.js`, `gen.layout.test.js`, `progress.test.js`, `hunger.test.js`, `shop.test.js`,
`status.test.js`, `audio.test.js`, `game.progress.test.js`, `game.assist.test.js`;
`STATUS.md` and `DESIGN.md` section structure.

**Measured myself:** the render-coupling line counts in §0, by grepping every file for THREE,
mesh, material, geometry, texture and canvas tokens. The zeros are exact; the percentages are
lower bounds, because a contiguous block of vertex maths does not mention `THREE` on every
line.

**Not verified:** the exact behaviour of co-op over a real network (the authors note it too —
strict NATs may fail, there is no TURN); whether the balance numbers hold in play (STATUS.md
says repeatedly that they are "unplayed guesses"); the `tests/` directory in one subagent's
tree appeared empty, so the boss/status/ranged/wands tests referenced in source comments may
not exist.
