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
  return {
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
const storage = new Map();
let time = 0;
let seed = 0x51a77e;
const math = Object.create(Math);
math.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const sandbox = vm.createContext({
  console, Math: math, Date: { now: () => time },
  Image: class {},
  window: { matchMedia: element, addEventListener: noop },
  document: {
    getElementById: id => id === 'game-canvas' ? canvas : deck,
    createElement: element,
    addEventListener: noop,
  },
  localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  },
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
assert.equal(battles.length, 12);
for (const [index, battle] of battles.entries()) {
  let outcome;
  const party = readyParty(index);
  BATTLE.startBattle(battle, party, (result, survivors) => {
    outcome = { result, survivors: (survivors || []).filter(unit => !unit.dead).map(unit => unit.name) };
  }, 'normal', { hp_potion: 5, mp_potion: 6, phoenix_ash: index > 0 ? 3 : 0, sunflare_vial: index === 0 ? 0 : 2 });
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
console.log('12 battles completed with zero runtime errors.');
