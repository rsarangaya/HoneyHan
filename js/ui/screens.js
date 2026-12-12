// ============================================================================
//  SCREENS: start, pause (controls / settings / codex) and the pack.
//  All of it is plain DOM over the canvas, so it costs the renderer nothing.
// ============================================================================

const Screens = (() => {
  const pausePanel = el('pause'), invPanel = el('inv'), startPanel = el('start');
  let tab = 'settings', gtab = 'items', listening = null, note = '', lastAssign = 0, openedAt = 0;
  let sel = null, invNote = '', invTab = 'pack';

  // ---- start screen key summary ----------------------------------------
  function startKeys() {
    const show = [['forward', 'Move'], ['sprint', 'Sprint'], ['crouch', 'Crouch'], ['lean', 'Lean'],
                  ['interact', 'Interact'], ['attack', 'Attack'], ['block', 'Block / parry'], ['inventory', 'Pack']];
    el('startKeys').innerHTML = show.map(([k, label]) =>
      `<div><span>${label}</span><b>${k === 'forward' ? 'WASD' : keyName(KEYS[k])}</b></div>`).join('');
  }

  // ---- codex -------------------------------------------------------------
  // The words are upgrades' (js/menu.js), card for card; tools/tests/browser/codex.parity.test.js compares them. A few cards sit under Reforged's own key (listed with
  // reasons in that test). allCards() is the test hook: every card as data, discovered or not.
  let collect = null;
  const card = (key, name, color, lines) => { if (collect) collect.push({ key, name, color, lines }); return discovered.has(key)
    ? `<div class="card"><div class="nm" style="color:${color || '#efe6d2'}">${name}</div><ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul></div>`
    : `<div class="card locked"><div class="nm">???</div><ul><li>Not discovered yet.</li></ul></div>`; };
  const open = (name, color, lines) => { if (collect) collect.push({ key: 'open:' + name, name, color, lines }); return `<div class="card"><div class="nm" style="color:${color}">${name}</div><ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul></div>`; };   // always known

  function itemCards() {
    const out = [];
    out.push(open('Noise symbol', '#e8d878', ['The small sound-wave symbol under the hunger bar shows whether enemies can hear you: dark when silent (standing still or creeping crouched), then one, two or three lit arcs as you walk, sprint or fight.', 'It follows the real noise: heavy armor, the Library hush and loud actions raise it. Crouch and stand still to go dark.']));
    out.push(open('Easy assists', '#7ad8ff', ['Choose Easy (assists) on the welcome screen or in the Options tab. It changes nothing about damage or enemy senses; it only unlocks two toggles.', 'Show enemy vision zones: a coloured fan on the floor in front of each living enemy within 25 m (yellow unaware, orange suspicious, red alerted), as far as it really sees you right now.', 'Show hearing range: a blue ring round you, how far a normal walking step is heard. Crouching and creeping carry much less; sprinting more.']));
    out.push(open('Dash', '#7fd8ff', [`Press ${keyName(KEYS.dash)} (rebind it in Controls) to dash about ${TUNE.dashDist} m in the direction you are moving (forward when standing still). It costs ${TUNE.dashStam} stamina and needs ${TUNE.dashCd} s to recover (the thin bar under the stamina bar shows it). It is loud (${TUNE.dashNoise} m), gives no protection while you slide, and stops at walls, doors, props and guards.`, 'Use it to close the gap on archers and casters. You cannot dash while stunned, dazed, eating, drawing a bow or being knocked back.']));
    out.push(open('Exhaustion', '#e0883a', ['With less stamina than an attack costs you can still attack, but very slowly (a swing, bow draw or shield bash takes 2.5 times as long). Stamina never drops below zero and it only starts to refill after a short pause. The bar flashes red and EXHAUSTED shows when you try something tired. Blocking needs some stamina left, and a guard that breaks is still broken.']));
    out.push(card('item:gold', 'Gold', '#e8c860', ['Money. Spend it at the goblin merchant, who sets up shop on one floor from 1 to 4. He also buys your spare gear.']));
    out.push(card('item:arrows', 'Arrows', '#c8c8c8', ['Ammo for the bow. One per shot, up to 25 in the quiver. Arrows that miss often lie where they landed: walk over one to pick it up again.']));
    out.push(card('item:stones', 'Throwing Stones', '#b8b2a4', [   // Reforged only: upgrades has no thrown stones
      'Press the interact key with nothing in front of you to throw one where you are looking.',
      'It lands with a clatter. Guards who hear it walk over to look, and they will not look twice at the same spot.',
      'The single cheapest way to move a sentry off a door.']));
    out.push(card('item:key', 'Keys', '#e8c860', ['Open a locked room (armory, vault or brewery) on the same floor. Each key hides in a chest. Hold the interact key at the door.']));
    out.push(card('item:chest', 'Chests', '#e8c860', CHEST_NAMES.map((n, i) => `${n} (${TIERS[i].name} colour on the minimap): ${CHEST_BLURB[i]}`).concat('Deeper floors have better chests more often. Better chests take a little longer to open and are a little louder.')));
    out.push(card('item:lockpick', 'Lockpick', '#c8ccd4', [`Picks a locked chest: hold the interact key for about ${LOCKPICK.time} s. It is quiet (${LOCKPICK.noise} m), but each attempt has a ${Math.round(LOCKPICK.breakChance * 100)}% chance to snap the pick.`, `Found in barrels and rubble (about ${Math.round(LOCKPICK.drop * 100)}%), dropped by bandits and thieves (about ${Math.round(LOCKPICK.corpseDrop * 100)}%), and sold by the goblin merchant for ${OTHER_PRICE.lockpick} gold.`]));
    out.push(card('chest:locked', 'Locked chests', '#e8c860', [`A brass padlock hangs on the chest. Its loot is one grade better. Pick it with a lockpick, or smash it: ${LOCKED.hits} weapon hits (a mace needs ${LOCKED.maceHits}), very loud (${LOCKED.noise} m each hit), and each potion inside has a ${Math.round(LOCKED.potionBreak * 100)}% chance to break.`]));
    out.push(card('chest:trap', 'Trapped chests', '#e8c860', ["From floor 2, some chests are trapped. Look for a hair-thin glinting wire at the chest's foot.", `Opening one normally sets it off: a dart (${TRAP.dart} damage and bleed), a gas cloud (${TRAP.gasRadius} m, daze and slow, enemies too) or an alarm bell (${TRAP.alarmNoise} m). Search while crouched to disarm it instead: it takes ${TRAP.disarmMul}x as long and makes no sound.`]));
    out.push(card('item:altar', 'Altars', '#ffd070', ['A plain altar (gold candles, a red runner) lets you kneel once (hold E): a small blessing heals 12 HP. If you are unhurt nothing is used up, so come back when you are. The shrine altar is different: it has a floating violet orb, and kneeling there offers a bargain (a price for a boon) that you may decline.']));
    out.push(card('quest:lair', 'Locked mini-boss room', '#ff9a6a', ['On floors 2 to 4 a floor may hold a locked lair with one named mini-boss inside. Its key is in a chest on the same floor (like the armory, vault and brewery keys).', 'Optional, and skipping it costs nothing. The mini-boss has about three times the health of a guard, hits one and a half times as hard, is an elite (not staggered by ordinary hits, no dagger instakill) and carries a floating name.', 'It always drops a Rare or better piece of equipment and a purse of gold, richer on deeper floors.']));
    out.push(card('quest:wanted', 'Wanted guard', '#ffd23a', ['On floors 2 to 4 a hooded goblin defector may stand in the start room. Hold the interact key to talk: it names an elite guard and the room it patrols. Defectors cannot be hurt and guards ignore them.', 'Kill the named guard any way you like (about twice a guard\'s health, 1.3 times its damage, plate armor, no dagger instakill) and talk to the defector again for the reward: a good potion or a Rare or better piece of gear. You can claim it even if you never talked first.', 'Optional. Skipping it costs nothing, but the reward is lost.']));
    out.push(card('quest:thief', 'Sneak thief chase', '#ff9a6a', [`On floors 2 to 4 a thief goblin with a loot sack may wander the floor. The sack holds ${QUESTS.thief.goldMin} to ${QUESTS.thief.goldMax} gold (plus ${QUESTS.thief.goldPerFloor} per floor) and one Uncommon or better item.`, 'It never fights and never steals from you. When it spots you it runs about 20% faster than your sprint, away from you, and cowers if you corner it in a dead end. Stab it unaware (the clean way), shoot it, or run it down: any kill drops the sack on the floor where it falls.', 'If it reaches the stairs while running it escapes and the sack is lost.']));
    out.push(card('quest:prisoner', 'Prisoner rescue', '#9ad8ff', ['On floors 2 to 4 a small locked cell may hold a captive goblin, watched by one extra guard patrolling its approach. The cell key hangs on the belt of another guard (kill or sneak-kill it for the key) or, failing that, lies in a chest on the floor.', 'Unlock the door and the prisoner thanks you, walks to the stairs and slips away. It cannot be hurt and guards ignore it.', `After the boss, the prisoner waits in the safe room. Hold the interact key to receive its reward: a Rare or better piece of gear (scaled by the floor you freed it on), two potions, or ${QUESTS.prisoner.goldMin} to ${QUESTS.prisoner.goldMax} gold (plus ${QUESTS.prisoner.goldPerFloor} per floor).`]));
    out.push(card('quest:ally', 'Ally recruit', '#7ad8ff', ['On floors 2 to 4 a wounded adventurer or goblin defector may sit in an ordinary room. Hold the interact key on it: it asks for a Healing Potion from your pack, or for gold (' + QUESTS.ally.goldBase + ' plus ' + QUESTS.ally.goldPerFloor + ' per floor). Pay and it joins you. At most one per stage, and never on a floor with a prisoner.', 'It follows 2 to 4 m behind and fights enemies that are alerted to you (about 1.5 times a guard\'s health, random gear). It never starts a fight with unaware guards, and holds back and stays quiet while you crouch. It makes walking noise and can be seen, so guards may notice it and fight it, and Hanahan\'s Rage can turn guards on it. Hold E on it to make it wait or follow.', `A Healing Potion you drink within ${QUESTS.ally.healR} m heals it too (+${QUESTS.ally.healAmt}); nothing else does. It comes down the stairs if it is within ${QUESTS.ally.bringR} m, otherwise it waits on its floor. If it dies it drops its gear. After the boss it rests in the safe room: hold E for a thank-you (Rare or better gear, or gold) and it leaves.`]));
    out.push(card('quest:shrine', 'Shrine bargain', '#c8a0ff', ['On floors 2 to 4 a shrine room may hold an altar that offers one deal: pay a price (lose 15 max HP for the rest of the run, give up one piece of equipped gear, or hand over a whole stack of potions) for a boon shown only by kind (a Rare or better weapon, +25% stamina regeneration for the run, or an unknown treasure).', 'Hold the interact key at the altar. You can decline and walk away for nothing; accepting uses the altar up. Altars cannot be attacked.']));
    out.push(card('item:hunger', 'Hunger', '#e0883a', ['Your food meter drains as you play, faster when you sprint or fight. At half you are Hungry (stamina regenerates 20% slower, and a faint stomach growl guards can hear), at a quarter Weak (40% slower, max stamina -15%, louder growl), and at zero Starving (1 HP lost every 4 seconds, never below 1, and no sprinting).', 'You heal on your own at 1 HP a second, but only up to a ceiling: from 50% or less up to 50%, above 50% up to 75%, above 75% up to 90% (also in the safe room). It is half as fast when Hungry, a quarter when Weak, and stops when Starving or bleeding. Potions heal the rest. Eating takes a moment, slows you, and is interrupted if you are hit or attack. Eating beside a lit hearth feeds 25% more.']));
    out.push(...MECH_CARDS.map(c => card(...c)));                      // the theme mechanics (js/game/mechanics.js)
    out.push(card('item:dunce', "AK's Dumbass", '#ff9a2a', ['"You feel yourself becoming stupider."', 'Legendary helmet, one of a kind. A tall paper-white dunce cap with a big red D. 17.5% head protection, no noise.', "Fool's Fortune: 50% more gold. Corner Time: crouch perfectly still for 3 s and unaware guards stop noticing you. Cone of Shame: the first guard on a floor to spot you is stunned for 1 s by laughter.", 'Very rare: a Legendary helmet roll. Only one exists per run.']));
    out.push(card('item:rechargewand', 'Recharge Wand', '#7fe8d8', [`Restores ${WAND.rechargeGain} charges to a wand (rarely, all of them) and then crumbles. Use it before the wand hits 0, or on an empty one. It is also the only thing that stiffens a limp Ian's Hog.`, 'Rare. Found in chests and vaults.']));
    out.push(card('item:rage', "Hanahan's Rage", '#ff9a2a', ['Legendary. Plays a recording of Hanahan talking mad smack. Enemies get angry and ragebaited into attacking each other.', `Enemies within ${RAGE.radius} m fight each other for ${RAGE.dur} s, then come looking for you. It is very loud. Bosses ignore it. ${RAGE.charges} plays, then the recorder breaks.`, 'Very rare: vault chests and the boss.']));
    for (const k of Object.keys(POTIONS)) out.push(card('potion:' + k, POTIONS[k].name, POTIONS[k].color, [POTIONS[k].desc, 'Found on potion shelves, in chests and barrels, and on monsters.']));
    return out;
  }
  const foodCards = () => { const out = [];
    for (const k of Object.keys(FOOD)) out.push(card('food:' + k, FOOD[k].name, FOOD[k].color, [FOOD[k].desc, 'Found in chests, barrels and on food shelves in mess halls and storerooms. Cooks carry it. Use it from a quickslot or the Eat button.']));
    return out; };
  const wandCards = () => { const out = [];
    for (const k of Object.keys(WANDS)) if (!WANDS[k].legendary) out.push(card('wand:' + k, WANDS[k].name, WANDS[k].color, [WANDS[k].desc, `${WANDS[k].charges} charges, then it breaks. A wand is a consumable, not a weapon: put it in a quickslot from the inventory and press that key to zap it at the crosshair while you keep your weapon in hand.`, 'Found in chests and vaults.']));
    out.push(card('wand:bust', "Aj's Bust", '#ff9a2a', ["\"Aj's coming on that ass.\"", WANDS.bust.desc, 'Very rare: vault chests, ornate and golden chests, and the boss. Only one exists per run.']));
    return out; };
  function statusCards() {
    const src = { slow: 'Leg hits from guards, and some wands and bows.', cripple: 'Sword leg hits (sometimes) and the boss\'s leg hits.', bleed: 'A dagger\'s body hits.', stun: 'A mace\'s head hits and some wands. The boss cannot be stunned.', daze: 'Head hits from guards.', stuck: "Aj's Bust (a legendary wand). Never on elites or bosses.", burn: 'The Fire Wand (a chance on every hit). Bosses take half.', freeze: 'The Frost Wand (a chance on every hit). Bosses are only slowed.' };
    return Object.keys(STATUS).map(k => card('status:' + k, STATUS[k].name, STATUS[k].color, [STATUS[k].desc, 'Comes from: ' + src[k], 'Works the same on you and on enemies (daze only affects you).']));
  }
  function equipCards() {
    const weapons = ['dagger', 'sword', 'mace', 'bow'].map(b => card('weapon:' + b, WEAPON_NAMES[b], '#c8c8c8', itemLines({ type: 'weapon', base: b, tier: 0 }).concat('Stats shown at Common tier.')));
    weapons.push(card('weapon:spear', "Ian's Hog", '#ff9a2a', ['Legendary spear, one of a kind. Three times as long as the sword (reach 6.9 m) and as strong as a Legendary sword (35 damage).', "\"Ian's hog is 3 days long, as represented by this spear. Refractory period sucks.\"", 'Every KILL tires it. After 3 kills it goes LIMP: the shaft sags and it cannot attack at all. A Recharge Wand makes it stand tall again, or you can sacrifice other gear to it from the inventory (Common/Uncommon +1 kill, Rare/Epic +2, Legendary full).', 'Very rare: a Legendary roll from golden chests, vaults, armories and the boss.']));   // (upgrades files it as item:hog; Reforged files the spear as weapon:spear)
    weapons.push(card('item:shield', 'Shield', '#c8c8c8', itemLines({ type: 'shield', tier: 0 }).concat('Stats shown at Common tier.')));
    const armor = [];
    for (const s of ARMOR_SLOTS) ARMOR_NAMES[s].forEach((n, cls) => armor.push(card(`armor:${s}:${cls}`, n, '#c8c8c8', itemLines({ type: 'armor', slot: s, cls, tier: 0 }).concat('Stats shown at Common tier.'))));
    const tiers = TIERS.map((t, i) => card('tier:' + i, `${t.name} tier`, t.color, [`Multiplies weapon damage and armor protection by x${t.mul}.`, i === 4 ? 'Legendary weapons have their own names.' : 'Higher tiers drop deeper in the dungeon, from vaults and armories, and from bosses.']));
    return { weapons, armor, tiers };
  }
  function enemyCards() {
    const base = [
      card('enemy:goblin', 'Goblin Guard', '#8fbf5a', [
        `${TUNE.enemyHp} HP. Patrols between rooms and carries a random weapon (dagger, sword or mace) and sometimes armor.`,
        'Sees in a cone ahead of it (shorter if you crouch, longer if you sprint) and hears footsteps, fights and chests.',
        'Unaware, suspicious, alerted or searching: the icon over its head shows which.',
        'Its swing shows where it will hit (overhead is the head, sideways is the body, low is the legs). Block head and body hits. Leg sweeps go under a block unless you guard low: hold block while looking down (about 25 degrees) and the block covers the legs instead of head and body.',
        'Hit it from behind while it has not noticed you for a sneak attack. A dagger kills it outright.',
        'Has a chance to drop one item when it dies.']),
      card('enemy:cook', 'Goblin Cook', '#e6e2d2', ['Works the kitchens and mess halls with a chipped cleaver. No armor.', 'Drops food and the odd potion (food comes with the hunger system).', 'Otherwise fights like a guard.']),
      card('enemy:bandit', 'Drunk Bandit', '#b05a4a', ['Sways, sees poorly and hears worse, so it is an easy sneak kill.', 'Carries a dagger (its body hits make you bleed) and usually some gold.', 'If it spots you or gets hurt it bellows, and that carries about 15 m.']),
      card('enemy:rat', 'Giant Rat', '#9a8a70', ['Small and fast and always in a pack of three, usually in a storeroom. Dies in one hit but bites at your legs (slow).', 'Aim low: it is only as tall as your knee. Hold block while looking down to guard your legs from its bite. Drops next to nothing.']),
      card('enemy:wolf', 'Tamed Wolf', '#9aa0aa', ['A goblin keeps it as a pet and it trots after that goblin. Faster than a sprint, bites fast with a short warning, goes for your legs and body (guard low: block while looking down).', 'Smells you: crouching and walls do not hide you from it, only standing still does.', 'If its handler is alerted the wolf is let off the leash. Kill the handler quietly and it just waits. A leg hit makes it limp.']),
      card('enemy:archer', 'Goblin Archer', '#8fbf5a', ['Shoots from a distance and backs away if you close in. A green hood and a bow.', 'It draws for a moment with the bow raised: that is your cue to move, block or break line of sight. Arrows can be blocked with a sword or shield (a parry just stops them) and can hit the head, body or legs (a leg hit slows you).', 'Drops arrows. Weak up close, so rush it or shoot it first.']),
      card('enemy:shaman', 'Goblin Shaman', '#b060ff', ['A hooded caster with a glowing staff. Sees poorly and hears well, so a silent kill from behind is best.', 'Hurls a slow bolt that Slows or Dazes you. A block does not stop a hex, but it is slow enough to dodge.', 'Heals a badly hurt goblin in its sight, so kill it first. Sometimes carries a potion or a wand.']),
      card('enemy:brute', 'Brute', '#8a7a5a', ['A huge goblin with 3x health that hits twice as hard, slowly and with a long warning. Ordinary hits do not stagger it and a sneak attack is capped, but a parry still staggers it.', 'Sprinting outpaces it. Usually drops Rare or better equipment.']),
      card('enemy:bouncer', 'Bouncer', '#7d8672', ['Big, slow and hits hard, with a long warning. 2x the health.', 'Ordinary hits do not stagger it and a dagger cannot kill it in one stab (a sneak attack is capped). A parry still staggers it.', 'Always drops a piece of equipment (Uncommon or better) and some gold.']),
    ];
    const extra = Object.entries(ENEMY_TYPES).filter(([k, v]) => v.info).map(([k, v]) => card('enemy:' + k, v.name, '#c8c8c8', v.info));   // the other themes' natives
    return [...base, ...extra];
  }

  // Hit points are stage-scaled as upgrades' menu does (core/combat.js enemyMaxHp: the stage term, or finalBossHp for the Cinder Wyrm). A boss that is one of this
  // run's four stage bosses shows its stage's figure; one that is not in this run (the codex lists every def) shows the stage 1 figure.
  const bossCards = () => [...new Set(Object.values(BOSS_DEFS))].map(d => {
    const fin = d === BOSS_DEFS.final, si = fin ? 4 : Math.max(0, stageThemes.findIndex(t => t.name === d.theme));
    const hp = Math.round(enemyMaxHp(true, null, d, MAX_FLOOR, si + 1, fin)), here = !fin && d.theme && stageThemes.some(t => t.name === d.theme);
    if (fin) return card('boss:' + d.id, d.name, d.color || '#c0503a', [
      `Final boss of stage ${FINAL_STAGE}. ${hp} HP (three times the first boss), and it hits ${TUNE.finalBossDmg}x as hard as the first one. ${d.blurb}`,
      'Moves: ' + d.moves.filter(m => !m.chain).map(bossMoveText).join('; ') + '. When it takes off a shockwave buffets the ground round it, and its landing is another one.',
      'Cannot be stunned or put to sleep; only a parry of its bite or claw staggers it. Killing it ends the run.']);
    return card('boss:' + d.id, d.name, '#c0503a', [
      ...bossCardLines(d, hp).map(l => here ? l.replace('Boss of floor 5.', `Boss of floor 5 of stage ${si + 1} (${d.theme}).`) : l)]);   // the moves and what each one asks of you come from the def (core/bossdefs.js)
  });

  // ---- panels ------------------------------------------------------------
  function controlsHtml() {
    const rows = CONTROL_LABELS.map(([a, label]) =>
      `<div class="row"><span>${label}</span><button data-bind="${a}" class="${listening === a ? 'on' : ''}">${listening === a ? 'press a key…' : keyName(KEYS[a])}</button></div>`).join('');
    return `<div class="note">${note || (listening ? 'Esc cancels.' : 'Click an action, then press the key or mouse button you want. A key already in use is swapped.')}</div>${rows}
      <div class="row dim"><span>Pause menu</span><span>Esc</span></div>
      <p><button data-act="resetKeys">Reset to defaults</button></p>`;
  }

  function settingsHtml() {
    const q = ['low', 'medium', 'high'].map(k =>
      `<button data-q="${k}" class="${settings.quality === k ? 'on' : ''}">${k}</button>`).join(' ');
    const toggle = (k, label) => `<div class="row"><span>${label}</span><button data-t="${k}">${settings[k] ? 'On' : 'Off'}</button></div>`;
    return `<div class="note">${note || 'Quality changes take effect immediately.'}</div>
      <div class="row"><span>Quality</span><span>${q}</span></div>
      <div class="row"><span>Field of view <b class="dim">${settings.fov}°</b></span>
        <input type="range" id="sFov" min="65" max="100" step="1" value="${settings.fov}"></div>
      <div class="row"><span>Mouse sensitivity <b class="dim">${settings.sensitivity.toFixed(2)}×</b></span>
        <input type="range" id="sSens" min="0.3" max="2.5" step="0.05" value="${settings.sensitivity}"></div>
      <h3>Sound</h3>
      <div class="row"><span>Sound</span><button data-snd="mute">${Sfx.muted ? 'Off' : 'On'}</button></div>
      <div class="row"><span>Volume <b class="dim">${Math.round(Sfx.volume * 100)}%</b></span>
        <input type="range" id="sVol" min="0" max="1" step="0.05" value="${Sfx.volume}"></div>
      <h3>Display</h3>
      ${toggle('grain', 'Film grain')}
      ${toggle('headbob', 'Head bob')}
      ${toggle('shake', 'Camera shake on hit')}
      ${toggle('hints', 'Tutorial hints')}
      <h3>Renderer</h3>
      <div class="row dim"><span>Shader programs</span><span id="statProg">2</span></div>
      <div class="row dim"><span>Textures</span><span id="statTex">2</span></div>
      <div class="row dim"><span>Draw calls this floor</span><span id="statDraw">—</span></div>
      <div class="row dim"><span>Triangles this floor</span><span id="statTri">—</span></div>`;
  }

  // The Options tab (W11, W12): the difficulty (Easy turns on the two see-through aids) and adaptive quality, as upgrades' menu.js Options tab.
  function optionsHtml() {
    const row = (act, label, on, text) => `<div class="row"><span>${label}</span><button data-act="${act}" class="${on ? 'on' : ''}">${text}</button></div>`;
    const lvl = settings.autoQuality ? qualityKey(settings) : settings.quality;
    return `<div class="note">${note || 'Easy only adds see-through aids. It changes nothing about damage or enemy senses.'}</div>
      <h3>Difficulty</h3>
      ${row('diffN', 'Normal', !assist.easy, assist.easy ? 'Choose' : 'Chosen')}
      ${row('diffE', 'Easy (assists)', assist.easy, assist.easy ? 'Chosen' : 'Choose')}
      ${assist.easy ? row('aVis', 'Show enemy vision zones', assist.vision, assist.vision ? 'On' : 'Off') + row('aHear', 'Show hearing range (walking, not crouched)', assist.hearing, assist.hearing ? 'On' : 'Off') : '<div class="row dim"><span>Easy shows where guards are looking and how far your steps carry.</span><span></span></div>'}
      <h3>Performance</h3>
      ${row('qAuto', 'Quality Auto (lowers detail when frames are slow)', settings.autoQuality, settings.autoQuality ? 'On' : 'Off')}
      <div class="row dim"><span>Drawing at the <b>${lvl}</b> preset${settings.autoQuality && lvl !== settings.quality ? ' (Auto, below your ' + settings.quality + ')' : ''}</span><span>${settings.autoQuality ? 'level ' + (settings.autoLevel | 0) : ''}</span></div>`;
  }

  function codexHtml() {
    const sections = { items: 'Items', supplies: 'Food & wands', equipment: 'Equipment', enemies: 'Enemies', bosses: 'Bosses', status: 'Statuses' };
    const tabs = Object.entries(sections).map(([k, v]) => `<button data-g="${k}" class="${gtab === k ? 'on' : ''}">${v}</button>`).join(' ');
    const grid = list => `<div class="cards">${list.join('')}</div>`;
    let body, all;
    if (gtab === 'equipment') {
      const e = equipCards(); all = [...e.weapons, ...e.armor, ...e.tiers];
      body = `<h3>Weapons</h3>${grid(e.weapons)}<h3>Armor</h3>${grid(e.armor)}<h3>Tiers</h3>${grid(e.tiers)}`;
    } else if (gtab === 'supplies') {
      const f = foodCards(), w = wandCards(); all = [...f, ...w];
      body = `<h3>Food</h3>${grid(f)}<h3>Wands</h3>${grid(w)}`;
    } else { all = { items: itemCards, enemies: enemyCards, bosses: bossCards, status: statusCards }[gtab](); body = grid(all); }
    const got = all.filter(x => !x.includes('card locked')).length;
    return `<div class="tabs">${tabs}<span class="dim" style="margin-left:auto;align-self:center">Discovered ${got} / ${all.length}</span></div>${body}`;
  }

  function renderPause() {
    const t = { controls: controlsHtml, settings: settingsHtml, options: optionsHtml, codex: codexHtml }[tab]();
    pausePanel.innerHTML = `<div class="win">
      <h1>${session.started ? 'Paused' : 'HoneyHan'}</h1>
      <h2>Reforged</h2>
      <div class="tabs">
        <button data-tab="settings" class="${tab === 'settings' ? 'on' : ''}">Settings</button>
        <button data-tab="options" class="${tab === 'options' ? 'on' : ''}">Options</button>
        <button data-tab="controls" class="${tab === 'controls' ? 'on' : ''}">Controls</button>
        <button data-tab="codex" class="${tab === 'codex' ? 'on' : ''}">Codex</button>
      </div>
      <div class="body">${t}</div>
      <div class="foot"><span class="dim">Everything here is saved in this browser.</span>
        <span><button data-act="abandon">Abandon run</button>
        <button class="primary" data-act="resume">${session.started ? 'Resume' : 'Back'}</button></span></div>
    </div>`;
    if (tab === 'settings' && window.renderStats) {
      el('statDraw').textContent = window.renderStats.draws;
      el('statTri').textContent = window.renderStats.tris.toLocaleString();
    }
  }

  // ---- inventory ---------------------------------------------------------
  const nameHtml = it => `<span style="color:${itemColor(it)}">${itemName(it)}${it.n > 1 && it.type !== 'key' ? ' ×' + it.n : ''}</span>`;
  const sub = it => it.type === 'weapon' || it.type === 'armor'
    ? tierName(it) + (it.type === 'armor' ? ' ' + ARMOR_LABEL[it.slot].toLowerCase() : '')
    : it.type === 'wand' ? `Wand · ${it.charges} charge${it.charges === 1 ? '' : 's'}` : it.type === 'rage' ? `Recording · ${it.charges} play${it.charges === 1 ? '' : 's'}`
    : it.type === 'shield' ? tierName(it) + ' shield'
    : { potion: 'Potion', food: 'Food', rechargewand: 'Recharge wand', lockpick: 'Tool', key: 'Key' }[it.type] || '';
  const selected = () => !sel ? null : sel.src === 'pack' ? inv.find(sel.id) : inv.equip[sel.slot];

  function compare(it) {
    if (it.type === 'weapon') {
      const a = weaponStats(it), b = weaponStats(inv.equip.weapon);
      if (a.ranged || b.ranged) return '';
      const d = a.dmg - b.dmg;
      return `vs equipped: damage ${d >= 0 ? '+' : ''}${d.toFixed(1)}, swing ${a.dur >= b.dur ? '+' : ''}${(a.dur - b.dur).toFixed(2)} s`;
    }
    if (it.type === 'armor') {
      const cur = inv.equip[it.slot];
      const d = armorStats(it).red - (cur ? armorStats(cur).red : 0);
      return `vs equipped: ${d >= 0 ? '+' : ''}${Math.round(d * 100)}% ${ARMOR_ZONE[it.slot]} protection`;
    }
    return '';
  }

  function slotBox(slot, label) {
    const it = inv.equip[slot];
    const on = sel && sel.src === 'equip' && sel.slot === slot ? ' sel' : '';
    return `<div class="box${on}" data-equip="${slot}">${it ? `${nameHtml(it)}<small>${label} · ${sub(it)}</small>`
      : `<span class="dim">${label}: empty</span>`}</div>`;
  }

  const SLOTTABLE = ['weapon', 'potion', 'wand', 'food', 'rage', 'rechargewand'];
  const hogOf = () => [inv.equip.weapon, ...inv.pack].find(i => i && i.type === 'weapon' && i.base === 'spear');

  // Level, stat points and skills, and what the floor is asking of you.
  function charHtml() {
    const need = prog.level >= PROG.maxLevel ? 0 : xpNeed(prog.level);
    const row = (kind, d, have, max, can) => `<div class="row"><span><b>${d.name}</b> <span class="dim">${d.desc}</span></span>
      <span>${have}${max ? ' / ' + max : ''} <button data-act="up:${kind}:${d.id}" style="min-width:34px"${can ? '' : ' disabled class="dim"'}>+</button></span></div>`;
    return `<div class="note">${invNote || (prog.pts || prog.skp ? 'Points are spent for good.' : 'Kill things and finish encounters to level up.')}</div>
      <div class="sum">Level ${prog.level}${need ? ` · ${Math.floor(prog.xp)} / ${need} XP` : ' (maximum)'} · Food ${Math.round(hunger.v)} / 100 (${hunger.stage}) · HP ${Math.ceil(inv.hp)} / ${inv.maxHp}</div>
      <h3>Stats · ${prog.pts} point${prog.pts === 1 ? '' : 's'} to spend</h3>
      ${STATS.map(d => row('stat', d, prog.stat[d.id], 0, prog.pts > 0)).join('')}
      <h3>Skills · ${prog.skp} point${prog.skp === 1 ? '' : 's'} to spend</h3>
      ${SKILLS.map(d => row('skill', d, prog.skill[d.id], d.max, prog.skp > 0 && prog.skill[d.id] < d.max)).join('')}`;
  }

  const invTabs = () => `<div class="tabs"><button data-act="tab:pack" class="${invTab === 'pack' ? 'on' : ''}">Pack</button>
    <button data-act="tab:char" class="${invTab === 'char' ? 'on' : ''}">Character${prog.pts || prog.skp ? ' •' : ''}</button></div>`;

  function renderInv() {
    const quest = questLine(floor);
    const closeFoot = `<div class="foot"><span class="dim">${quest}</span><button class="primary" data-act="closeInv">Close (${keyName(KEYS.inventory)})</button></div>`;
    if (invTab === 'char') {
      invPanel.innerHTML = `<div class="win"><h1>${'Character'}</h1><h2>Level ${prog.level}</h2>${invTabs()}<div class="body">${charHtml()}</div>${closeFoot}</div>`;
      return;
    }
    const slots = inv.quick.map((_, i) => {
      const it = inv.quickItem(i);
      return `<div class="box" data-quick="${i}" style="box-shadow:inset 0 0 0 1px ${it ? itemColor(it) : '#ffffff22'}">
        <small>Slot ${i + 1}</small>${it ? nameHtml(it) : '<span class="dim">empty</span>'}</div>`;
    }).join('');
    const grid = Array.from({ length: PACK_MAX }, (_, i) => {
      const it = inv.pack[i];
      if (!it) return '<div class="box empty"></div>';
      const on = sel && sel.src === 'pack' && sel.id === it.id ? ' sel' : '';
      const q = inv.quick.indexOf(it.id);
      return `<div class="box${on}" data-pack="${it.id}" style="box-shadow:inset 0 0 0 1px ${itemColor(it)}55">
        ${nameHtml(it)}<small>${sub(it)}${q >= 0 ? ` · slot ${q + 1}` : ''}</small></div>`;
    }).join('');

    const it = selected();
    let detail = '<span class="dim">Select an item.</span>';
    if (it) {
      const fromPack = sel.src === 'pack';
      const lines = itemLines(it).map(l => `<li>${l}</li>`).join('');
      const btn = (a, l) => `<button data-act="${a}">${l}</button>`;
      let buttons = '';
      if (fromPack) {
        if (it.type === 'weapon' || it.type === 'armor') buttons += btn('equip', 'Equip');
        if (it.type === 'shield') buttons += btn('equip', 'Equip');
        if (it.type === 'potion') buttons += btn('drink', 'Drink');
        if (it.type === 'food') buttons += btn('eat', 'Eat');
        if (it.type === 'rechargewand') buttons += btn('recharge', 'Use');
        const hog = hogOf();
        if (hog && hog !== it && sacrificable(it)) buttons += btn('feed', "Feed to Ian's Hog");
        if (SLOTTABLE.includes(it.type)) buttons += [0, 1, 2, 3].map(i => btn('q' + i, `→ ${i + 1}`)).join('');
        if (it.type !== 'key') buttons += btn('drop', 'Drop');
      } else if (it.type === 'armor' || it.type === 'shield') buttons += btn('unequip', 'Unequip');
      else buttons += '<span class="dim">Equipped. Equip another from the pack to swap.</span>';
      detail = `<div class="nm">${nameHtml(it)}</div><div class="dim">${sub(it)}${fromPack ? '' : ' · equipped'}</div>
        <ul>${lines}</ul>${fromPack && compare(it) ? `<div class="cmp">${compare(it)}</div>` : ''}${buttons}`;
    }
    const arm = ['head', 'body', 'legs'].map(z => `${z} ${Math.round(inv.armorRed(z) * 100)}%`).join(', ');
    const buffs = Object.entries(inv.buffs).map(([k, t]) => `${k} ${Math.ceil(t)}s`).join(', ');
    invPanel.innerHTML = `<div class="win">
      <h1>The Pack</h1>
      ${invTabs()}
      <h2>Gold ${inv.gold} · Arrows ${inv.arrows}/${QUIVER_MAX} · Stones ${inv.stones}/${STONE_MAX} · ${inv.pack.length}/${PACK_MAX} carried</h2>
      <div class="body"><div class="cols">
        <div class="eq"><h3 style="margin-top:0">Equipped</h3>${slotBox('weapon', 'Weapon')}${slotBox('offhand', 'Shield')}${slotBox('helmet', 'Helmet')}${slotBox('chest', 'Chest')}${slotBox('boots', 'Boots')}</div>
        <div><h3 style="margin-top:0">Backpack</h3><div class="grid">${grid}</div></div>
        <div><h3 style="margin-top:0">Details</h3><div class="detail">${detail}</div></div>
      </div>
      <div class="quick">${slots}</div>
      <div class="sum">Armour cuts damage: ${arm}. Armour noise +${inv.armorNoise()} m.${buffs ? ' Active: ' + buffs + '.' : ''}${invNote ? '<br><b>' + invNote + '</b>' : ''}</div>
      <div class="sum dim">Pickups go to the pack only. Put weapons, potions, wands and food on a quickslot with the → buttons, then press ${[1, 2, 3, 4].map(n => keyName(KEYS['slot' + n])).join(', ')} in play.</div>
      </div>
      ${closeFoot}
    </div>`;
  }

  function invAct(a) {
    const it = selected();
    invNote = '';
    if (a === 'closeInv') return closeInv();
    if (a.startsWith('tab:')) { invTab = a.slice(4); return; }
    if (a.startsWith('up:')) { const [, kind, id] = a.split(':'); spendPoint(kind, id); return; }
    if (!it) return;
    if (a === 'eat') { inv.eatReq = it; sel = null; return closeInv(); }
    if (a === 'recharge') { invNote = inv.recharge(it); if (!inv.find(it.id)) sel = null; }
    else if (a === 'feed') { invNote = inv.sacrifice(hogOf(), it); if (!inv.find(it.id)) sel = null; }
    else if (a === 'equip') { inv.equipItem(it); sel = { src: 'equip', slot: it.type === 'weapon' ? 'weapon' : it.slot }; }
    else if (a === 'unequip') { if (inv.unequip(sel.slot)) sel = null; else invNote = 'Pack is full.'; }
    else if (a === 'drink') { invNote = inv.drink(it); if (!inv.find(it.id)) sel = null; }
    else if (a === 'drop') { invNote = dropFromPack(it); if (!inv.find(it.id)) sel = null; }   // lands on the floor ahead of you (js/game/drops.js)
    else if (/^q\d$/.test(a)) inv.assignQuick(+a[1], it);
  }

  // ---- open / close ------------------------------------------------------
  function openPause(which) {
    if (which) tab = which;
    if (state === 'play') { state = 'menu'; try { document.exitPointerLock(); } catch (e) {} cb.want = false; cb.press = false; player.keys = {}; }
    listening = null; note = ''; openedAt = performance.now();
    renderPause();
    startPanel.classList.remove('on');
    pausePanel.classList.add('on');
  }
  function closePause() {
    listening = null;
    pausePanel.classList.remove('on');
    if (!session.started) { startPanel.classList.add('on'); return; }
    if (state === 'menu') begin();
  }
  function openInv() {
    if (state !== 'play') return;
    state = 'inv';
    try { document.exitPointerLock(); } catch (e) {}
    cb.want = false; cb.press = false; player.keys = {};
    sel = null; invNote = '';
    renderInv();
    invPanel.classList.add('on');
  }
  function closeInv() {
    invPanel.classList.remove('on');
    state = 'play';
    try { canvas.requestPointerLock(); } catch (e) {}
  }

  // ---- rebinding ---------------------------------------------------------
  function assign(action, code) {
    lastAssign = performance.now();
    if (code === 'Backquote' || code === 'Escape') { note = 'That key is reserved.'; listening = null; renderPause(); return; }
    const old = KEYS[action], other = Object.keys(KEYS).find(a => a !== action && KEYS[a] === code);
    KEYS[action] = code;
    if (other) KEYS[other] = old;
    note = code.startsWith('Control') ? 'Careful: Ctrl+W closes the browser tab.'
         : other ? `Swapped with "${CONTROL_LABELS.find(l => l[0] === other)[1]}".` : '';
    listening = null; saveKeys(); renderPause(); startKeys();
  }
  addEventListener('keydown', e => {
    if (!listening) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === 'Escape') { listening = null; note = ''; renderPause(); return; }
    assign(listening, e.code);
  }, true);
  addEventListener('mousedown', e => {
    if (!listening) return;
    e.preventDefault(); e.stopImmediatePropagation();
    assign(listening, 'Mouse' + e.button);
  }, true);

  // ---- clicks ------------------------------------------------------------
  pausePanel.addEventListener('click', e => {
    if (performance.now() - lastAssign < 220) return;
    const t = e.target.closest('[data-tab],[data-g],[data-bind],[data-act],[data-q],[data-t],[data-snd]');
    if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; listening = null; note = ''; }
    else if (t.dataset.g) gtab = t.dataset.g;
    else if (t.dataset.bind) { listening = t.dataset.bind; note = ''; }
    else if (t.dataset.q) { settings.quality = t.dataset.q; qualitySync(true); saveSettings(); stage.applyQuality(); note = 'Quality set to ' + t.dataset.q + '.'; }
    else if (t.dataset.t) { settings[t.dataset.t] = !settings[t.dataset.t]; saveSettings(); stage.applyQuality(); }
    else if (t.dataset.act === 'diffN' || t.dataset.act === 'diffE') { assist.easy = t.dataset.act === 'diffE'; assist.save(); }
    else if (t.dataset.act === 'aVis') { assist.vision = !assist.vision; assist.save(); }
    else if (t.dataset.act === 'aHear') { assist.hearing = !assist.hearing; assist.save(); }
    else if (t.dataset.act === 'qAuto') { settings.autoQuality = !settings.autoQuality; qualitySync(true); saveSettings(); stage.applyQuality(); note = 'Quality Auto ' + (settings.autoQuality ? 'on.' : 'off: the preset you chose in Settings is used.'); }
    else if (t.dataset.snd === 'mute') { Sfx.setMuted(!Sfx.muted); Sfx.unlock(); }
    else if (t.dataset.act === 'resetKeys') { Object.assign(KEYS, DEFAULT_KEYS); saveKeys(); note = 'Controls reset.'; startKeys(); }
    else if (t.dataset.act === 'resume') return closePause();
    else if (t.dataset.act === 'abandon') { location.search = '?seed=' + ((Math.random() * 4294967296) >>> 0); return; }
    renderPause();
  });
  pausePanel.addEventListener('input', e => {
    if (e.target.id === 'sFov') { settings.fov = +e.target.value; stage.applyQuality(); }
    else if (e.target.id === 'sSens') { settings.sensitivity = +e.target.value; }
    else if (e.target.id === 'sVol') { Sfx.setVolume(+e.target.value); Sfx.unlock();
      const l = e.target.previousElementSibling; if (l) l.innerHTML = `Volume <b class="dim">${Math.round(Sfx.volume * 100)}%</b>`; return; }
    else return;
    saveSettings();
    const lbl = e.target.previousElementSibling;
    if (lbl) lbl.innerHTML = e.target.id === 'sFov'
      ? `Field of view <b class="dim">${settings.fov}°</b>` : `Mouse sensitivity <b class="dim">${settings.sensitivity.toFixed(2)}×</b>`;
  });

  invPanel.addEventListener('click', e => {
    const t = e.target.closest('[data-act],[data-pack],[data-equip],[data-quick]');
    if (!t) return;
    if (t.dataset.act) invAct(t.dataset.act);
    else if (t.dataset.pack) sel = { src: 'pack', id: +t.dataset.pack };
    else if (t.dataset.equip) sel = { src: 'equip', slot: t.dataset.equip };
    else if (t.dataset.quick) { const q = inv.quickItem(+t.dataset.quick); if (q) sel = { src: 'pack', id: q.id }; }
    if (invPanel.classList.contains('on')) renderInv();
  });

  // ---- keys --------------------------------------------------------------
  addEventListener('keydown', e => {
    if (e.code === KEYS.inventory || e.code === 'Tab') {
      e.preventDefault();
      if (e.repeat) return;
      if (state === 'play') openInv(); else if (state === 'inv') closeInv();
      return;
    }
    if (e.code === 'Escape' && !e.repeat && !listening) {
      if (state === 'inv') return closeInv();
      if (state === 'play') return openPause('settings');
      if (state === 'menu' && pausePanel.classList.contains('on') && performance.now() - openedAt > 400) return closePause();
    }
  });

  function init() {
    startKeys();
    el('btnPlay').addEventListener('click', () => { startPanel.classList.remove('on'); begin(); if (!session.started) startPanel.classList.add('on'); });   // (begin() declines while a co-op lobby waits for the host's Start: the welcome screen stays)
    el('btnCoop').addEventListener('click', () => coopMenu.open());
    el('btnOptions').addEventListener('click', () => openPause('settings'));
    el('btnCodex').addEventListener('click', () => openPause('codex'));
    discoverItem(inv.equip.weapon, true);
  }

  // Every codex card as data (key, name, colour, lines), discovered or not: the hook for tools/tests/browser/codex.parity.test.js.
  function allCards() {
    collect = [];
    try { itemCards(); foodCards(); wandCards(); statusCards(); equipCards(); enemyCards(); bossCards(); return collect; } finally { collect = null; }
  }
  return { init, openPause, closePause, openInv, closeInv, renderInv, renderPause, allCards };
})();

