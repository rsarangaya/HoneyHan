# HoneyHan Reforged

A first-person stealth roguelike dungeon crawler. Five floors, a boss, guards
that talk to each other. No build step, no asset pipeline, no `node_modules`:
open `index.html` from any static server and it runs.

The original HoneyHan drew the same dungeon with roughly 800 meshes and close
to a thousand materials per floor, each prop allocating its own boxes and its
own `MeshLambertMaterial`, lit by six `PointLight`s that were teleported to the
nearest torches every frame and happily shone through walls. This is a rewrite
of the same game around three rules.

## The three rules

**1. Two shader programs. Not two hundred.**

Everything in the world — walls, floors, chests, goblins, the sword in your
hand — is drawn by one `ShaderMaterial` (`SURFACE_VERT` / `SURFACE_FRAG`). The
second program is post-processing. The renderer reports exactly two.

What used to be a material difference is now a vertex attribute:

| attribute | meaning |
|---|---|
| `aCol` | rgb + baked ambient occlusion in alpha (Uint8, normalized) |
| `aMat` | roughness, emission, base detail level, spare |
| `aDetA` / `aDetB` | weights over the atlas's four channels, coarse and fine |
| `aBone` | index into `uBones[48]` (Uint8, **not** normalized) |

A gold chest and a mossy rock differ by sixteen bytes per vertex, not by a
program link.

**2. Two textures. Not two hundred.**

- A 512×512 RGBA **noise atlas**, generated at boot in `js/gfx/atlas.js`.
  R is fractal value noise (mottle), G is fine speckle, B is warped directional
  streaking (grain, brushing), A is Worley cell edges (cracks, mortar). Every
  surface in the game is a weighted blend of those four channels at two scales,
  chosen by the `SURF` style table. `aDetA`/`aDetB` are those weights.
- A 192×192 **baked irradiance map** per floor (`js/gfx/lightmap.js`), traced
  with Bresenham line-of-sight across the tile grid. This is what gives real
  wall occlusion — light stops at walls because the bake knows where walls are,
  not because anything is shadow-mapped at runtime.

Projection is dominant-axis triplanar: two fetches, not six, which is correct
because almost all the geometry is boxes and cylinders. Bump comes from
`dFdx`/`dFdy` of the detail field, so there is no normal map at all.

**3. Light and dark do the describing.**

The player's lantern is deliberately weak and fixed warm. It lights your feet
and little else. Everything you can actually see is lit by the floor's own
torches, hearths, braziers and glowing mushrooms, and the baked map decides
where that light reaches.

Light slot 0 is always the lantern and is never occluded (`uLightCol[0].a == 0`).
Slots 1..N are the nearest emitters, each gated by the baked map and each with
its own flicker phase, so a hearth breathes differently from a candle.

`fire` and `light` are separate per theme. Fire is warm on every floor, because
fire does not care what floor it is on; `light` is the floor's own unnatural
glow (spore-light, moonlight, ice) and is used for accents only. Pushing a
theme's colour through the colour grade instead is what turns a dungeon into a
flat monochrome wash, so the grades keep `gain` within a few percent of neutral
and put the mood into the emitters, the ambient floor and the fog.

The same baked map is sampled on the CPU — `lightMap.sample(x, z)` — so the AI
reads how lit you are from the same data the renderer uses. Standing in the
dark genuinely shortens a guard's sight range.

## Art direction

Four things carry the look, and all four live in the one surface shader.

**Warm light, cool dark.** Unlit surfaces do not fall towards black, they fall
towards `uShadowTint` — always the opposite temperature to the floor's fire.
That one opposition is most of what makes a torchlit room read as a place
rather than as a brown wash.

**Rim light.** A fresnel term, gated so it only fires where the light is behind
or beside the surface. It is what separates a goblin from the black wall it is
standing in front of.

**Light in the air.** Per light, the closed-form integral of 1/r² along the
view ray, clamped to the visible segment and gated by the baked map, so a torch
hangs a glow in the air between you and it but not through the wall it is
behind.

**Fallback lights follow the theme.** A room with no light of its own used to
get a chandelier, which made every floor one colour. On floors that have a cold
light of their own it now gets that instead: spore-light against torchlight.

Shape is the other half. `Batch.wedge()` is a box with an independently sized
top face — a tapered limb, a splayed table leg, a battered wall base — for the
same eight vertices as a cuboid. Walls are built as four courses (plinth,
field, string course, cornice) with the two projecting courses each carrying
the one face that catches the dark underneath it: seven quads for a wall that
looks built, against three for a wall that looks extruded. Flames are nested
cones rather than stacked bricks, and goblins are hunched, bottom-heavy and
big-headed, with the legs darkest and the crown lightest so that what you read
first at six metres is a face.

