// Dev tuning panel (W13): edit combat numbers live, spawn guards to practise on, copy the values out. Ported from upgrades' js/tune.js.
// Shown while dev mode is on (backtick toggles it; main.js setDev calls tunePanel.show). Press Esc to free the mouse, then click the panel (the game pauses).
// Loads BEFORE main.js: the sections table reads only core data tables (TUNE, ENEMY_TYPES, BOSS_DEFS, ...); main.js names (inv, floor, enemies, ...) are read inside the
// button handlers, at click time. The panel DOM is built the first time it is shown, so with dev off nothing is created.
// Reforged additions: the 'Squad AI' section (TUNE keys upgrades does not have), and the DOM panel sits above the pause screen (z-index 40 > .panel's 30).
const tunePanel = (() => {
  const KEY = 'hh-reforged-tune-1';  // own key (not upgrades'): the section list differs, and a saved array of another length is ignored anyway
  const WEAPON_FIELDS = [['dmg', 1], ['spd', 0.05], ['dur', 0.05], ['hitAt', 0.05], ['reach', 0.1], ['stam', 1], ['sneak', 0.5], ['parryWin', 0.05], ['blockCost', 1]];
  const sections = [
    ['Enemy', TUNE, [['enemyHp', 1], ['enemyDmg', 1], ['floorHpScale', 0.01], ['floorDmgScale', 0.01], ['windup', 0.05], ['enemyCooldown', 0.1], ['enemyAtkSpd', 0.1], ['enemyReach', 0.1], ['chaseSpeed', 0.2], ['patrolSpeed', 0.1], ['enemyTurnAlert', 1], ['patrolWaitMin', 0.5], ['patrolWaitMax', 0.5], ['patrolRestChance', 0.05], ['patrolRestMin', 0.5], ['patrolRestMax', 0.5]]],
    ['Squad AI (Reforged)', TUNE, [['maxEngaged', 1], ['flankRadius', 0.2], ['separation', 0.05], ['searchTime', 1], ['callRadius', 1], ['corpseAlarm', 1], ['memory', 1]]],
    ['Stages', TUNE, [['stageHpScale', 0.05], ['stageDmgScale', 0.05], ['stageBossHp', 0.05], ['stageBossDmg', 0.05], ['finalBossHp', 0.1], ['finalBossDmg', 0.1], ['stageLootDepth', 0.5]]],
    ['Boss', TUNE, [['bossHp', 5], ['bossDmgMul', 0.1], ['bossWake', 1], ['bossSpeed', 0.2], ['bossWindMul', 0.05], ['bossReachMul', 0.05], ['bossAtkSpd', 0.05], ['bossWeaponTier', 1], ['bossLegendary', 0.01]]],
    ['Respawn', TUNE, [['respawnMin', 5], ['respawnSpan', 5], ['respawnMinDist', 1], ['roomCapTiles', 1]]],
    ['Player', TUNE, [['playerAtkSpd', 0.1], ['exhaustedAtkMul', 0.05], ['dashStam', 1], ['dashDist', 0.5], ['dashTime', 0.02], ['dashCd', 0.1], ['dashNoise', 1], ['dashFov', 1], ['walkSpeed', 0.2], ['sprintSpeed', 0.2], ['crouchSpeed', 0.2]]],
    ['Levels and stats (apply on the next point spent)', TUNE, [['lvVigorHp', 1], ['lvStrDmg', 0.01], ['lvEndStam', 1], ['lvEndRegen', 0.01], ['lvAgiAtk', 0.01], ['lvAgiDash', 0.01], ['lvStealthNoise', 0.01], ['lvStealthSense', 0.01], ['lvStealthMin', 0.05], ['dashCharges', 1], ['dashRecharge', 0.5]]],
    ['XP', TUNE, [['xpKill', 1], ['xpFloor', 0.01], ['xpStage', 0.05], ['xpSneak', 0.05], ['xpRespawn', 0.05], ['xpBudget', 5], ['xpBudFloor', 0.05], ['xpBudStage', 0.05], ['xpOverCap', 0.01]]],
    ['Co-op', TUNE, [['coopFF', 0.05], ['coopRevive', 0.5], ['coopReviveHp', 0.05], ['coopXpRange', 1], ['coopStairWait', 1]]],
    ['Zones', ZONE_MUL, [['head', 0.05], ['body', 0.05], ['legs', 0.05]]],
    ['Global', TUNE, [['damageCap', 0.1], ['staminaRegen', 1], ['staminaDelay', 0.1], ['sprintDrain', 1], ['parryRestore', 1], ['blockRefund', 0.05]]],
    ...['cook', 'bandit', 'rat', 'wolf', 'bouncer', 'archer', 'shaman', 'brute', 'scarecrow', 'warden', 'book', 'scholar', 'golem', 'librarian', 'skeleton', 'puffer', 'fungbrute', 'mguard', 'boar', 'thief', 'captain', 'cultist', 'wisp', 'iceknight', 'jaguar', 'dartgoblin', 'strangler', 'tribal', 'mimic', 'bomber', 'miniboss', 'wanted', 'sackthief'].map(k => [k, ENEMY_TYPES[k], [['hpMul', 0.05], ['dmgMul', 0.05], ['speed', 0.05], ['reach', 0.05], ['windMul', 0.05], ['cdMul', 0.05], ['vis', 0.05], ['hear', 0.05], ['smell', 0.5]]]),
    ...['scarecrow', 'mushroom', 'lich', 'giant', 'werewolf', 'innkeeper', 'warlord', 'dragon'].flatMap(id => {   // the Orchard, Cellar, Library, Chapel, Jungle, Tavern and Market bosses and the final dragon (js/boss.js BOSS_DEFS): their stats, then one section per move (only the numbers that exist)
      const d = BOSS_DEFS[id], st = { wind: 0.05, dmg: 0.05, r: 0.1, reach: 0.1, len: 0.5, width: 0.1, n: 1, spread: 1, arc: 5, speed: 1, minD: 0.5, maxD: 0.5, cd: 0.5, rec: 0.1, knock: 0.5, blockTake: 0.05, statusDur: 0.5, gap: 0.1, off: 5, behind: 0.1, dur: 0.05, h: 0.1, spin: 0.1, ticks: 1, selfStun: 0.1, splash: 0.1, sweep: 5, tick: 0.05, flight: 0.05, exit: 1, low: 0.1, hitAlt: 0.1 };
      return [[d.name, d, [['hpMul', 0.05], ['dmgMul', 0.05], ['speedMul', 0.05], ['scale', 0.05], ['r', 0.05]].filter(([k]) => typeof d[k] === 'number')],   // (Reforged: scale / r are null on some bosses, e.g. the Warlord: no number, no row)
        ...(d.fly ? [[d.name + ': flight', d.fly, [['alt', 0.1], ['bob', 0.1], ['speed', 0.5], ['early', 0.01]]]] : []),   // the dragon's orbit height and speed, and the share of its health that sends it back up
        ...d.moves.map(mv => [d.name + ': ' + mv.name + (mv.chain ? ' (chained)' : ''), mv, Object.keys(st).filter(k => typeof mv[k] === 'number').map(k => [k, st[k]])])];
    }),
    ['tavern water', THEME_BY_NAME['The Sunken Tavern'].mechanic.TUNE, [['slow', 0.05], ['splash', 0.5], ['splashRun', 0.5], ['enemySlow', 0.05]]],
    ['market crowd', THEME_BY_NAME['The Goblin Market'].mechanic.TUNE, [['blend', 0.05], ['din', 0.05], ['watchR', 0.5], ['watchAware', 0.05]]],
    ['final chamber runes', THEME_BY_NAME['The Final Chamber'].mechanic.TUNE, [['flareEvery', 0.5], ['flareLen', 0.1], ['flareWarn', 0.1], ['flareR', 0.5], ['flareSeen', 0.05]]],
    ['orchard moonlight', THEME_BY_NAME['The Moonlit Orchard'].mechanic.TUNE, [['moon', 0.05], ['shade', 0.05]]],
    ['jungle brush', THEME_BY_NAME['The Overgrown Ruin'].mechanic.TUNE, [['stealth', 0.05], ['stealthCrouch', 0.05], ['rustle', 0.5], ['fade', 0.05]]],
    ['frozen ice and prints', THEME_BY_NAME['The Frozen Chapel'].mechanic.TUNE, [['slip', 0.1], ['carry', 0.1], ['printAge', 1], ['printSusp', 0.05], ['printGap', 0.1], ['printSight', 0.5], ['wind', 0.05]]],
    ['cellar spores and dark', THEME_BY_NAME['The Mushroom Cellar'].mechanic.TUNE, [['glow', 0.05], ['dark', 0.05], ['darkFoot', 0.05], ['cloudDur', 0.5], ['cloudR', 0.5], ['cloudDaze', 0.5], ['puffDur', 0.5], ['puffR', 0.5], ['puffDaze', 0.5]]],
    ['library moving shelves', THEME_BY_NAME['The Clockwork Library'].mechanic.TUNE, [['shelfMin', 1], ['shelfMax', 1], ['shelfEvery', 0.5], ['shelfSlide', 0.1], ['shelfRing', 0.5], ['shelfPush', 0.1]]],
    ['hitboxes', HIT, [['meleeTop', 0.05], ['meleeTopPerM', 0.05], ['meleeBottom', 0.05], ['rangedTop', 0.05], ['rangedBottom', 0.05], ['legsFrac', 0.05], ['legsPitchDeg', 1], ['floatBelow', 0.05], ['floatAbove', 0.05], ['reachRadius', 0.05]]],
    ['hunger', HUNGER, [['drainPerSec', 0.005], ['sprintMul', 0.1], ['fightMul', 0.1], ['idleMul', 0.1], ['hungryAt', 1], ['weakAt', 1], ['regenHungry', 0.05], ['regenWeak', 0.05], ['regenHp', 0.01], ['hpHungry', 0.05], ['hpWeak', 0.05], ['maxStamWeak', 0.05], ['growlHungry', 0.5], ['growlWeak', 0.5], ['growlEvery', 1], ['starveEvery', 0.5]]],
    ['bomb', BOMB, [['fuse', 0.1], ['warn', 0.1], ['trigger', 0.1], ['radius', 0.1], ['dmg', 1], ['falloff', 0.05], ['noise', 1], ['dropDelay', 0.1], ['chain', 0.1], ['fx', 0.05]]],
    ['lockpick', LOCKPICK, [['time', 0.5], ['noise', 1], ['breakChance', 0.05], ['drop', 0.01], ['corpseDrop', 0.05]]],
    ['locked chest', LOCKED, [['hits', 1], ['maceHits', 1], ['noise', 1], ['potionBreak', 0.05], ['gradeUp', 1]]],
    ['trapped chest', TRAP, [['dart', 1], ['bleed', 0.5], ['gasRadius', 0.5], ['gasDaze', 0.5], ['gasSlow', 0.5], ['alarmNoise', 1], ['disarmMul', 0.5], ['fx', 0.1]]],
    ['quest rolls', QUESTS.roll, [['none', 1], ['one', 1], ['two', 1], ['floorMin', 1], ['floorMax', 1]]],
    ['mini-boss reward', QUESTS.miniboss, [['minTier', 1], ['goldMin', 1], ['goldMax', 1], ['goldPerFloor', 1], ['potion', 0.05]]],
    ['wanted guard reward', QUESTS.wanted, [['potionShare', 0.05], ['potionN', 1], ['gearMinTier', 1]]],
    ['sack thief', QUESTS.thief, [['goldMin', 1], ['goldMax', 1], ['goldPerFloor', 1], ['minTier', 1], ['think', 0.1], ['escapeDist', 0.1], ['stairsBonus', 1], ['keep', 1], ['giveUp', 0.5]]],
    ['prisoner rescue', QUESTS.prisoner, [['gearWeight', 0.5], ['potionWeight', 0.5], ['goldWeight', 0.5], ['gearMinTier', 1], ['potionN', 1], ['goldMin', 1], ['goldMax', 1], ['goldPerFloor', 1], ['speed', 0.1], ['think', 0.1], ['wait', 0.1]]],
    ['ally recruit', QUESTS.ally, [['potionShare', 0.05], ['goldBase', 5], ['goldPerFloor', 5], ['healAmt', 5], ['healR', 0.5], ['followMin', 0.1], ['followMax', 0.1], ['speed', 0.1], ['catchUp', 0.1], ['noise', 0.5], ['think', 0.1], ['seeR', 0.5], ['foeR', 0.5], ['leash', 1], ['bringR', 0.5], ['rewardGearShare', 0.05], ['gearMinTier', 1], ['goldMin', 1], ['goldMax', 1], ['rewardGoldPerFloor', 1]]],
    ['shrine bargain', QUESTS.shrine, [['priceHp', 0.5], ['priceGear', 0.5], ['pricePotions', 0.5], ['boonWeapon', 0.5], ['boonStamina', 0.5], ['boonTreasure', 0.5], ['hpLoss', 1], ['minMaxHp', 5], ['stamBonus', 0.05], ['weaponMinTier', 1], ['weaponMaxTier', 1]]],
    ['mimic', MIMIC, [['springWind', 0.05], ['springReach', 0.1]]],
    ['archer shots', ENEMY_TYPES.archer.ranged, [['min', 0.5], ['max', 0.5], ['wind', 0.05], ['cd', 0.1], ['speed', 1]]],
    ['shaman', ENEMY_TYPES.shaman.ranged, [['min', 0.5], ['max', 0.5], ['wind', 0.05], ['cd', 0.1], ['speed', 1], ['healAt', 0.05], ['healAmt', 1], ['healCd', 0.5]]],
    ['slow', STATUS.slow, [['dur', 0.5], ['move', 0.05]]],
    ['cripple', STATUS.cripple, [['dur', 0.5], ['move', 0.05], ['bleed', 0.5], ['immune', 0.5]]],
    ['bleed', STATUS.bleed, [['dur', 0.5], ['dps', 0.5]]],
    ['stun', STATUS.stun, [['dur', 0.1], ['immune', 0.5]]],
    ['daze', STATUS.daze, [['dur', 0.5], ['drain', 1]]],
    ...['sword', 'dagger', 'mace'].map(w => [w, WSTATS[w], WEAPON_FIELDS]),
    ['wands', WAND, [['stam', 1], ['cd', 0.1], ['speed', 1], ['range', 1], ['rechargeGain', 1], ['rechargeFull', 0.05], ['burnChance', 0.05], ['freezeChance', 0.05]]],
    ['rage', RAGE, [['charges', 1], ['radius', 1], ['dur', 1], ['noise', 1], ['cd', 0.5]]],
    ['bow', WSTATS.bow, [['dmg', 1], ['draw', 0.05], ['stam', 1], ['noise', 1], ['sneak', 0.5]]],
    ['arrows', BOW, [['speedMin', 1], ['speedMax', 1], ['gravity', 0.5], ['minDraw', 0.05], ['recoverWorld', 0.05], ['recoverHit', 0.05], ['impactNoise', 1]]],
    ['shield', SHIELD, [['cost', 1], ['parryWin', 0.05], ['legsTake', 0.05], ['legsCost', 0.05], ['bashStam', 1], ['bashCd', 0.1], ['bashStun', 0.1], ['bashDmg', 1], ['bashReach', 0.1], ['bashPush', 0.1]]],
  ];
  const nums = o => { const r = {}; for (const k in o) if (typeof o[k] === 'number') r[k] = o[k]; return r; };   // a boss def holds arrays and objects too: save and restore only its numbers
  const defaults = JSON.stringify(sections.map(s => nums(s[1])));

  const read = () => sections.map(s => nums(s[1]));
  const apply = saved => saved.forEach((vals, i) => Object.assign(sections[i][1], vals));
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.length === sections.length) apply(s); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(read())); } catch (e) {} };
  const reset = () => { apply(JSON.parse(defaults)); save(); if (root) build(); };

  let root = null, fold = false;
  try { fold = localStorage.getItem(KEY + ':fold') === '1'; } catch (e) {}
  // Styling lives in index.html (#tune ...). The header folds the panel up to its title bar (click, Enter or Space); the fold is remembered.
  function build() {
    if (!root) {
      root = document.createElement('div'); root.id = 'tune';
      root.style.zIndex = '40'; root.style.display = 'none';
      document.body.appendChild(root);
    }
    root.innerHTML = '';
    root.classList.toggle('fold', fold);
    const head = document.createElement('div');
    head.className = 'th'; head.textContent = 'Combat tuning (live)';
    head.tabIndex = 0; head.setAttribute('role', 'button'); head.setAttribute('aria-expanded', String(!fold)); head.title = 'Click to fold or unfold';
    const toggle = () => { fold = !fold; root.classList.toggle('fold', fold); head.setAttribute('aria-expanded', String(!fold)); try { localStorage.setItem(KEY + ':fold', fold ? '1' : '0'); } catch (e) {} };
    head.onclick = toggle;
    head.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggle(); } };   // (Enter and Space here must not fire game keys)
    root.appendChild(head);
    const bodyEl = document.createElement('div'); bodyEl.className = 'tb'; root.appendChild(bodyEl);
    const btns = document.createElement('div');
    btns.className = 'tbtns';
    const mk = (label, fn) => {
      const b = document.createElement('button'); b.textContent = label;
      b.onclick = fn; btns.appendChild(b);
    };
    mk('Guard: back turned', () => spawnGuard('back'));
    mk('Guard: facing you', () => spawnGuard('front'));
    mk('Guard: alerted', () => spawnGuard('alerted'));
    mk('Hunger: empty', () => { hunger.v = 0; });
    mk('Hunger: half', () => { hunger.v = 45; });
    mk('Hunger: full', () => { hunger.v = 100; });
    mk('Clear guards', clearGuards);
    mk('Refill', () => { inv.hp = inv.maxHp; cb.stamina = STAMINA_MAX; });
    mk('Give gear', () => { const r = makeRng((Math.random() * 4294967296) >>> 0); flash('Got ' + (inv.add(rollEquipment(floorNum, r, { boost: 1 })) || 'nothing (pack full)')); });
    mk('Give arrows', () => { inv.arrows = QUIVER_MAX; });
    mk('Give potions', () => { Object.keys(POTIONS).forEach(k => inv.add({ type: 'potion', kind: k, n: 1 })); });
    mk('Give keys', () => { floor.doors.forEach(d => { if (!inv.has('key', d.lock)) inv.add({ type: 'key', lock: d.lock, label: d.keyLabel }); }); });
    mk('Spawn guard now', () => { respawnQ.push(0); });
    mk('Floor down', () => { if (floorNum < MAX_FLOOR && stageNum !== FINAL_STAGE) startFloor(floorNum + 1); else flash('Already on the last floor of this stage'); });
    mk('Floor up', () => { if (floorNum > 1) startFloor(floorNum - 1); else flash('Already on floor 1'); });
    mk('Stage down', () => { if (stageNum < FINAL_STAGE) enterStage(stageNum + 1); else flash('Already on the final stage'); });
    mk('Stage up', () => { if (stageNum > 1) enterStage(stageNum - 1); else flash('Already on stage 1'); });
    mk('Test hit', () => damage(10));
    mk('Copy values', copyValues);
    mk('Reset', reset);
    bodyEl.appendChild(btns);
    bodyEl.appendChild(spawnBox());
    for (const [name, obj, fields] of sections) {
      const h = document.createElement('div');
      h.textContent = name; h.className = 'tsec';
      bodyEl.appendChild(h);
      for (const [key, step] of fields) {
        const row = document.createElement('label');
        row.append(key);
        const inp = document.createElement('input');
        inp.type = 'number'; inp.step = step; inp.value = obj[key];
        inp.oninput = () => { const v = parseFloat(inp.value); if (!isNaN(v)) { obj[key] = v; save(); } };
        inp.onkeydown = inp.onkeyup = e => e.stopPropagation();   // typing must not fire game keys
        row.appendChild(inp); bodyEl.appendChild(row);
      }
    }
  }
  // Item spawner: pick any weapon, armor piece or potion, a tier, a count, and drop it in the pack.
  function spawnOptions() {
    const opts = [];   // [label, descriptor builder taking (tier)]
    for (const b of ['dagger', 'sword', 'mace', 'bow']) opts.push([WEAPON_NAMES[b], t => ({ type: 'weapon', base: b, tier: t })]);
    opts.push(['Shield', t => ({ type: 'shield', tier: t })], ["Ian's Hog (Legendary)", () => ({ type: 'weapon', base: 'spear', tier: 4 })], ["AK's Dumbass (Legendary)", () => ({ type: 'armor', slot: 'helmet', cls: 0, tier: 4, unique: 'dunce' })]);
    for (const k of Object.keys(WANDS)) opts.push([WANDS[k].name, () => ({ type: 'wand', kind: k })]);
    opts.push(['Lockpick', () => ({ type: 'lockpick' })], ['Recharge Wand', () => ({ type: 'rechargewand' })], ['Grand Recharge Wand', () => ({ type: 'rechargewand', full: true })], ["Hanahan's Rage", () => ({ type: 'rage' })]);
    for (const s of ARMOR_SLOTS) ARMOR_NAMES[s].forEach((n, cls) => opts.push([n, t => ({ type: 'armor', slot: s, cls, tier: t })]));
    for (const k of Object.keys(POTIONS)) opts.push([POTIONS[k].name, () => ({ type: 'potion', kind: k })]);
    for (const k of Object.keys(FOOD)) opts.push([FOOD[k].name, () => ({ type: 'food', kind: k })]);
    return opts;
  }
  function spawnBox() {
    const opts = spawnOptions();
    const box = document.createElement('div');
    box.className = 'spawn';
    const mkSel = (items) => {
      const s = document.createElement('select');
      items.forEach((t, i) => s.add(new Option(t, i)));
      s.onkeydown = s.onkeyup = e => e.stopPropagation(); return s;
    };
    const item = mkSel(opts.map(o => o[0])), tier = mkSel(TIERS.map(t => t.name));
    const qty = document.createElement('input'); qty.type = 'number'; qty.min = 1; qty.value = 1;
    qty.onkeydown = qty.onkeyup = e => e.stopPropagation();
    const go = document.createElement('button'); go.textContent = 'Spawn into pack';
    go.onclick = () => {
      const [label, build] = opts[item.value], got = [];
      for (let i = Math.max(1, parseInt(qty.value) || 1); i > 0; i--) { const t = inv.add(build(+tier.value)); if (!t) { got.push('(pack full)'); break; } got.push(t); }
      flash('Spawned ' + got.join(', '));
    };
    const row = document.createElement('div'); row.className = 'r';
    row.append(tier, 'x', qty);
    const sl = document.createElement('div'); sl.className = 'sl'; sl.textContent = 'Spawn item';
    box.append(sl, item, row, go);
    return box;
  }

  function copyValues() {
    const lines = sections.map(([name, obj]) => `${name}: ${JSON.stringify(obj)}`).join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(lines) : Promise.reject()).then(
      () => flash('Tuning values copied'), () => { prompt('Copy these values:', lines); });
  }

  function clearGuards() {
    for (const e of enemies) stage.scene.remove(e.mesh);
    squad.corpses.length = 0;
    dropClear();                                                                     // and the loot on the floor
    enemies.length = 0;                                                              // in place: Enemy.all is the same array
  }

  // Place a guard 3 to 6 m ahead on open floor. 'back' faces away from you (sneak practice),
  // 'front' faces you (detection and parry practice), 'alerted' starts the fight at once.
  function spawnGuard(mode) {
    const dx = -Math.sin(player.yaw), dz = -Math.cos(player.yaw);
    for (let d = 6; d >= 2.5; d -= 0.5) {
      const px = player.x + dx * d, pz = player.z + dz * d;
      if (player.blocked(floor, px, pz) || !hasLOS(floor, player.x, player.z, px, pz)) continue;
      const tx = Math.floor(px / TILE), ty = Math.floor(pz / TILE);
      if (tx === floor.stairs.x && ty === floor.stairs.y) continue;
      const e = new Enemy({ x: tx, y: ty, route: [{ x: tx, y: ty }, { x: tx, y: ty }], seed: (Math.random() * 4294967296) >>> 0 }, floor, stage, theme, squad);
      e.x = px; e.z = pz; e.wait = 1e9;
      e.yaw = mode === 'back' ? player.yaw : Math.atan2(-(player.x - px), -(player.z - pz));
      if (mode === 'alerted') { e.belief = { x: player.x, z: player.z }; e.set('alert'); }
      stage.scene.add(e.mesh); enemies.push(e); e.sync(0);
      return e;
    }
    flash('No open floor ahead to spawn a guard');
  }

  return {
    show(on) { if (on && !root) build(); if (root) root.style.display = on ? 'block' : 'none'; },
    sections, defaults, read, apply, save, reset, build, spawnGuard, clearGuards, spawnOptions, KEY,
    get root() { return root; },
  };
})();