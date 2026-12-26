import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Drive the real pointer, menu, skill and CT paths with a deterministic clock.
const noop = () => {};
const gradient = { addColorStop: noop };
const context2d = new Proxy({
  measureText: text => ({ width: String(text).length * 9 }),
  createLinearGradient: () => gradient,
  createRadialGradient: () => gradient,
}, { get: (target, key) => target[key] ?? noop });

function element() {
  const events = new Map();
  const children = [];
  const attributes = new Map();
  return {
    children, open:false, disabled:false, hidden:false,
    append: child => children.push(child),
    replaceChildren: () => { children.length = 0; },
    getAttribute: name => attributes.get(name),
    setAttribute: (name, value) => attributes.set(name, value), focus: noop, blur: noop,
    showModal() { this.open = true; },
    close() { this.open = false; },
    querySelector(selector) {
      if (selector === 'button:not(:disabled)') return children.find(child => !child.disabled);
      if (selector === '[aria-pressed="true"]') {
        return children.flatMap(child => child.children).find(child => child.getAttribute('aria-pressed') === 'true');
      }
      return null;
    },
    dataset: {}, style: {}, classList: { add: noop, remove: noop, toggle: noop },
    querySelectorAll: () => [], getContext: () => context2d,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 620 }),
    addEventListener: (name, fn) => events.set(name, fn),
    fire: (name, event) => events.get(name)?.(event),
    setPointerCapture: noop,
  };
}

const canvas = element();
canvas.parentElement = element();
const deck = element();
const nodes = new Map([['game-canvas',canvas], ['touch-deck',deck], ['game-container',canvas.parentElement]]);
let nextFrame;
const runtimeErrors = [];
const storage = new Map();
let time = 0;
let seed = 0x51a77e;
const math = Object.create(Math);
math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const sandbox = vm.createContext({
  console:{ ...console, log:noop, error:(...args) => runtimeErrors.push(args.join(' ')) },
  Math: math, Date: class extends Date { static now() { return time; } },
  Image: class {},
  window: { matchMedia: element, addEventListener: noop },
  document: {
    body:element(),
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, element());
      return nodes.get(id);
    },
    querySelector: () => element(),
    createElement: element,
    addEventListener: noop,
  },
  localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  },
  navigator:{},
  requestAnimationFrame: callback => { nextFrame = callback; },
  setTimeout: () => 0, clearTimeout: noop,
});

for (const name of ['data', 'input', 'audio', 'ui', 'sprites', 'battle']) {
  const source = fs.readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
  vm.runInContext(source, sandbox, { filename: name + '.js' });
}
const { DATA, INPUT, UI, BATTLE } = vm.runInContext('({ DATA, INPUT, UI, BATTLE })', sandbox);
function tick(ms = 50) {
  time += ms;
  BATTLE.update(ms);
  UI.updateDialogue(ms);
  UI.updateParticles(ms);
  INPUT.flush();
}

function tap(x, y) {
  const event = { button: 0, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y };
  canvas.fire('pointerdown', event);
  canvas.fire('pointerup', event);
  tick();
}
const tapCell = ({ col, row }) => tap(34 + col * 52, 80 + row * 52);
const sameCell = (a, b) => a.col === b.col && a.row === b.row;
const distance = (a, b) => Math.abs(a.col-b.col) + Math.abs(a.row-b.row);