## How it stays fast

- **Chunked batching.** The world is split into 12×12-tile chunks, one
  `BufferGeometry` and one shared material each, so frustum culling still works.
  A floor is **14–16 draw calls** and 20k–50k triangles.
- **Bones instead of a scene graph.** Chest lids, sliding doors, sarcophagus
  lids and every goblin limb are bone indices animated by matrix uniforms
  *inside the same draw call*. A goblin is 7 bones in the world batch, not a
  `Group` of meshes. `uBoneTint[48]` carries "opened" darkening and hit flashes
  without a material swap.
- **Face culling at build time.** A wall only emits the faces that touch open
  air. Floors and ceilings are one quad per open tile.
- **Uint32 indices**, because a floor exceeds 65k vertices.
- **Post through one program**, switched by `uMode`: bright-pass, two separable
  gaussian rounds (narrow then four times wider, for a tight core and a wide
  skirt), then composite (ACES tonemap, bloom, lift/gain grade, saturation,
  vignette, grain, chromatic aberration).
- Half-float render targets on WebGL2, `UnsignedByteType` otherwise.

## The guards

`js/enemy.js`. Each guard has its own perception and its own state machine
(`post → suspect → investigate → alert → search`), but they share one brain,
the `Squad`:

- **Shared belief.** `squad.lastKnown` is the agreed guess at where you are. A
  guard who sees you shouts; everyone within `callRadius` adopts the belief,
  rather than each guard rediscovering you alone.
- **Attack tokens.** At most `maxEngaged` guards press in at once. The rest are
  assigned a flank angle and hold a ring at `flankRadius`, circling and waiting
  for a turn. A six-guard room is a fight, not a shoving match.
- **Separation steering**, so guards shoulder past each other instead of
  merging into one body.
- **String-pulled BFS paths** — the raw grid path is pulled straight wherever
  line of sight allows, so nobody walks a staircase pattern across open floor.
- **Search plans.** On losing you, a guard builds a list of spots to check,
  preferring places hidden *from* where it last believed you were — it looks
  behind things, not at the empty air where you used to be.
- **Corpses are evidence.** A body in line of sight within `corpseAlarm` raises
  the alarm floor-wide.
- **Perception is lighting-aware.** Sight range scales with your exposure,
  which comes from the baked light map, your stance and your speed. Centre of
  vision and short range read you much faster than the edge of the cone, and
  there is a close-range peripheral radius you cannot sneak through.

## The rooms

`js/core/gen.js`. Fifteen room archetypes, each with a *layout* rather than a
scatter list: beds in a row with footlockers, long tables with benches,
bookshelf aisles, a symmetrical shrine on a rug runner, furnace + anvil +
quench in a forge, barred cells with straw and chains, sarcophagus rows, a
flooded cistern with pillars, a glowing mushroom grotto. Scatter is only the
fallback when a layout does not fit.

A readability pass runs after torch placement: any room whose centre has no lit
thing within 2.5 tiles gets one, so no room is unreadably black.

## Layout

```
index.html              markup, HUD, CSS
lib/three.min.js        Three.js r128, vendored
js/core/base.js         tiles, themes, rng, keybinds, persistence
js/core/items.js        items, tiers, armour, loot tables, inventory
js/core/combat.js       damage model, tuning constants
js/core/player.js       movement, lean, crouch, bob, exposure
js/core/gen.js          floor generator, room archetypes, layouts
js/gfx/shaders.js       THE two programs
js/gfx/atlas.js         THE noise texture
js/gfx/batch.js         geometry builder, matrix stack, vertex AO
js/gfx/lightmap.js      the baked irradiance map
js/gfx/stage.js         renderer, uniforms, quality presets, grades, post
js/model/props.js       prop and decor recipes (drawing instructions only)
js/world.js             chunked world build, bone table, viewmodel
js/enemy.js             perception, pathing, Squad
js/ui/hud.js            reticle, stealth meter, minimap, log, vitals
js/ui/screens.js        start, pause, settings, controls, codex, inventory
js/main.js              the frame loop and everything wired together
```

## Running it

Any static server from the project's parent folder:

```powershell
python -m http.server 8777 --bind 127.0.0.1 --directory HoneyHan-Reforged
```

