# STATUS â€” HoneyHan Reforged

Last updated: 2026-12-18

**2026-12-18 (search bar only for real searches).** Backup in `Backup\20261218-1517-searchbar\`; only `js/game/interact.js` changed (`NO_SEARCH_BAR` set, one condition in `updateSearch`). The `#searchBar` no longer shows for altar (shrine), prayer altar, merchant, quest NPC/prisoner/ally talk and key doors: they open their own panel, a conversation or a door, and the prompt's own bar still shows the hold. Hold times, rewards and the prompt are unchanged. Still shown: chest, vault chest, locked chest lockpick, careful search/disarm, barrel, rubble, corpse, rack, potions, pantry, sarcophagus, anvil, cage, well, crate.
- Verified (Edge headless `?norender=1`, one seeded run, a synthetic prop placed in front of the player, interact held): chest, barrel, rubble, corpse, rack, sarcophagus, crate show the bar with fill advancing; altar, prayer, merchant, questnpc and door keep it hidden; hidden again on release; no page errors.
- Not verified: a key door that is actually unlockable (the test door was locked, which never showed the bar), lockpick and careful-search in play, real GPU feel. Drift: `js/loot.js` is an old copy of `js/core/loot.js` (shorter `PROP_INFO`) and is not loaded by index.html.

**2026-12-18 (enemy spawn spread).** Backup in `Backup\20261218-1502-spawn\enemytypes.js`; only `js/core/enemytypes.js` (`spreadEnemies`, `nearPoint` got an optional veto) changed.
- Cause: `spreadEnemies` picked a room per guard by spare capacity (rooms are only 4x4 to 7x10 tiles) and then a random tile with only 2 tiles (6 m, centre to centre) of spacing, with nothing aiming at the rest of the floor, so several guards often landed in one or two rooms; no spawn was kept away from the arrival or the stairs (541 enemies within 12 m of a stairs over 280 floors); when a room's tiles ran out two guards could share one tile. Rat and book packs (3 each) and a wolf beside its handler are deliberate (`pack: 3` in `ENEMY_TYPES`; wolves follow their handler) and were kept.
- Fix: best-candidate sampling. Per unit (packs and wolves first) draw 16 random tiles (rooms weighted by spare capacity, none within 4 tiles = 12 m of the start or stairs) and keep the one farthest from every spawn placed so far; if that is still closer than 8 m, 16 more from every room. Pack members and the wolf are placed round their first tile as before; the wolf avoids the safe zone. Own seeded rng, no `Math.random`; counts, types, routes' shape and `stampIds` untouched.
- Measured (Edge headless `?norender=1`, 7 themes x 10 seeds x floors 1-4 = 280 floors, 3,950 enemies both times; before to after): mean nearest-neighbour 9.36 to 12.73 m; Clark-Evans ratio 1.14 to 1.53 (1 = random); guards that are not pack, wolf or quest enemies and sit under 9 m from another: 4.76 to 1.16 per floor (under 6 m: 0.15 to 0.12; worst gap 3.0 m both, in the tiny cellar rooms); enemies within 12 m of the start 14 to 0; within 12 m of the stairs 541 to 13 (10 wolves whose handler is on the edge, plus a wanted mini-boss, a quest guard and a sack thief, which the quest pass places); most in one 8x8 tile cell 5 to 7 worst case (average 3.00 to 2.72); most in one room 7 to 8 worst (market seed 11 floor 1: 5 boars and guards in a 9x8 room, two rooms only open to spawns); distinct rooms used 6.22 to 6.17 on average.
- Verified: same seed loaded twice gives an identical gid list and `floorFingerprint` on all 280 floors; enemy count per floor unchanged; boss floors (floor 5 of each theme) and the Final Chamber untouched (`spreadEnemies` returns early; 9 enemies each). 16 floors have an enemy or route end on a non-floor tile (stairs/door tile) both before and after, not caused by this change.
- Not verified: feel in play on a real GPU; respawns (js/main.js, unchanged, same room rules); co-op between two real machines; no test suite (the `tools` folder is not in this copy). Spacing is a preference: on floors with few open rooms (Cellar) or crowded by packs, some guards still stand 3-6 m apart. Quest-placed enemies (mini-boss, wanted, sack thief, quest guard) are not spread.

**2026-12-18 (minimap fix).** Backup in `Backup\20261218-1501-minimap\js\ui\hud.js`; only `drawMap` in js/ui/hud.js changed.
- Bug: the local map was rotated by `-yaw`, but the player looks along (-sin yaw, -cos yaw), so it needs `+yaw`: walls, chests and stairs were mirrored left/right and your facing was not "up". The held-M whole-floor view had the arrow turned the wrong way as well, and it scrolled with the player so most of the floor sat off the canvas. The stairs chevron used the same wrong angle. The yellow dots and lines far from the grey blob in the old screenshots were the dev-flag enemy dots and facing lines (dev shows all enemies), not a drawing error.
- Now: local view 18 tiles across (was 26) centred on you, your facing always up, an "N" on the rim for north, bigger outlined arrow with a faint view wedge, lighter floor/darker walls for contrast, the stairs chevron only when the stairs are off the canvas, a short legend line under the map. Hold M: whole floor, north up, centred, arrow at your real spot turned to your heading. Only tiles near you are looped over each frame. Brush/hidden-enemy and dev rules unchanged.
- Verified (software GL, Edge headless, orchard seed 11 floor 1, dev flag): player 3 tiles east of the stairs facing west, then north, then east, then south: the gold stairs tile landed 3 tiles ahead / left / behind / right of the arrow as expected and "N" sat at the matching rim side; the held-M map showed the arrow at the right spot pointing at the stairs. `drawMap` costs about 0.14 ms per call (200-call average). Images: scratchpad `mm-m-face-*.png`, `mm-m-whole.png`, `mm-mini-turnleft-0.png`.
- Not verified: non-dev play (enemy dots when seen), co-op partner dot, Jungle/tavern floors, a real GPU, how the legend wraps at other window sizes.