function takeTurn() {
  const { units, currentUnitIdx, inventory } = BATTLE.getTacticalState();
  const unit = units[currentUnitIdx];
  const enemies = units.filter(u => !u.dead && !u.isPlayer);
  const allies = units.filter(u => u.isPlayer);
  const lowest = allies.filter(u => !u.dead).sort((a, b) => a.hp/a.maxHp - b.hp/b.maxHp)[0];
  const fallen = allies.find(u => u.dead);
  const item = (key, target) => {
    tap(745, 220);
    tap(745, 202 + Object.keys(inventory).indexOf(key) * 34);
    tapCell(target);
    tick(400);
  };

  if (unit.latent >= 100 && (unit.name !== 'Sera' || fallen || lowest.hp < lowest.maxHp*0.55)) {
    tap(745, 533);
    return;
  }
  if (fallen && inventory.phoenix_ash) return item('phoenix_ash', fallen);
  if (lowest.hp / lowest.maxHp < 0.37 && inventory.hp_potion && unit.name !== 'Sera') return item('hp_potion', lowest);
  if (unit.mp < 15 && inventory.mp_potion && ['Theron', 'Sera'].includes(unit.name)) return item('mp_potion', unit);
  if (inventory.sunflare_vial && enemies.some(enemy => enemy.weak?.includes('light'))) {
    return item('sunflare_vial', enemies.find(enemy => enemy.weak?.includes('light')));
  }

  tap(745, 188);
  const { moveCells } = BATTLE.getTacticalState();
  const positions = [unit, ...moveCells];
  const threats = enemies.flatMap(enemy => enemy.intent?.threatenedCells || []);
  const positionScore = position => -threats.filter(cell => sameCell(position, cell)).length * 4
    - distance(unit, position) * 0.1;
  const abilities = unit.skills.slice(0, 5).map((key, index) => ({ key, index, ...DATA.SKILLS[key] }))
    .filter(skill => unit.mp >= skill.mp);
  const choices = [];
  for (const position of positions) {
    for (const skill of abilities) {
      if (skill.type === 'heal' && lowest.hp < lowest.maxHp*0.64) {
        choices.push({ position, skill, target: lowest, score: 92 + positionScore(position) });
      }
      if (skill.type === 'revive' && fallen) {
        choices.push({ position, skill, target: fallen, score: 130 + positionScore(position) });
      }
      if (!['physical', 'magic', 'hybrid'].includes(skill.type)) continue;
      for (const enemy of enemies) {
        if (skill.requiresUnacted && enemy.hasActedThisRound) continue;
        if (distance(position, enemy) > (skill.range || 1)) continue;
        const stat = skill.type === 'magic' ? unit.mag : unit.atk;
        const counter = DATA.counterMult(skill, enemy);
        const damage = (stat * skill.mult - enemy.def*0.4) * counter *
          (1 + 0.5*Math.min(3, unit.momentum)) * (enemy.staggered ? 1.5 : 1);
        const splash = skill.target === 'aoe3x3'
          ? enemies.filter(e => Math.abs(e.col-enemy.col) <= 1 && Math.abs(e.row-enemy.row) <= 1).length : 1;
        const score = Math.min(damage, enemy.hp)*0.75 + 23*Number(damage >= enemy.hp)
          + 13*Number(counter > 1) + (splash-1)*25 - skill.mp*0.34 + positionScore(position);
        choices.push({ position, skill, target: enemy, score });
      }
    }
  }
  const best = choices.sort((a, b) => b.score - a.score)[0];
  const moveScore = position => positionScore(position)
    - 6*Math.min(...enemies.map(enemy => distance(position, enemy)));
  const destination = best?.position || positions.sort((a, b) => moveScore(b) - moveScore(a))[0];
  if (sameCell(unit, destination)) tap(748, 223); // Cancel Move.
  else tapCell(destination);

  if (best) {
    for (let i = 0; i < Math.min(3, unit.momentum); i++) tap(872, 594);
    tap(745, 263 + best.skill.index*44);
    const { targetCells } = BATTLE.getTacticalState();
    if (targetCells.some(cell => sameCell(cell, best.target))) {
      tapCell(best.target);
      return;
    }
  }
  INPUT.press('End');
  tick();
}

