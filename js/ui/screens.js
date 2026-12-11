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
  const card = (key, name, color, lines) => discovered.has(key)
    ? `<div class="card"><div class="nm" style="color:${color || '#efe6d2'}">${name}</div><ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul></div>`
    : `<div class="card locked"><div class="nm">???</div><ul><li>Not discovered yet.</li></ul></div>`;

  function itemCards() {
    const out = [
      card('item:gold', 'Gold', '#e8c860', ['Spend it with the goblin merchant: one floor of every stage has a shop.', 'Quest givers and thieves deal in it too.']),
      card('item:arrows', 'Arrows', '#c8c8c8', [`Ammunition for the bow. You carry up to ${QUIVER_MAX}.`, 'Some arrows can be picked up again where they land.']),
      card('item:stones', 'Throwing Stones', '#b8b2a4', [
        'Press the interact key with nothing in front of you to throw one where you are looking.',
        'It lands with a clatter. Guards who hear it walk over to look, and they will not look twice at the same spot.',
        'The single cheapest way to move a sentry off a door.']),
      card('item:key', 'Keys', '#e8c860', ['Opens one locked room on this floor. Each key hides in a chest somewhere reachable.']),
    ];
    for (const k of Object.keys(POTIONS)) out.push(card('potion:' + k, POTIONS[k].name, POTIONS[k].color,
      [POTIONS[k].desc, 'Found on potion shelves, in chests and barrels, and on the dead.']));
    out.push(
      card('item:chest', 'Chests', '#c89a5a', ['Hold the interact key to open one. Better chests take a little longer and roll better loot.']),
      card('chest:locked', 'Locked chests', '#c8ccd4', [`Pick the lock with a lockpick, or hit it: ${LOCKED.hits} blows (${LOCKED.maceHits} with a mace).`, `Smashing is loud (${LOCKED.noise} m) and breaks some potions. What is inside is a grade better either way.`]),
      card('chest:trap', 'Trapped chests', '#d8453f', ['A dart, a cloud of gas or an alarm bell.', 'Crouch while you open a chest to disarm whatever is in it. It takes twice as long.']),
      card('item:lockpick', 'Lockpick', '#c8ccd4', [`Opens a locked chest quietly. ${Math.round(LOCKPICK.breakChance * 100)}% chance to snap on each use.`]),
      card('item:hunger', 'Hunger', '#d9b57a', ['The food meter drains as you play, faster when you sprint or fight.', 'Hungry: stamina and healing slow and your stomach growls. Weak: less maximum stamina. Starving: no sprint, and you slowly lose health (it never kills).', 'Eating by a hearth is worth a quarter more.']),
      card('item:altar', 'Altars', '#b88aff', [`Kneel at a plain altar once to recover ${12} HP.`, 'An altar with a violet orb is a shrine: it offers a bargain you may decline.']),
      card('item:rechargewand', 'Recharge Wand', '#7fe8d8', [`Restores ${WAND.rechargeGain} charges to a wand (a rare one refills it), or stiffens Ian's Hog.`]),
      card('item:rage', "Hanahan's Rage", '#ff5a4a', [`Put it on a quickslot. Enemies within ${RAGE.radius} m fight each other for ${RAGE.dur} s. Very loud. Bosses ignore it.`]));
    return out;
  }
  const foodCards = () => Object.keys(FOOD).map(k => card('food:' + k, FOOD[k].name, FOOD[k].color,
    [FOOD[k].desc, `Takes ${FOOD[k].time} s to eat. Food feeds you, it does not heal.`]));
  const wandCards = () => Object.keys(WANDS).map(k => card('wand:' + k, WANDS[k].name, WANDS[k].color,
    [WANDS[k].desc, `${WANDS[k].charges} charges, then it crumbles. Noise ${WANDS[k].noise} m.`, 'Zapped from a quickslot while you keep your weapon in hand. Ignores armour and hit zones.']));
  const statusCards = () => Object.keys(STATUS).map(k => card('status:' + k, STATUS[k].name, STATUS[k].color, [STATUS[k].desc]));
  function equipCards() {
    const weapons = ['dagger', 'sword', 'mace', 'bow'].map(b =>
      card('weapon:' + b, WEAPON_NAMES[b], '#c8c8c8', itemLines({ type: 'weapon', base: b, tier: 0 }).concat('Shown at Common tier.')));
    weapons.push(card('weapon:spear', WEAPON_NAMES.spear, TIERS[4].color, itemLines({ type: 'weapon', base: 'spear', tier: 4, charges: WSTATS.spear.kills })),
      card('item:shield', 'Shield', '#c8c8c8', itemLines({ type: 'shield', tier: 0 }).concat('Shown at Common tier.')));
    const armor = [];
    for (const s of ARMOR_SLOTS) ARMOR_NAMES[s].forEach((n, cls) =>
      armor.push(card(`armor:${s}:${cls}`, n, '#c8c8c8', itemLines({ type: 'armor', slot: s, cls, tier: 0 }).concat('Shown at Common tier.'))));
    const tiers = TIERS.map((t, i) => card('tier:' + i, `${t.name} tier`, t.color,
      [`Multiplies weapon damage and armour protection by ×${t.mul}.`,
       i === 4 ? 'Legendary weapons carry their own names.' : 'Deeper floors, vaults, armouries and bosses roll higher.']));
    return { weapons, armor, tiers };
  }
  // Built from the type table, so a new creature gets a card without being written one.
  function enemyLines(k, T) {
    const level = v => v >= 1.25 ? 'keen' : v <= 0.7 ? 'poor' : '';
    const out = [`${Math.round(TUNE.enemyHp * (T.hpMul || 1))} HP on the first floor. Hits ${(T.dmgMul || 1) >= 1.4 ? 'hard' : (T.dmgMul || 1) <= 0.7 ? 'weakly' : 'as hard as a guard'}.`];
    if (T.elite) out.push('Elite.');
    if (level(T.vis || 1)) out.push(`Eyesight: ${level(T.vis || 1)}.`);
    if (T.hear === 0) out.push('Deaf.'); else if (level(T.hear || 1)) out.push(`Hearing: ${level(T.hear || 1)}.`);
    if (T.pack) out.push('Runs in packs.');
    if (T.ranged) out.push('Attacks from range: close the distance or use cover.');
    if (T.noStagger) out.push('Does not flinch.');
    if (T.blockFront < 1) out.push('Guards its front. Hit it from the side, from behind, or while it is stunned.');
    if (T.ambush) out.push('Lies in wait, perfectly still.');
    if (T.resistBleed) out.push('Does not bleed.');
    if (T.thief) out.push('Steals gold instead of wounding, then runs. Kill it to get it back.');
    if (T.fleer) out.push('Carries a sack of loot and never fights. Stop it before it reaches the stairs.');
    if (T.bomb) out.push('Carries a bomb.');
    return out;
  }
  const FOLK = new Set(['defector', 'prisoner', 'ally']);
  const enemyCards = () => Object.entries(ENEMY_TYPES).filter(([k]) => !FOLK.has(k))
    .map(([k, T]) => card('enemy:' + k, T.name, T.elite ? '#e0a060' : '#8fbf5a', enemyLines(k, T)));
  const bossCards = () => [...new Set(Object.values(BOSS_DEFS))].map(d => card('boss:' + d.id, d.name, d.color || '#c0503a', [
    d.theme ? `Waits at the bottom of the ${d.theme}.` : 'The boss of the cave.',
    'Sleeps until you come close. Cannot be sneak-killed and is not staggered by ordinary hits.',
    'Every attack is telegraphed: watch the ground and the wind-up.',
    'Drops Epic gear (sometimes Legendary) and gold. The rock to the north opens when it falls.']));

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

  function codexHtml() {
    const sections = { items: 'Items', supplies: 'Food & wands', equipment: 'Equipment', enemies: 'Enemies', bosses: 'Bosses', status: 'Statuses' };
    const tabs = Object.entries(sections).map(([k, v]) => `<button data-g="${k}" class="${gtab === k ? 'on' : ''}">${v}</button>`).join(' ');
    const grid = list => `<div class="cards">${list.join('')}</div>`;
    let body, all;
    if (gtab === 'equipment') {
      const e = equipCards(); all = [...e.weapons, ...e.armor, ...e.tiers];
      body = `<h3>Weapons</h3>${grid(e.weapons)}<h3>Armour</h3>${grid(e.armor)}<h3>Tiers</h3>${grid(e.tiers)}`;
    } else if (gtab === 'supplies') {
      const f = foodCards(), w = wandCards(); all = [...f, ...w];
      body = `<h3>Food</h3>${grid(f)}<h3>Wands</h3>${grid(w)}`;
    } else { all = { items: itemCards, enemies: enemyCards, bosses: bossCards, status: statusCards }[gtab](); body = grid(all); }
    const got = all.filter(x => !x.includes('card locked')).length;
    return `<div class="tabs">${tabs}<span class="dim" style="margin-left:auto;align-self:center">Discovered ${got} / ${all.length}</span></div>${body}`;
  }

  function renderPause() {
    const t = { controls: controlsHtml, settings: settingsHtml, codex: codexHtml }[tab]();
    pausePanel.innerHTML = `<div class="win">
      <h1>${session.started ? 'Paused' : 'HoneyHan'}</h1>
      <h2>Reforged</h2>
      <div class="tabs">
        <button data-tab="settings" class="${tab === 'settings' ? 'on' : ''}">Settings</button>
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
    else if (a === 'drop') { inv.remove(it); sel = null; }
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
    else if (t.dataset.q) { settings.quality = t.dataset.q; saveSettings(); stage.applyQuality(); note = 'Quality set to ' + t.dataset.q + '.'; }
    else if (t.dataset.t) { settings[t.dataset.t] = !settings[t.dataset.t]; saveSettings(); stage.applyQuality(); }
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
    el('btnPlay').addEventListener('click', () => { startPanel.classList.remove('on'); begin(); });
    el('btnOptions').addEventListener('click', () => openPause('settings'));
    el('btnCodex').addEventListener('click', () => openPause('codex'));
    discoverItem(inv.equip.weapon, true);
  }

  return { init, openPause, closePause, openInv, closeInv, renderInv, renderPause };
})();
