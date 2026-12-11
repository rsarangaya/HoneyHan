// Optional encounters (DESIGN.md section 16): a stage rolls 0 to 2 of them on floors 2 to 4, at most one a floor, never on the
// shop floor or the boss floor. Today: the locked mini-boss room ('miniboss'), the shrine bargain ('shrine'), the wanted guard, the sneak thief, the prisoner rescue and the ally recruit.
// Skipping or declining costs nothing. Everything is seeded, so a seeded run repeats.
//   core/gen.js lays the encounter out (opts.quest -> floor.quest). This file rolls which floor gets which type, adds the mini-boss
//   after assignEnemyTypes, builds the runtime bits (name tag, altar spot), and runs the shrine's deal screen.
// A new type plugs in by adding a row to QUEST_TYPES and a layout branch in gen.js.
// No per-frame work: everything here runs at floor build, on a search finishing, or when the inventory or deal screen opens.
const QUESTS = {
  roll: { none: 25, one: 45, two: 30, floorMin: 2, floorMax: 4 },                        // odds (weights) of 0, 1 or 2 encounters per stage; floors they may land on
  // mini-boss: its body numbers are the 'miniboss' row of ENEMY_TYPES. Reward: Rare+ gear (minTier), gold goldMin..goldMax + goldPerFloor x floor, maybe a potion
  miniboss: { minTier: 2, goldMin: 30, goldMax: 50, goldPerFloor: 10, potion: 0.5 },
  // shrine: price weights, boon weights, the max HP price, the lowest max HP it will take you to, regen bonus, weapon boon tier range
  shrine: { priceHp: 1, priceGear: 1, pricePotions: 1, boonWeapon: 1, boonStamina: 1, boonTreasure: 1, hpLoss: 15, minMaxHp: 40, stamBonus: 0.25, weaponMinTier: 2, weaponMaxTier: 3 },
  // wanted guard: the reward is a potion (share potionShare, of kind potionKinds x potionN) or gear gearMinTier+ (a tier more from floor 3 on)
  wanted: { potionShare: 0.5, potionKinds: ['heal', 'might', 'stoneskin'], potionN: 2, gearMinTier: 2 },
  // sack thief: the sack is gold goldMin..goldMax + goldPerFloor x floor and one item of minTier+. think: seconds between flee decisions;
  // escapeDist: metres from the stairs' centre at which a running thief gets away; stairsBonus: extra tiles of appeal the stairs spot has;
  // keep: how much better a new spot must be to swap; giveUp: seconds out of sight before it calms down. Its speed is the 'sackthief' row of ENEMY_TYPES.
  // prisoner: the freed captive pays out in the safe room after the boss, ONE of: gear gearMinTier+ (scaled by the floor it was freed on), a potion pair
  // (potionKinds x potionN) or gold goldMin..goldMax + goldPerFloor x floor (the three weights pick which). speed: m/s it walks to the stairs; think: seconds
  // between its step re-plans; wait: seconds it stands there after the door opens.
  prisoner: { gearWeight: 1, potionWeight: 1, goldWeight: 1, gearMinTier: 2, potionKinds: ['heal', 'might', 'stoneskin'], potionN: 2, goldMin: 60, goldMax: 120, goldPerFloor: 20, speed: 3.2, think: 0.5, wait: 1.5 },
  // ally: the recruit's ask is a Healing Potion (share potionShare) or gold goldBase + goldPerFloor x floor. Once recruited it follows at followMin..followMax m
  // (walks when farther than followMax, stops inside followMin), at speed (catchUp when 8 m+ behind), and makes a walking noise of `noise` m every 0.6 s. think: seconds
  // between its target search and path re-plan. seeR: metres at which a guard can notice it (x the guard's sight); foeR: how far it looks for a fight; leash: it will not
  // fight when farther than this from you; bringR: it comes down the stairs with you if this close. A potion you drink within healR m heals it healAmt. After the boss,
  // its thank-you: gear gearMinTier+ (share rewardGearShare, scaled by the floor) or gold goldMin..goldMax + rewardGoldPerFloor x floor. Its body is the 'ally' row of ENEMY_TYPES.
  ally: { potionShare: 0.5, goldBase: 40, goldPerFloor: 15, healAmt: 40, healR: 4, followMin: 2.5, followMax: 3.8, speed: 3.2, catchUp: 5, noise: 4, think: 0.4, seeR: 9, foeR: 12, leash: 18, bringR: 6,
    rewardGearShare: 0.6, gearMinTier: 2, goldMin: 50, goldMax: 100, rewardGoldPerFloor: 20 },
  thief: { goldMin: 40, goldMax: 80, goldPerFloor: 15, minTier: 1, think: 0.5, escapeDist: 3.3, stairsBonus: 4, keep: 4, giveUp: 4 },
};
const MINIBOSS_NAMES = ['Grub the Butcher', 'Old Gnash', 'Mogra Bonecrusher', 'Skarn the Unwashed', 'Big Dreg', 'Hobb Ironjaw', 'Madam Cleaver', 'Rotgut Brannoch', 'Snaggle the Tall', 'Urkul Two-Pots'];
const SHRINE_GEAR_SLOTS = ['helmet', 'chest', 'boots', 'offhand'];                       // the equipped pieces a bargain may take (never the weapon)