function readyParty(index) {
  const members = index === 0 ? ['kael'] : index === 1 ? ['kael', 'lyra']
    : index === 2 ? ['kael', 'lyra', 'theron'] : ['kael', 'lyra', 'theron', 'sera'];
  return members.map(key => {
    const template = DATA.CHAR_TEMPLATES[key];
    const member = DATA.makeChar(template);
    if (index > 0) member.equipment = { ...template.startEquip };
    member.level = Math.max(1, Math.floor(index / 2) + 1);
    const gained = member.level - 1;
    member.baseMaxHp += gained*5;
    member.baseMaxMp += gained*3;
    member.baseAtk += gained*2;
    member.baseDef += gained*2;
    member.baseMag += gained*2;
    for (const [level, skill] of Object.entries(DATA.LEVEL_SKILL_UNLOCKS[key])) {
      if (+level <= member.level) member.skills.push(skill);
    }
    DATA.applyEquipment(member, member.equipment);
    member.hp = member.maxHp;
    member.mp = member.maxMp;
    return member;
  });
}

const battles = Object.values(DATA.BATTLES);
assert.equal(battles.filter(battle => !battle.optional || battle.id === 'battle5opt').length, 12);
assert.equal(battles.filter(battle => battle.id.startsWith('side')).length, 3);
assert.equal(battles.filter(battle => battle.spar).length, 2);
let earnedCombatBonds = false;
for (const [index, battle] of battles.entries()) {
  let outcome;
  const entryLevel = { sparMara:1, sparEastern:4, sideWatch:1, sideChoir:4, sideDebt:2 };
  const party = readyParty(entryLevel[battle.id] ?? index);
  const bonds = battle.optional ? { 'kael-lyra':50, 'kael-theron':25, 'lyra-theron':10 } : {};
  const items = battle.spar ? {} :
    { hp_potion:5, mp_potion:6, phoenix_ash:index > 0 ? 3 : 0, sunflare_vial:index === 0 ? 0 : 2 };
  BATTLE.startBattle(battle, party, (result, survivors, accepted, inventory, drops, stats) => {
    outcome = { result, survivors: (survivors || []).filter(unit => !unit.dead).map(unit => unit.name) };
    for (const [id, points] of Object.entries(stats.bondPoints)) {
      assert.ok(DATA.BOND_VIGNETTES[id] && points > 0 && points <= 8);
      earnedCombatBonds = true;
    }
  }, 'normal', items, bonds);
  const opening = BATTLE.getTacticalState();
  for (const enemy of opening.units.filter(unit => !unit.isPlayer && unit.intent)) {
    const plan = BATTLE.predictEnemyIntent(enemy);
    assert.deepEqual(plan, enemy.intent, battle.id + ' has a stale opening intent');
    assert.ok(plan.threatenedCells.every(cell => cell.col >= 0 && cell.col < 12 && cell.row >= 0 && cell.row < 7));
  }
  if (index === 0) {
    assert.ok(BATTLE.canQuickSave());
    BATTLE.quickSave();
    assert.ok(BATTLE.canQuickLoad());
    BATTLE.quickLoad();
    assert.deepEqual(BATTLE.getTacticalState().units, opening.units);
  }
  BATTLE.draw();
  for (let frame = 0; frame < 16000 && !outcome; frame++) {
    const phase = BATTLE.getPhase();
    if (UI.isDialogueActive() || phase === 'defeat') INPUT.press('Enter');
    else if (phase === 'playerMenu') {
      // Flush any impact freeze before issuing the next pointer command.
      tick(120);
      if (BATTLE.getPhase() === 'playerMenu') takeTurn();
    }
    tick();
    if (frame % 50 === 0) BATTLE.draw();
  }
  assert.ok(outcome, battle.id + ' failed to conclude');
  assert.equal(outcome.result, 'victory', battle.id + ' failed the seeded tactical run');
  assert.equal(new Set(outcome.survivors).size, outcome.survivors.length, 'Duplicate party member');
  const { battleTurnCount } = BATTLE.getTacticalState();
  console.log(`${battle.id.padEnd(8)} ${outcome.result.padEnd(7)} ${String(battleTurnCount).padStart(3)} turns  ${outcome.survivors.join(', ') || '—'}`);
}
assert.ok(earnedCombatBonds, 'The run did not earn any adjacent-turn or assist Bond points');
const [sparringKael] = readyParty(0);
sparringKael.hp = 1;
const sparDefeats = [];
BATTLE.startBattle(DATA.BATTLES.sparEastern, [sparringKael], result => sparDefeats.push(result), 'normal', {});
for (let frame = 0; frame < 2000 && BATTLE.getPhase() !== 'defeat'; frame++) {
  if (BATTLE.getPhase() === 'playerMenu') INPUT.press('End');
  tick();
}
assert.equal(BATTLE.getPhase(), 'defeat');
tap(450, 324);
tap(450, 324);
assert.deepEqual(sparDefeats, ['defeat'], 'A defeated spar must resolve exactly once via touch');
assert.equal(sparringKael.hp, 1, 'A spar must leave campaign health untouched');
console.log('12 campaign battles, 3 side battles and 2 duels completed with zero runtime errors.');


