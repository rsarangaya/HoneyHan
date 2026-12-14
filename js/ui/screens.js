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
    el('startKeys').innerHTML = show.map(([k, label]) => {
      const caps = k === 'forward' ? ['W', 'A', 'S', 'D'] : [keyName(KEYS[k])];                 // key caps: a long label never runs into its key
      return `<div class="k"><span>${label}</span><span class="caps">${caps.map(c => `<kbd>${c}</kbd>`).join('')}</span></div>`;
    }).join('');
  }

  // ---- codex -------------------------------------------------------------
  // The words are upgrades' (js/menu.js), card for card; tools/tests/browser/codex.parity.test.js compares them. A few cards sit under Reforged's own key (listed with
  // reasons in that test). allCards() is the test hook: every card as data, discovered or not.
  let collect = null;
  // Contrast: a card name in its own colour must read on the dark card (4.5:1). A colour that does not is lightened toward white.
  const lumOf = hex => { const v = [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const legible = c => {
    if (!/^#[0-9a-f]{6}$/i.test(c || '')) return '#efe6d2';
    let rgb = [1, 3, 5].map(i => parseInt(c.substr(i, 2), 16));
    for (let n = 0; n < 10 && (lumOf('#' + rgb.map(x => x.toString(16).padStart(2, '0')).join('')) + 0.05) / 0.064 < 4.5; n++) rgb = rgb.map(x => Math.round(x + (255 - x) * 0.14));
    return '#' + rgb.map(x => x.toString(16).padStart(2, '0')).join('');
  };
  // The glyph a codex card gets, from its key (or, for the always-known cards, its name).
  const STATUS_ICON = { burn: 'flame', bleed: 'drop', freeze: 'wand_frost', slow: 'dash', stun: 'star', daze: 'eye', cripple: 'boots', stuck: 'lock' };
  const OPEN_ICON = { 'Noise symbol': 'wave', 'Easy assists': 'eye', Dash: 'dash', Exhaustion: 'heart' };
  function cardIcon(key, name) {
    const [a, b] = key.split(':');
    if (a === 'open') return Icons.svg(OPEN_ICON[name] || 'scroll');
    if (a === 'potion') return Icons.of({ type: 'potion', kind: b });
    if (a === 'food') return Icons.of({ type: 'food', kind: b });
    if (a === 'wand') return b === 'bust' ? Icons.svg('wand') : Icons.of({ type: 'wand', kind: b });
    if (a === 'weapon') return Icons.svg(b);
    if (a === 'armor') return Icons.slot(b);
    if (a === 'status') return Icons.svg(STATUS_ICON[b] || 'flame');
    if (a === 'enemy') return Icons.svg('skull');
    if (a === 'boss') return Icons.svg('crown');
    if (a === 'tier') return Icons.svg('star');
    const m = { 'item:shield': 'shield', 'item:gold': 'coin', 'item:arrows': 'arrow', 'item:key': 'key', 'item:chest': 'chestbox', 'item:lockpick': 'pick', 'chest:locked': 'lock', 'chest:trap': 'flame',
      'item:altar': 'altar', 'quest:shrine': 'altar', 'quest:lair': 'skull', 'quest:wanted': 'user', 'quest:thief': 'bag', 'quest:prisoner': 'lock', 'quest:ally': 'users', 'item:hunger': 'food',
      'item:dunce': 'helmet', 'item:rechargewand': 'wand_recharge', 'item:rage': 'horn', 'item:shop': 'coin' }[key];
    return Icons.svg(m || 'scroll');
  }
  const cardHtml = (key, name, color, lines) => { const c = legible(color);
    return `<div class="card" style="--rc:${c}"><span class="ico">${cardIcon(key, name)}</span><div class="nm" style="color:${c}">${name}</div><ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul><span class="more"></span></div>`; };
  const card = (key, name, color, lines) => { if (collect) collect.push({ key, name, color, lines }); return discovered.has(key)
    ? cardHtml(key, name, color, lines)
    : `<div class="card locked"><span class="ico">${cardIcon(key, name)}</span><div class="nm">???</div><ul><li>Not discovered yet.</li></ul></div>`; };
  const open = (name, color, lines) => { if (collect) collect.push({ key: 'open:' + name, name, color, lines }); return cardHtml('open:' + name, name, color, lines); };   // always known
  function itemCards() {
    const out = [];
    out.push(open('Noise symbol', '#e8d878', ['The small sound-wave symbol under the hunger bar shows whether enemies can hear you: dark when silent (standing still or creeping crouched), then one, two or three lit arcs as you walk, sprint or fight.', 'It follows the real noise: heavy armor, the Library hush and loud actions raise it. Crouch and stand still to go dark.']));
    out.push(open('Easy assists', '#7ad8ff', ['Choose Easy (assists) on the welcome screen or in the Options tab. It changes nothing about damage or enemy senses; it only unlocks two toggles.', 'Show enemy vision zones: a coloured fan on the floor in front of each living enemy within 25 m (yellow unaware, orange suspicious, red alerted), as far as it really sees you right now.', 'Show hearing range: a blue ring round you, how far a normal walking step is heard. Crouching and creeping carry much less; sprinting more.']));
    out.push(open('Dash', '#7fd8ff', [`Press ${keyName(KEYS.dash)} (rebind it in Controls) to dash about ${TUNE.dashDist} m in the direction you are moving (forward when standing still). It costs ${TUNE.dashStam} stamina and needs ${TUNE.dashCd} s to recover (the thin bar under the stamina bar shows it). It is loud (${TUNE.dashNoise} m), gives no protection while you slide, and stops at walls, doors, props and guards.`, 'Use it to close the gap on archers and casters. You cannot dash while stunned, dazed, eating, drawing a bow or being knocked back.']));
    out.push(open('Exhaustion', '#e0883a', ['With less stamina than an attack costs you can still attack, but very slowly (a swing, bow draw or shield bash takes 2.5 times as long). Stamina never drops below zero and it only starts to refill after a short pause. The bar flashes red and EXHAUSTED shows when you try something tired. Blocking needs some stamina left, and a guard that breaks is still broken.']));
    out.push(card('item:gold', 'Gold', '#e8c860', ['Money. Spend it at the goblin merchant, who sets up shop on one floor from 1 to 4. He also buys your spare gear.']));
    out.push(card('item:arrows', 'Arrows', '#c8c8c8', ['Ammo for the bow. One per shot, up to 25 in the quiver. Arrows that miss often lie where they landed: walk over one to pick it up again.']));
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
  // Small builders shared by the settings, options and controls tabs: a grouped card, a labelled row, a toggle switch, a labelled slider and a segmented control.
  // Every control keeps the data-* attribute the click and input handlers below (and the tests) look for.
  const group = (icon, title, body) => `<section class="setcard"><h3 class="ch">${Icons.svg(icon)}${title}</h3>${body}</section>`;
  const setRow = (label, sub, right) => `<div class="set"><div class="lab"><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div><div class="rt">${right}</div></div>`;
  const sw = (attr, on, label, sub) => setRow(label, sub, `<span class="state">${on ? 'On' : 'Off'}</span><button class="sw" ${attr} role="switch" aria-checked="${!!on}" aria-label="${label}"></button>`);
  const seg = items => `<div class="seg" role="group">${items.map(([attr, label, on]) => `<button ${attr} class="${on ? 'on' : ''}" aria-pressed="${!!on}">${label}</button>`).join('')}</div>`;
  const slider = (id, label, min, max, step, val, txt) => `<div class="set col"><div class="top"><span>${label}</span><b class="val" id="${id}V">${txt}</b></div>
    <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}" style="--p:${((val - min) / (max - min) * 100).toFixed(1)}%" aria-label="${label}"></div>`;
  const infoRow = (label, id, val) => `<div class="set info"><div class="lab"><span>${label}</span></div><b class="val"${id ? ` id="${id}"` : ''}>${val}</b></div>`;
  const nbox = (icon, html, cls = '') => `<div class="nbox${cls ? ' ' + cls : ''}">${Icons.svg(icon)}<span>${html}</span></div>`;

  function controlsHtml() {
    const lab = listening && CONTROL_LABELS.find(l => l[0] === listening);
    const rows = CONTROL_LABELS.map(([a, label]) => {
      const on = listening === a;
      return `<div class="krow${on ? ' act' : ''}"><span>${label}</span><button data-bind="${a}" class="keycap${on ? ' listening' : ''}" aria-label="${label}: ${keyName(KEYS[a])}. Click to change.">${on ? 'press a key…' : keyName(KEYS[a])}</button></div>`;
    }).join('');
    const msg = lab ? `Press the key or mouse button for <b>${lab[1]}</b>. Esc cancels.` : (note || 'Click a key cap, then press the key or mouse button you want. A key already in use is swapped.');
    return `<div class="ctlbar">${nbox(lab ? 'keyboard' : 'info', msg, lab ? 'listen' : '')}<button data-act="resetKeys">${Icons.svg('reset')}Reset to defaults</button></div>
      <div class="keylist${listening ? ' cap' : ''}">${rows}<div class="krow fixed"><span>Pause menu</span><kbd>Esc</kbd></div></div>`;
  }

  function settingsHtml() {
    const q = seg(['low', 'medium', 'high'].map(k => [`data-q="${k}"`, k, settings.quality === k]));
    const video = group('monitor', 'Video', setRow('Quality', 'Takes effect at once.', q)
      + slider('sFov', 'Field of view', 65, 100, 1, settings.fov, settings.fov + '°')
      + sw('data-t="grain"', settings.grain, 'Film grain') + sw('data-t="headbob"', settings.headbob, 'Head bob') + sw('data-t="shake"', settings.shake, 'Camera shake on hit'));
    const audio = group('speaker', 'Audio', sw('data-snd="mute"', !Sfx.muted, 'Sound') + slider('sVol', 'Volume', 0, 1, 0.05, Sfx.volume, Math.round(Sfx.volume * 100) + '%'));
    const game = group('gamepad', 'Gameplay and assist', slider('sSens', 'Mouse sensitivity', 0.3, 2.5, 0.05, settings.sensitivity, settings.sensitivity.toFixed(2) + '×')
      + sw('data-t="hints"', settings.hints, 'Tutorial hints')
      + setRow('Difficulty', assist.easy ? 'Easy (assists) is on.' : 'Normal. Easy only adds see-through aids.', '<button data-tab="options">Options</button>'));
    const ctl = group('keyboard', 'Controls', setRow('Key bindings', 'Move, attack, dash, quickslots and more.', '<button data-tab="controls">Rebind keys</button>'));
    const rend = group('cpu', 'Renderer', infoRow('Shader programs', 'statProg', 2) + infoRow('Textures', 'statTex', 2) + infoRow('Draw calls this floor', 'statDraw', '—') + infoRow('Triangles this floor', 'statTri', '—'));
    return `${note ? nbox('info', note) : ''}<div class="setgrid"><div class="setcol">${video}${rend}</div><div class="setcol">${audio}${game}${ctl}</div></div>`;
  }

  // The Options tab (W11, W12): the difficulty (Easy turns on the two see-through aids) and adaptive quality, as upgrades' menu.js Options tab.
  function optionsHtml() {
    const lvl = settings.autoQuality ? qualityKey(settings) : settings.quality;
    const lab = txt => `<div class="set info"><div class="lab"><span>${txt}</span></div></div>`;
    const diff = group('eye', 'Difficulty', setRow('Difficulty', '', seg([['data-act="diffN"', 'Normal', !assist.easy], ['data-act="diffE"', 'Easy (assists)', assist.easy]]))
      + lab('Easy only adds see-through aids. It changes nothing about damage or enemy senses.')
      + (assist.easy ? sw('data-act="aVis"', assist.vision, 'Show enemy vision zones') + sw('data-act="aHear"', assist.hearing, 'Show hearing range (walking, not crouched)')
        : lab('Easy shows where guards are looking and how far your steps carry.')));
    const perf = group('cpu', 'Performance', sw('data-act="qAuto"', settings.autoQuality, 'Quality Auto', 'Lowers detail when frames are slow.')
      + `<div class="set info"><div class="lab"><span>Drawing at the <b>${lvl}</b> preset${settings.autoQuality && lvl !== settings.quality ? ' (Auto, below your ' + settings.quality + ')' : ''}</span></div><b class="val">${settings.autoQuality ? 'level ' + (settings.autoLevel | 0) : ''}</b></div>`);
    return `${note ? nbox('info', note) : ''}<div class="setgrid"><div class="setcol">${diff}</div><div class="setcol">${perf}</div></div>`;
  }

  let cxq = '';                                                                    // the codex search text (kept across tabs and re-renders)
  function codexHtml() {
    const sections = { items: 'Items', supplies: 'Food & wands', equipment: 'Equipment', enemies: 'Enemies', bosses: 'Bosses', status: 'Statuses' };
    const tabs = Object.entries(sections).map(([k, v]) => `<button data-g="${k}" class="${gtab === k ? 'on' : ''}">${v}</button>`).join('');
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
    return `<div class="tabs cxbar"><div class="tabbar">${tabs}</div>
        <div class="cxsearch">${Icons.svg('search')}<input id="cxq" type="text" placeholder="Search discovered entries" aria-label="Search the codex" autocomplete="off" spellcheck="false" value="${esc(cxq)}"></div>
        <span class="dim cnt">Discovered ${got} / ${all.length}</span></div>
      <div class="cxbody">${body}<div class="nores hid">Nothing discovered matches that search.</div></div>`;
  }
  // After a codex render: flag cards whose text is cut off (click to expand) and apply the search box. Hiding is done with a class, never by rebuilding.
  function codexAfter() {
    const cards = [...pausePanel.querySelectorAll('.card:not(.locked)')];
    const cut = cards.filter(c => { const u = c.querySelector('ul'); return u.scrollHeight > u.clientHeight + 2; });
    for (const c of cut) { c.classList.add('long'); c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-expanded', 'false'); }
    filterCodex();
  }
  function filterCodex() {
    const root = pausePanel.querySelector('.cxbody'); if (!root) return;
    const q = cxq.trim().toLowerCase();
    for (const c of root.querySelectorAll('.card')) c.classList.toggle('hid', !!q && (c.classList.contains('locked') || !c.textContent.toLowerCase().includes(q)));
    for (const g of root.querySelectorAll('.cards')) {
      const any = !!g.querySelector('.card:not(.hid)'); g.classList.toggle('hid', !any);
      const h = g.previousElementSibling; if (h && h.tagName === 'H3') h.classList.toggle('hid', !any);
    }
    root.querySelector('.nores').classList.toggle('hid', !q || !!root.querySelector('.card:not(.hid)'));
  }

  const TABS = [['settings', 'Settings'], ['options', 'Options'], ['controls', 'Controls'], ['codex', 'Codex']];
  let lastTab = '', armAbandon = false;
  const HOOKS = ['data-tab', 'data-g', 'data-bind', 'data-act', 'data-q', 'data-t', 'data-snd'];
  function renderPause() {
    const t = { controls: controlsHtml, settings: settingsHtml, options: optionsHtml, codex: codexHtml }[tab]();
    const prev = pausePanel.querySelector('.body'), keep = prev && lastTab === tab ? prev.scrollTop : 0;                      // a click re-renders: keep the scroll position and the focused control
    const fa = document.activeElement, fsel = fa && pausePanel.contains(fa) ? HOOKS.filter(a => fa.hasAttribute(a)).map(a => `[${a}="${fa.getAttribute(a)}"]`)[0] : '';
    const started = session.started;
    pausePanel.innerHTML = `<div class="win pause fixed">
      <div class="hdr"><h1>${started ? 'Paused' : 'HoneyHan'}<span class="ver">Reforged</span></h1>
        <div class="tabbar">${TABS.map(([k, v]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${v}</button>`).join('')}</div>
        <span class="sp"></span>
        <button class="xbtn" data-act="resume" title="${started ? 'Resume' : 'Back'} (Esc)">${Icons.svg('x')} ${started ? 'Close' : 'Back'} <kbd>Esc</kbd></button></div>
      <div class="body">${t}</div>
      <div class="foot"><span class="dim">Everything here is saved in this browser.</span>
        <span class="btns"><button class="danger" data-act="abandon">${armAbandon ? 'Click again to abandon' : 'Abandon run'}</button>
        <button class="primary" data-act="resume">${started ? 'Resume' : 'Back'}</button></span></div>
    </div>`;
    lastTab = tab;
    const nb = pausePanel.querySelector('.body'); if (nb && keep) nb.scrollTop = keep;
    if (tab === 'settings' && window.renderStats) {
      el('statDraw').textContent = window.renderStats.draws;
      el('statTri').textContent = window.renderStats.tris.toLocaleString();
    }
    if (tab === 'codex') codexAfter();
    if (fsel) { const f = pausePanel.querySelector(fsel); if (f) f.focus({ preventScroll: true }); }
  }

  // ---- the end screen (death / run complete): js/main.js endRun puts this into #pause ------------------
  const fmtTime = s => { s = Math.max(0, Math.round(s)); const h = (s / 3600) | 0, m = ((s % 3600) / 60) | 0, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  function endHtml(won) {
    const st = HUD.stats, stat = (icon, v, l) => `<div class="estat">${Icons.svg(icon)}<b>${v}</b><span>${l}</span></div>`;
    return `<div class="win end">
      <div class="endico${won ? ' won' : ''}">${Icons.svg(won ? 'crown' : 'skull')}</div>
      <h1>${won ? 'Run complete' : `You died on stage ${stageNum}, floor ${floorNum}`}</h1>
      <p class="lede">${won ? `The Cinder Wyrm is dead. You made it through all ${STAGES} stages and the final chamber.` : 'Click to start a new run.'}</p>
      <div class="estats">${stat('stairs', stageNum, 'Stage')}${stat('stairs', floorNum, 'Floor')}${stat('sword', st.kills, 'Kills')}
        ${stat('coin', inv.gold, 'Gold')}${stat('star', prog.level, 'Level')}${stat('clock', st.time > 0 ? fmtTime(st.time) : '—', 'Time')}</div>
      <p class="seed">Seed ${runSeed} · ${theme.name}</p>
      <div class="btns"><button class="primary" id="againBtn">Start a new run</button><button data-act="copySeed">${Icons.svg('copy')} Copy seed</button></div></div>`;
  }
  // ---- inventory ---------------------------------------------------------
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const colorOf = it => it.type === 'arrows' ? '#a88a5a' : itemColor(it);
  const rarOf = it => it.tier !== undefined ? it.tier : it.type === 'wand' && WANDS[it.kind].legendary ? 4 : -1;    // the tier index that drives the glow, -1 for plain stock
  const nameHtml = it => `<span style="color:${itemColor(it)}">${itemName(it)}${it.n > 1 && it.type !== 'key' ? ' ×' + it.n : ''}</span>`;
  const sub = it => it.base === 'spear' ? (isLimp(it) ? 'Legendary spear · LIMP' : `Legendary spear · ${it.charges}/${WSTATS.spear.kills} kills left`)
    : it.type === 'weapon' ? tierName(it) + ' ' + it.base
    : it.type === 'armor' ? tierName(it) + ' ' + ARMOR_LABEL[it.slot].toLowerCase()
    : it.type === 'wand' ? `Wand · ${it.charges} charge${it.charges === 1 ? '' : 's'}` : it.type === 'rage' ? `Legendary recorder · ${it.charges} play${it.charges === 1 ? '' : 's'}`
    : it.type === 'shield' ? tierName(it) + ' shield'
    : { potion: 'Potion', food: 'Food', rechargewand: 'Recharge wand', lockpick: 'Tool', key: 'Key' }[it.type] || '';
  const selected = () => !sel ? null : sel.src === 'pack' ? inv.find(sel.id) : inv.equip[sel.slot];
  const entryItem = e => !e ? null : e.src === 'pack' ? inv.find(e.id) : inv.equip[e.slot];
  let hov = null;                                                                  // the tile under the mouse: the details panel previews it

  // Rise and fall against the equipped piece, as small green/red arrows.
  function compare(it) {
    const chip = (v, good, txt) => `<span class="d ${v === 0 ? 'eq' : good ? 'up' : 'dn'}">${v === 0 ? '=' : v > 0 ? '▲' : '▼'} ${txt}</span>`;
    const sg = (v, n) => (v >= 0 ? '+' : '') + v.toFixed(n);
    let body = '';
    if (it.type === 'weapon') {
      const a = weaponStats(it), b = weaponStats(inv.equip.weapon);
      if (a.ranged || b.ranged) return '';
      const d = a.dmg - b.dmg, s = a.dur - b.dur, z = x => Math.abs(x) < 0.005 ? 0 : x;
      body = chip(z(d), d > 0, `${sg(d, 1)} damage`) + chip(z(s), s < 0, `${sg(s, 2)} s swing`);
    } else if (it.type === 'armor') {
      const cur = inv.equip[it.slot];
      const d = Math.round((armorStats(it).red - (cur ? armorStats(cur).red : 0)) * 100);
      body = chip(d, d > 0, `${d >= 0 ? '+' : ''}${d}% ${ARMOR_ZONE[it.slot]} protection`);
    } else return '';
    return `<div class="cmp"><span class="lbl">vs equipped</span>${body}</div>`;
  }

  // Little drawn pictures of the three one-of-a-kind pieces (upgrades' itemIcon). Ian's Hog is drawn standing tall, or limp and sagging.
  // mini drops the LIMP label (too small to read in a tile).
  function itemIcon(it, mini) {
    const svg = inner => `<svg class="icon" width="74" height="96" viewBox="0 0 74 96">${mini ? inner.replace(/<text[^>]*>LIMP<\/text>/, '') : inner}</svg>`;
    if (it.base === 'spear') {
      if (isLimp(it)) return svg('<path d="M14 90 C 24 50, 36 36, 52 30 C 62 28, 64 40, 60 56" fill="none" stroke="#b8a888" stroke-width="5" stroke-linecap="round"/><path d="M14 90 C 24 50, 36 36, 52 30 C 62 28, 64 40, 60 56" fill="none" stroke="#9a5a64" stroke-width="1" stroke-dasharray="3 4"/><polygon points="55,54 65,54 60,82" fill="#8e8a92"/><rect x="54" y="50" width="12" height="5" fill="#8a8068"/><path d="M60 46 l-3 -8 M60 46 l3 -8" stroke="#8a6068" stroke-width="3"/><text x="4" y="12" fill="#e8908a" font-size="11" font-weight="700">LIMP</text>');
      return svg('<line x1="37" y1="92" x2="37" y2="26" stroke="#e6d4ae" stroke-width="5" stroke-linecap="round"/><path d="M35 90 q4 -10 0 -20 t1 -18 t-1 -18 M39 86 q-3 -8 1 -16 t-1 -14" fill="none" stroke="#a04a58" stroke-width="1"/><polygon points="37,2 45,26 29,26" fill="#d8dce4" stroke="#fff" stroke-width="1"/><rect x="32" y="26" width="10" height="5" fill="#d9a830"/><path d="M37 34 l-4 12 h8 z" fill="#c02a2a"/>');
    }
    if (it.unique === 'dunce') return svg('<polygon points="37,4 62,84 12,84" fill="#f4f1e4" stroke="#bbb" stroke-width="2"/><ellipse cx="37" cy="86" rx="28" ry="6" fill="#e6e2d0" stroke="#bbb"/><text x="37" y="66" text-anchor="middle" fill="#c02a2a" font-size="30" font-weight="900" font-family="serif">D</text><circle cx="37" cy="5" r="4" fill="#c02a2a"/>');
    if (it.kind === 'bust') return svg('<rect x="33" y="30" width="6" height="60" rx="3" fill="#5a3a20" transform="rotate(12 36 60)"/><circle cx="26" cy="26" r="10" fill="#fff" stroke="#ddd"/><ellipse cx="22" cy="42" rx="4" ry="8" fill="#fff"/><ellipse cx="32" cy="46" rx="3" ry="6" fill="#fff"/><ellipse cx="18" cy="28" rx="3" ry="5" fill="#fff"/>');
    return '';
  }

  // One square icon tile (pack, quickslots, equipment, shop): rarity border, quantity or charges badge, optional quickslot key badge. Names live in the tooltip.
  function tileHtml(it, attrs = '', o = {}) {
    const r = rarOf(it);
    const bd = it.type === 'wand' || it.type === 'rage' ? it.charges : it.base === 'spear' ? (isLimp(it) ? 0 : it.charges) : it.n > 1 && it.type !== 'key' ? '×' + it.n : '';
    const tip = itemName(it) + (sub(it) ? ' · ' + sub(it) : '');
    return `<div class="tile${r >= 0 ? ' r' + r : ''}${o.cls ? ' ' + o.cls : ''}" ${attrs} style="--rc:${colorOf(it)}" title="${esc(tip)}">${itemIcon(it, true) || Icons.of(it)}${o.quick ? `<span class="qn">${o.quick}</span>` : ''}${bd !== '' && bd !== undefined ? `<span class="bd">${bd}</span>` : ''}</div>`;
  }

  function slotBox(slot, label) {
    const it = inv.equip[slot];
    const on = sel && sel.src === 'equip' && sel.slot === slot ? 'sel' : '';
    const tile = it ? tileHtml(it, `data-equip="${slot}"`, { cls: on }) : `<div class="tile empty ${on}" data-equip="${slot}" title="${label}: empty">${Icons.slot(slot)}</div>`;
    return `<div class="eslot ${slot}">${tile}<span class="lbl">${label}</span></div>`;
  }

  const SLOTTABLE = ['weapon', 'potion', 'wand', 'food', 'rage', 'rechargewand'];
  const hogOf = () => [inv.equip.weapon, ...inv.pack].find(i => i && i.type === 'weapon' && i.base === 'spear');

  // The right-hand panel: the hovered item if there is one, else the selected one. Only the selected item shows its buttons
  // (every button acts on the selection), so a hover that is not the selection says so instead.
  function detailHtml() {
    const hovIt = entryItem(hov), selIt = selected();
    const it = hovIt || selIt;
    if (!it) return `<div class="dscroll"><div class="empty">${Icons.svg('bag')}<div>Hover an item to preview it.<br>Click it to select it.</div></div></div>`;
    const src = hovIt ? hov : sel, fromPack = src.src === 'pack', isSel = it === selIt;
    const lines = itemLines(it).map(l => `<li>${l}</li>`).join('');
    const btn = (a, l, cls = '') => `<button data-act="${a}"${cls ? ` class="${cls}"` : ''}>${l}</button>`;
    let acts = '';
    if (isSel) {
      let main = '', rest = '';
      if (fromPack) {
        if (it.type === 'weapon' || it.type === 'armor' || it.type === 'shield') main += btn('equip', 'Equip', 'primary');
        if (it.type === 'potion') main += btn('drink', 'Drink', 'primary');
        if (it.type === 'food') main += btn('eat', 'Eat', 'primary');
        if (it.type === 'rage') main += btn('play', 'Play it', 'primary');
        if (it.type === 'rechargewand') {                                            // pick which wand to recharge (upgrades)
          const wands = [inv.equip.weapon, ...inv.pack].filter(rechargeable);
          main += wands.length ? wands.map(wd => btn('rech' + wd.id, `Recharge ${itemName(wd)} (${isLimp(wd) ? 'LIMP' : wd.charges + '/' + chargeMax(wd)})`)).join('') : '<span class="dim">You have no wand or spear to recharge.</span>';
        }
        const hog = hogOf();
        if (hog && hog !== it && sacrificable(it) && hog.charges < WSTATS.spear.kills) main += btn('feed', `Sacrifice to Ian's Hog (+${SACRIFICE_GAIN[it.tier]})`);   // not offered when it is already full
        if (SLOTTABLE.includes(it.type)) rest += `<span class="qchips"><span class="lbl">Quickslot</span>${[0, 1, 2, 3].map(i => `<button class="chipb${inv.quick[i] === it.id ? ' on' : ''}" data-act="q${i}" title="Put on quickslot ${i + 1}">${i + 1}</button>`).join('')}</span>`;
        if (it.type !== 'key') rest += btn('drop', 'Drop', 'danger');
      } else if (it.type === 'armor' || it.type === 'shield') main += btn('unequip', 'Unequip');
      else main += '<span class="dim">Equipped. Equip another from the pack to swap.</span>';
      acts = `<div class="acts">${main}${rest}</div>`;
    } else acts = '<div class="acts"><span class="hint">Click to select it and see what you can do.</span></div>';
    const lore = itemLore(it);
    return `<div class="dscroll"><div class="dhead"><div class="dicon" style="--rc:${colorOf(it)}">${itemIcon(it) || Icons.of(it)}</div>
        <div><div class="nm">${nameHtml(it)}</div><div class="sub">${sub(it)}${fromPack ? '' : ' · equipped'}</div></div></div>
      ${lore ? `<div class="lore">"${lore}"</div>` : ''}${fromPack ? compare(it) : ''}<ul class="stats">${lines}</ul></div>${acts}`;
  }

  // Level, stat points and skills, and what the floor is asking of you.
  function charHtml() {
    const need = prog.level >= PROG.maxLevel ? 0 : xpNeed(prog.level);
    const card = (kind, d, have, max, can) => {
      const n = max || Math.max(10, Math.ceil((have + 1) / 5) * 5);
      const bar = `<div class="bar${max ? ' pips' : ''}">${Array.from({ length: n }, (_, i) => `<i${i < have ? ' class="on"' : ''}></i>`).join('')}</div>`;
      const why = can ? `Spend a point on ${d.name}` : kind === 'skill' && max && have >= max ? 'Fully trained' : 'No points to spend';
      return `<div class="ccard"><span class="nm">${d.name}</span><span class="val">${have}${max ? `<small> / ${max}</small>` : ''}</span><span class="ds">${d.desc}</span>${bar}
        <button class="plus" data-act="up:${kind}:${d.id}" title="${why}" aria-label="${why}"${can ? '' : ' disabled'}>+</button></div>`;
    };
    const left = prog.pts + prog.skp;
    const pct = v => Math.max(0, Math.min(100, v * 100)).toFixed(1) + '%';
    return `<div class="note">${invNote || (left ? 'Points are spent for good.' : 'Kill things and finish encounters to level up.')}</div>
      <div class="chead">
        <div class="lvl"><b>${prog.level}</b><span>Level</span></div>
        <div class="meters">
          <div class="mrow"><span>XP</span><div class="mbar xp"><i style="width:${pct(need ? prog.xp / need : 1)}"></i></div><em>${need ? `${Math.floor(prog.xp)} / ${need}` : 'Maximum'}</em></div>
          <div class="mrow"><span>HP</span><div class="mbar hp"><i style="width:${pct(inv.hp / inv.maxHp)}"></i></div><em>${Math.ceil(inv.hp)} / ${inv.maxHp}</em></div>
          <div class="mrow"><span>Food</span><div class="mbar food"><i style="width:${pct(hunger.v / 100)}"></i></div><em>${Math.round(hunger.v)} · ${hunger.stage}</em></div>
        </div>
        <div class="ptsbadge${left ? ' on' : ''}">${left ? `${left} point${left === 1 ? '' : 's'} to spend` : 'No points to spend'}<small>Stats ${prog.pts} · Skills ${prog.skp}</small></div>
      </div>
      <h3>Stats</h3><div class="cgrid">${STATS.map(d => card('stat', d, prog.stat[d.id], 0, prog.pts > 0)).join('')}</div>
      <h3>Skills</h3><div class="cgrid">${SKILLS.map(d => card('skill', d, prog.skill[d.id], d.max, prog.skp > 0 && prog.skill[d.id] < d.max)).join('')}</div>`;
  }

  function invHeader(title) {
    const chip = (icon, text, full, tip = '') => `<span class="chip${full ? ' full' : ''}" title="${tip}">${Icons.svg(icon)}${text}</span>`;
    return `<div class="hdr"><h1>${title}</h1>
      <div class="tabbar"><button data-act="tab:pack" class="${invTab === 'pack' ? 'on' : ''}">Pack</button>
        <button data-act="tab:char" class="${invTab === 'char' ? 'on' : ''}">Character${prog.pts || prog.skp ? '<span class="dot" title="Unspent points"></span>' : ''}</button></div>
      <span class="sp"></span>
      <div class="chips">${chip('coin', `<span class="vh">Gold </span>${inv.gold}`, 0, 'Gold')}${chip('arrow', `<span class="vh">Arrows </span>${inv.arrows}/${QUIVER_MAX}`, 0, 'Arrows in the quiver')}${chip('bag', `<span class="vh">Pack </span>${inv.pack.length}/${PACK_MAX}`, inv.pack.length >= PACK_MAX, 'Pack slots used')}</div>
      <button class="xbtn" data-act="closeInv" title="Close (${keyName(KEYS.inventory)} or Esc)">${Icons.svg('x')} Close <kbd>${keyName(KEYS.inventory)}</kbd></button></div>`;
  }

  function renderInv() {
    const quest = questLine(floor);
    const old = invPanel.querySelector('.body'), keep = old ? old.scrollTop : 0;
    const keys = [1, 2, 3, 4].map(n => keyName(KEYS['slot' + n])).join(', ');
    const foot = `<div class="foot"><div>${quest ? `<div class="quest">${quest}</div>` : ''}<div class="hint">${invTab === 'char' ? 'Stat and skill points are spent for good.' : `Click to select, double-click to equip or use. Quickslot chips 1 to 4 assign an item to ${keys} in play.`}</div></div></div>`;
    if (invTab === 'char') {
      invPanel.innerHTML = `<div class="win wide">${invHeader('Pack')}<div class="body">${charHtml()}</div>${foot}</div>`;
    } else {
      const slots = inv.quick.map((_, i) => {
        const it = inv.quickItem(i), key = keyName(KEYS['slot' + (i + 1)]);
        return `<div class="qslot">${it ? tileHtml(it, `data-quick="${i}"`, { quick: key }) : `<div class="tile empty" data-quick="${i}" title="Quickslot ${i + 1}: empty"><span class="qn">${key}</span></div>`}
          <span class="nm"${it ? ` title="${esc(itemName(it))}"` : ''}>${it ? esc(itemName(it)) : 'empty'}</span></div>`;
      }).join('');
      const grid = Array.from({ length: PACK_MAX }, (_, i) => {
        const it = inv.pack[i];
        if (!it) return '<div class="tile empty"></div>';
        const q = inv.quick.indexOf(it.id);
        return tileHtml(it, `data-pack="${it.id}"`, { cls: sel && sel.src === 'pack' && sel.id === it.id ? 'sel' : '', quick: q >= 0 ? q + 1 : '' });
      }).join('');
      const bars = [['head', 'Head'], ['body', 'Body'], ['legs', 'Legs']].map(([z, l]) => { const r = inv.armorRed(z);
        return `<div class="abar"><span>${l}</span><i><b style="width:${Math.min(100, r / 0.6 * 100).toFixed(0)}%"></b></i><em>${Math.round(r * 100)}%</em></div>`; }).join('');
      const buffs = Object.entries(inv.buffs).map(([k, t]) => `${k} ${Math.ceil(t)}s`).join(', ');
      invPanel.innerHTML = `<div class="win wide">${invHeader('Pack')}
        <div class="body fit"><div class="inv3">
          <div><h3>Equipped</h3><div class="doll">${slotBox('helmet', 'Helmet')}${slotBox('weapon', 'Weapon')}${slotBox('chest', 'Chest')}${slotBox('offhand', 'Off-hand')}${slotBox('boots', 'Boots')}</div>
            <div class="armor">${bars}<div class="small">Armour noise +${inv.armorNoise()} m${buffs ? ` · Active: ${buffs}` : ''}</div></div></div>
          <div><h3>Backpack</h3><div class="pack">${grid}</div></div>
          <div class="dcol"><h3>Details</h3><div class="detail">${detailHtml()}</div></div>
        </div>
        <div class="qbar"><span class="qlbl">Quickslots</span>${slots}</div></div>
        ${invNote ? `<div class="note" style="margin:8px 0 0"><b>${esc(invNote)}</b></div>` : ''}${foot}</div>`;
    }
    const nb = invPanel.querySelector('.body'); if (nb) nb.scrollTop = keep;
  }

  function invAct(a) {
    const it = selected();
    invNote = '';
    if (a === 'closeInv') return closeInv();
    if (a.startsWith('tab:')) { invTab = a.slice(4); return; }
    if (a.startsWith('up:')) { const [, kind, id] = a.split(':'); spendPoint(kind, id); return; }
    if (!it) return;
    if (a === 'eat') { inv.eatReq = it; sel = null; return closeInv(); }
    if (a === 'play') { inv.rageReq = it; sel = null; return closeInv(); }
    else if (/^rech\d+$/.test(a)) { const tgt = [inv.equip.weapon, ...inv.pack].find(i => i && i.id === +a.slice(4)); invNote = inv.recharge(it, tgt); if (!inv.find(it.id)) sel = null; }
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
    listening = null; note = ''; armAbandon = false; openedAt = performance.now();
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
    sel = null; invNote = ''; hov = null;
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
    const cd = e.target.closest('.card.long');                                      // a cut-off codex card opens and closes in place (no re-render)
    if (cd && !e.target.closest('[data-act]')) { const o = cd.classList.toggle('open'); cd.setAttribute('aria-expanded', o); return; }
    const t = e.target.closest('[data-tab],[data-g],[data-bind],[data-act],[data-q],[data-t],[data-snd]');
    if (!t) return;
    if (t.dataset.act === 'copySeed') { try { navigator.clipboard.writeText(String(runSeed)); t.lastChild.textContent = ' Copied'; } catch (x) { t.lastChild.textContent = ' Seed is shown above'; } return; }   // (the end screen shares this panel: no re-render)
    if (t.dataset.act !== 'abandon') armAbandon = false;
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
    else if (t.dataset.act === 'abandon') { if (!armAbandon) { armAbandon = true; note = ''; } else { location.search = '?seed=' + ((Math.random() * 4294967296) >>> 0); return; } }   // two clicks: the first only asks
    renderPause();
  });
  pausePanel.addEventListener('input', e => {
    const id = e.target.id, r = e.target;
    if (id === 'cxq') { cxq = r.value; filterCodex(); return; }
    let txt;
    if (id === 'sFov') { settings.fov = +r.value; stage.applyQuality(); txt = settings.fov + '°'; }
    else if (id === 'sSens') { settings.sensitivity = +r.value; txt = settings.sensitivity.toFixed(2) + '×'; }
    else if (id === 'sVol') { Sfx.setVolume(+r.value); Sfx.unlock(); txt = Math.round(Sfx.volume * 100) + '%'; }
    else return;
    if (id !== 'sVol') saveSettings();
    r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100).toFixed(1) + '%');
    const v = el(id + 'V'); if (v) v.textContent = txt;
  });
  pausePanel.addEventListener('keydown', e => {
    if (e.target.id === 'cxq') { if (e.key === 'Escape' && cxq) { e.preventDefault(); e.stopPropagation(); cxq = ''; e.target.value = ''; filterCodex(); } else if (e.key !== 'Escape') e.stopPropagation(); return; }   // typing must not move the player; Esc clears the box first, then closes
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('card') && e.target.classList.contains('long')) { e.preventDefault(); e.target.click(); }
  });
  pausePanel.addEventListener('keyup', e => { if (e.target.id === 'cxq') e.stopPropagation(); });
  const invSyncSel = () => {
    for (const x of invPanel.querySelectorAll('.tile.sel')) x.classList.remove('sel');
    const s = sel && invPanel.querySelector(sel.src === 'pack' ? `[data-pack="${sel.id}"]` : `[data-equip="${sel.slot}"]`); if (s) s.classList.add('sel');
    invRefreshDetail();
  };
  const invRefreshDetail = () => { const d = invPanel.querySelector('.detail'); if (d) d.innerHTML = detailHtml(); };
  const tileKey = t => !t ? null : t.dataset.pack ? { src: 'pack', id: +t.dataset.pack } : t.dataset.equip ? { src: 'equip', slot: t.dataset.equip }
    : t.dataset.quick !== undefined ? (q => q ? { src: 'pack', id: q.id } : null)(inv.quickItem(+t.dataset.quick)) : null;
  const sameKey = (a, b) => a === b || (a && b && a.src === b.src && a.id === b.id && a.slot === b.slot);
  invPanel.addEventListener('mouseover', e => {                                       // hover previews an item in the details panel
    const k = tileKey(e.target.closest && e.target.closest('[data-pack],[data-equip],[data-quick]'));
    if (sameKey(k, hov)) return;
    hov = k; invRefreshDetail();
  });
  invPanel.addEventListener('mouseleave', () => { if (hov) { hov = null; invRefreshDetail(); } });
  invPanel.addEventListener('click', e => {
    const t = e.target.closest('[data-act],[data-pack],[data-equip],[data-quick]');
    if (!t) return;
    if (t.dataset.act) invAct(t.dataset.act);
    else if (t.dataset.pack) sel = { src: 'pack', id: +t.dataset.pack };
    else if (t.dataset.equip) sel = { src: 'equip', slot: t.dataset.equip };
    else if (t.dataset.quick) { const q = inv.quickItem(+t.dataset.quick); if (q) sel = { src: 'pack', id: q.id }; }
    if (!t.dataset.act) return invSyncSel();                                         // picking a tile changes only the highlight and the details, so a double-click still lands on the same element
    if (invPanel.classList.contains('on')) renderInv();
  });
  // Double-click: equip or use the item (a worn armour piece or shield comes off). Wands and the recharge wand go to the first free quickslot.
  invPanel.addEventListener('dblclick', e => {
    const t = e.target.closest('[data-pack],[data-equip]'), it = t && selected();
    if (!it) return;
    if (t.dataset.equip) { if (it.type === 'armor' || it.type === 'shield') invAct('unequip'); }
    else {
      const a = { weapon: 'equip', armor: 'equip', shield: 'equip', potion: 'drink', food: 'eat', rage: 'play' }[it.type];
      if (a) invAct(a);
      else if (SLOTTABLE.includes(it.type)) { const free = inv.quick.findIndex((_, i) => !inv.quickItem(i)); if (free >= 0) { invNote = ''; inv.assignQuick(free, it); } }
    }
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
  return { init, openPause, closePause, openInv, closeInv, renderInv, renderPause, allCards, tileHtml, colorOf, endHtml, iconHtml: it => itemIcon(it, true) || Icons.of(it) };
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
  const bar = q('.statusbar');
  // the status line: a spinner while something is happening, a green dot when connected or copied, a red one on a problem
  const say = t => { r('status').textContent = t; bar.dataset.k = !t ? '' : /^Problem/i.test(t) ? 'bad' : /^(Connected|Copied)/i.test(t) ? 'ok' : /^(Press Ctrl|Tick the)/i.test(t) ? '' : 'busy'; bar.style.display = t ? '' : 'none'; };
  const show = n => { for (const p of ['pick', 'room', 'mhost', 'mjoin', 'lobby']) pane(p).style.display = p === n ? 'block' : 'none'; };
  const syncAgree = () => { for (const b of netBtns) b.disabled = !agree.checked; root.classList.toggle('agreed', agree.checked); };
  agree.addEventListener('change', syncAgree);
  for (const ta of root.querySelectorAll('textarea, input')) { ta.addEventListener('keydown', e => e.stopPropagation()); ta.addEventListener('keyup', e => e.stopPropagation()); }   // typing must not move the player
  root.addEventListener('click', e => e.stopPropagation());
  const copy = async n => { const t = r(n); t.select(); try { await navigator.clipboard.writeText(t.value); say('Copied.'); } catch (err) { say('Press Ctrl+C.'); } };   // ('Copied.' only when the browser said it worked; the text stays selected for Ctrl+C)
  const fail = e => say('Problem: ' + (e && e.message || e));
  let attempt = 0;                                                                // a cancelled or replaced try must not write over the new one
  const room = (start, done) => { const n = ++attempt; coopS.onStatus = say; start().then(v => { if (n === attempt && done) done(v); }, e => { if (n === attempt) { show('pick'); fail(e); } }); };
  const allowed = () => { if (agree.checked) return true; say('Tick the "I understand" box first: the notice says what Co-op connects to.'); return false; };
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