Then open <http://127.0.0.1:8777/>. (`--bind 127.0.0.1` keeps the server to this machine; without it Python listens on every network address.) `?seed=<n>` reproduces a run; `?dev` turns
on the debug overlay.

## Co-op and the network

Co-op (two players, one hosts) is the only part of the game that uses the
network. Solo play never does. The **Co-op** button on the start screen opens the
lobby; nothing is contacted until you tick "I understand" in it and press a
connect button. What it contacts, and why:

| What | Where | Why | Sent |
|---|---|---|---|
| PeerJS signalling server | `wss://0.peerjs.com` | Turns a 6-character room code into a connection between two browsers. Room codes only. | The room code and the connection details (the WebRTC offer or answer, which include your network addresses). |
| STUN server | `stun.l.google.com` (UDP 19302) | Lets each browser learn its public address so the two can connect through a router. Used by room codes **and** manual codes. | A standard STUN request. |

- Once the two browsers are connected, **gameplay data goes directly between
  them, peer to peer**, not through either server.
- **Manual codes** (copy and paste an invite and an answer) skip the PeerJS
  server and need no room code, but still use the STUN server. Only share codes
  with people you trust: a code contains your network address.
- Both servers are third-party services this game does not run. If the signalling
  server is down, use manual codes.
- The tests never touch the real network: they use a fake peer link
  (`tools/tests/browser/coopfix.js`) or a fake WebSocket and RTCPeerConnection
  (`tools/tests/browser/fakenet.js`, with `tools/tests/fakepeer.js` standing in
  for the signalling server) that only record which URLs and STUN servers the
  game asked for.
- **Both players need the same version of the game.** The two sides compare a
  protocol version and a fingerprint of the first floor when they connect (and a
  fingerprint of each new floor). If they differ, co-op stops straight away with
  a message in the lobby ("different version", "different floors") instead of
  letting the two games drift apart.
- The host checks what a guest reports. Range and line-of-sight checks use the
  position the guest reports about itself (the host cannot see the guest's
  screen), but how far that position may move per packet is clamped (a walking
  or sprinting speed plus a burst for a dash or a shove), so it cannot be
  teleported next to a target. A guest's hit reports are limited to
  what the game itself allows the strongest possible build (a per-second damage
  budget and hit rate), must come from within reach and line of sight of the
  enemy, and are otherwise dropped. Wand effects, parries, drops, friendly fire
  and a status riding on a hit are rate-limited and checked the same way: a
  status must be a real weapon proc and no longer than it, a parry never stuns
  a boss, and a dropped item is limited by rate, tier and one-of-a-kind rules. What a guest says it could not carry from a
  container is checked against what the host actually handed out. A container
  does not stay locked if a reply is lost, and a floor change that goes
  missing is resent until the guest confirms it (or co-op stops with a message).
- Still true: a partner is only checked for what the host can see. The host
  cannot see the guest's inventory, so a guest that lies about "my pack is full"
  can still re-loot a container a few times. Also still open: the first
  position a guest reports on a floor is taken as sent; the host cannot see which
  items or wand charges a guest owns, so a dropped item or a wand claim is only
  bounded by rate; and Rage is limited by its cooldown alone (see the "Co-op
  security defects" row in `tools/tests/KNOWN-GAPS.md`).
  Only play with someone you would trust with the game window.

## Verified / not verified

Verified by driving the live page: all five floors and the boss arena build
with no errors at 14–16 draw calls and 23k–56k triangles; room archetypes vary
per floor; the squad propagates a shout to six guards in 0.7 s, holds exactly
two engaged while four circle on distinct flank angles, and lands swings;
`findPath` no longer returns a bad waypoint when a guard already stands on its
goal; bone allocation stays well under the 48 limit (13–15 used); the pause
panel opens with its Settings, Controls and Codex tabs; combat and the death
screen work; two shader programs and two textures as designed.

Three bugs the art pass turned up, all now fixed: the bloom chain produced
nothing at all, because `tBloom` was still bound to `bloomA` from the previous
frame while the bright-pass rendered into it — a feedback loop the driver
answers with black, so the game had shipped with bloom silently dead; emissives
were multiplied by 5.5, which clipped every channel and tonemapped every flame
to flat white; and `render()` rewrote `uBloom` every frame, so the strength set
anywhere else was discarded.

Not verified: a full play-through with mouse and keyboard under pointer lock,
the victory screen, control rebinding, and frame rate on a weak machine. The
preview pane used for testing throttles `requestAnimationFrame` to ~30 fps and
only runs it while painting, so its fps readout means nothing.
