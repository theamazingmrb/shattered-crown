import fs from 'node:fs';
import vm from 'node:vm';

const js = new URL('../js/', import.meta.url);
const read = name => fs.readFileSync(new URL(name, js), 'utf8');
let passed = 0, failed = 0;

function t(name, fn) {
  try {
    fn();
    passed++;
    console.log(`✓ ${name}`);
  } catch (error) {
    failed++;
    console.error(`✗ ${name}\n  ${error.message}`);
  }
}

function eq(actual, expected, label = '') {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label ? label + ': ' : ''}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function ok(value, message) {
  if (!value) throw new Error(message);
}

for (const name of fs.readdirSync(js).filter(name => name.endsWith('.js')).sort()) {
  t(name + ' parses', () => new vm.Script(read(name), { filename: name }));
}

const ctx = vm.createContext({ console, Math, Date });
vm.runInContext(read('data.js'), ctx, { filename: 'data.js' });
const DATA = vm.runInContext('DATA', ctx);

t('Counter Web triangle and element multipliers', () => {
  for (const [winner, loser] of [['sword', 'axe'], ['axe', 'lance'], ['lance', 'sword']]) {
    eq(DATA.counterMult({ weaponType: winner }, { guardType: loser }), 1.25);
    eq(DATA.counterMult({ weaponType: loser }, { guardType: winner }), 0.75);
    eq(DATA.counterMult({ weaponType: winner }, { guardType: winner }), 1);
  }
  eq(DATA.counterMult({ element: 'fire' }, { weak: ['fire'] }), 1.25);
  eq(DATA.counterMult({ element: 'ice' }, { resist: ['ice'] }), 0.5);
  eq(DATA.counterMult({ weaponType: 'sword', element: 'ice' }, { guardType: 'axe', resist: ['ice'] }), 0.625);
});

t('Back attacks respect left and right facing', () => {
  for (const [attacker, facing] of [[2, 'R'], [4, 'L']]) {
    eq(DATA.backAttackMult({ col: attacker }, { col: 3, facing }), 1.3);
    eq(DATA.backAttackMult({ col: attacker }, { col: 3, facing: facing === 'R' ? 'L' : 'R' }), 1);
  }
  eq(DATA.backAttackMult({ col: 3 }, { col: 3, facing: 'R' }), 1);
});

t('Flanking requires a living ally on the opposite side within two columns', () => {
  const attacker = { col: 2, row: 3, isPlayer: true };
  const target = { col: 3, row: 3, isPlayer: false };
  const ally = { col: 5, row: 3, isPlayer: true };
  eq(DATA.isFlanked(attacker, target, [attacker, target, ally]), true);
  for (const change of [{ col: 6 }, { col: 2 }, { row: 4 }, { dead: true }, { isPlayer: false }]) {
    eq(DATA.isFlanked(attacker, target, [attacker, target, { ...ally, ...change }]), false);
  }
});

t('Support bonds count only living orthogonal allies', () => {
  const unit = { col: 3, row: 3, isPlayer: true };
  eq(DATA.adjacentAllies(unit, [
    unit, { ...unit, col: 2 }, { ...unit, row: 4 }, { ...unit, row: 2, col: 2 },
    { ...unit, col: 4, dead: true }, { ...unit, row: 2, isPlayer: false },
  ]), 2);
});

t('Solo Kael banter only uses Kael as speaker', () => {
  for (const trigger of Object.keys(DATA.BANTER)) {
    for (let i = 0; i < 30; i++) {
      const line = DATA.getBanter(trigger, ['Kael']);
      ok(!line || line.speaker === 'Kael', trigger);
    }
  }
});

const partySkills = Object.values(DATA.CHAR_TEMPLATES).flatMap(char => char.skills)
  .concat(Object.values(DATA.LEVEL_SKILL_UNLOCKS).flatMap(unlocks => Object.values(unlocks)));
const item = key => DATA.CONSUMABLES[key] || DATA.EQUIPMENT[key];

t('Starting and unlocked party skills exist', () => {
  for (const key of partySkills) ok(Object.hasOwn(DATA.SKILLS, key), key);
});

t('Every battle enemy exists', () => {
  for (const [battle, def] of Object.entries(DATA.BATTLES)) {
    for (const { key } of def.enemies) ok(Object.hasOwn(DATA.ENEMY_TEMPLATES, key), `${battle}: ${key}`);
  }
});

t('Every explicit enemy weakness is reachable by a party skill', () => {
  const tokens = new Set(partySkills.flatMap(key => [DATA.SKILLS[key].weaponType, DATA.SKILLS[key].element]));
  for (const [enemy, def] of Object.entries(DATA.ENEMY_TEMPLATES)) {
    for (const token of def.weak || []) ok(tokens.has(token), `${enemy}: ${token}`);
  }
});

t('Shop stock has valid keys and positive prices', () => {
  for (const npc of DATA.NPCS) {
    for (const key of npc.shop?.stock || []) ok(item(key)?.price > 0, `${npc.name}: ${key}`);
  }
});

t('Chest loot and battle drops reference valid items', () => {
  for (const chest of DATA.CHESTS) ok(item(chest.item), chest.item);
  for (const source of [...Object.values(DATA.BATTLES), ...Object.values(DATA.ENEMY_TEMPLATES)]) {
    for (const drop of source.drops || []) ok(item(drop.item), drop.item);
  }
});

