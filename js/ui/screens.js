// ============================================================================
//  SCREENS: start, pause (controls / settings / codex) and the pack.
//  All of it is plain DOM over the canvas, so it costs the renderer nothing.
// ============================================================================

const Screens = (() => {
  const pausePanel = el('pause'), invPanel = el('inv'), startPanel = el('start');
  let tab = 'settings', gtab = 'items', listening = null, note = '', lastAssign = 0, openedAt = 0;
  let sel = null, invNote = '';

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
      card('item:gold', 'Gold', '#e8c860', ['Money. There is no merchant yet, so it is only a score for now.']),
      card('item:arrows', 'Arrows', '#c8c8c8', ['Ammunition. The bow is not usable yet.']),
      card('item:stones', 'Throwing Stones', '#b8b2a4', [
        'Press the interact key with nothing in front of you to throw one where you are looking.',
        'It lands with a clatter. Guards who hear it walk over to look, and they will not look twice at the same spot.',
        'The single cheapest way to move a sentry off a door.']),
      card('item:key', 'Keys', '#e8c860', ['Opens one locked room on this floor. Each key hides in a chest somewhere reachable.']),
    ];
    for (const k of Object.keys(POTIONS)) out.push(card('potion:' + k, POTIONS[k].name, POTIONS[k].color,
      [POTIONS[k].desc, 'Found on potion shelves, in chests and barrels, and on the dead.']));
    return out;
  }
  function equipCards() {
    const weapons = ['dagger', 'sword', 'mace'].map(b =>
      card('weapon:' + b, WEAPON_NAMES[b], '#c8c8c8', itemLines({ type: 'weapon', base: b, tier: 0 }).concat('Shown at Common tier.')));
    const armor = [];
    for (const s of ARMOR_SLOTS) ARMOR_NAMES[s].forEach((n, cls) =>
      armor.push(card(`armor:${s}:${cls}`, n, '#c8c8c8', itemLines({ type: 'armor', slot: s, cls, tier: 0 }).concat('Shown at Common tier.'))));
    const tiers = TIERS.map((t, i) => card('tier:' + i, `${t.name} tier`, t.color,
      [`Multiplies weapon damage and armour protection by Ã—${t.mul}.`,
       i === 4 ? 'Legendary weapons carry their own names.' : 'Deeper floors, vaults, armouries and bosses roll higher.']));
    return { weapons, armor, tiers };
  }
  function enemyCards() {
    return [
      card('enemy:goblin', 'Goblin Guard', '#8fbf5a', [
        `${TUNE.enemyHp} HP. Carries a random weapon and sometimes armour, which shows on the model and soaks damage in that zone.`,
        'Sees in a cone, and sees further the better lit you are. Crouching in shadow roughly halves its reach.',
        'Hears footsteps, fights, chests being opened and stones landing. Walls halve what carries.',
        'Calls out what it saw. Everyone in earshot adopts the same belief and converges.',
        'Only two press the attack at once; the rest take flanking stations and circle until a slot opens.',
        'Loses you and it searches where you could be hiding, not where you were standing.',
        'Finds a body and the whole floor goes up.',
        'Take it from behind while unaware: a dagger kills outright.']),
      card('enemy:boss', 'Cave Warlord', '#c0503a', [
        `Boss of floor 5. ${TUNE.bossHp} HP in heavy plate, and it hits nearly twice as hard as a guard.`,
        'Sleeps in the middle of the arena until you come close. Cannot be sneak-killed, is not staggered by normal hits.',
        'A parry still staggers it, and a sprint still outruns it.',
        'Drops an Epic piece (small chance of Legendary), more equipment and gold. The stairs stay sealed until it falls.']),
    ];
  }

  // ---- panels ------------------------------------------------------------
  function controlsHtml() {
    const rows = CONTROL_LABELS.map(([a, label]) =>
      `<div class="row"><span>${label}</span><button data-bind="${a}" class="${listening === a ? 'on' : ''}">${listening === a ? 'press a keyâ€¦' : keyName(KEYS[a])}</button></div>`).join('');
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
      <div class="row"><span>Field of view <b class="dim">${settings.fov}Â°</b></span>
        <input type="range" id="sFov" min="65" max="100" step="1" value="${settings.fov}"></div>
      <div class="row"><span>Mouse sensitivity <b class="dim">${settings.sensitivity.toFixed(2)}Ã—</b></span>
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
      <div class="row dim"><span>Draw calls this floor</span><span id="statDraw">â€”</span></div>
      <div class="row dim"><span>Triangles this floor</span><span id="statTri">â€”</span></div>`;
  }

  function codexHtml() {
    const sections = { items: 'Items', equipment: 'Equipment', enemies: 'Enemies' };
    const tabs = Object.entries(sections).map(([k, v]) => `<button data-g="${k}" class="${gtab === k ? 'on' : ''}">${v}</button>`).join(' ');
    let body, all;
    if (gtab === 'items') { all = itemCards(); body = `<div class="cards">${all.join('')}</div>`; }
    else if (gtab === 'equipment') {
      const e = equipCards(); all = [...e.weapons, ...e.armor, ...e.tiers];
      body = `<h3>Weapons</h3><div class="cards">${e.weapons.join('')}</div>
              <h3>Armour</h3><div class="cards">${e.armor.join('')}</div>
              <h3>Tiers</h3><div class="cards">${e.tiers.join('')}</div>`;
    } else { all = enemyCards(); body = `<div class="cards">${all.join('')}</div>`; }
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
  const nameHtml = it => `<span style="color:${itemColor(it)}">${itemName(it)}${it.type === 'potion' ? ' Ã—' + it.n : ''}</span>`;
  const sub = it => it.type === 'weapon' || it.type === 'armor'
    ? tierName(it) + (it.type === 'armor' ? ' ' + ARMOR_LABEL[it.slot].toLowerCase() : '')
    : it.type === 'potion' ? 'Potion' : 'Key';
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
    return `<div class="box${on}" data-equip="${slot}">${it ? `${nameHtml(it)}<small>${label} Â· ${sub(it)}</small>`
      : `<span class="dim">${label}: empty</span>`}</div>`;
  }

  function renderInv() {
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
        ${nameHtml(it)}<small>${sub(it)}${q >= 0 ? ` Â· slot ${q + 1}` : ''}</small></div>`;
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
        if (it.type === 'potion') buttons += btn('drink', 'Drink');
        if (it.type === 'weapon' || it.type === 'potion') buttons += [0, 1, 2, 3].map(i => btn('q' + i, `â†’ ${i + 1}`)).join('');
        if (it.type !== 'key') buttons += btn('drop', 'Drop');
      } else if (it.type === 'armor') buttons += btn('unequip', 'Unequip');
      else buttons += '<span class="dim">Equipped. Equip another from the pack to swap.</span>';
      detail = `<div class="nm">${nameHtml(it)}</div><div class="dim">${sub(it)}${fromPack ? '' : ' Â· equipped'}</div>
        <ul>${lines}</ul>${fromPack && compare(it) ? `<div class="cmp">${compare(it)}</div>` : ''}${buttons}`;
    }
    const arm = ['head', 'body', 'legs'].map(z => `${z} ${Math.round(inv.armorRed(z) * 100)}%`).join(', ');
    const buffs = Object.entries(inv.buffs).map(([k, t]) => `${k} ${Math.ceil(t)}s`).join(', ');
    invPanel.innerHTML = `<div class="win">
      <h1>The Pack</h1>
      <h2>Gold ${inv.gold} Â· Arrows ${inv.arrows}/${QUIVER_MAX} Â· Stones ${inv.stones}/${STONE_MAX} Â· ${inv.pack.length}/${PACK_MAX} carried</h2>
      <div class="body"><div class="cols">
        <div class="eq"><h3 style="margin-top:0">Equipped</h3>${slotBox('weapon', 'Weapon')}${slotBox('helmet', 'Helmet')}${slotBox('chest', 'Chest')}${slotBox('boots', 'Boots')}</div>
        <div><h3 style="margin-top:0">Backpack</h3><div class="grid">${grid}</div></div>
        <div><h3 style="margin-top:0">Details</h3><div class="detail">${detail}</div></div>
      </div>
      <div class="quick">${slots}</div>
      <div class="sum">Armour cuts damage: ${arm}. Armour noise +${inv.armorNoise()} m.${buffs ? ' Active: ' + buffs + '.' : ''}${invNote ? '<br><b>' + invNote + '</b>' : ''}</div>
      <div class="sum dim">Pickups go to the pack only. Put weapons and potions on a quickslot with the â†’ buttons, then press ${[1, 2, 3, 4].map(n => keyName(KEYS['slot' + n])).join(', ')} in play.</div>
      </div>
      <div class="foot"><span></span><button class="primary" data-act="closeInv">Close (${keyName(KEYS.inventory)})</button></div>
    </div>`;
  }

  function invAct(a) {
    const it = selected();
    invNote = '';
    if (a === 'closeInv') return closeInv();
    if (!it) return;
    if (a === 'equip') { inv.equipItem(it); sel = { src: 'equip', slot: it.type === 'weapon' ? 'weapon' : it.slot }; }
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
      ? `Field of view <b class="dim">${settings.fov}Â°</b>` : `Mouse sensitivity <b class="dim">${settings.sensitivity.toFixed(2)}Ã—</b>`;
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