// Which floor gets which type for this run: { floorNumber: type }. Seeded; at most one per floor.
function rollQuests(seed, maxFloor, shopFloor) {
  const rng = makeRng((seed ^ 0x2c1b3c6d) >>> 0), R = QUESTS.roll, out = {};
  const n = weightedIndex(rng, [R.none, R.one, R.two]), floors = [];
  for (let f = R.floorMin; f <= Math.min(R.floorMax, maxFloor - 1); f++) if (f !== shopFloor) floors.push(f);
  rng.shuffle(floors);
  const types = Object.keys(QUEST_TYPES), w = types.map(t => QUEST_TYPES[t].weight);
  const once = new Set();                                                                   // at most one prisoner and one ally per stage (rollQuests runs once per stage; their reward is paid in that stage's safe room)
  for (const f of floors.slice(0, n)) {
    let t = types[weightedIndex(rng, w)];
    if (once.has(t)) { const w2 = w.map((x, i) => once.has(types[i]) ? 0 : x); t = types[weightedIndex(rng, w2)]; }
    if (t === 'prisoner' || t === 'ally') once.add(t);
    out[f] = t;
  }
  return out;
}

// ---- the shrine's deal: ONE seeded deal per altar (a price and a boon). All the rules are plain functions of the inventory. ----
function rollDeal(seed) {
  const rng = makeRng((seed ^ 0x5b17e) >>> 0), S = QUESTS.shrine;
  return { price: ['maxhp', 'gear', 'potions'][weightedIndex(rng, [S.priceHp, S.priceGear, S.pricePotions])], slot0: rng.int(0, 3),
    boon: ['weapon', 'stamina', 'treasure'][weightedIndex(rng, [S.boonWeapon, S.boonStamina, S.boonTreasure])] };
}
// What the price is for this pack right now. A price that cannot be paid (no gear worn, no potions) becomes the max HP price.
function resolvePrice(deal, inv) {
  const S = QUESTS.shrine;
  if (deal.price === 'gear') for (let i = 0; i < 4; i++) { const slot = SHRINE_GEAR_SLOTS[(deal.slot0 + i) % 4], it = inv.equip[slot]; if (it) return { kind: 'gear', slot, text: `Give up your equipped ${slot === 'offhand' ? 'off-hand' : slot}: <b style="color:${itemColor(it)};font-size:inherit">${itemName(it)}</b> (${tierName(it)}${it.unique ? ', one of a kind' : ''}) for good` }; }
  if (deal.price === 'potions') { const st = inv.pack.filter(i => i.type === 'potion').sort((a, b) => b.n - a.n)[0]; if (st) return { kind: 'potions', stack: st, text: `Hand over all your ${itemName(st)} (x${st.n})` }; }
  return { kind: 'maxhp', text: `Lose ${S.hpLoss} max HP for the rest of the run (${inv.maxHp} to ${inv.maxHp - S.hpLoss})`, bad: inv.maxHp - S.hpLoss < S.minMaxHp && `Your max HP is too low to pay this.` };
}
const BOON_TEXT = { weapon: () => `A ${TIERS[QUESTS.shrine.weaponMinTier].name} or better weapon`, stamina: () => `+${Math.round(QUESTS.shrine.stamBonus * 100)}% stamina regeneration for the rest of the run`, treasure: () => 'An unknown treasure' };
// The boon as drop descriptors (seeded by the altar, so it never changes between looks).
function boonItems(deal, seed, floorNum) {
  const rng = makeRng((seed ^ 0xb00f) >>> 0), S = QUESTS.shrine;
  if (deal.boon === 'weapon') return [{ type: 'weapon', base: rng.pick(['dagger', 'sword', 'mace', 'bow']), tier: Math.max(S.weaponMinTier, Math.min(S.weaponMaxTier, rollTier(floorNum, rng, 1))) }];
  if (deal.boon === 'treasure') return rollLoot('vaultchest', floorNum, rng);
  return [];
}
// Pays the price and hands over the boon. Returns { ok, msg }; nothing changes when ok is false.
function applyDeal(inv, deal, seed, floorNum) {
  const price = resolvePrice(deal, inv), items = boonItems(deal, seed, floorNum);
  if (price.bad) return { ok: false, msg: price.bad };
  const need = items.filter(d => d.type !== 'gold' && d.type !== 'arrows').length, room = PACK_MAX - inv.pack.length + (price.kind === 'potions' ? 1 : 0);
  if (need > room) return { ok: false, msg: 'Make room in your pack first.' };
  if (price.kind === 'maxhp') { inv.maxHp -= QUESTS.shrine.hpLoss; inv.hp = Math.min(inv.hp, inv.maxHp); }
  else if (price.kind === 'gear') inv.equip[price.slot] = null;
  else inv.remove(price.stack);
  const got = items.map(d => inv.add(d)).filter(Boolean);
  if (deal.boon === 'stamina') { inv.stamBonus += QUESTS.shrine.stamBonus; got.push(`+${Math.round(QUESTS.shrine.stamBonus * 100)}% stamina regeneration`); }
  return { ok: true, msg: `The shrine takes its price. You receive: ${got.join(', ') || 'nothing'}.` };
}