// ============================================================================
//  CO-OP LOBBY: the #coop panel of index.html. Host a game (a 6-character room code through the public PeerJS server) or join one by code; the manual copy-paste
//  codes are the no-server option. Nothing here touches the network until the player ticks "I understand" and presses a button (the notice above the buttons says
//  what is contacted: wss://0.peerjs.com for the room code, stun.l.google.com for both ways, gameplay data peer to peer; README.md has the same text). The
//  connection itself is js/net/net.js (Link) driven by js/net/coop.js (coop.hostRoom / joinRoom / hostInvite / join / hostConnect); coop.js calls back into
//  open / hide / opened / ready / joined / closed.
// ============================================================================
const coopMenu = (() => {
  const root = el('coop');
  const q = s => root.querySelector(s), r = n => q(`[data-r="${n}"]`), pane = n => q(`[data-p="${n}"]`);
  const agree = el('coopOk'), netBtns = ['host', 'join', 'mhost', 'mjoin'].map(a => q(`[data-a="${a}"]`));
  const say = t => { r('status').textContent = t; };
  const show = n => { for (const p of ['pick', 'room', 'mhost', 'mjoin', 'lobby']) pane(p).style.display = p === n ? 'block' : 'none'; };
  const syncAgree = () => { for (const b of netBtns) b.disabled = !agree.checked; };
  agree.addEventListener('change', syncAgree);
  for (const ta of root.querySelectorAll('textarea, input')) { ta.addEventListener('keydown', e => e.stopPropagation()); ta.addEventListener('keyup', e => e.stopPropagation()); }   // typing must not move the player
  root.addEventListener('click', e => e.stopPropagation());
  const copy = async n => { const t = r(n); t.select(); try { await navigator.clipboard.writeText(t.value); say('Copied.'); } catch (err) { say('Press Ctrl+C.'); } };   // ('Copied.' only when the browser said it worked; the text stays selected for Ctrl+C)
  const fail = e => say('Problem: ' + (e && e.message || e));
  let attempt = 0;                                                                // a cancelled or replaced try must not write over the new one
  const room = (start, done) => { const n = ++attempt; coopS.onStatus = say; start().then(v => { if (n === attempt && done) done(v); }, e => { if (n === attempt) { show('pick'); fail(e); } }); };
  const allowed = () => { if (agree.checked) return true; say('Tick the box above first: it says what Co-op connects to.'); return false; };
  r('roomIn').addEventListener('keydown', e => { if (e.key === 'Enter') act.join(); });
  const act = {
    close() { root.classList.remove('on'); if (!coop.on) { attempt++; coop.leave(); } },   // closing before a partner is connected cancels
    start() { coop.start(); },
    host() { if (!allowed()) return; show('room'); r('code').value = ''; room(coop.hostRoom, c => { r('code').value = c; }); },
    join() { if (!allowed()) return; room(() => coop.joinRoom(r('roomIn').value)); },
    mhost() { if (!allowed()) return; attempt++; show('mhost'); coopS.onStatus = say; say('Creating invite...'); coop.hostInvite().then(c => { r('invite').value = c; }, fail); },
    mjoin() { if (!allowed()) return; attempt++; coop.leave(); show('mjoin'); coopS.onStatus = say; say('Paste the invite code.'); },
    copyCode() { copy('code'); }, copyInvite() { copy('invite'); }, copyAnswer() { copy('answer'); },
    connect() { if (!allowed()) return; coop.hostConnect(r('answerIn').value).then(() => say('Connecting...'), fail); },
    answer() { if (!allowed()) return; say('Creating answer...'); coop.join(r('inviteIn').value).then(c => { r('answer').value = c; }, fail); },
  };
  root.addEventListener('click', e => { const t = e.target.closest && e.target.closest('[data-a]'); const a = t && t.dataset.a; if (a && act[a] && !t.disabled) act[a](); });
  const go = q('[data-a="start"]');
  return {
    open() { if (session.started) return; root.classList.add('on'); if (!coop.on) { show('pick'); say(''); agree.checked = false; syncAgree(); } },
    hide() { root.classList.remove('on'); },
    opened() {
      show('lobby'); go.disabled = true; go.style.display = coop.host ? '' : 'none';
      r('lobby').textContent = coop.host ? 'Your friend is connected. Press Start to begin floor 1 together.' : 'Connected. Waiting for the host to start the run.';
      say('Connected!');
    },
    ready() { go.disabled = false; },
    joined() { say('Connected to the host. The run begins when they press Start.'); },
    closed(why) { if (!session.started) show('pick'); say(why); },
  };
})();