// Use the same game loop and campaign menu that players use. The DOM stub
// resolves button callbacks and the Canvas stub records render-time errors.
const saveKey = 'shattered_crown_v2_0';
storage.set(saveKey, JSON.stringify({
  version:'2.3', actProgress:3, gold:200, playerPos:{ tx:5, ty:10 },
  actTriggered:{ act4:true, act4opt:true }, bonds:{ 'kael-lyra':50 },
  party:Object.values(DATA.CHAR_TEMPLATES).map(template => ({ name:template.name })),
}));
for (const name of ['world','main']) {
  const source = fs.readFileSync(new URL(`../js/${name}.js`, import.meta.url), 'utf8');
  vm.runInContext(source, sandbox, { filename:name + '.js' });
}
const { WORLD, GAME } = vm.runInContext('({ WORLD, GAME })', sandbox);
const currentState = () => nodes.get('game-container').dataset.state;
const panel = nodes.get('world-panel');
const content = nodes.get('world-panel-content');

function stepGame(frames = 1) {
  for (let i = 0; i < frames; i++) {
    time += 50;
    nextFrame(time);
  }
}

function gameKey(key, frames = 1) {
  INPUT.press(key);
  stepGame(frames);
}

function gameTap(x, y) {
  const event = { button:0, pointerId:1, pointerType:'touch', clientX:x, clientY:y };
  canvas.fire('pointerdown', event);
  canvas.fire('pointerup', event);
  stepGame();
}

function openNpc(tx, ty) {
  const { px, py } = WORLD.getPlayerPos();
  gameTap(tx * 32 + 16 - Math.floor(Math.min(220, Math.max(0, px + 16 - 450))),
    ty * 32 + 16 - Math.floor(Math.min(84, Math.max(0, py + 16 - 310))));
  assert.ok(panel.open, 'Expected an NPC Action Card');
}

function panelButton(label) {
  const findButton = node => node.textContent?.startsWith(label) ? node
    : node.children.map(findButton).find(Boolean);
  const result = findButton(content);
  assert.ok(result, 'Missing button ' + label);
  return result;
}

function choose(label) {
  const button = panelButton(label);
  assert.ok(!button.disabled, label + ' is disabled');
  button.fire('click');
}

function finishDialogue() {
  for (let i = 0; i < 24 && UI.isDialogueActive(); i++) gameKey('Enter');
  assert.ok(!UI.isDialogueActive(), 'Dialogue did not finish');
}

function saveCampaign() {
  gameKey('Tab');
  assert.ok(UI.isMenuOpen());
  gameTap(430,80);
  gameTap(450,215);
  gameKey('Escape');
  return JSON.parse(storage.get(saveKey));
}