t('Every story choice has a handler', () => {
  const handled = new Set(['varethChoice', 'finalChoice', 'shrineOffering']);
  const inspect = entry => {
    if (!entry || typeof entry !== 'object') return;
    if (entry.choiceId) ok(handled.delete(entry.choiceId), entry.choiceId);
    for (const value of Object.values(entry)) inspect(value);
  };
  inspect(DATA.STORY);
  eq([...handled], []);
});

t('NPC dialogue reports valid portrait keys', () => {
  const portraitSource = read('ui.js').split('const portraits = {')[1].split('portraits[key]')[0];
  const valid = new Set(['none', ...[...portraitSource.matchAll(/^\s*(\w+): \(\) =>/gm)].map(match => match[1])]);
  for (const npc of DATA.NPCS) ok(valid.has(npc.portrait || 'none'), npc.name);
});

const kael = DATA.makeChar(DATA.CHAR_TEMPLATES.kael);

t('v2.0 saves keep gameplay data and receive v2.2 defaults', () => {
  const raw = { version: '2.0', actProgress: 2, difficulty: 'hardcore', party: [kael],
    inventory: ['ironSword'], playerPos: { tx: 12, ty: 8 }, partyInventory: {} };
  const save = DATA.normalizeSave(raw);
  eq(save.version, '2.2');
  eq(save.gold, 0);
  eq(save.actProgress, raw.actProgress);
  eq(save.difficulty, raw.difficulty);
  eq(save.inventory, raw.inventory);
  eq(save.playerPos, raw.playerPos);
  eq(save.partyInventory, {});
  eq(save.party[0].hp, kael.hp);
  eq(save.party[0].skills, kael.skills);
  eq(save.collectedChests, {});
  eq(save.storyFlags, {});
  eq(save.settings, { battleSpeed: 1 });
  ok(!Object.hasOwn(save.party[0], 'ct'), 'CT must stay battle-only');
});

t('v2.1 saves preserve gold, choices and a leveled party', () => {
  const raw = { version: '2.1', gold: 123, finalChoiceResult: 1, varethChoiceResult: 0,
    kingFreed: true, actTriggered: { act2: true }, bestiary: { bandit: { seen: true, count: 2 } },
    party: [{ ...kael, baseAtk: 37, level: 4, exp: 17, equipment: { weapon: 'ironSword' } }] };
  const save = DATA.normalizeSave(raw);
  for (const key of ['gold', 'kingFreed', 'actTriggered', 'finalChoiceResult', 'varethChoiceResult']) eq(save[key], raw[key]);
  eq(save.bestiary.bandit.count, 2);
  eq(save.party[0].baseAtk, 37);
  eq(save.party[0].level, 4);
  eq(save.party[0].equipment.weapon, 'ironSword');
});

t('Malformed saves and party entries are normalized safely', () => {
  for (const raw of [null, 'garbage', 12, []]) {
    const save = DATA.normalizeSave(raw);
    eq(save.party, []);
    eq(save.playerPos, { tx: 4, ty: 7 });
    eq(save.partyInventory, { hp_potion: 2, mp_potion: 1 });
    eq(save.difficulty, 'normal');
  }
  const save = DATA.normalizeSave({ party: [null, {}, 'Kael', { name: 1 }, { name: 'unknown' },
    { name: 'Kael', hp: 'oops', skills: ['bad'], momentum: 5 }, { name: 'kael' }] });
  eq(save.party.length, 1);
  eq(save.party[0].hp, kael.hp);
  eq(save.party[0].skills, kael.skills);
  ok(!Object.hasOwn(save.party[0], 'momentum'), 'Momentum must stay battle-only');
});

t('v2.2 retains collected chests, shrine choice and settings', () => {
  const raw = { version: '2.2', collectedChests: { chest1: true },
    storyFlags: { shrineOffering: 'stone' }, settings: { battleSpeed: 2 } };
  const save = DATA.normalizeSave(raw);
  for (const key of ['collectedChests', 'storyFlags', 'settings']) eq(save[key], raw[key]);
  eq(DATA.normalizeSave(save), save);
});

t('Lore unlocks cumulatively and includes character fragments', () => {
  let previous = [];
  for (let act = 0; act <= 12; act++) {
    const entries = DATA.unlockedLore(act);
    eq(entries.slice(0, previous.length), previous, 'Act ' + act);
    ok(entries.every(entry => entry.act <= act), 'Future lore revealed in act ' + act);
    previous = entries;
  }
  eq(previous.length, DATA.STORY.loreEntries.length +
    Object.values(DATA.STORY.backstoryFragments).reduce((n, fragments) => n + fragments.length, 0));
});

t('Enter-driven states also accept canvas taps', () => {
  const update = read('main.js').split('function update(dt) {')[1].split('function draw(dt) {')[0];
  const states = [...update.matchAll(/case '([A-Z]+)':([\s\S]*?)(?=case '[A-Z]+':|$)/g)];
  const enterDriven = states.filter(([, , block]) => /wasPressed\('Enter'/.test(block));
  ok(enterDriven.length >= 4, 'Expected at least four Enter-driven states');
  for (const [, state, block] of enterDriven) ok(/consumeClick\(/.test(block), state + ' requires a keyboard');
  const battleUpdate = read('battle.js').split('function update(dt) {')[1].split('function handlePlayerInput')[0];
  const defeat = battleUpdate.match(/if \(phase === 'defeat'\) \{([\s\S]*?)\n    \}/);
  ok(defeat && /wasPressed\('Enter'/.test(defeat[1]) && /consumeClick\(/.test(defeat[1]), 'Battle defeat requires a keyboard');
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed || passed === 0) process.exitCode = 1;