**2026-12-18 (env-only brightness).** Backups in `Backup\20261218-1420-envonly\`. The earlier brightening raised the global post exposure, which washed out the sword, shield, wands, creatures and drops. Now only the world (walls, floor, ceiling, doors, lids) is brighter.
- Post grade back to the pre-brightening values for tavern, orchard, library, cellar, market, chapel (exposure 0.96-1.10, contrast 1.28-1.48, vignette 0.48-0.64, lift, shared ambient `amb` and `indirect`). Jungle and final (new, had no original) set to exposure 1.05 / 1.02, contrast 1.22 / 1.38, vignette 0.34 / 0.52. Lantern power 1.15 back to 0.80 (main.js), range 10.5 back to 8.5 (stage.js), light map back to the original floor 0.012 and gain 0.45 (lightmap.js file restored from the backup; the AI reads it, so stealth is as before the brightening).
- World brightness comes from the world's own materials: a per-material uniform `uEnv` (1 for the world chunk meshes and the mechanism/extra meshes in world.js, 0 for everything else) selects `uAmbientEnv` and multiplies the total light by `uEnvGain` (js/gfx/shaders.js, `makeMaterial({ env })` in js/gfx/stage.js; new `ambEnv` and `envGain` per grade: ambEnv 1.4x-2.2x the old ambient, envGain 2.6, jungle 2.4). Same program, no new draw calls. Fog density stays at the lower brightening values.
- Measured (software GL, 1100x640, seed 11 floor 1, HUD hidden; mean luminance 0-255; blade = a small box on the sword blade, centre = middle of the frame, whole = full frame). Before brightening / broken (this morning) / now. Blade: tavern 50.1 / 120.7 / 50.2, orchard 42.7 / 120.9 / 42.7, library 54.0 / 119.5 / 54.1, cellar 99.6 / 190.9 / 104.7, final 116.6 / 191.5 / 121.4 (jungle had no grade before: 49.1 / 136.2 / 69.6). Whole frame: tavern 7.8 / 24.0 / 17.7, orchard 15.7 / 49.6 / 31.2, library 11.0 / 28.3 / 23.7, cellar 14.2 / 40.5 / 34.9, final 27.1 / 53.8 / 57.3, jungle 67.2 / 108.9 / 104.8.
- Not verified: held shield/wand/bow and chests were not shot (sword, a Bouncer and two floor drops were); drops and creatures standing in the world still pick up some light from env-lit torches only through the lights themselves, not the gain; chests and doors sit in the world mesh so they get the environment boost (by design). Jungle sword is a bit brighter than a tavern-graded one because jungle now has its own daylight grade. No real GPU, no test suite (`tools` missing), no frame-time or memory measurement.
**2026-12-18 (later): leaf-wall optimise and clipping fix.** Backups in `Backup\20261218-1322-leafopt\`.
- Clipping: leaf blobs and trunks are now squeezed into a slab at most `LEAF_OUT` = 0.13 m proud of the wall plane (js/world.js; `Batch.blob` got an optional `clip` {nx,nz,px,pz,lim,back,half} that also stops a lump leaking out of the far side of a thin wall or past the tile ends; trunks moved into the wall: centre 0.15 m behind the plane, base radius 0.28; vines were already 0.04). Player radius is 0.35 (`js/core/player.js`), 0.21 when leaning, near plane 0.04, so camera-to-leaf distance is at least 0.08 m even when leaning. Collision unchanged.
- Check run (scratch script, not in the project): every vertex the wall loop emits, 8 seeds x floors 1-4 x Orchard and Jungle, measured as distance to the nearest wall tile: max 0.1300 m (the earlier agent estimated about 0.7 m before the fix; that was not re-measured; the first clamp still leaked 0.14 m out of a wall's far side, which the `back` limit fixed).
- Size (norender, worst of 8 seeds x floors 1-4; before to after): Orchard 94,682 to 75,818 tris, 136,179 to 115,183 verts; Jungle 83,339 to 75,151 tris, 166,752 to 149,468 verts. Seed 11 floor 1: Orchard 64,042 to 51,622 tris, Jungle 51,821 to 48,117. Draws at build: Orchard worst 17, Jungle worst 16 (unchanged). Bones in the world table 19 and 14 (limit 48); 2 programs.
- How: canopy and bulge blobs use 2 rings x 5 segments (20 triangles, was 36), the mid-height bulge is one face in eight (was four), jungle trunks 4-sided on one face in four, apple trunks 5-sided; plus `Batch.ell` takes optional ring/segment counts and the Orchard's `appletree` fruit and `fruit` decor use 3x6 (36 triangles, was 80). The fruit change is outside the walls but was needed: the Orchard's trees and fruit are about 45k of its worst floor, the leaf walls only about 7k, so no wall change alone could reach 77k.
- Build time (floor build in norender, best of 4 runs per floor, 8 seeds x 4 floors): before Orchard worst 34.9 ms / mean 24.2, Jungle worst 29.7 / mean 21.6; after Orchard worst 41.1 / mean 22.1, Jungle worst 27.9 / mean 19.8. The Orchard worst figure is run-to-run noise on a shared machine (single runs swing 30-60 ms); means are slightly lower.
- Per frame: leaf walls are static vertices in the existing 16 chunk meshes (bone 0), built once in `buildWorld`; no per-frame code or allocation was added.
- Not verified: the 17th draw on Orchard floor 4 is the mechanism mesh (padlock tells on its own bone table), left as is because merging it would need the world's bone table. Not run: any test suite (the `tools` folder is not in this copy), a real GPU, frame time. The wall-hug screenshot (software GL) was looked at only for Orchard and Jungle seed 11 floor 1; the clipping result rests on the numeric check, not on the picture. Boss floors were not measured. Apple fruit now looks lower-poly up close (not judged on a monitor).

**2026-12-18: brighter grade, leaf walls outdoors.**
- Brightness (all themes): exposure about +0.3 (tavern 1.02 to 1.30, orchard 0.96 to 1.30, library 1.08 to 1.35, cellar 0.98 to 1.28, market 1.10 to 1.38, chapel 0.98 to 1.28), contrast 1.28-1.48 down to 1.12-1.18, vignette 0.48-0.64 down to 0.30-0.40, ambient about 2.2x, indirect +0.3, fog density about 15 percent lower, lift about 2x (`GRADES` in js/gfx/stage.js). Light map: ambient floor 0.012 to 0.022 and gain 0.45 to 0.58 (js/gfx/lightmap.js; the AI reads this map for stealth, so lit values rise a little). Player lantern power 0.80 to 1.15 (js/main.js) and range 8.5 to 10.5 m (stage.js).
- New grades `jungle` (exposure 1.22, contrast 1.08, vignette 0.22, ambient 0.20/0.215/0.17, warm and the brightest) and `final` (exposure 1.30, contrast 1.18, vignette 0.40, purple ambient). Before, both silently used tavern's grade.
- Orchard (`wallStyle: 'shrub'`) and Jungle (`'tree'`) walls are now one dark leaf quad per exposed face plus leaf blobs, apple-tree or jungle-tree trunks, canopy rolling over the top and hanging vines (js/world.js wall loop). No stone courses on those themes; the Final Chamber and the others are unchanged. Deterministic from the tile, collision unchanged, light bake unchanged.
- Triangles (norender, 8 seeds x floors 1-4, worst floor): Orchard 86,054 to 94,682; Jungle 66,076 to 75,658; Orchard floor 1 seed 11 57,670 to 64,042; Jungle floor 1 seed 11 47,071 to 51,821. Vertices worst 136k (Orchard) and 149k (Jungle), under 152k. World draw calls and 2 programs unchanged (Orchard floor 4 already showed 17 draws before). Note the Orchard floor-4 baseline was already above the 77k line quoted under Verified (that figure came from one seed).
- Not verified: `node tools\tests\run-all.js --browser` could not be run (the `tools` folder is not in this copy of the project), so no test result exists for this change. Screenshots (software GL, seed 11) were looked at for Orchard, Jungle, Tavern and the Final Chamber only. Brightness was judged by eye, not on a real GPU or monitor. Frame time and memory were not measured.

**Where it stands:** Phases 1â€“7 and 5b are complete, theme mechanics and co-op are wired and
tested by script, and the UI has been redesigned. What remains is hands-on play (solo and co-op) and art.
Nothing has been played by a person on a real GPU or over a real network.

See [PLANS.md](PLANS.md) for the plan and [PORT-PLAN.md](PORT-PLAN.md) for the
system-by-system analysis.

**Latest state (2026-12-12).** `node tools\tests\run-all.js --browser`: 69 files, 1708 assertions pass, 2 known gaps, 0 real failures. The 2 gaps are both in `browser/quests.test.js`: the thief walks toward you before fleeing, and a guard that sees the ally follows it toward the player. Done since the last update (details in the entries below where they exist):
- **Wall-ledge fix.** Three thin wall courses were drawn 3 m long into rooms on the east and west faces. Fixed with `Batch.ledge`; test `browser/wallledge.test.js`.
- **Stone throwing removed** (user decision), **search progress bar** (`#searchBar`), **quadruped corpses lie on their side**: see "Three requests" below.
- **Second parity audit fixes** (Aj's Bust hoard roll, bash vs glued, stuck arrow cap 40 / pool 64, dash FOV, daze blur, padlock tells vanish, log lines, HUD dash bar, minimap dots, inventory extras, load-error banner): see the parity entry below.
- **About 280 upgrades tests ported** (quests, legend, traps, safe, progress, shop, dash, altar, wandfx, decals, torches, walls, models, changes). This also fixed six gaps the ported tests found.
- **Partner avatar draws held weapon, shield and wand** (spare bones 8-22, `browser/coop.held.test.js`). Limits: the bow string does not pull back, the Hog is always drawn ready, the wand colour comes from the last bolt.
- **UI redesign, passes 1 and 2.** New `js/ui/icons.js`, shared CSS variables, and new pack, character, shop, start, pause, settings, options, controls, codex, death, co-op lobby and HUD screens. Abandon run now needs two clicks. Weak spots: the codex uses the same skull and crown icons for all enemies and bosses; the Options tab is empty on a 1920 wide screen; HUD chips run to two rows; no tests yet for codex search, the abandon confirmation or the dev-panel fold.
- **Not verified anywhere:** a real GPU, real mouse play, real network co-op, game balance. Everything above was run by script or looked at once under software GL.
- **Cleanup for you to do by hand:** delete `tools\tests\browser\.chrome-profile`, `js\net\coop.js.tmp`, the empty dbg stubs in `tools\tests\browser`, `Backup\c1c2-scratch`, and the `%TEMP%\hh-chrome-*` folders.

**Partner avatar held items (2026-12-12).** The co-op partner's avatar now shows what the partner holds (the `lk` message was sent and stored but never drawn). Main-hand weapon (sword, dagger, mace, spear, bow) with its tier tint, the shield on the off hand, and the wand (in its colour, with its halo) while the partner zaps; swing, block (high and low), bow draw and zap pose it. Both sides see each other. Architecture unchanged: the avatar's one material (the world's two programs), no new mesh, geometry or material. How: `buildHeld` (`js/model/creatures.js`) bakes all five weapons, the shield and a wand into the avatar's own batch on spare bones 8-22 (its own 48-slot table: 1-7 body, 47 goo coat); each weapon's gems, the shield face and the wand crystal and halo are baked white on a bone of their own so the bone TINT carries the colour (tier colour, or the wand's). `Enemy.writeHeld` / `tintHeld` (`js/enemy.js`) write a matrix for what is held and a zero-scale matrix for the rest every frame, so a swap, an unequip or a re-equip rebuilds nothing. A right-hand weapon rides the right-arm bone (a swing carries it); the shield and bow are placed on the upper body and eased between rest and raised (an arm turned forward would turn them face-down); the wand rides the raised left arm. `coopHeld` (`js/net/coop.js`) feeds the look and the eased block / draw amounts. The avatar spec has `avatar: true`, which drops the goblin's own baked blade. New `browser/coop.held.test.js` (32 checks; run-all `--browser` 1708 pass, 0 failures, 2 known gaps in `quests.test.js` that are not from this change; the count includes other work in the tree, so it is not a clean before/after: `coop.see.test.js` still 16, `coop.pair` 39, `coop.boss` 63, `coop.code` 29, `coop.test` 13). Looked at once under software GL (a sword and a tier 2 shield at rest, and blocking). **Not verified:** a real GPU or two real players; the offsets and tilts are chosen by eye, the spear is always drawn ready (never limp), and the wand colour is the kind of the partner's last bolt (see `tools/tests/KNOWN-GAPS.md`). Files: `js/enemy.js`, `js/model/creatures.js`, `js/net/coop.js`, `tools/tests/browser/coop.held.test.js` (new), `tools/tests/KNOWN-GAPS.md`, `STATUS.md`.

**Second parity audit, items 1-12 (2026-12-12).** `node tools\tests\run-all.js --browser`: 1358 assertions pass, 0 known gaps, 0 failures (1322 before; new `browser/parity2.test.js` 36, nothing else changed in count; no assertion weakened). Architecture unchanged: 2 programs, batched geometry, no new materials, dither for see-through.
1. **Boss hoard** (`main.js bossDefeated`): `bust = rollBust(rng, 0.12)` drawn right after the unique roll, then the extra piece, gold and the 25% Rage roll, upgrades' order (tested over 300 seeds against a reference in that order; Bust lands about 12%, Rage 25%).
2. **Shield bash** skips glued enemies (`arms.js`: `!e.st.has('stuck')`).
3. **Stuck arrows**: `MAX_STUCK = BOW.maxStuck` (40). The shared projectile pool (`gfx/projectiles.js PROJ_POOL`) went from 40 to 64 slots so live shots cannot recycle a stuck arrow's slot (co-op comment updated).
4. **Dash FOV kick** (`main.js` frame): eases to `settings.fov + TUNE.dashFov` while `player.dashS.t > 0`, back after (upgrades' 30 / 10 per second); the base is Reforged's own FOV slider.
5. **Daze**: `canvas.style.filter = 'blur(2.5px)'` while dazed, camera roll `sin(now/180) * 0.035`; cleared when it ends.
6. **Padlock / tripwire**: drawn into the mechanism mesh (`world.js` `tells`, `props.js drawProp`) on a bone of that mesh each (its own 48 bones, so the world's 48 for lids, doors, sky and safe door are not touched; the world table stayed <= 48 on every floor tested). `dropTell(o)` (`interact.js`) scales the bone to nothing when the lock is picked / smashed or the trap disarmed; co-op's `coopTell` now calls it (the host's open call, the guest's `ps` message). Cost: one extra draw call on a floor with a locked or trapped chest and no shelf or bell. Out of bones: the marker stays baked and does not hide (never happens in the floors tested).
7. **Logs**: `HUD.mark` also logs `Hit: <text>` (a KILL word is logged as is); the dealHit text is upgrades' (`HEAD SNEAK GUARDED 12`, `SNEAK KILL`), the Reforged-only "A guard falls." lines and the on-screen "aim off" are gone; `addLog` accepts a `#hex` colour. Death causes: `Enemy.cause` ('died'), `'bled out'` (dot death), `'was blown up'` (`hazards.js`), `'was beaten down by its own side'` / `'was cut down by the ally'` (`actors.js`), written by `deathLine(e)` (`main.js`). `hogKill` flashes "Ian's Hog: N kill(s) left before it goes limp." on every kill and the limp line at 0.
8. **HUD**: `#dash` / `#dashFill` bar under stamina (grey while cooling down or empty, blue ready, brown when too tired); `exhaustedHint` says EXHAUSTED on every tired swing / bash / zap (`HUD.hint`, no log) and `cb.exhT` (0.7, 0.5 for a failed dash) flashes the stamina bar red, orange below 25; status effects with seconds left, hunger stage name when not fed, the off-hand item (`(stowed)` with a bow), `seed N` under the theme.
9. **Minimap** (`hud.js drawMap`): chest dot = `TIERS[tier].color`, merchant `#6cf`, quest NPC `#ff9a6a`, other props `#b08a5a`.
10. **Inventory** (`ui/screens.js`): Play it (Rage), a Recharge button per wand / spear with its charges (`inv.recharge(it, target)`), `itemLore` in italic quotes, SVG icons (Hog standing and LIMP, Dumbass, Bust), Sacrifice hidden when the Hog is full and labelled `(+N)`; `sub()` wording for the Hog and the recorder as upgrades.
11. **Load error banner** (`index.html #loadError`): "HoneyHan could not start." with the failing file, a script error, or "WebGL is not available" (the WebGL check is skipped under `?norender=1`).
12. **Dev banner**: "J reveal · M map".
13. **Welcome-screen Difficulty button: left as is** (Reforged has it in Options); noted in `tools/tests/KNOWN-GAPS.md`.
- **Not verified:** a real GPU and the mouse. Software-GL screenshots (swiftshader, 1100x640, viewed by hand): the HUD (seed, EXHAUSTED and the red stamina bar, dash bar, `Hungry`, `Ian's Hog + Fine Shield`, `Slow 20s` / `Bleed 20s`, the new log lines), the minimap (dots on an explored map; the chest grade colours are only read back as pixels in the test, none of a coloured chest was in view) and the inventory (limp Hog with icon and lore, recharge buttons, Sacrifice, Bust). The daze blur, the dash FOV kick and the padlock vanishing were not looked at on screen, only asserted as state (canvas filter, camera fov/roll, bone matrix). The load-error banner was not provoked with a broken page. A real two-player co-op session was not run for the `ps` / `coopTell` path (the two-page fake link tests pass).
- **Files:** `index.html`, `js/main.js`, `js/world.js`, `js/enemy.js`, `js/model/props.js`, `js/game/{arms,interact,actors,hazards}.js`, `js/gfx/projectiles.js`, `js/net/coop.js`, `js/ui/{hud,screens}.js`, `tools/tests/browser/parity2.test.js` (new), `tools/tests/KNOWN-GAPS.md`. A stray empty scratch file `js/net/coop.js.tmp` (one comment line) was made by mistake and cannot be deleted by rule: it is loaded by nothing and is safe for you to delete.

**Three requests (2026-12-12).** (1) **Stone throwing removed completely** (upgrades has none): the interact key now only searches/uses what you look at, nothing is thrown. Gone: `throwStone`/`updateStones`/`stonesInFlight` (main.js, testhooks.js), the "Throw a stone (N)" prompt and the "no room for stones" note (interact.js), `inv.stones`, `STONE_MAX`, the `stones` item type and its two loot rolls (loot.js), the HUD "stones N" text, the pack-screen count, the Throwing Stones codex card (screens.js), `TUNE.stoneNoise` and its tune row (combat.js, tune.js). There was never a separate throw key, so no key-binding list or saved settings changed (nothing to migrate; an old saved game's `stones` field is simply ignored). Tests: removed only the stone-feature entries (the `item:stones` EXTRA row and `{ type: 'stones' }` item in `codex.parity.test.js`, `stoneNoise` in the key lists of `tune.test.js` and the ALLOWED_DIFFS text in `dataparity.test.js`); no assertion was deleted. (2) **Search bar:** a small bar under the prompt (`#searchBar` in index.html, `setSearchBar` in js/game/interact.js) shows while the interact key is held on anything timed (chest, barrel, rubble, door, lockpick, careful search/disarm); the fill is exactly `search.t / time`, hidden when idle, released, out of reach, done, or when the shop/down screen opens. Not wired: being hit does not cancel a search (it never did). Test: `browser/searchbar.test.js` (13 checks). (3) **Quadruped death:** rats, wolves, jaguars, boars and puffers now roll onto their side and splay their legs on death, by bone matrices only (`writeBones` quad branch, enemy.js; the mesh stays upright), settling exactly on the floor at every step and falling toward the side that has room (port of upgrades' `deadQuadPose`/CT1 intent). Biped corpses and the mimic are unchanged; bosses use their own models (rig `boss`), none is a quad. Test: `browser/quaddeath.test.js` (33 checks).
**Co-op protocol defects, C4+C5 (2026-12-11).** PORT-PLAN section 5 items 1-6 fixed. `node tools\tests\run-all.js --browser`: 1228 assertions pass, 0 known gaps, 0 failures (1146 before: new `browser/coop.defects.test.js` 70, `net.test.js` +11, `coop.code.test.js` +1; the C3 `coop.pair.test.js` 39 unchanged in count). Files: `js/net/net.js`, `js/net/coop.js` (nothing else in `js/`). Each defect's test was written first and run against the OLD behaviour (a scratch copy with only the six behaviours reverted; not kept): 45 of the 70 browser assertions failed there, and the net.test.js ones failed with `Net.Bucket is not a constructor` before the fix; all pass now.
- **1 Hit flood** (`coopHitAllowed`): a guest's `hit` must have a known position on this floor, be within the best possible build's blow (`coop.caps().perHit`, derived from WSTATS x top tier x `TUNE.damageCap` x Might x the best Strength/Agility split of 60 stat points, x boss expose, x 1.25 headroom: 867 per blow, 857/s), take a slot in a hit-count bucket (10/s, burst 14), be in reach (melee loose 11 m, ranged 90 m), have line of sight beyond 3 m, and fit a token bucket charged `min(damage, enemy hp, perHit)`. Only an enemy the HOST sees unaware (not alert, not seen, not a boss) may take a sneak-sized blow (up to the target's `sneakCap`); the guest's own `sn` flag is ignored. Dropped hits are counted in `coop.stats` (`hitBig`, `hitRate`, `hitRange`, `hitLos`, `hitBudget`, `hitPos`). Tests: `coop.defects.test.js` "item 1: ..." (5000 dropped, blow just over the cap on a guard dropped, sneak stab on an unaware enemy applied, 10 near-max hits limited to burst + rate x time, 100 small hits limited, no line of sight dropped, no position dropped, melee beyond reach dropped, honest controls applied).
- **2 `sr` dupe** : `sg` carries a token (`q`); the host remembers what it sent (`o.grant`) and accepts an `sr` only with that token, each index at most once, only indices it handed out, never gold or arrows; a bad reply is dropped and counted (`srRejected`), and the container keeps only the host's own copy of what was left. Tests: "item 2: ..." (index 5, duplicate index, gold, honest reply keeps only the potion, replay, re-grant hands out only the leftover under a new token, old token rejected). Residual gap in KNOWN-GAPS.md (the host cannot see the guest's inventory).
- **3 Deadlock**: the lock (`o.p.busy`) expires after `COOP.grantTimeout` s of game time (10) and is released on disconnect; a guest that asks again while the grant is held is sent the SAME grant again (lost `sg`), and the guest takes a repeated grant once and repeats its reply (lost `sr`); three expiries on a floor end grants to that guest. Tests: "item 3: ...".
- **4 Version gate**: `Net.PROTO = 2` in `hello`, `ready` (both sides compare) with the floor fingerprint (`floorFingerprint(floor)`, C1); `cleanMsg` keeps `v` and `fp`; a mismatch sends `rj` and stops with a lobby message ("different version", "different floors"). Tests: "item 4: ..." and `coop.code.test.js` (the real lobby: hello carries `Net.PROTO` and the fingerprint).
- **5 Staleness**: `Net.stale(seq, last)` is now the one guard for player, snapshot, boss (per boss nid) and ally packets. The ally packet gained a u16 seq (9 -> 11 bytes: `net.test.js` "ally packet round trip" now asserts 11 bytes and the seq, a deliberate wire change covered by the protocol bump). Tests: "item 5: ..." (stale ally and stale boss ignored) and `net.test.js` "item 5".
- **6 Lost `go`**: `go` = `{ fk from, nk to, fp }` is sent after the host changed floor, resent every `COOP.goResend` s (1) until the guest's `ga` (floor key and fingerprint) arrives, and co-op stops with a message after `COOP.goTimeout` s (15); a guest that sees its partner on another floor for `COOP.resyncAfter` s (3) sends `rs` and the host repeats its latest `go`; the guest replays up to 8 floors to catch up, then checks the fingerprint (mismatch: `rj`, stop). Tests: "item 6: ..." (dropped go resent, ack carries the fingerprint, resent gos do not double-move, two lost gos resynced, wrong-fingerprint ack stops the host, wrong-fingerprint go stops the guest, a go behind the guest stops, timeout stops the host).
- **Test change you should know about:** `coop.pair.test.js` used to send a claimed 5000-damage hit to kill an enemy that the first hit had already woken; that is exactly what item 1 now drops, so it now leaves the enemy 5 hp and sends a real weapon hit (same three assertions).
- **Not verified:** any real network (everything over the fake link of `coopfix.js`); packet loss, reordering and latency are only simulated (a patched receive path that drops a `go`, a boss and an ally packet delivered out of order by hand); the damage caps are a theoretical ceiling, not tuned against real play (a legit max-build dagger sneak chain was not played). Still open: see the "Co-op security defects" row in `tools/tests/KNOWN-GAPS.md` (guest inventory and wand charges not visible, so `pd` and `wz` are bounded by rate only; the first position on a floor is taken as sent; `rg` has only its cooldown; `ff`, `wz`, `pa`, `pd` and the guest position are now limited, see the hardening round).

**Co-op wired, C3 (2026-12-11).** `node tools\tests\run-all.js --browser`: 1146 assertions pass, 0 known gaps, 0 failures (1000 before; new `browser/coop.pair.test.js` 39, `coop.boss.test.js` 63, `coop.code.test.js` 28, `coop.see.test.js` 16). Backups of the files edited first are in `Backup\20261211-c3-pre\` (main, coop, screens, index.html, STATUS, KNOWN-GAPS, README, testhooks, cdp, rpg, coop.test); `arms`, `interact`, `hazards`, `drops`, `quests`, `enemy` were edited before the backup was taken.
- **Wired (main.js):** `coop.tick` and the downed gate in `frameBody`; `coop.enemies` (host runs the squad brain and all AI, the guest's enemies are puppets; `squad.assign` takes the partner as a second target so guards hunting the partner get their own engaged ring); `coop.stairs` (stair gate: both players, the host decides, `go`); `coop.downed` in `damage()` plus revive; `coop.bossDown`; `coop.beforeStart`; slot keys off while down; guest respawns off (existing) and replacement guards off in co-op.
- **Wired (game files):** `dealHit` -> `coopGuestHit` and shield bash (`arms.js`); wand hits and force push, rage, enemy shots aimed at the partner, `coop.parried`; `coop.share` XP in `rpg.js awardKill`; drops (`drops.js`: `dropMade`, `dropAsk`, `pickup`/`pickedUp`/`pickFail`, guest cap, ClaimBook claims); chests, doors, mimic wake, `coop.opened`, `requestLoot`, `propState` (`interact.js`); trap clouds and `coop.blast` (`hazards.js`); `coop.recruited` (`quests.js`). Boss sync needed no remap: upgrades' boss wire fields already match Reforged's `boss.js` (tested on scarecrow, giant, werewolf, dragon).
- **Lobby:** Co-op button on the start screen, `#coop` panel in `index.html`, `coopMenu` in `js/ui/screens.js`. The network notice (wss://0.peerjs.com signalling, stun.l.google.com STUN, peer to peer gameplay, manual codes skip the PeerJS server) shows before anything is contacted and every connect button stays disabled until "I understand" is ticked. README.md has the same text ("Co-op and the network").
- **Tests (no real network):** `coopfix.js` (two pages, fake link carried by node) and `fakenet.js` (fake WebSocket and RTCPeerConnection on top of `fakepeer.js`; records the URLs and STUN servers asked for, contacts nothing). `cdp.js` now supports several pages (`newPage()`) and `open(query, { play: false })`. Covered: roles, same floor, avatar follows and takes friendly fire, puppets, host kill shared, drops claimed once, containers pay once, stair gate to floor 2 together, downed/revive/both down, four boss fights, hostile peer values, room-code and manual-code flows built and parsed through the real lobby, bad code, signalling server down, hello seed adoption, poses and ghost shots.
- **Not wired / not verified:** the partner's held weapon, shield and wand on the avatar (`lk` is sent and kept, not drawn; no attachment bone); a real PeerJS / STUN / WebRTC session; latency, loss and reordering; how any of it looks (no GL) and the mouse path; ally following and bell/shelf seen across a two-page test. (PORT-PLAN section 5 security defects: fixed afterwards in C4, see the entry above.) Leftover scratch files `browser/coop.boss.dbg.js`, `dbg2.js`, `dbg3.js` are now one-line comments (cannot be deleted by rule); they do not match `*.test.js`.

**Co-op foundation, C1 + C2 (2026-12-11).** `node tools\tests\run-all.js --browser`: 1000 assertions pass, 0 known gaps, 0 failures (974 before; new `tools/tests/gids.test.js` 13 and `browser/coop.test.js` 13). Not started from the UI.
- **C1, stable ids.** `stampIds` (core/gen.js) is idempotent and now also stamps movers; mimic props carry `mgid` (the mimic enemy's gid). `populateFloor` (core/enemytypes.js) runs assignEnemyTypes, spreadEnemies, the quest spawn pass and a final `stampIds`, so rats, wolves, books, quest guards and mimics have gids; `main.js generateAndEnter` calls it. Enemy `nid = spec.gid`; door props carry `gid`. `newGid(floor)` hands out mid-game ids from `floor.gidMax` up (host only). `floorFingerprint(f)` (core/gen.js) = 16 hex digits over tiles, blocked, gids, enemy types/positions/routes. No `Math.random` in generation (the test makes it throw). Tested: same seed twice (two vm loads, and two page loads) gives identical gid lists and fingerprints over 7 themes plus the Final Chamber, floors 1-5, several seeds; different seeds differ.
- **C2, `js/net/coop.js` adapted:** header and globals (`stageNum` vs the `stage` renderer; `coopFloorKey = ((stageNum-1)*MAX_FLOOR + floorNum-1) & 255`), gid lookups (`coopProp`, `coopDecor`, `coopMover`), the partner avatar (a real biped Enemy, npc, never in `enemies`, real hitbox found by `findMeleeTarget`), ghost shots (`ghost` entries in `shots`, drawn by the projectiles pool, capped 24), stuck-arrow ghosts, ally puppet, effect pings via `bossFx.ping`, snapshot state mapping, the hooks `shot`, `shotSent`, `stuck`, `unstuck`, `melee`, `summoned`, `bell`, `mover`, `propState`, `revivePrompt`, `coopDot` on the minimap, avatar name tag, `setRunSeed` in main.js. Test seam: `coop.attach(link, role, force)`, `coop.recv(msg)`, `coop.recvState(dv)`.
- **(Historical, the C2 list: all of it has been wired since C3 and adapted since C2 to C5; js/net/coop.js no longer has an UNADAPTED section.) Was unadapted / not wired:** `coop.tick`, `coop.enemies` (frameBody), `coop.stairs`, `coop.share`, `coop.hit`/`coopGuestHit` in dealHit/applyWand, `coop.downed` in damage(), `coop.pickup`/`dropMade`/`dropAsk`, `coop.opened`, `coop.parried`, `coop.blast`, `coop.bossDown`, `coop.beforeStart`, the Co-op welcome button, boss state sync (upgrades' boss fields), the partner's held weapon/shield/wand look. Ported verbatim or reworked but never run end to end.
- **Not verified:** any real two-peer session (PeerJS), guest-side enemy replication, host/guest agreement after play diverges, the minimap dot and name tag drawn on screen (no GL in the harness), `coopMenu`/`coopHud` DOM behaviour beyond loading.

**Viewmodels and the W16 see-through/sky items (W15, W16; 2026-12-11).** `node tools\tests\run-all.js --browser`: 974 assertions pass, 0 known gaps, 0 failures (956 before; new `browser/viewmodel.test.js` 15, the dither checks now skip the sky bone). First-person weapons are real models again: sword, dagger, mace (12 spikes), veined spear, bow, the shield, six wand hands with halos, built from Batch emitters as ONE mesh on the one surface shader (bones: weapon 1, shield 2, limp chain 3-8, wands 10-15; held-item AO off). Animated as upgrades: swing, spear thrust, block, shield bash, bow draw, wand cast, and Ian's Hog limp spring (`limpStep` in `core/combat.js`, five shaft segments). Open sky (final arena, Orchard night, Jungle day) is a dome plus star/moon/sun/leaf patches on one reserved bone with an unlit flag in the same surface shader (no ceiling, no extra draw call, no third program). Boss telegraph, ice lane, ale, flame and spore marks are dithered (0.3 to 0.7) through per-vertex alpha in `bossfx.js`; boss shadows, `tagY`, `iconY`, `flyShadow` are ported; the goo coat (0.88), hoard aura (0.16) and Cave dark plane (0.45) are dithered. Skipped: the 0.08 light-shaft beam (reads as dots) and clouds. Software-GL screenshots (swiftshader) viewed by hand: programs = 2, final arena 17 world meshes, orchard and jungle 9. renderer.info cannot run in the default (no-GL) harness, so "2 programs" was measured only in that hand run.

**Tuning panel, codex prose and one test profile per run (W13, W14, item 0; 2026-12-11).** `node tools\tests\run-all.js --browser`: 956 assertions pass, 0 known gaps, 0 failures
(908 before; new `tune.parity.test.js` 13, `browser/tune.test.js` 20, `browser/codex.parity.test.js` 15).
- **Test profile (item 0).** `run-all.js` makes ONE Chrome profile folder per run, `%TEMP%\hh-chrome-run-<pid>-<time>`, and hands it to every child through `HH_CHROME_PROFILE`, which
  `cdp.js` uses; a standalone test file still makes its own `hh-chrome-<pid>-<time>`. One full run adds 1 folder (116 before, 117 after). Nothing deletes them:
  **you can delete the `hh-chrome-*` folders in `%TEMP%` whenever you like** (the old `tools\tests\browser\.chrome-profile` is also unused and safe to delete).
- **Dev tuning panel (W13).** `js/ui/tune.js` (before `main.js`, nothing at its top level reads `main.js`): upgrades' section table, buttons, live edit, save, Copy values and Reset, shown with
  the dev flag (backtick). Added a "Squad AI (Reforged)" section; every TUNE key (and the other tables upgrades exposes: bosses and their moves, enemy types, theme mechanics, hunger, bomb,
  quests, statuses, weapons, wands, bow, shield) is a live row. An edit to `enemyDmg` doubles the damage a guard deals (tested). Differences: `tools/tests/KNOWN-GAPS.md`.
- **Codex prose (W14).** `js/ui/screens.js` shows upgrades' card text for every card (items, the four always-known cards, quests, potions, food, wands, Hog / Bust / Dumbass,
  equipment, tiers, statuses with "Comes from", the nine hand-written enemy cards, every `T.info` card, boss cards); the theme-mechanic cards already matched. The parity test runs upgrades'
  own card code and compares name, colour and lines; the few re-keyed cards and Reforged-only ones are listed with reasons in the test and in `KNOWN-GAPS.md`.
- **Not verified:** how the panel and the codex look, and clicking them with a mouse (no GPU, no mouse here); the panel buttons were driven by script.
**Assists, adaptive quality and the test browser profile (W11, W12, item 0; 2026-12-11).** `node tools\tests\run-all.js --browser`: 908 assertions
pass, 0 known gaps, 0 failures (844 before; new `perf.test.js` 29 and `browser/assist.test.js` 35).
- **Browser profile moved out of OneDrive.** `tools/tests/cdp.js` made one fresh Chrome profile per node process (since item 0 of the next entry, one per full run) at `<os.tmpdir()>\hh-chrome-<pid>-<time>`
  (Windows: `%TEMP%\hh-chrome-*`), and nothing deletes it: **you can delete the `hh-chrome-*` folders in `%TEMP%` whenever you like**. The old
  `tools/tests/browser/.chrome-profile` (about 17,600 files, 310 MB) is no longer used and was left untouched: **it is safe for you to delete it.**
- **Easy mode (W11).** `assist` in `js/core/base.js` (saved, `?easy=1` / `?easy=0` override), a new **Options** tab in the pause menu (Normal / Easy, the two
  toggles, Quality Auto), the always-on HUD noise symbol (`#noise`, arcs from `js/game/assist.js`), and in Easy mode the vision fans over living guards within 25 m
  and the hearing ring. They are CPU-written geometry in ONE extra mesh on the same surface material (`js/gfx/assistfx.js`, built only when first needed; opacity by
  the shader's screen-door dither, no new program or material kind; one draw call while shown, none when off).
- **Quality Auto (W12).** Pure controller `js/core/perf.js` (upgrades' ring-buffer baseline, spike rejection, two-window hysteresis, 12-window lockout; step down on
  a window average over 21 ms). Level 0 is the preset the player chose, each level is one preset lower, never below `low`; the level is saved in the settings
  (`autoQuality`, `autoLevel`); on by default. Fed only by the real frame loop. Differences and gaps: `tools/tests/KNOWN-GAPS.md`.
- **Not verified:** how any of it looks and feels on a real GPU (no GPU here, no mouse): the fans and ring were checked as data under `?norender=1`, not seen.

**Parity pass W5 / W7 / W3b (2026-12-11).** Respawn is upgrades' seeded per-kill queue (kept per floor, off in co-op);
the boss bar names the real boss with phase notches, there is an XP bar, killing the Cinder Wyrm ends the run with
"Run complete", and the codex boss cards show stage-scaled HP; patrols walk at 1.1 m/s, guards turn at 12 rad/s while
walking and chasing, and a wolf smells only a moving player. `node tools\tests\run-all.js --browser`: 690 assertions
pass, 0 known gaps, 0 failures (664 before; new files `browser/respawn.test.js` and `browser/runend.test.js`, the third
walk check and a patrol-pace check in `browser/walk.test.js`, a moving-player wolf check in `browser/types.test.js`).
Details and what still differs: `tools/tests/KNOWN-GAPS.md`.

**Stairs up (W6, 2026-12-11).** Every floor except floor 1 of stage 1 now has a flight of stairs up on its start tile (`upStairsOf` in
`js/core/gen.js`, drawn by `js/world.js` from the ordinary batch emitters, plus a cool light in the baked light map). Walking into it climbs back
to the kept floor (`changeFloor(n - 1, 'up')`), or from floor 1 of a later stage to the previous stage's boss floor and safe room
(`changeStage(s, 'up')`), arriving beside the stairs down; the eye rises 1.4 m on the steps (`upProgress`, `eyeY`); a floor that is not cached
is never rebuilt: the climb is refused with "The way back is sealed." (`sealedUp`). Guards never path over the flight (`findPath`, `walkClear`,
`floodDist`, a guard collider). The minimap marks it blue. `upBox`, `upProgress`, `sealedUp`, `changeStage`, `enterNextStage`, `finishRun` now
exist for co-op to call (co-op itself is still not wired). Cache trimming is upgrades' rule (`trimCaches(cur, dir)`). `node tools\tests\run-all.js
--browser`: 716 assertions pass, 0 known gaps, 0 failures (690 before: `browser/stairs.test.js` 25, one new invariant group in `gen.test.js`).
Details: `tools/tests/KNOWN-GAPS.md`. Not seen: how the flight looks on a GPU.

**See-through surfaces (W10, 2026-12-11).** The surface fragment shader (`js/gfx/shaders.js`) drops pixels with interleaved gradient noise on the render-target pixel (a stable, screen-fixed stipple), driven by two channels: `aMat.a` per vertex (stored as 255 x (1 - opacity), so 0 is solid and every other writer stays solid; `Batch.alpha_(a)` sets it for the primitives written next) and a per-material `uOpacity` uniform for a whole creature (`Enemy.fade` x `Enemy.hide`, written in `Enemy.sync`). Fully solid pixels skip the noise; still 2 programs, no `transparent`/blend/DoubleSide anywhere. Applied with upgrades' values to puddles (0.6, highlight 0.4), ice shards (0.58, edge 0.8), icicles (0.75), the ice door (0.55), moonlight (0.22, inner 0.4), shade and dark pockets (0.5), footprints (0.5), enemies in brush (`TUNE.fade` 0.45, `main.js updateBrush`) and the Lich's Bookmark fade (1 - 0.8k, `bossmodels.js`). Looked at under software WebGL (Chrome swiftshader): it reads as translucent but as a visible stipple, strongest on thin or low-opacity pieces (moonlight 0.22 is a dotted disc). `node tools\tests\run-all.js --browser`: 738 assertions pass, 0 known gaps, 0 failures (716 before; new `browser/dither.test.js`, 22). Not seen: on a real GPU, and in motion.

**Sound moved to ZzFX (2026-12-12).** `js/audio.js` no longer builds oscillator/noise/filter/echo voices: every one-shot (24 names, same list) is a ZzFX parameter list mixed into one buffer, and the ambient layer (drone, wind, chimes from AUDIO_THEMES) and battle layer (drum + rising drone) are ZzFX samples scheduled from `update()` at 4 Hz. Public API, `AUDIO.store`, voice cap, mute/hidden and Node no-op behaviour unchanged. Still no audio files. Original saved in `Backup\<time>-zzfx\audio.js`. `audio.test.js` gained a check per sound (finite, audible, peak <= 1.0, < 3 s) and music-scheduling checks; `dataparity.test.js` allows the changed `Sfx.play`/`Sfx.setTheme` bodies and the added `musicRate` / `names` / `render`. **Not heard by a person**: the sounds are tuned by arithmetic only; whether they sound good is unverified.

**Theme mechanics A (W8, 2026-12-11).** New `js/game/mechanics.js` (loads before `main.js`; reads its globals only inside functions) with upgrades' numbers: the per-floor patch grid (`patchAt(x, z)` in metres, built from the generator's `floor.decor` decals at floor start), sight multipliers folded into `player.stealthMul` (moonlight 1.3, shade 0.6, glow 1.4, dark 0.7, crowd 0.8, brush 0.5 / 0.35 crouched) so PERIPHERAL and light-scaled sight still apply on top, wading (x0.75 for you, x0.7 for guards in `Enemy.goTo`), ice slide with the 0.6 s carry, noise rules (splash 6 / 10 m, brush rustle +3 m, dark x0.8, crowd din x0.6, Chapel wind x0.8 crouched, Library hush x1.4 on steps and one-off sounds), enemy hearing scaled by the type's `hear` as upgrades (a book 2.5x, a skeleton deaf), brush enemies off the minimap, the Market's watched-search rule, the floor-1 hint line and the codex cards. `node tools\tests\run-all.js --browser`: 791 assertions pass, 0 known gaps, 0 failures (738 before; new `browser/themes.test.js` 13, `tavern` 14, `cellar` 12, `jungle` 14, helper `browser/mech.js`). Not done: bells, rune flare, moving shelves (W9, now done, below); no splash/rustle sound (upgrades has no such recipe). Not seen or heard: any of it on a GPU or by hand.

**Theme mechanics B (W9, 2026-12-11).** In `js/game/mechanics.js`, upgrades' numbers. Tripwire bells (Market): stepping on one rings a flat 14 m once (no hush, no din), spends it, plays a new `bell` sound; a melee swing at one cuts it silently (`cutBell`, from `playerHit`); the codex card is added. Moving shelves (Library): `updateMovers` ports upgrades' slide (6 s cycle, 1 s slide, 6 m grind, 0.4 m shove, strip tiles flip T_FLOOR / T_WALL so sight, collision and paths follow, guards re-plan on every flip, a guard that spawned in a shelf is moved out, a shelf waits if someone cannot be moved clear, new `grind` sound). Rune circle (Final Chamber): `updateRunes` pulses the circle (0.5 +- 0.08, swell 0.55 to 0.95, flare 1) and its new mist rings (0.5 +- 0.2) and gives guards x1.4 sight inside 21 m during the flare (this was listed as done in W8 but was not); its rule line is logged on arrival. How it is drawn, with no new material: shelves and bells are geometry on bones of ONE small mechanism mesh with its own material and bones (`world.mech`, same program, +1 draw), the runes and the mist are one mesh each whose `uOpacity` is pulsed; the world's 48 bones are untouched. Light: the bake now treats a shut door (and the boss rock) as a wall and `LightMap.rebake` re-bakes the region its emitters reach when it opens (`relight`): byte-identical to a full bake, 1.3 ms median, 5.1 ms worst over 104 doors in all 7 themes (a full bake: 6.4 ms median, 23 ms worst; headless Chrome, JIT warm). Shelves do not occlude baked light (upgrades' do not either). Also: a door's theme noise now counts (ice seal 8 m, gate 7 m, as upgrades). New tests: `browser/shelves` 18, `market` 19, `light` 10, six more checks in `jungle` (20); the codex check in `themes` now needs the three new cards. `node tools\tests\run-all.js --browser`: 844 assertions pass, 0 known gaps, 0 failures (791 before). Draw budget: the final arena is now 17 world draws (15 chunks + rune + mist), a Library floor with shelves 10 (the seeds looked at). Not seen or heard: any of it on a GPU, and the shelf in motion; not played by hand.
---

## The three trees

| Folder | What it is | Use |
|---|---|---|
| `HoneyHan-main/` | Stale copy of the repo's `main` branch, 11 JS files | **Reference only. Not the source.** |
| `HoneyHan-upgrades/` | The real source: the `upgrades` branch, 27 JS files, ~12,065 lines | Port *from* this |
| `HoneyHan-Reforged/` | The rewrite being re-baselined, 44 loaded scripts | Port *into* this |

---

## Verified

Each of these was actually run and the result observed.

- **Syntax.** `node --check` passes on every JS file, 0 failures. No top-level name
  is declared twice across the 43 loaded scripts.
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
  the stairs taken down only (run before the stairs up existed; stairs up were added in W6, see the top of this file): 0 errors.
- **Render budget held.** At most 16 world draw calls and 77k triangles (152k
  vertices) per floor, over every floor of all 7 themes and the final arena
  (measured with Phase 6 dressing in, seed 11 derived).
  `programs: 2`, including boss fights with telegraphs live on all 5 stages.
- **No leak.** Textures sit at 5 across 8 floor restarts, 3 boss floors and a resize.
  Stair travel adds one light map per cached floor (seen up to 14) and trimming old
  stages releases them (back to 10). Cached floors verified intact (stage 4 held 5
  floors, 9â€“16 meshes each, all with position attributes, `inScene=true`, `visible=false`).
- **Winding.** Every triangle of box, wedge, cyl, cone, plate, face and both rings
  faces outward (blob not fully: see Traps).
- **Generator.** All 7 stage themes plus boss and final arenas produce valid floors
  (e.g. `tavern 36x36 open=369 rooms=13 props=28 decor=132 torch=50 foes=10
  gidMax=222 shop=true`).
- **Enemies.** 21 distinct types spawn across 4 stages; all sane (`scale>0.2`,
  `hp>0`, `r>0`, `reach>0`, `chase>0`). Rig distribution `{biped:197, quad:48,
  float:22}` â€” no empty meshes.
- **Audio.** Context starts, mode goes `ambient` â†’ `battle` on alert, all 21 SFX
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
  bosses viewed (static, on the ground). (The test scripts were not kept; no tools\ scripts exist.)

- **Phase 6 dressing.** Every decor kind the generator emits on those floors has a
  recipe; the 43 new kinds, the pantry and all 8 door styles build with no NaN; 38
  doors opened in real floors, `window.__errs` empty, `programs: 2`. Looked at in a
  test room: most kinds and all door styles, closed and part-open.

- **Floor drops (W4), in the browser** (`?norender=1`, `HH.step`-driven, `browser/drops.test.js`, 19 checks): enemy, mimic and boss loot lies on the
  floor (`js/game/drops.js`, upgrades' data model and numbers); walking within 1.5 m takes it; a full pack leaves it; quest keys survive the cap of 60;
  bodies vanish 30 s after death and the corpse alarm goes with them; the pack's Drop button puts the item 1.1 m ahead; loot survives leaving and
  returning to a floor; one pool mesh, +1 mesh and no new shader program with 60 drops of all 12 shapes. Chest overflow stays in the chest, as upgrades does.

## Not verified

- **Floor drops, how they look.** Never drawn on a GPU: shape, size, colour, the ring under each item and their glow in the dark are unseen. The
  draw budget was checked by counting visible meshes and distinct shader programs, not with `renderer.info`. The ring does not breathe (upgrades' did).
- **Hazards and enemy tricks by hand.** All driven from script. Not checked: the boom
  sound, blocking a bottle with the shield, a blast killing a boss, bombs chaining,
  blasts and clouds on a recruited ally, the Warden's Spore Lob through its own move
  and the Frost Giant's Freeze after the lane became ice (the lane was added directly).
- **Dressing in play.** Not walked through by a person: collision with the newly
  solid furniture, how it reads under real floor lighting, and some small or hanging
  kinds (lantern, festoon, vines, stalactites, icicles, keg detail) up close.

- **Real play-through.** The preview pane gives no pointer lock, so mouse-look play
  has never been tested. This is the biggest gap â€” everything above is simulated
  frames, not a human playing.
- **Phase 7 balance and feel.** XP pace, prices, hunger drain, wand strength and
  trap damage are the `upgrades` numbers and have not been played.
- **Phase 7, driven only partly.** Lockpicking with a pick, the shrine's Accept
  button, shield block and bash, the unique helmet's two effects, thief goblins
  stealing gold, the thief noticing you on its own (it was alerted by a hit).
- **Console logs.** `preview_console_logs` always returns "No console logs" in this
  pane, so runtime warnings are invisible.
- **`cave 0/1` boss move.** The Cave Warlord's only move never fired in the last
  batch. Almost certainly a test artefact â€” its one move is a melee swing with zero
  range and the test orbits the player 5â€“12 m out â€” but **not confirmed**.
- **Co-op.** Wired in C3 and tested with two pages over a fake link; never run over a real PeerJS/WebRTC connection (see the C3 entry).
- **Performance on real hardware.** Draw-call and triangle counts are measured;
  frame time is not.
- **Boss models, not yet checked:** airborne dragon screenshot, real GPU, real
  input, co-op boss sync, killed-boss death pose, and visual quality under real
  lighting (giant and dragon may need a pass).

---

## Known gaps

| Gap | Detail |
|---|---|
| **Theme mechanics** | Done (W8, W9): patch grid, sight multipliers, noise rules, wading, ice slide, brush, watched search, floor-1 hints, tripwire bells, the rune circle's flare, the Library's moving shelves. Not wired: their co-op sync (call sites and stubs only). Not seen: any of it on a GPU. |
| **Dressing left out** | Light-shaft beams (0.08: dots under the dither, skipped on purpose) and the sky's clouds. The final arena, Orchard and Jungle open skies are done (W16); the rune circle's pulse, mist and dais lift are done. |
| **See-through effects** | Done by screen-door dither (W10): water, ice, icicles, ice door, moonlight, shade, dark pockets, footprints, an enemy in brush and the Lich's Bookmark fade are see-through in the one surface shader (no third program, no blending). Also dithered since W16: boss telegraph, ice lane, ale, flame and spore marks (per-vertex alpha, 0.3 to 0.7), boss shadows (0.38), the chest hoard aura (0.16), the goo coat (0.88), the Cave's dark locked-room plane (0.45), wand halos (0.16), the sky's sun and moon glow layers. Still opaque: the plain `water` plate, the dev minimap hiding; the 0.08 shaft beam is skipped. It is a stipple, not a smooth blend. |
| **Left out** | Floating names over named enemies, the Trained Boar's charge. (Knockback and the boss weak-point windows were ported in the combat-parity pass.) |
| **Boss and enemy scaling** | Combat resolution now matches upgrades (move `dmg`, `hitMul`, ground moves, knockback, shots by kind, stagger). Hit points and ordinary damage still scale by one `floor.depth` number, not floor x stage, and a boss ignores `def.hpMul` (see tools\tests\KNOWN-GAPS.md). |
| **Co-op** | Wired in C3 (lobby, host/guest play, stair gate, bosses); tested only over a fake link. PORT-PLAN section 5 items 1-6 fixed in C4 (residual gaps in KNOWN-GAPS.md). Hardening round after the safety review: guest position clamp (per-packet movement budget), `wz` (line of sight, cooldown, damage budget), `pa` (hit bucket, never a boss), `pd` (rate, Epic cap, uniques), a status on a `hit` must be a weapon proc capped to its duration, `ff` (rate and size); tests in `browser/coop.defects.test.js` items 7-12. Still open: the first position on a floor is taken as sent; the host cannot see the guest's pack or wand charges (`pd`, `wz` are bounded by rate only); `rg` has only its cooldown. The partner's held-item look is drawn since 2026-12-12 (see the entry at the top; not seen on a real GPU). |
| **Unused files** | `js/` still holds pre-`core/` copies (`combat.js`, `gen.js`, `loot.js`, `player.js`, â€¦) that `index.html` does not load. |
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
- **`ENEMY_TYPES` normalizes `scale` to 0**, meaning "roll one from the seed" â€” not
  to 1. Most other fields normalize to 1 as multipliers. This asymmetry caused
  invisible enemies once.
- **A throw inside `requestAnimationFrame` silently kills the loop** â€” the screen
  just freezes. `frameBody` is now wrapped in a try/catch that reports once and
  reschedules.
- **PowerShell `Set-Content -Encoding utf8 -NoNewline` normalizes line endings to
  LF**, after which `\r\n` patterns in `.Replace()` silently miss. Use the `Edit`
  tool for multi-line edits.
- **Any non-default material setting compiles another shader program.** The third
  program was `bossfx.js` setting `DoubleSide` (fixed: its flat marks face up).
  Textures growing 4 â†’ 5/6 and beyond was cached floors' light maps, not a leak.
- **Load order.** `js/game/*` and `js/ui/shop.js` load before `main.js`, so their
  top level must not read anything `main.js` declares (`params`, `stage`, â€¦).
- **Posed folk are real `Enemy` objects** kept out of `enemies` and listed in
  `world.npcs`; `makeNPC` builds them and `disposeWorld` frees their materials.
- **`wands.js` and `ranged.js` still hold unused Three.js helpers** that make their own
  materials. Calling one adds a shader program.
- **`Batch.blob`** jitters each pole point separately, leaving a few folded slivers
  at the top and bottom. Minor, left as is.
- **Boss model items:** all ported (W16): `tagY`, `iconY`, `shadow`, `flyShadow`, and the Lich Bookmark fade (W10).
- **See-through is a dither, not blending.** `aMat.a` 0 means solid (it is stored inverted): anything writing `aMat` by hand must put 0 there (`bossfx.js` used 255 and would have drawn nothing). Stacked see-through layers need the combined opacity on the upper one (the same pixels survive in both).
- **A zero colour is not invisible.** The one material is opaque, so an unlit part
  draws black; hide it by zero-scaling its bone (the awareness marker does this).
- **`preview_eval` times out when the Browser pane is hidden** â€” `rAF` does not fire.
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

A hands-on playthrough, solo and then co-op with a second person, then fix what feels wrong.

## Cleanup 2026-12-11
Moved 9 dead js\ files and stale top-level docs to Backup\; removed unused makeBoltMesh; fixed start-screen floor text.

