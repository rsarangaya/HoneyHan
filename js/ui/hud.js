// ============================================================================
//  HUD
// ----------------------------------------------------------------------------
//  What the old build never told you: how visible you are, where the hit came
//  from, which way the stairs are, and whether the floor has noticed you.
//  All four are here, and none of them cost a draw call.
// ============================================================================

const HUD = (() => {
  const mini = el('mini'), mctx = mini.getContext('2d');
  const MS = mini.width;

  let logLines = [];
  const LOG_MAX = 7;
  let msgTimer = 0, markTimer = 0, dmgTimer = 0;
  let hudKey = '';

  const COLORS = { info: '#ddd6c4', good: '#86d58f', bad: '#e5796f', lore: '#e8c860', loot: '#d6c07a' };

  function addLog(text, kind = 'info') {
    if (!text) return;
    logLines.push({ text, kind, t: performance.now() });
    while (logLines.length > LOG_MAX) logLines.shift();
    const box = el('log');
    // textContent, never innerHTML: a line can carry text a co-op partner or a data file supplied, and it must not be read as markup
    box.replaceChildren(...logLines.map((l, i, a) => {
      const d = document.createElement('div');
      d.style.color = COLORS[l.kind] || COLORS.info; d.style.opacity = (0.35 + 0.65 * (i + 1) / a.length).toFixed(2); d.textContent = l.text;
      return d;
    }));
  }

  // The centre banner is for things you must react to. Lore and long lines go
  // to the log alone: printing the same sentence twice across the middle of
  // the screen and in the corner reads as a bug, not as emphasis.
  function flash(text, kind = 'info') {
    addLog(text, kind);
    if (kind === 'lore' || text.length > 56) return;
    const m = el('msg');
    m.textContent = text; m.style.color = COLORS[kind] || COLORS.info;
    m.style.opacity = 1; msgTimer = 3;
  }

  function mark(text, color = '#fff') {
    const m = el('hitmark');
    m.textContent = text; m.style.color = color; m.style.opacity = 1; markTimer = 0.8;
    // The combat text is also what decides the parry and block sounds: the ring
    // of a parry belongs to the same instant as the word, so one call makes both
    // rather than every caller remembering to play the right one.
    if (typeof Sfx !== 'undefined') Sfx.mark(text);
  }

  // Which way did that come from? A wedge on the reticle ring, rotated into
  // view space, fading over half a second.
  function damageFrom(px, pz, yaw, sx, sz, amount) {
    const a = Math.atan2(sx - px, sz - pz) - yaw + Math.PI;
    const arc = el('dmgArc');
    arc.style.transform = `rotate(${a * 180 / Math.PI}deg)`;
    arc.style.transition = 'none'; arc.style.opacity = Math.min(0.95, 0.35 + amount / 32);
    requestAnimationFrame(() => { arc.style.transition = 'opacity .55s'; arc.style.opacity = 0; });
    dmgTimer = 0.6;

    const f = el('flash');
    f.style.transition = 'none'; f.style.opacity = Math.min(1, 0.38 + amount / 28);
    requestAnimationFrame(() => { f.style.transition = 'opacity .35s'; f.style.opacity = 0; });
  }

  // ---- reticle: opens on swing, tightens when you are hidden -------------
  function reticle(spread, hostile) {
    const r = 3 + spread * 9;
    const set = (id, dx, dy, rot) => {
      const e = el(id);
      e.style.transform = `translate(${dx * r - 1}px, ${dy * r - 2.5}px) rotate(${rot}deg)`;
      e.style.background = hostile ? '#ff6a58' : '#fff';
    };
    set('cN', 0, -1, 0); set('cS', 0, 1, 0); set('cE', 1, 0, 90); set('cW', -1, 0, 90);
  }

  function stealth(lit, spotted, aware) {
    const box = el('stealth'), fill = el('stealthFill'), txt = el('stealthTxt');
    const show = aware > 0.04 || lit > 0.28;
    box.style.opacity = show ? 1 : 0;
    const v = spotted ? 1 : aware;
    fill.style.width = (v * 100).toFixed(0) + '%';
    fill.style.background = spotted ? '#e5493f' : v > 0.55 ? '#e8923a' : '#e8c860';
    txt.textContent = spotted ? 'spotted' : v > 0.55 ? 'suspicious' : lit > 0.45 ? 'in the light' : 'hidden';
    txt.style.color = spotted ? '#e5493f' : '#efe6d2';
  }

  // ---- minimap ----------------------------------------------------------
  // Rotated to face the player's heading, with the stairs marked even before
  // you find them: the floor is a stealth puzzle, not a maze puzzle.
  function drawMap(floor, explored, player, propObjs, enemies, squad, dev, rings, zoom) {
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.clearRect(0, 0, MS, MS);
    mctx.fillStyle = '#06070a'; mctx.fillRect(0, 0, MS, MS);

    const span = zoom ? Math.max(floor.w, floor.h) : 26;         // tiles across
    const S = MS / span;
    mctx.save();
    mctx.translate(MS / 2, MS / 2);
    if (!zoom) mctx.rotate(-player.yaw);
    mctx.translate(-player.x / TILE * S, -player.z / TILE * S);

    for (let y = 0; y < floor.h; y++) for (let x = 0; x < floor.w; x++) {
      if (!explored[y * floor.w + x]) continue;
      const t = floor.tiles[y * floor.w + x];
      if (t === T_WALL) continue;
      mctx.fillStyle = t === T_STAIRS ? '#f0c64a' : t === T_START && floor.up ? '#5aa0ff' : t === T_DOOR ? '#c2762c' : '#39414f';   // gold: the way down, blue: the way back up
      mctx.fillRect(x * S, y * S, S + 0.6, S + 0.6);
    }
    // wall outline, drawn only beside explored floor, so the map reads as rooms
    mctx.fillStyle = '#10141c';
    for (let y = 0; y < floor.h; y++) for (let x = 0; x < floor.w; x++) {
      if (floor.tiles[y * floor.w + x] !== T_WALL) continue;
      let near = false;
      for (const [dx, dy] of NEIGH8) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= floor.w || ny >= floor.h) continue;
        if (explored[ny * floor.w + nx]) { near = true; break; }
      }
      if (near) mctx.fillRect(x * S, y * S, S + 0.6, S + 0.6);
    }

    for (const o of propObjs) {
      if (o.p.opened || !explored[o.p.y * floor.w + o.p.x]) continue;
      mctx.fillStyle = o.p.kind === 'chest' || o.p.kind === 'vaultchest' ? '#e8c860' : '#9b8156';
      mctx.fillRect(o.p.x * S + S * 0.3, o.p.y * S + S * 0.3, S * 0.4 + 1, S * 0.4 + 1);
    }

    // guards: shown only when they can see you, or always in dev
    for (const e of enemies) {
      if (e.dead || e.inBrush) continue;                          // an enemy in Jungle brush is hidden on the map
      const known = dev || e.state === 'alert' || (e.aware > 0.25 && e.seen);
      if (!known) continue;
      mctx.fillStyle = e.state === 'alert' ? '#ff4136' : e.state === 'search' ? '#ff9a30' : '#ffd23a';
      mctx.beginPath(); mctx.arc(e.x / TILE * S, e.z / TILE * S, S * 0.22 + 1.5, 0, 7); mctx.fill();
      if (dev) {
        mctx.strokeStyle = mctx.fillStyle + '66'; mctx.beginPath();
        mctx.moveTo(e.x / TILE * S, e.z / TILE * S);
        mctx.lineTo(e.x / TILE * S - Math.sin(e.yaw) * S * 3, e.z / TILE * S - Math.cos(e.yaw) * S * 3);
        mctx.stroke();
      }
    }
    if (typeof coop !== 'undefined' && coop.on) coopDot(mctx, S);   // co-op: the partner's dot (js/net/coop.js)
    // the squad's shared belief: where they think you are
    if (squad && squad.lastKnown) {
      const k = squad.lastKnown;
      mctx.strokeStyle = '#ff4136aa'; mctx.lineWidth = 1.5;
      mctx.beginPath(); mctx.arc(k.x / TILE * S, k.z / TILE * S, S * 0.8, 0, 7); mctx.stroke();
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const n = rings[i]; n.t += 1 / 60;
      if (n.t > 0.7) { rings.splice(i, 1); continue; }
      mctx.strokeStyle = `rgba(130,205,255,${(1 - n.t / 0.7) * 0.75})`; mctx.lineWidth = 1;
      mctx.beginPath(); mctx.arc(n.x / TILE * S, n.z / TILE * S, n.r / TILE * S * (0.25 + n.t / 0.7 * 0.75), 0, 7); mctx.stroke();
    }
    mctx.restore();

    // the player, always dead centre
    mctx.save(); mctx.translate(MS / 2, MS / 2);
    if (zoom) mctx.rotate(player.yaw);
    mctx.fillStyle = '#7ce89a';
    mctx.beginPath(); mctx.moveTo(0, -8); mctx.lineTo(5.5, 7); mctx.lineTo(0, 4); mctx.lineTo(-5.5, 7);
    mctx.closePath(); mctx.fill();
    mctx.restore();

    // a chevron on the rim pointing at the stairs
    if (!zoom) {
      const dx = (floor.stairs.x + 0.5) * TILE - player.x, dz = (floor.stairs.y + 0.5) * TILE - player.z;
      const a = Math.atan2(dx, dz) - player.yaw;
      const r = MS / 2 - 12;
      const px = MS / 2 + Math.sin(a) * r, py = MS / 2 - Math.cos(a) * r;
      mctx.save(); mctx.translate(px, py); mctx.rotate(a);
      mctx.fillStyle = '#f0c64a'; mctx.globalAlpha = 0.85;
      mctx.beginPath(); mctx.moveTo(0, -7); mctx.lineTo(5, 4); mctx.lineTo(-5, 4); mctx.closePath(); mctx.fill();
      mctx.restore();
    }
  }

  // The boss bar's name and one notch per phase (upgrades' bossHud), rebuilt only when the boss's def changes.
  let bossDef = null;
  function bossHud(def) {
    bossDef = def; const bar = el('bossBar');
    el('bossName').textContent = def.name;
    while (bar.children.length > 1) bar.lastElementChild.remove();
    for (const p of def.phases) { const n = document.createElement('div'); n.className = 'bnotch'; n.style.left = p.at * 100 + '%'; bar.appendChild(n); }
  }

  // ---- the bottom strip --------------------------------------------------
  function vitals(inv, stamina, canSprint, boss, squad) {
    el('hpFill').style.width = (inv.hp / inv.maxHp * 100) + '%';
    el('stamFill').style.width = (stamina / STAMINA_MAX * 100) + '%';
    el('stamFill').style.background = canSprint ? 'var(--stam)' : '#b4452e';

    el('foodFill').style.width = hunger.v + '%';
    el('foodFill').style.background = hunger.stage === 'fed' ? '#d9a441' : hunger.stage === 'hungry' ? '#d9762f' : '#c8402e';

    if (boss && boss.def && boss.def !== bossDef) bossHud(boss.def);
    el('boss').style.display = boss && !boss.dormant && !boss.dead ? 'block' : 'none';
    el('xpFill').style.width = (prog.need ? prog.xp / prog.need * 100 : 100) + '%';
    if (boss) el('bossFill').style.width = Math.max(0, boss.hp / boss.maxHp * 100) + '%';
    el('alarm').style.opacity = squad ? Math.min(1, squad.alarm * 1.4) : 0;

    const slots = inv.quick.map((_, i) => {
      const it = inv.quickItem(i);
      const name = !it ? '' : it.type === 'wand' || it.type === 'rage' ? `${itemName(it)} (${it.charges})` : it.n > 1 ? `${itemName(it)} ×${it.n}` : itemName(it);
      const c = it ? itemColor(it) : '#ffffff44';
      return `<div class="slot" style="box-shadow:inset 0 0 0 1px ${c}55"><u>${i + 1}</u><span style="color:${c}">${name || '—'}</span></div>`;
    }).join('');
    const w = inv.equip.weapon;
    const arm = ['head', 'body', 'legs'].map(z => Math.round(inv.armorRed(z) * 100)).join('/');
    const buffs = Object.entries(inv.buffs).map(([k, t]) => `${k} ${Math.ceil(t)}s`).join(' · ');
    const status = Object.keys(STATUS).filter(k => pst.has(k)).map(k => STATUS[k].name).join(', ');
    const line = `<b style="color:${itemColor(w)}">${itemName(w)}</b>${inv.swapT > 0 ? ' <i>(swapping)</i>' : ''}`
      + ` &nbsp;·&nbsp; armour ${arm}% &nbsp;·&nbsp; stones ${inv.stones}`
      + ` &nbsp;·&nbsp; gold ${inv.gold} &nbsp;·&nbsp; pack ${inv.pack.length}/${PACK_MAX}`
      + (inv.equip.weapon.base === 'bow' ? ` &nbsp;·&nbsp; arrows ${inv.arrows}` : '')
      + (inv.equip.weapon.base === 'spear' ? ` &nbsp;·&nbsp; ${inv.equip.weapon.charges > 0 ? inv.equip.weapon.charges + ' kills left' : 'limp'}` : '')
      + `<br>level ${prog.level}${prog.pts || prog.skp ? ` <b style="color:#7fffd4">(points to spend: ${keyName(KEYS.inventory)})</b>` : ''} &nbsp;·&nbsp; dash ${'●'.repeat(cb.dash.n)}${'○'.repeat(Math.max(0, PD.dashMax - cb.dash.n))}`
      + (status ? ` &nbsp;·&nbsp; <span style="color:#ff9a7a">${status}</span>` : '')
      + (buffs ? `<br><span style="color:#9fd4a8">${buffs}</span>` : '');
    const key = slots + line + inv.hp;
    if (key === hudKey) return;
    hudKey = key;
    el('slots').innerHTML = slots;
    el('line').innerHTML = line;
  }

  function tick(dt) {
    if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) el('msg').style.opacity = 0; }
    if (markTimer > 0) { markTimer -= dt; if (markTimer <= 0) el('hitmark').style.opacity = 0; }
  }

  function objective(text) { el('objText').textContent = text; }
  function setPerf(text) { el('perf').textContent = text; }

  return { addLog, flash, mark, damageFrom, reticle, stealth, drawMap, vitals, tick, objective, setPerf };
})();

// Short global aliases: these are called from all over the gameplay code.
const flash = (t, k) => HUD.flash(t, k);
const addLog = (t, k) => HUD.addLog(t, k);
