// ============================================================================
//  ICONS: one small inline-SVG set for the pack, character, shop, codex, HUD and menu screens.
//  24x24 line drawings that take their colour from CSS currentColor (the item's
//  rarity colour), so there are no image files and nothing is fetched. The three
//  one-of-a-kind pieces keep their own pictures (Screens.itemIcon).
//  The class is "ic" on purpose: tests look for svg.icon on the unique items only.
// ============================================================================
const Icons = (() => {
  const STAFF = '<path d="M4 20 13.500 10.500"/>';                                  // the shaft every wand shares; the tip says which wand it is
  const P = {
    sword: '<path d="M21 3 11.5 15.5 8.5 12.5Z" class="f"/><path d="M6.5 10.5 13.5 17.5M10 14 5.5 18.5"/><circle cx="4.4" cy="19.6" r="1.4"/>',
    dagger: '<path d="M18.5 5.5 12.5 14.5 9.5 11.5Z" class="f"/><path d="M8 10 14 16M11 13 6.5 17.5"/><circle cx="5.4" cy="18.6" r="1.3"/>',
    mace: '<path d="M4.5 19.5 14 10"/><circle cx="16.8" cy="7.2" r="3.6" class="f"/><path d="M16.8 1.8v1.4M16.8 11.2v1.4M11.4 7.2h1.4M20.8 7.2h1.4M13 3.4l1 1M19.6 10l1 1M20.6 3.4l-1 1M13 11l1-1"/>',
    spear: '<path d="M3.5 20.5 17 7"/><path d="M21 3 18.8 8.8 15.2 5.2Z" class="f"/><path d="M5.5 15.5 8.5 18.5"/>',
    bow: '<path d="M8 3.5C18.5 7 18.5 17 8 20.5Z" class="f"/><path d="M3.5 12H20M17 9.6 20 12 17 14.4"/>',
    shield: '<path d="M12 3 20 6v6c0 4.5-3.5 7.8-8 9-4.5-1.2-8-4.5-8-9V6Z" class="f"/><path d="M12 6.5V16M8.5 10h7"/>',
    helmet: '<path d="M4.5 19V11c0-4.200 3.300-7 7.500-7s7.500 2.800 7.500 7v8h-4v-4.500h-7V19Z" class="f"/><path d="M8.500 11h7"/>',
    chest: '<path d="M8 4 4 7l1.500 4L8 10v10h8V10l2.500 1L20 7l-4-3c-1 2-2.500 2.800-4 2.800S9 6 8 4Z" class="f"/><path d="M8 15h8"/>',
    boots: '<path d="M7.500 4H14v7.500l5.500 2.500c1.100.6 1.500 1.400 1.500 2.600v2.900H6.500Z" class="f"/><path d="M7 7.500h7M6.500 16.500H21"/>',
    // potions: four bottle shapes, so the kinds differ by outline as well as by liquid colour (the colour is the kind's own, from CSS)
    potion: '<path d="M7.200 15H16.800L18.600 18.200C19.200 19.600 18.200 21 16.500 21H7.500C5.800 21 4.800 19.600 5.400 18.200Z" class="f2"/><path d="M9.500 3h5M10.500 3v6L5.500 18c-.7 1.500.3 3 2 3h9c1.700 0 2.700-1.500 2-3L13.500 9V3"/>',
    potion_heal: '<path d="M7.200 15H16.800L18.600 18.200C19.200 19.600 18.200 21 16.500 21H7.500C5.800 21 4.800 19.600 5.400 18.200Z" class="f2"/><path d="M9.500 3h5M10.500 3v6L5.500 18c-.7 1.500.3 3 2 3h9c1.700 0 2.700-1.500 2-3L13.500 9V3"/><path d="M12 15.500v3.500M10.250 17.250h3.500"/>',
    vial: '<rect x="8.500" y="9" width="7" height="11.500" rx="3.500" class="f2"/><path d="M9.500 2.500h5M10.500 2.500v3.500M13.500 2.500v3.500M10.500 6 8.500 9.500v7.500a3.500 3.500 0 0 0 7 0V9.500L13.500 6"/>',
    jar: '<circle cx="12" cy="14.500" r="6.500" class="f2"/><path d="M10 2.500h4M10.500 2.500v4.200M13.500 2.500v4.200M10.500 6.700C7 8 5.500 10.800 5.500 14.500a6.500 6.500 0 0 0 13 0c0-3.700-1.500-6.500-5-7.800"/>',
    food: '<path d="M4 14c0-5 4-8 8-8s8 3 8 8c0 2-1 3-2.500 3h-11C5 17 4 16 4 14Z" class="f"/><path d="M9 9.500l1.500 3.500M12.500 9l1.500 3.500M16 10l1 3"/>',
    cheese: '<path d="M3.500 18V12L20.500 6v12Z" class="f"/><circle cx="9" cy="14.800" r="1.300"/><circle cx="15" cy="12" r="1.600"/><circle cx="16.800" cy="15.800" r=".9"/>',
    jerky: '<path d="M4 14.500c0-3 2-5.500 5-6.500l8.500-2.500c2-.6 3.500.8 3.500 2.700v5c0 2-1.500 3.800-3.500 4.300L9 19.500c-3 .8-5-1.600-5-5Z" class="f"/><path d="M9 11.500l1 3M13 10l1 3"/>',
    apple: '<path d="M12 7.500c-1.500-1.200-6.500-1.500-6.500 4.500 0 4.500 3 8 6.500 8s6.500-3.500 6.500-8c0-6-5-5.700-6.500-4.500Z" class="f"/><path d="M12 7.500V4M12.500 5c1-1.500 2.500-2 3.500-1.800"/>',
    stew: '<path d="M3.500 11.500h17c0 4.500-3.500 8-8.500 8s-8.500-3.500-8.500-8Z" class="f"/><path d="M8 8.500c0-1.200 1-1.500 1-2.700M12 8.500c0-1.200 1-1.500 1-2.700M16 8.500c0-1.200 1-1.500 1-2.700"/>',
    // wands: one shaft, a different emblem on the tip
    wand: STAFF + '<path d="M18.500 2l1.100 2.900L22.500 6l-2.900 1.100L18.500 10l-1.100-2.900L14.500 6l2.900-1.100Z" class="f"/><path d="M6 6v3M4.500 7.500h3"/>',
    wand_fire: STAFF + '<path d="M17 2.500c.4 2.300 3.500 3.700 3.500 6.700a3.500 3.500 0 0 1-7 0c0-1.400.6-2.300 1.300-3.200.2 1 .7 1.600 1.300 1.800.1-1.800.2-3.500.9-5.300Z" class="f"/>',
    wand_frost: STAFF + '<path d="M17.500 2v10M13.200 4.500l8.600 5M21.800 4.500l-8.600 5M16 3.300l1.500 1.300L19 3.300M16 10.700l1.500-1.300 1.500 1.300"/><circle cx="17.500" cy="7" r="1.300" class="f2"/>',
    wand_lightning: STAFF + '<path d="M19.500 1.800 13.800 8.300h3.700L15 13l6.500-7.200h-3.800Z" class="f"/>',
    wand_force: STAFF + '<circle cx="17" cy="7.500" r="1.900" class="f2"/><path d="M13.400 4a5.200 5.200 0 0 0 0 7M20.600 4a5.200 5.200 0 0 1 0 7"/>',
    wand_sleep: STAFF + '<path d="M18.500 2.800a5 5 0 1 0 2 8.600 4.300 4.300 0 0 1-2-8.600Z" class="f"/><path d="M21 1.800h2.500L21 4.800h2.500"/>',
    wand_recharge: STAFF + '<path d="M21 8.500a4.500 4.500 0 1 1-1.700-3.800"/><path d="M20.200 2v3.200h-3.200"/><circle cx="16.500" cy="8" r="1.200" class="f2"/>',
    key: '<circle cx="7.500" cy="7.500" r="4.200" class="f"/><circle cx="7.500" cy="7.500" r="1.400"/><path d="M10.500 10.500 20.500 20.500M16 16l2.800-2.800M18.800 18.800l2-2"/>',
    pick: '<rect x="2.500" y="15.200" width="8" height="4.600" rx="2.300" class="f" transform="rotate(-45 6.500 17.500)"/><path d="M9.500 14.500 18.200 5.800c1.200-1.200 3.200-.9 3.600.8"/><path d="M12.500 11.500l1.800 1.800"/>',
    horn: '<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4Z" class="f"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
    coin: '<circle cx="12" cy="12" r="8.500" class="f"/><circle cx="12" cy="12" r="5.200"/><path d="M12 9.500v5"/>',
    arrow: '<path d="M4 20 19 5M12.500 5H19v6.500"/><path d="M4 20l1.500-4.500M7.500 18.500 9 14M10.500 17l-2-2M7 15.500 5.500 14"/>',
    scroll: '<path d="M7 4h11v13c0 1.700 1 3 2.500 3H8c-1.700 0-2.500-1.300-2.500-3V6c0-1.100.6-2 1.500-2Z" class="f"/><path d="M9.500 8.500h5.500M9.500 12h5.500"/>',
    bag: '<path d="M8 8c-2.500 1-4 4-4 8 0 3 1.500 4.500 4 4.500h8c2.500 0 4-1.500 4-4.500 0-4-1.500-7-4-8" class="f"/><path d="M8.500 4h7L14.500 8h-5Z"/><path d="M9 14.500h6"/>',
    heart: '<path d="M12 20.500C5 15.500 3.500 12 3.500 9a4.500 4.500 0 0 1 8.500-2 4.500 4.500 0 0 1 8.500 2c0 3-1.500 6.500-8.500 11.500Z" class="f"/>',
    // interface and codex glyphs
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    info: '<circle cx="12" cy="12" r="9" class="f"/><path d="M12 11v5.500M12 7.600v.2"/>',
    check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
    search: '<circle cx="10.500" cy="10.500" r="6"/><path d="M15 15l5 5"/>',
    copy: '<rect x="8.500" y="8.500" width="11" height="11" rx="2" class="f"/><path d="M15.500 8.500V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.500a2 2 0 0 0 2 2h2.500"/>',
    reset: '<path d="M4.500 12a7.500 7.500 0 1 0 2.300-5.400M4.500 4v4.500H9"/>',
    clock: '<circle cx="12" cy="12" r="8.500" class="f"/><path d="M12 7v5.200l3.500 2"/>',
    stairs: '<path d="M3.500 20h5v-4.500h5V11h5V6.500H21"/><path d="M3.500 20h17" class="f"/>',
    skull: '<path d="M12 3.500c-4.400 0-7 2.800-7 6.400 0 2.300 1 3.900 2.500 4.900V18h9v-3.200c1.500-1 2.500-2.600 2.500-4.900 0-3.600-2.600-6.400-7-6.400Z" class="f"/><circle cx="9.200" cy="10.500" r="1.400"/><circle cx="14.800" cy="10.500" r="1.400"/><path d="M10.500 18v2.500M13.500 18v2.500"/>',
    crown: '<path d="M4 8l4 4 4-6 4 6 4-4-1.500 10h-13Z" class="f"/><path d="M6 20.500h12"/>',
    flame: '<path d="M12 3c.5 3 4.500 5 4.500 9.500a4.500 4.500 0 0 1-9 0c0-2 1-3.200 2-4.500.2 1.500.8 2.300 1.500 2.500C11 8.500 11 5.500 12 3Z" class="f"/>',
    drop: '<path d="M12 3.500s6 6.500 6 11a6 6 0 0 1-12 0c0-4.500 6-11 6-11Z" class="f"/>',
    eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z" class="f"/><circle cx="12" cy="12" r="2.800"/>',
    wave: '<circle cx="6" cy="12" r="1.600" class="f2"/><path d="M10 8.500Q12.500 12 10 15.500M14 5.500Q18 12 14 18.500M18 3Q23.500 12 18 21"/>',
    dash: '<path d="M5 6l6 6-6 6M12 6l6 6-6 6"/>',
    lock: '<rect x="5" y="10.500" width="14" height="10" rx="2" class="f"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500M12 14.500v2.500"/>',
    chestbox: '<path d="M3.500 11V19h17v-8" class="f"/><path d="M3.500 11a8.500 5 0 0 1 17 0Z" class="f"/><path d="M12 12.500v3.500"/>',
    altar: '<path d="M5 20.500h14M7 20.500v-6h10v6M9 14.500V11h6v3.500" class="f"/><path d="M12 3c1 1.500 2 2.200 2 3.500a2 2 0 0 1-4 0C10 5.200 11 4.500 12 3Z"/>',
    star: '<path d="M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.800-5.200-2.800-5.200 2.800 1-5.800L3.500 9.700l5.900-.8Z" class="f"/>',
    question: '<path d="M9 9a3 3 0 1 1 4.500 2.600c-1 .6-1.500 1.200-1.500 2.400M12 17.500v.1"/>',
    user: '<circle cx="12" cy="8" r="3.800" class="f"/><path d="M4.500 20c.6-4 3.500-6 7.500-6s6.900 2 7.500 6" class="f"/>',
    users: '<circle cx="9" cy="8.500" r="3.200" class="f"/><path d="M3 19.500c.5-3.500 3-5.200 6-5.200s5.500 1.700 6 5.200" class="f"/><circle cx="17" cy="9.500" r="2.500"/><path d="M17 14.500c2.200.2 3.800 1.600 4.200 4.500"/>',
    wifi: '<path d="M3 9.500a13 13 0 0 1 18 0M6 13a8.500 8.500 0 0 1 12 0M9 16.500a4 4 0 0 1 6 0"/><circle cx="12" cy="19.500" r=".9" class="f2"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
    keyboard: '<rect x="2.500" y="6" width="19" height="12" rx="2" class="f"/><path d="M6 10h.1M9.500 10h.1M13 10h.1M16.500 10h.1M7 14h10"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h5M13 12h7"/><circle cx="15" cy="7" r="2" class="f"/><circle cx="9" cy="17" r="2" class="f"/><circle cx="11" cy="12" r="2" class="f"/>',
    speaker: '<path d="M4 9.500h3.500L12 5.500v13l-4.500-4H4Z" class="f"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
    monitor: '<rect x="3" y="4.500" width="18" height="12" rx="2" class="f"/><path d="M9 20.500h6M12 16.500v4"/>',
    gamepad: '<path d="M7 7h10a4 4 0 0 1 4 4.500l-.7 4.800a2 2 0 0 1-3.300 1.200L15 15.500H9L7 17.500a2 2 0 0 1-3.300-1.200L3 11.500A4 4 0 0 1 7 7Z" class="f"/><path d="M8.500 10v3M7 11.500h3M15.500 10.500h.1M17.500 12.500h.1"/>',
    cpu: '<rect x="6.500" y="6.500" width="11" height="11" rx="2" class="f"/><path d="M9.500 3v3.500M14.500 3v3.500M9.500 17.500V21M14.500 17.500V21M3 9.500h3.500M3 14.500h3.500M17.500 9.500H21M17.500 14.500H21"/>',
  };
  const svg = (name, extra) => `<svg class="ic${extra ? ' ' + extra : ''}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || P.scroll}</svg>`;
  // Which glyph an item gets. A slot name ('weapon', 'offhand', 'helmet', 'chest', 'boots') gives the empty-slot silhouette.
  const SLOT = { weapon: 'sword', offhand: 'shield', helmet: 'helmet', chest: 'chest', boots: 'boots' };
  const POTION = { heal: 'potion_heal', stamina: 'vial', swift: 'vial', might: 'jar', stoneskin: 'jar', shadow: 'potion' };
  function name(it) {
    if (!it) return 'scroll';
    switch (it.type) {
      case 'weapon': return P[it.base] ? it.base : 'sword';
      case 'armor': return SLOT[it.slot] || 'chest';
      case 'shield': return 'shield';
      case 'potion': return POTION[it.kind] || 'potion';
      case 'food': return P[it.kind] ? it.kind : 'food';                         // bread is the plain 'food' loaf; cheese, jerky, apple and stew have their own
      case 'wand': return P['wand_' + it.kind] ? 'wand_' + it.kind : 'wand';
      case 'rechargewand': return 'wand_recharge';
      case 'rage': return 'horn';
      case 'key': return 'key';
      case 'lockpick': return 'pick';
      case 'arrows': return 'arrow';
      case 'gold': return 'coin';
      default: return 'scroll';
    }
  }
  return { svg, name, of: (it, extra) => svg(name(it), extra), slot: (s, extra) => svg(SLOT[s] || 'scroll', extra), names: () => Object.keys(P) };
})();