gameKey('Enter', 25);
assert.equal(currentState(), 'TITLE');
gameKey('ArrowDown');
gameKey('Enter', 25);
assert.equal(currentState(), 'WORLD');

openNpc(5,9);
choose('Barter');
finishDialogue();
openNpc(5,9);
assert.ok(panelButton('Barter').disabled, 'A completed Field Action was offered twice');
choose('Talk');
assert.equal(currentState(), 'SHOP');
gameKey('Enter');
gameKey('Escape');
let save = saveCampaign();
assert.equal(save.gold, 200 - DATA.shopBuyPrice(DATA.CONSUMABLES.hp_potion.price, 'emberShop', save.fieldActionsDone));
assert.equal(save.fieldActionsDone['emberShop-barter'], true);

WORLD.setPlayerPos(24,9);
openNpc(25,9);
choose('Inquire');
finishDialogue();
assert.ok(GAME.getBestiary().wraith.weakKnown.includes('light'));

gameKey('Tab');
nodes.get('chronicle-open').fire('click');
choose('Bonds');
choose('Watch');
finishDialogue();
assert.ok(panel.open, 'Campfire should return to the Chronicle');
assert.ok(panelButton('Replay'));
nodes.get('world-panel-close').fire('click');
gameKey('Escape');

WORLD.setPlayerPos(18,5);
openNpc(17,5);
choose('The Debt of Ash');
finishDialogue();
choose('Burn the names');
choose('Fight later');
const activeQuest = saveCampaign();
assert.equal(activeQuest.sideQuests.debtOfAsh.status, 'active');
assert.equal(activeQuest.sideQuests.debtOfAsh.choice, 'protect');
openNpc(17,5);
choose('The Debt of Ash');
stepGame(25);
assert.equal(currentState(), 'BATTLE');
for (let frame = 0; frame < 3000 && BATTLE.getPhase() !== 'victory'; frame++) {
  if (BATTLE.getPhase() === 'playerMenu') {
    tick(120);
    if (BATTLE.getPhase() === 'playerMenu') takeTurn();
  }
  tick();
}
assert.equal(BATTLE.getPhase(), 'victory');
stepGame(130);
assert.equal(currentState(), 'WORLD');
finishDialogue();
save = saveCampaign();
assert.equal(save.sideQuests.debtOfAsh.status, 'completed');
assert.equal(save.storyFlags.debtOfAsh, 'protect');
assert.ok(save.inventory.includes('ferrymanKnot'));
assert.equal(save.seenVignettes['kael-lyra'], true);
assert.ok(save.bonds['kael-lyra'] > 50);
openNpc(17,5);
assert.ok(panelButton('The Debt of Ash').disabled);
nodes.get('world-panel-close').fire('click');

WORLD.setPlayerPos(6,7);
openNpc(6,8);
choose('Challenge');
finishDialogue();
stepGame(25);
assert.equal(currentState(), 'BATTLE');
assert.equal(BATTLE.getTacticalState().units.filter(unit => unit.isPlayer).map(unit => unit.name).join(), 'Kael');
for (let frame = 0; frame < 3000 && BATTLE.getPhase() !== 'defeat'; frame++) {
  if (BATTLE.getPhase() === 'playerMenu') INPUT.press('End');
  tick();
}
assert.equal(BATTLE.getPhase(), 'defeat');
gameTap(450,324);
assert.equal(currentState(), 'WORLD');
finishDialogue();
const afterSpar = saveCampaign();
assert.deepEqual(afterSpar.party, save.party);
assert.deepEqual(afterSpar.partyInventory, save.partyInventory);
assert.equal(afterSpar.gold, save.gold);
assert.equal(afterSpar.fieldActionsDone['emberVeteran-challenge'], undefined);
assert.deepEqual(runtimeErrors, []);
console.log('Campaign integration passed for Barter, Inquire, campfire replay, the Debt of Ash, and non-lethal sparring.');
