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
    el('prompt').style.display = 'none'; setSearchBar(-1);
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

  const stacks = it => it.type === 'potion' || it.type === 'food' || it.type === 'lockpick';
  const fits = it => it.type === 'arrows' ? inv.arrows < QUIVER_MAX
    : inv.pack.length < PACK_MAX || (stacks(it) && inv.pack.some(i => i.type === it.type && i.kind === it.kind));   // the same test inv.add makes
  const chips = () => { const c = (ic, t, full) => `<span class="chip${full ? ' full' : ''}">${Icons.svg(ic)}${t}</span>`;
    return `<div class="chips">${c('coin', `<span class="vh">Gold </span>${inv.gold}`)}${c('arrow', `<span class="vh">Arrows </span>${inv.arrows}/${QUIVER_MAX}`)}${c('bag', `<span class="vh">Pack </span>${inv.pack.length}/${PACK_MAX}`, inv.pack.length >= PACK_MAX)}</div>`; };

  // One line: icon tile, name and kind, price chip, button. `off` is the reason the button is dead (it becomes the tooltip).
  function row(it, o) {
    const view = it.type === 'arrows' ? { ...it, label: 'Arrows', n: ARROW_PACK } : { ...it, n: 1 };
    const name = it.type === 'arrows' ? 'Arrows (pack of 5)' : `<span style="color:${itemColor(it)}">${itemName(it)}</span>`;
    return `<div class="srow" title="${tip(it)}">${Screens.tileHtml(view, '', { cls: 'sm' })}
      <div style="min-width:0"><div class="nm">${name}${o.star ? ' <b class="star" title="Featured">★</b>' : ''}</div><div class="kd">${kindText(it)}${o.qty > 1 ? ` · ${o.qty} in stock` : ''}${o.n > 1 ? ` · ×${o.n}` : ''}</div></div>
      ${o.price ? `<span class="price">${Icons.svg('coin')}${o.price}</span>` : '<span></span>'}
      <button data-act="${o.act}"${o.off ? ` disabled title="${o.off}"` : ''}>${o.label}</button></div>`;
  }

  function render() {
    const buy = (floor.shopStock || []).map((s, i) => row(s.item, { act: 'buy:' + i, label: s.qty <= 0 ? 'Sold out' : 'Buy', price: s.price, qty: s.qty, star: s.featured,
      off: s.qty <= 0 ? 'Sold out' : inv.gold < s.price ? `Not enough gold: ${s.price - inv.gold} more needed` : !fits(s.item) ? (s.item.type === 'arrows' ? 'Your quiver is full' : 'Your pack is full') : '' })).join('');
    const sell = inv.pack.length ? inv.pack.map(it => {
      const v = sellValue(it);
      return row(it, { act: 'sell:' + it.id, label: v ? 'Sell' : 'Not bought', price: v, n: it.n, off: v ? '' : it.type === 'key' ? 'The merchant does not buy keys' : 'The merchant will not buy that' });
    }).join('') : '<div class="empty-note">Your pack is empty.</div>';
    modal.root.innerHTML = `<div class="win wide">
      <div class="hdr"><h1>The Merchant</h1><span class="sp"></span>${chips()}<button class="xbtn" data-act="close" title="Close (Esc)">${Icons.svg('x')} Close <kbd>Esc</kbd></button></div>
      <div class="note quote">${note || '"Gold talks, stranger. Everything is for sale, and I pay 35% for whatever you carry."'}</div>
      <div class="shopcols">
        <div class="col"><h3>For sale</h3><div class="scroll">${buy}</div></div>
        <div class="col"><h3>Your pack</h3><div class="scroll">${sell}</div></div>
      </div>
      <div class="shopfoot">${Icons.svg('info')}Equipped gear cannot be sold: unequip it first.</div>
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
    modal.root.innerHTML = `<div class="win deal">
      <div class="hdr"><h1>The Shrine Bargain</h1></div>
      <div class="dealgrid">
        <div class="dcard ask"><span class="ico">${Icons.svg('heart')}</span><h3>The shrine asks</h3><p>${price.text}</p></div>
        <div class="dcard give"><span class="ico">${Icons.svg('star')}</span><h3>In return</h3><p>${BOON_TEXT[deal.boon]()}</p></div>
      </div>
      <div class="nbox dealnote note">${Icons.svg(note || price.bad ? 'info' : 'altar')}<span>${note || price.bad || 'The altar waits. You may walk away: it costs nothing.'}</span></div>
      <div class="foot"><button data-act="decline">Decline <kbd>Esc</kbd></button><button class="primary" data-act="accept" ${price.bad ? 'disabled' : ''}>Accept</button></div>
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
