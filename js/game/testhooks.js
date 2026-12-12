// ============================================================================
//  TEST HOOKS: window.HH, a small API for headless and scripted runs.
//  Pair it with ?norender=1 (no WebGL, rAF loop off) and drive time with HH.step.
//
//  Everything here runs at CALL time. Nothing at the top level reads main.js,
//  which loads after this file; main.js's `const`/`let` globals are reachable
//  from these functions (same global lexical scope) but are not window props, so
//  they are exposed through the getters below. `window.game` is the DOM canvas.
// ============================================================================
(function () {
  let clock = null;                       // synthetic time, ms. Starts at main.js's own `last` on the first step.

  // Advance the simulation n frames of dt seconds each through the real frameBody.
  // frameBody clamps dt to 0.05 s (and 0.1 s for the player), so keep dt <= 0.05 for exact time.
  function step(dt = 1 / 60, n = 1) {
    if (clock === null || last > clock) clock = last;
    for (let i = 0; i < n; i++) { clock += dt * 1000; frameBody(clock); }
    return n;
  }

  // Begin the run: the same effect as pressing Descend, minus pointer lock.
  function play() {
    state = 'play'; session.started = true;
    el('start').classList.remove('on'); el('pause').classList.remove('on');
  }

  // Throw away every cached floor and the live one. Disposal only, nothing is deleted from disk.
  function dropAll() {
    if (world && !Object.values(stageCaches).some(c => c[floorNum] && c[floorNum].world === world)) { disposeWorld(world); disposeEnemies(enemies); }
    for (const k of Object.keys(stageCaches)) {
      for (const n of Object.keys(stageCaches[k])) { disposeWorld(stageCaches[k][n].world); disposeEnemies(stageCaches[k][n].enemies); }
      delete stageCaches[k];
    }
    world = null; enemies = []; floor = null;
  }

  // A fresh run from `seed`: new stage themes and plan, fresh player/inventory/progress/hunger/statuses, floor 1, state 'play'.
  // Not reset: TUNE, settings, Math.random (see seedRandom), the journal/codex.
  function startRun(seed = runSeed) {
    seed = seed >>> 0;
    dropAll();
    stageCaches[1] = {}; floorCache = stageCaches[1];
    runSeed = seed; stageThemes = themesFor(seed);
    stageNum = 1; theme = stageThemes[0];
    stage.setTheme(theme.key); Sfx.setTheme(theme.key);
    planStage(1);
    for (const k of Object.keys(bossDead)) delete bossDead[k];
    for (const k of Object.keys(prisonerRuns)) delete prisonerRuns[k];
    prisonerRun = null; prisonerWalk = null; allyReset();
    Object.assign(inv, new Inventory()); Object.assign(prog, new Progress());
    Object.assign(hunger, new Hunger()); Object.assign(pst, new Statuses());
    const onStep = player.onStep; Object.assign(player, new Player()); player.onStep = onStep;
    derive(prog, TUNE, PD); STAMINA_MAX = PD.stamMax;
    Object.assign(cb, { stamina: STAMINA_MAX, delay: 0, atk: null, press: false, want: false, block: false, blockT: 0, canSprint: true,
      draw: null, eat: null, zap: null, bashCd: 0, bash: 0, bashSlow: false, rageCd: 0, limpMsg: 0, exhT: 0, dashReq: false, dashCd: 0, iframe: 0, dash: { n: PD.dashMax, t: 0 } });
    gameT = 0; knock.m = 0; search = null; inSafe = false; pending.length = 0; rings.length = 0; stonesInFlight.length = 0;
    gameRng = makeRng(seed);
    startFloor(1);
    play();
    return runSeed;
  }

  // Look a theme up by key ('cellar'), name ('The Mushroom Cellar') or boss id.
  const findTheme = t => typeof t === 'object' ? t : [...THEMES, FINAL_THEME].find(x => x.key === t || x.name === t || x.id === t);

  // Put the player on a fresh floor `f` of stage `s`. opts.theme forces that stage's theme (stages 1-4 only).
  // The target floor is generated new (like a dev jump), earlier floors of that stage are not built.
  function goToFloor(s, f = 1, opts = {}) {
    if (s < 1 || s > FINAL_STAGE) throw new Error('stage 1..' + FINAL_STAGE);
    if (opts.theme) {
      const t = findTheme(opts.theme);
      if (!t) throw new Error('unknown theme ' + opts.theme);
      if (s < FINAL_STAGE) stageThemes[s - 1] = t;
    }
    if (state !== 'play') play();
    if (s !== stageNum) { enterStage(s); if (f > 1) startFloor(f); }
    else {
      if (opts.theme) { theme = themeOfStage(s); stage.setTheme(theme.key); Sfx.setTheme(theme.key); }
      startFloor(s === FINAL_STAGE ? 1 : f);
    }
    return { stage: stageNum, floor: floorNum, theme: theme.key };
  }

  // Spawn one enemy `d` metres ahead of the player. opts: { alert, away, seed }. Returns the Enemy.
  function spawnEnemy(type, d = 6, opts = {}) {
    const x = player.x - Math.sin(player.yaw) * d, z = player.z - Math.cos(player.yaw) * d;
    const tx = Math.floor(x / TILE), ty = Math.floor(z / TILE);
    const e = new Enemy({ x: tx, y: ty, route: [{ x: tx, y: ty }], seed: opts.seed || 12345, type }, floor, stage, theme, squad);
    e.x = x; e.z = z;
    e.yaw = opts.away ? player.yaw : player.yaw + Math.PI;
    enemies.push(e); stage.scene.add(e.mesh); e.sync(0);
    if (opts.alert) { e.belief = { x: player.x, z: player.z }; e.set('alert'); }
    return e;
  }
  function clearEnemies() {
    for (const e of enemies) stage.scene.remove(e.mesh);
    enemies.length = 0;                   // in place: Enemy.all is the same array
  }

  // Replace Math.random with a seeded stream (a few rolls still use it; respawns use the seeded gameRng). Call with no arg to restore.
  const realRandom = Math.random;
  function seedRandom(seed) { Math.random = seed === undefined ? realRandom : makeRng(seed >>> 0); }

  window.HH = {
    step, startRun, goToFloor, spawnEnemy, clearEnemies, seedRandom, play,
    // live state (accessors, so a floor change or startRun is always visible)
    get floor() { return floor; },        get world() { return world; },
    get enemies() { return enemies; },    get propObjs() { return propObjs; },
    get explored() { return explored; },  get stairBox() { return stairBox; },    get upBox() { return upBox; },
    get player() { return player; },      get inv() { return inv; },
    get cb() { return cb; },              get pst() { return pst; },
    get prog() { return prog; },          get progress() { return prog; },
    get PD() { return PD; },              get hunger() { return hunger; },
    get squad() { return squad; },        get stage() { return stage; },
    get TUNE() { return TUNE; },
    get assist() { return assist; },       get qctl() { return qctl; },     get assistFx() { return assistFx; },   get noise() { return NOISE; },   get hear() { return HEAR; },
    updateAssist: (pulse = 0, dt = 1 / 60) => updateAssist(pulse, dt),   qualityTick: g => qualityTick(g),   qualitySync: r => qualitySync(r),   settings,
    get respawnQ() { return respawnQ; },  get baseGuards() { return baseGuards; },   updateRespawn: dt => updateRespawn(dt),
    get runSeed() { return runSeed; },    get stageNum() { return stageNum; },
    get floorNum() { return floorNum; },  get theme() { return theme; },
    get stageThemes() { return stageThemes; },
    get stageCaches() { return stageCaches; },
    patchAt: (x, z) => patchAt(x, z), get patches() { return patchGrid(floor); },
    get state() { return state; },        set state(v) { state = v; },
    get norender() { return NORENDER; },
    // escape hatch for any other script-scope name: HH.get('bossDead'), HH.eval('floorCache')
    // Only with ?norender=1 or ?dev (checked at call time: main.js defines both after this file loads); on a plain page these are not there, so a script that can reach
    // window.HH cannot run arbitrary code through it.
    get eval() { return hooksOpen() ? expr => (0, eval)(expr) : undefined; },
    get get() { return hooksOpen() ? name => (0, eval)(name) : undefined; },
  };
  function hooksOpen() { return NORENDER || new URLSearchParams(location.search).has('dev'); }
})();
