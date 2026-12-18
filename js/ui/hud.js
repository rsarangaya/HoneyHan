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
  let mapLegendSet = false;

  let logLines = [];
  const LOG_MAX = 7;
  let msgTimer = 0, markTimer = 0, dmgTimer = 0;
  let hudKey = '';

  const COLORS = { info: '#ddd6c4', good: '#86d58f', bad: '#e5796f', lore: '#e8c860', loot: '#d6c07a' };

  // a log line is dimmer the older it is in the list, and fades out with its age: full for 9 s, gone by 13 s (it stays in the DOM; only its opacity changes)
  const lineOpacity = (l, i, n) => { const age = (performance.now() - l.t) / 1000; return ((0.35 + 0.65 * (i + 1) / n) * (age < 9 ? 1 : Math.max(0, 1 - (age - 9) / 4))).toFixed(2); };

  function addLog(text, kind = 'info') {
    if (!text) return;
    logLines.push({ text, kind, t: performance.now() });
    while (logLines.length > LOG_MAX) logLines.shift();
    const box = el('log');
    // textContent, never innerHTML: a line can carry text a co-op partner or a data file supplied, and it must not be read as markup
    box.replaceChildren(...logLines.map((l, i, a) => {
      const d = document.createElement('div');
      d.style.color = COLORS[l.kind] || (/^#[0-9a-f]{3,8}$/i.test(l.kind) ? l.kind : COLORS.info); d.style.opacity = lineOpacity(l, i, a.length); d.textContent = l.text;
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
    addLog(/KILL/.test(text) ? text : 'Hit: ' + text.toLowerCase(), color);   // upgrades' mark(): every combat word is also a log line
    // The combat text is also what decides the parry and block sounds: the ring
    // of a parry belongs to the same instant as the word, so one call makes both
    // rather than every caller remembering to play the right one.
    if (typeof Sfx !== 'undefined') Sfx.mark(text);
  }

  // A word on the hit-mark spot that is not a hit: no log line, no sound (EXHAUSTED).
  function hint(text, color = '#fff') {
    const m = el('hitmark');
    m.textContent = text; m.style.color = color; m.style.opacity = 1; markTimer = 0.6;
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

    if (!mapLegendSet) { mapLegendSet = true; const lg = document.getElementById('mapLegend'); if (lg) lg.textContent = 'up = facing · N north · hold M: whole floor'; }
    // Facing: the player looks along (-sin yaw, -cos yaw) in (x, z). Canvas rotate(+yaw) carries that vector to "up",
    // so the local map turns with you and your arrow always points up. Hold M: whole floor, north up, arrow turns.
    const span = zoom ? Math.max(floor.w, floor.h) : 18;         // tiles across (the local view is about what you can see: reveal radius is 6)
    const S = MS / span;
    const ptx = player.x / TILE, ptz = player.z / TILE;
    const rr = zoom ? span : Math.ceil(span * 0.72) + 1;         // tiles from the player that can reach the canvas (corner of a rotated square)
    const x0 = Math.max(0, Math.floor(ptx - rr)), x1 = Math.min(floor.w - 1, Math.ceil(ptx + rr));
    const y0 = Math.max(0, Math.floor(ptz - rr)), y1 = Math.min(floor.h - 1, Math.ceil(ptz + rr));
    mctx.save();
    if (zoom) mctx.translate((MS - floor.w * S) / 2, (MS - floor.h * S) / 2);   // whole floor, centred, north up
    else { mctx.translate(MS / 2, MS / 2); mctx.rotate(player.yaw); mctx.translate(-ptx * S, -ptz * S); }

    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!explored[y * floor.w + x]) continue;
      const t = floor.tiles[y * floor.w + x];
      if (t === T_WALL) continue;
      mctx.fillStyle = t === T_STAIRS ? '#f0c64a' : t === T_START && floor.up ? '#5aa0ff' : t === T_DOOR ? '#c2762c' : '#56627a';   // gold: the way down, blue: the way back up
      mctx.fillRect(x * S, y * S, S + 0.6, S + 0.6);
    }
    // wall outline, drawn only beside explored floor, so the map reads as rooms
    mctx.fillStyle = '#1b2130';
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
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
      mctx.fillStyle = o.p.kind === 'chest' ? TIERS[o.p.tier | 0].color : o.p.kind === 'vaultchest' ? '#e8c860' : o.p.kind === 'merchant' ? '#6cf' : o.p.kind === 'questnpc' ? '#ff9a6a' : '#b08a5a';   // a chest's dot is its grade colour (upgrades)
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

    // the player: a bigger arrow with a dark outline and a faint view wedge. Local map: dead centre, always up.
    // Whole-floor map: at its real spot, turned to the heading (north up: forward is (-sin, -cos) so the angle is -yaw).
    mctx.save();
    if (zoom) { mctx.translate((MS - floor.w * S) / 2 + ptx * S, (MS - floor.h * S) / 2 + ptz * S); mctx.rotate(-player.yaw); }
    else mctx.translate(MS / 2, MS / 2);
    if (!zoom) {
      mctx.fillStyle = 'rgba(124,232,154,0.13)';
      mctx.beginPath(); mctx.moveTo(0, 0); mctx.arc(0, 0, MS * 0.26, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6); mctx.closePath(); mctx.fill();
    }
    mctx.beginPath(); mctx.moveTo(0, -11); mctx.lineTo(7.5, 9); mctx.lineTo(0, 5); mctx.lineTo(-7.5, 9); mctx.closePath();
    mctx.lineWidth = 2.5; mctx.strokeStyle = '#06070a'; mctx.stroke();
    mctx.fillStyle = '#7ce89a'; mctx.fill();
    mctx.restore();

    if (!zoom) {
      // north marker on the rim: world north (0, -z) carried by the same rotate(+yaw)
      const nx = MS / 2 + Math.sin(player.yaw) * (MS / 2 - 12), ny = MS / 2 - Math.cos(player.yaw) * (MS / 2 - 12);
      mctx.fillStyle = '#efe6d2'; mctx.font = 'bold 15px "Segoe UI", sans-serif'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle';
      mctx.lineWidth = 3; mctx.strokeStyle = '#06070a'; mctx.strokeText('N', nx, ny); mctx.fillText('N', nx, ny);
    }

    // a chevron on the rim pointing at the stairs (local view only, and only once they are off the canvas)
    if (!zoom) {
      const dx = (floor.stairs.x + 0.5) * TILE - player.x, dz = (floor.stairs.y + 0.5) * TILE - player.z;
      if (Math.hypot(dx, dz) / TILE * S < MS / 2 - 14) return;
      // same rotate(+yaw) as the map: screen vector (dx cos - dz sin, dx sin + dz cos); the angle from "up" is its atan2(x, -y)
      const sx = dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw), sy = dx * Math.sin(player.yaw) + dz * Math.cos(player.yaw);
      const a = Math.atan2(sx, -sy);
      const r = MS / 2 - 30;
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
    // flashes red when you try something tired (cb.exhT); orange while exhausted (an action there is slow); the sprint lock shows as before
    el('stamFill').style.background = cb.exhT > 0 && ((cb.exhT * 8) | 0) % 2 === 0 ? '#e0453a' : stamina < 25 && !dev.on ? '#d7822a' : canSprint ? 'var(--stam)' : '#b4452e';
    // the next dash charge coming back, under the stamina bar
    el('dashFill').style.width = (cb.dash.n >= PD.dashMax ? 100 : cb.dash.t / PD.dashRecharge * 100) + '%';
    el('dashFill').style.background = cb.dash.n < 1 && !dev.on ? '#6a7a8a' : cb.dashCd > 0 ? '#6a7a8a' : stamina >= TUNE.dashStam || dev.on ? '#7fd8ff' : '#8a5a4a';

    el('foodFill').style.width = hunger.v + '%';
    el('foodFill').style.background = hunger.stage === 'fed' ? '#d9a441' : hunger.stage === 'hungry' ? '#d9762f' : '#c8402e';

    if (boss && boss.def && boss.def !== bossDef) bossHud(boss.def);
    el('boss').style.display = boss && !boss.dormant && !boss.dead ? 'block' : 'none';
    el('xpFill').style.width = (prog.need ? prog.xp / prog.need * 100 : 100) + '%';
    if (boss) el('bossFill').style.width = Math.max(0, boss.hp / boss.maxHp * 100) + '%';
    el('alarm').style.opacity = squad ? Math.min(1, squad.alarm * 1.4) : 0;

    // quickslots: an icon tile in the item's colour, its key cap at the top left, a count or charges at the bottom right; the name is the tooltip
    const slots = inv.quick.map((_, i) => {
      const it = inv.quickItem(i), key = keyName(KEYS['slot' + (i + 1)]);
      if (!it) return `<div class="slot empty" title="Quickslot ${i + 1}: empty"><span class="k">${key}</span></div>`;
      const cnt = it.type === 'wand' || it.type === 'rage' ? it.charges : it.n > 1 ? '×' + it.n : '';
      const name = it.type === 'wand' || it.type === 'rage' ? `${itemName(it)} (${it.charges})` : it.n > 1 ? `${itemName(it)} ×${it.n}` : itemName(it);
      return `<div class="slot" style="--rc:${itemColor(it)}" title="${name.replace(/"/g, '&quot;')}"><span class="k">${key}</span>${Screens.iconHtml(it)}${cnt !== '' ? `<span class="q">${cnt}</span>` : ''}</div>`;
    }).join('');
    // the status line as chips (weapon, armour, gold, pack, level, dash, then hunger, statuses and buffs). The same words as the old text line.
    const chip = (icon, html, cls = '', tip = '') => `<span class="c${cls ? ' ' + cls : ''}"${tip ? ` title="${tip}"` : ''}>${icon ? Icons.svg(icon) : ''}${html}</span>`;
    const w = inv.equip.weapon, off = inv.equip.offhand;
    const arm = ['head', 'body', 'legs'].map(z => Math.round(inv.armorRed(z) * 100)).join('/');
    const chips = [
      chip(Icons.name(w), `<b style="color:${itemColor(w)}">${itemName(w)}</b>`
        + (off ? ` + <span style="color:${itemColor(off)}">${itemName(off)}</span>${wstats().ranged ? ' (stowed)' : ''}` : '')
        + (inv.swapT > 0 ? ' <i>(swapping)</i>' : ''), '', 'Weapon'),
      chip('shield', `armour ${arm}%`, '', 'Armour: head / body / legs'),
      chip('coin', `<span class="vh">gold </span>${inv.gold}`, '', 'Gold'),
      chip('bag', `<span class="vh">pack </span>${inv.pack.length}/${PACK_MAX}`, inv.pack.length >= PACK_MAX ? 'warn' : '', 'Pack slots used'),
    ];
    if (w.base === 'bow') chips.push(chip('arrow', `arrows ${inv.arrows}`, '', 'Arrows in the quiver'));
    if (w.base === 'spear') chips.push(chip('spear', w.charges > 0 ? w.charges + ' kills left' : 'limp', w.charges > 0 ? '' : 'warn'));
    chips.push(chip('star', `level ${prog.level}`, '', 'Level'));
    if (prog.pts || prog.skp) chips.push(chip('', `<b>points to spend: ${keyName(KEYS.inventory)}</b>`, 'pts'));
    chips.push(chip('dash', `dash <span class="pips">${'●'.repeat(cb.dash.n)}${'○'.repeat(Math.max(0, PD.dashMax - cb.dash.n))}</span>`, '', 'Dash charges'));
    if (hunger.stage !== 'fed') chips.push(chip('food', hunger.stage[0].toUpperCase() + hunger.stage.slice(1), 'warn', 'Hunger'));
    for (const [k, t] of pst.list()) chips.push(`<span class="c" style="border-color:${STATUS[k].color}99;color:${STATUS[k].color}">${STATUS[k].name} ${Math.ceil(t)}s</span>`);   // each with the seconds it has left
    for (const [k, t] of Object.entries(inv.buffs)) chips.push(chip('', `<span style="color:#9fd4a8">${k} ${Math.ceil(t)}s</span>`));
    const line = chips.join('');
    el('hpTxt').textContent !== (Math.ceil(inv.hp) + ' / ' + inv.maxHp) && (el('hpTxt').textContent = Math.ceil(inv.hp) + ' / ' + inv.maxHp);
    if (boss && !boss.dormant && !boss.dead) { const bt = Math.ceil(Math.max(0, boss.hp)) + ' / ' + Math.ceil(boss.maxHp); if (el('bossHp').textContent !== bt) el('bossHp').textContent = bt; }
    const key = slots + line + inv.hp;
    if (key === hudKey) return;
    hudKey = key;
    el('slots').innerHTML = slots;
    el('line').innerHTML = line;
  }
  // Run totals for the end screen (Screens.endHtml): play time (HUD.tick only runs while playing) and kills. awardKill (js/game/rpg.js) loads after this file,
  // so it is wrapped on the first tick; it counts every kill that pays XP once (not minions or allies).
  const stats = { kills: 0, time: 0 };
  let wrapped = false;
  function countKills() {
    if (wrapped || typeof awardKill !== 'function') return;
    wrapped = true;
    const orig = awardKill;
    try { window.awardKill = function (e) { const was = !!(e && e.paid); const r = orig.apply(this, arguments); if (e && e.paid && !was) stats.kills++; return r; }; } catch (x) {}
  }

  function tick(dt) {
    countKills(); stats.time += dt;
    const kids = el('log').children;
    for (let i = 0; i < kids.length && i < logLines.length; i++) { const o = lineOpacity(logLines[i], i, kids.length); if (kids[i].style.opacity !== o) kids[i].style.opacity = o; }   // fade by age
    if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) el('msg').style.opacity = 0; }
    if (markTimer > 0) { markTimer -= dt; if (markTimer <= 0) el('hitmark').style.opacity = 0; }
  }

  function objective(text) { el('objText').textContent = text; }
  function setPerf(text) { el('perf').textContent = text; }

  return { addLog, flash, mark, hint, damageFrom, reticle, stealth, drawMap, vitals, tick, objective, setPerf, stats };
})();

// Short global aliases: these are called from all over the gameplay code.
const flash = (t, k) => HUD.flash(t, k);
const addLog = (t, k) => HUD.addLog(t, k);
