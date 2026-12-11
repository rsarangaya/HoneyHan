// ============================================================================
//  THE MERCHANT'S COUNTER AND THE SHRINE'S BARGAIN. Both pause the game, like
//  the pack. Plain DOM; the rules are in core/shop.js and core/quests.js.
// ============================================================================

// A modal over the game: its own state name, Esc closes it, clicks go to onAct.
function makeModal(stateName, onAct) {
  const root = document.createElement('div');
  root.className = 'panel';
  document.body.appendChild(root);
  const close = () => {
    root.classList.remove('on');
    if (state === stateName) state = 'play';
    player.keys = {};                      // do not reopen at once if the key is still held
    try { canvas.requestPointerLock(); } catch (e) {}
  };
  root.addEventListener('click', e => {
    const t = e.target.closest('[data-act]');
    if (t && !t.disabled) onAct(t.dataset.act, close);
  });
  addEventListener('keydown', e => {
    if (e.code === 'Escape' && state === stateName) { e.preventDefault(); e.stopImmediatePropagation(); close(); }   // not the pause menu too
  });
  const open = () => {
    state = stateName;
    try { document.exitPointerLock(); } catch (e) {}
    cb.want = false; cb.press = false; cb.draw = null; player.keys = {};
    el('prompt').style.display = 'none';
    root.classList.add('on');
  };
  return { root, open, close };
}

const shopUI = (() => {
  let note = '';
  const modal = makeModal('shop', (act, close) => {
    if (act === 'close') return close();
    const [kind, id] = act.split(':');
    if (kind === 'buy') note = buyFromStock(inv, floor.shopStock, +id).msg;
    else { const it = inv.find(+id); if (it) note = sellToMerchant(inv, it).msg; }
    render();
  });
  const nameHtml = it => it.type === 'arrows' ? 'Arrows (pack of 5)' : `<span style="color:${itemColor(it)}">${itemName(it)}</span>`;
  const kindText = it => it.type === 'arrows' ? 'Ammunition for the bow'
    : it.type === 'weapon' || it.type === 'armor' || it.type === 'shield' ? tierName(it) + (it.type === 'armor' ? ' ' + ARMOR_LABEL[it.slot].toLowerCase() : it.type === 'shield' ? ' shield' : '')
    : { potion: 'Potion', food: 'Food', wand: 'Wand', rechargewand: 'Recharge wand', lockpick: 'Tool', rage: 'Recording', key: 'Key' }[it.type] || '';
  const tip = it => it.type === 'arrows' || it.type === 'wand' ? '' : itemLines(it).join(' · ').replace(/"/g, '&quot;');

  function render() {
    const buy = (floor.shopStock || []).map((s, i) => `<div class="row" title="${tip(s.item)}">
        <span>${nameHtml(s.item)}${s.featured ? ' <b style="color:var(--gold)">★</b>' : ''}${s.qty > 1 ? ` <span class="dim">×${s.qty}</span>` : ''}<br><span class="dim">${kindText(s.item)}</span></span>
        <button data-act="buy:${i}" ${s.qty <= 0 || inv.gold < s.price ? 'disabled class="dim"' : ''}>${s.qty <= 0 ? 'Sold out' : 'Buy ' + s.price + 'g'}</button></div>`).join('');
    const sell = inv.pack.length ? inv.pack.map(it => {
      const v = sellValue(it);
      return `<div class="row" title="${tip(it)}"><span>${nameHtml(it)}${it.n > 1 ? ` <span class="dim">×${it.n}</span>` : ''}<br><span class="dim">${kindText(it)}</span></span>
        <button data-act="sell:${it.id}" ${v ? '' : 'disabled class="dim"'}>${v ? 'Sell ' + v + 'g' : 'Not bought'}</button></div>`;
    }).join('') : '<p class="dim">Your pack is empty.</p>';
    modal.root.innerHTML = `<div class="win">
      <h1>The Merchant</h1>
      <h2>Gold ${inv.gold} · Arrows ${inv.arrows}/${QUIVER_MAX} · Pack ${inv.pack.length}/${PACK_MAX}</h2>
      <div class="note">${note || '"Gold talks, stranger. Everything is for sale, and I pay 35% for whatever you carry."'}</div>
      <div class="body"><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
        <div><h3 style="margin-top:0">For sale</h3>${buy}</div>
        <div><h3 style="margin-top:0">Your pack</h3>${sell}<p class="dim">Equipped gear cannot be sold: unequip it first.</p></div>
      </div></div>
      <div class="foot"><span></span><button class="primary" data-act="close">Close (Esc)</button></div>
    </div>`;
  }
  function open() {
    if (state !== 'play' || !floor.shop) return;
    discover('item:shop', 'The Merchant');
    note = ''; render(); modal.open();
  }
  return { open, close: modal.close };
})();

const dealUI = (() => {
  let altar = null, deal = null, note = '';
  const modal = makeModal('deal', (act, close) => {
    if (act === 'accept') {
      const r = applyDeal(inv, deal, floor.quest.seed, effFloor());
      if (!r.ok) { note = r.msg; render(); return; }
      floor.quest.used = true; altar.p.opened = true;
      flash(r.msg); addLog(r.msg, 'good');
    }
    close();
  });
  function render() {
    const price = resolvePrice(deal, inv);
    modal.root.innerHTML = `<div class="win" style="width:min(520px,94vw)">
      <h1>The Shrine Bargain</h1>
      <h3>The shrine asks</h3><p>${price.text}</p>
      <h3>In return</h3><p>${BOON_TEXT[deal.boon]()}</p>
      <div class="note">${note || price.bad || 'The altar waits. You may walk away: it costs nothing.'}</div>
      <div class="foot"><button data-act="decline">Decline (Esc)</button><button class="primary" data-act="accept" ${price.bad ? 'disabled' : ''}>Accept</button></div>
    </div>`;
  }
  function open(o) {
    if (state !== 'play' || !floor.quest || floor.quest.used) return;
    altar = o; deal = floor.quest.deal || (floor.quest.deal = rollDeal(floor.quest.seed)); note = '';
    discover('quest:shrine', 'Shrine bargain');
    render(); modal.open();
  }
  return { open, close: modal.close };
})();
