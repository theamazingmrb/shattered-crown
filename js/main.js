// ============================================================
// main.js  —  Game entry point, state machine, act orchestration
//
// States: PROLOGUE | TITLE | WORLD | DIALOGUE | BATTLE | MENU
//         GAMEOVER | ENDING | CREDITS
// ============================================================

// ── Save system ──────────────────────────────────────────────
const SAVE = (() => {
  const PREFIX = 'shattered_crown_v2_';
  function key(slot) { return PREFIX + slot; }
  return {
    get(slot) {
      try { const r = localStorage.getItem(key(slot)); return r ? DATA.normalizeSave(JSON.parse(r)) : null; }
      catch(e) { return null; }
    },
    set(slot, data) {
      try { localStorage.setItem(key(slot), JSON.stringify(data)); return true; }
      catch(e) { return false; }
    },
    del(slot) { try { localStorage.removeItem(key(slot)); } catch(e) {} },
    hasSave(slot) { return !!this.get(slot); },
  };
})();

const GAME = (() => {
  const canvas = document.getElementById('game-canvas');
  const ctx    = canvas.getContext('2d');
  const W = 900, H = 620;

  // ── Game state ──────────────────────────────────────────────
  let state = 'PROLOGUE';
  const rotateHint = document.getElementById('rotate-hint');
  const waitButton = document.querySelector('#touch-deck [data-key="End"]');
  const container = document.getElementById('game-container');

  function setState(next) {
    if (state === next) return;
    state = next;
    INPUT.clearClicks();
    WORLD.clearTapPath();
    rotateHint.hidden = state !== 'BATTLE';
    container.dataset.state = state;
  }
  let actProgress = 0;       // 0=beginning, 1=after act1, etc.
  let actTriggered = {};     // which act triggers have fired
  let titleTime   = 0;
  let party       = [];
  let inventory   = [];      // array of equipment key strings
  let partyInventory = {     // consumable key -> count
    hp_potion: 2,            // Start with some basic potions
    mp_potion: 1,
  };
  let bestiary = {};        // enemy key -> { count, seen: bool }
  let gold = 0;             // Phase 3a economy: spent at town shops
  let lastGoldEarned = 0;   // gold from the most recent battle (victory display)
  let lastBattleDef = null;
  let lastBattleKey = null;
  let lastBattleCb = null;
  let lastBattleStats = null;
  let lastDropLines = [];
  let storyFlags = {};
  let sideQuests = {};
  let fieldActionsDone = {};
  let bonds = DATA.normalizeSave().bonds;
  let seenVignettes = {};
  const SETTINGS_KEY = 'shattered_crown_settings';
  const options = document.getElementById('game-options');
  const pauseButton = document.getElementById('battle-pause');
  const settingControls = [...options.querySelectorAll('[data-setting]')];
  let settings = DATA.normalizeSettings();
  let hasLocalSettings = false;
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    hasLocalSettings = !!saved;
    settings = DATA.normalizeSettings(saved);
  }
  catch (e) { /* The game also works without local storage. */ }

  function applySettings(persist = true) {
    document.body.classList.toggle('left-handed', settings.leftHanded);
    UI.setTextSize(settings.textSize);
    AUDIO.applySettings(settings);
    for (const control of settingControls) {
      const key = control.dataset.setting;
      if (control.type === 'range') control.value = settings[key];
      else {
        const labels = {
          battleSpeed: options.dataset.mode === 'pause' ? 'Battle Speed · ' + settings.battleSpeed + 'x' : settings.battleSpeed + 'x',
          textSize: settings.textSize === 'large' ? 'Large' : 'Normal',
          leftHanded: settings.leftHanded ? 'ON' : 'OFF',
          muted: settings.muted ? 'Unmute' : 'Mute',
        };
        control.textContent = labels[key];
      }
    }
    if (persist) {
      hasLocalSettings = true;
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }
      catch (e) { /* Optional between sessions. */ }
    }
  }

  function openOptions(mode) {
    if (options.open) return;
    options.dataset.mode = mode;
    const paused = mode === 'pause';
    document.getElementById('options-title').textContent = paused ? 'Battle Paused' : 'Settings';
    document.getElementById('settings-controls').hidden = paused;
    document.getElementById('pause-controls').hidden = !paused;
    document.getElementById('done-settings').hidden = paused;
    options.querySelector('[data-action="save"]').disabled = !BATTLE.canQuickSave();
    options.querySelector('[data-action="load"]').disabled = !BATTLE.canQuickLoad();
    applySettings(false);
    INPUT.reset();
    options.showModal();
  }

  function closeOptions() {
    options.close();
    INPUT.reset();
    // Return keyboard control to the game after the native dialog closes.
    options.ownerDocument.activeElement?.blur();
  }

  function canPause() {
    return state === 'BATTLE' && !UI.isFading() && !UI.isDialogueActive() &&
      !['defeat', 'victory'].includes(BATTLE.getPhase());
  }

  pauseButton.addEventListener('click', () => { if (canPause()) openOptions('pause'); });
  options.addEventListener('cancel', e => { e.preventDefault(); closeOptions(); });
  options.addEventListener('input', e => {
    if (e.target.type !== 'range') return;
    settings[e.target.dataset.setting] = Number(e.target.value);
    applySettings();
  });
  options.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    switch (button.dataset.setting) {
      case 'battleSpeed': settings.battleSpeed = settings.battleSpeed === 1 ? 2 : 1; break;
      case 'textSize': settings.textSize = settings.textSize === 'normal' ? 'large' : 'normal'; break;
      case 'leftHanded': settings.leftHanded = !settings.leftHanded; break;
      case 'muted': settings.muted = !settings.muted; break;
    }
    if (button.dataset.setting) { applySettings(); return; }
    closeOptions();
    switch (button.dataset.action) {
      case 'save': BATTLE.quickSave(); break;
      case 'load': BATTLE.quickLoad(); break;
      case 'title':
        setState('TITLE');
        titleTime = 0;
        rebuildTitleMenu();
        AUDIO.crossfadeTo('title', 700);
        UI.fadeIn(350);
        break;
    }
  });
  let finalChoiceResult = null;  // 0=Path A Keeper, 1=Path B Swap
  let varethChoiceResult = null; // 0=resist, 1=accept
  let kingFreed   = false;

  // ── Difficulty system ─────────────────────────────────────────
  // 'casual': Party takes 30% less damage, auto-revive post-battle
  // 'normal': Standard balance
  // 'hardcore': Party takes 20% more damage, no auto-revive
  let difficulty = 'normal';
  const DIFFICULTY_MODS = {
    casual:   { dmgMult: 0.70, expMult: 1.0,  autoRevive: true },
    normal:    { dmgMult: 1.00, expMult: 1.0,  autoRevive: false },
    hardcore:  { dmgMult: 1.20, expMult: 1.3,  autoRevive: false },
  };

  // ── Title menu ───────────────────────────────────────────────
  let titleMenuIdx = 0;
  let titleMenuItems = [];

  function rebuildTitleMenu() {
    titleMenuItems = [{ label: 'New Game', action: 'new' }];
    for (let i = 0; i < 3; i++) {
      const save = SAVE.get(i);
      if (save) {
        const d = new Date(save.savedAt);
        const diffLabel = save.difficulty ? ` [${save.difficulty.charAt(0).toUpperCase()}]` : '';
        const label = `Continue — Act ${save.actProgress}${diffLabel}  (${d.toLocaleDateString()})`;
        titleMenuItems.push({ label, action: 'load', slot: i });
      } else {
        titleMenuItems.push({ label: `Slot ${i + 1} — Empty`, action: 'empty', slot: i });
      }
    }
    // Difficulty selection
    const diffNames = { casual: 'Casual', normal: 'Normal', hardcore: 'Hardcore' };
    titleMenuItems.push({ label: `Difficulty: ${diffNames[difficulty]}`, action: 'cycleDifficulty' });
    titleMenuItems.push({ label: 'Settings', action: 'settings' });
    titleMenuIdx = Math.min(titleMenuIdx, titleMenuItems.length - 1);
  }

  // ── Save / Load helpers ───────────────────────────────────────
  function saveGame(slot) {
    const data = {
      version: '2.3',
      sideQuests, fieldActionsDone, bonds, seenVignettes,
      collectedChests: WORLD.collectedChests(),
      storyFlags,
      settings,
      savedAt: Date.now(),
      gold,
      actProgress,
      actTriggered,
      finalChoiceResult,
      varethChoiceResult,
      kingFreed,
      difficulty,  // Save difficulty mode
      playerPos: WORLD.getPlayerTile(),
      inventory: [...inventory],
      partyInventory: {...partyInventory},
      bestiary: {...bestiary},
      party: party.map(ch => ({
        name: ch.name,
        level: ch.level || 1,
        exp: ch.exp || 0,
        hp: ch.hp,
        mp: ch.mp,
        baseMaxHp: ch.baseMaxHp,
        baseMaxMp: ch.baseMaxMp,
        baseAtk:   ch.baseAtk,
        baseDef:   ch.baseDef,
        baseMag:   ch.baseMag,
        baseSPD:   ch.baseSPD,
        equipment: ch.equipment || {},
        skills:    ch.skills    || [],
        dead:      ch.dead      || false,
        wounded:   ch.wounded   || false,
      })),
    };
    if (SAVE.set(slot, data)) {
      UI.showNotif(`Saved to Slot ${slot + 1}!`, '#44ffaa', 2000);
    }
  }

  function loadFromSave(slot) {
    const save = SAVE.get(slot);
    if (!save) return;
    ({ storyFlags, sideQuests, fieldActionsDone, bonds, seenVignettes } = save);
    if (!hasLocalSettings) {
      settings = save.settings;
      applySettings();
    }
    actProgress        = save.actProgress    || 0;
    actTriggered       = save.actTriggered   || {};
    finalChoiceResult  = save.finalChoiceResult  ?? null;
    varethChoiceResult = save.varethChoiceResult ?? null;
    kingFreed          = save.kingFreed      || false;
    difficulty         = save.difficulty     || 'normal';  // Restore difficulty
    inventory          = save.inventory      || [];
    partyInventory     = save.partyInventory  || { hp_potion: 2, mp_potion: 1 };
    bestiary           = save.bestiary        || {};
    gold               = save.gold            || 0;   // v2.1; old saves default to 0

    // Rebuild party from save
    party = [];
    for (const savedChar of (save.party || [])) {
      const charKey = savedChar.name.toLowerCase();
      const tmpl    = DATA.CHAR_TEMPLATES[charKey];
      if (!tmpl) continue;
      const ch = DATA.makeChar(Object.assign({}, tmpl));
      // Apply saved base stats (accumulated through leveling)
      ch.baseMaxHp = savedChar.baseMaxHp;
      ch.baseMaxMp = savedChar.baseMaxMp;
      ch.baseAtk   = savedChar.baseAtk;
      ch.baseDef   = savedChar.baseDef;
      ch.baseMag   = savedChar.baseMag;
      ch.baseSPD   = savedChar.baseSPD;
      ch.level     = savedChar.level || 1;
      ch.exp       = savedChar.exp   || 0;
      ch.skills    = savedChar.skills && savedChar.skills.length ? [...savedChar.skills] : [...(tmpl.skills || [])];
      ch.equipment = savedChar.equipment || {};
      ch.dead      = savedChar.dead || false;
      ch.wounded   = savedChar.wounded;
      // Recompute maxHp/maxMp/atk etc from base + equipment
      ch.maxHp = ch.baseMaxHp; ch.maxMp = ch.baseMaxMp;
      ch.atk   = ch.baseAtk;  ch.def   = ch.baseDef;
      ch.mag   = ch.baseMag;  ch.spd   = ch.baseSPD;
      DATA.applyEquipment(ch, ch.equipment);
      ch.hp = Math.min(savedChar.hp, ch.maxHp);
      ch.mp = Math.min(savedChar.mp, ch.maxMp);
      party.push(ch);
    }

    if (!party.length) initParty();

    // Restore world position
    WORLD.init();
    WORLD.setCollectedChests(save.collectedChests);
    if (save.playerPos) WORLD.setPlayerPos(save.playerPos.tx, save.playerPos.ty);

    UI.showNotif('Game loaded!', '#44ffaa', 2000);
    AUDIO.crossfadeTo('world', 1200);
    setState('WORLD');
    UI.fadeIn(500);
  }

  // ── Party management ────────────────────────────────────────
  function initParty() {
    party = [];
    addToParty('kael');
    // Give starting equipment
    for (const ch of party) {
      if (ch.startEquip) {
        ch.equipment = Object.assign({}, ch.startEquip);
        // Add to inventory too
        for (const slot of Object.values(ch.equipment)) {
          if (slot && !inventory.includes(slot)) inventory.push(slot);
        }
        DATA.applyEquipment(ch, ch.equipment);
        ch.hp = ch.maxHp; ch.mp = ch.maxMp;
      }
    }
  }

  function addToParty(key) {
    const tmpl = DATA.CHAR_TEMPLATES[key];
    if (!tmpl) return;
    if (party.find(p => p.name === tmpl.name)) return;
    const ch = DATA.makeChar(Object.assign({}, tmpl));
    ch.hp = ch.maxHp; ch.mp = ch.maxMp;
    if (ch.startEquip) {
      ch.equipment = Object.assign({}, ch.startEquip);
      for (const slot of Object.values(ch.equipment)) {
        if (slot && !inventory.includes(slot)) inventory.push(slot);
      }
      DATA.applyEquipment(ch, ch.equipment);
      ch.hp = ch.maxHp; ch.mp = ch.maxMp;
    }
    party.push(ch);
  }

  function collectItem(itemKey, label) {
    if (!inventory.includes(itemKey)) {
      inventory.push(itemKey);
      UI.showNotif(`Found: ${label}!`, '#ffdd44', 2500);
    }
  }

  function worldContext() {
    return { actProgress, partyNames:party.map(ch => ch.name), storyFlags, sideQuests, fieldActionsDone };
  }

  function earnBonds(names, points, member) {
    for (const key of Object.keys(bonds)) {
      const pair = key.split('-');
      if (pair.every(name => names.includes(DATA.CHAR_TEMPLATES[name].name)) &&
          (!member || pair.includes(member))) bonds[key] += points;
    }
  }

  function applyWorldReward(reward, member) {
    const lines = [];
    for (const key of reward.items || []) {
      const item = DATA.CONSUMABLES[key] || DATA.EQUIPMENT[key];
      if (DATA.CONSUMABLES[key]) partyInventory[key] = (partyInventory[key] || 0) + 1;
      else if (!inventory.includes(key)) inventory.push(key);
      lines.push('Received ' + item.name);
    }
    if (reward.gold) {
      gold += reward.gold;
      lines.push(`+${reward.gold} Gold`);
    }
    if (reward.discount) lines.push('Permanent 15% shop discount');
    if (reward.lore) lines.push('New Chronicle entry');
    if (reward.heal) {
      for (const ch of party) if (!ch.dead) ch.hp = ch.maxHp;
      lines.push('Party HP restored');
    }
    if (reward.weaknesses) {
      const weaknessesFound = Object.fromEntries(reward.weaknesses.map(key =>
        [key, DATA.weaknessTokens(DATA.ENEMY_TEMPLATES[key])]));
      persistBattleStats({ weaknessesFound });
      lines.push('Bestiary weaknesses revealed');
    }
    earnBonds(worldContext().partyNames, reward.bond, member);
    return lines;
  }

  function talkToNpc(npc) {
    if (npc.shop) { openShop(npc); return; }
    UI.startDialogue(DATA.resolveNpcDialogue(npc, worldContext()));
  }

  function interactWithNpc(npc) {
    const { fields, quest } = DATA.npcOptions(npc, worldContext());
    if (!fields.length && !quest) { talkToNpc(npc); return; }
    const choices = [{ label:'Talk', action:() => talkToNpc(npc) }];
    for (const field of fields) {
      const name = DATA.CHAR_TEMPLATES[field.member].name;
      choices.push({ label:field.label, detail:field.status === 'locked' ? `Locked · Recruit ${name}`
        : field.status === 'completed' ? `${name} · Completed` : name,
        action:field.status === 'available' && (() => runFieldAction(npc, field)) });
    }
    if (quest) choices.push({ label:quest.title, detail:{ available:'Side quest', active:'Active · Return to battle',
      completed:'Completed' }[quest.status], action:quest.status !== 'completed' && (() => openSideQuest(npc, quest)) });
    UI.openActionCard(npc.name, choices);
  }

  function returnFromOptionalBattle() {
    setState('WORLD');
    AUDIO.crossfadeTo('world', 800);
  }

  function runFieldAction(npc, field) {
    const award = () => {
      const reward = DATA.fieldActionClaim(field.id, fieldActionsDone);
      if (!reward) return [];
      fieldActionsDone[field.id] = true;
      return applyWorldReward(reward, field.member);
    };
    if (!DATA.fieldActionClaim(field.id, fieldActionsDone)) return;
    UI.startDialogue([DATA.npcLine(npc, field.line)], () => {
      if (!field.battle) { UI.showNotif(award().join(' · '), '#ffdf9b', 4200); return; }
      startBattle(field.battle, result => {
        returnFromOptionalBattle();
        const rewards = result === 'victory' ? award() : [];
        const lines = [DATA.npcLine(npc, result === 'victory' ? field.victory : field.defeat)];
        if (rewards.length) lines.push(DATA.npcLine({ name:'Spar rewards', color:'#ffdf9b' }, rewards.join(' · ')));
        UI.startDialogue(lines);
      });
    });
  }

  function openSideQuest(npc, quest) {
    if (sideQuests[quest.id]?.status === 'completed') return;
    const prepare = (choice, defer = false) => {
      const outcome = DATA.resolveQuestChoice(quest.id, choice);
      if (!outcome || sideQuests[quest.id]?.status === 'completed') return;
      sideQuests[quest.id] = choice === undefined ? { status:'active' } : { status:'active', choice };
      if (choice !== undefined) storyFlags[quest.id] = choice;
      if (defer) {
        UI.showNotif(`Quest accepted · ${quest.title}`, '#ffdf9b', 2500);
        return;
      }
      startBattle(quest.battle, (result, survivors) => {
        if (result === 'defeat') {
          returnFromOptionalBattle();
          UI.startDialogue([DATA.characterLine('kael', 'Fall back. We can come back when we’re ready.')]);
          return;
        }
        restorePartyAfterBattle(survivors);
        sideQuests[quest.id].status = 'completed';
        const rewards = applyWorldReward(outcome.reward);
        const exp = DATA.BATTLES[quest.battle].expReward;
        const levels = awardExp(exp);
        showBattleVictory([quest.title, `+${exp} EXP`, ...rewards, ...levels], () => {
          returnFromOptionalBattle();
          UI.startDialogue(outcome.victory.map(line => DATA.npcLine(npc, line)));
        });
      });
    };

    if (!party.some(ch => !ch.dead && ch.hp > 0)) {
      UI.showNotif('Rest your party at a sanctuary first.', '#ffdf9b', 2800);
      return;
    }
    const active = sideQuests[quest.id];
    if (active) { prepare(active.choice); return; }
    UI.startDialogue(quest.offer.map(line => DATA.npcLine(npc, line)), () => {
      const choices = quest.choices ? Object.entries(quest.choices).map(([choice, option]) =>
        ({ label:option.label, detail:option.consequence, action:() => {
          prepare(choice, true);
          UI.openActionCard(quest.title, [
            { label:'Begin side battle', action:() => prepare(choice) },
            { label:'Fight later', action:() => {} },
          ]);
        } }))
        : [{ label:'Begin side battle', action:() => prepare() },
          { label:'Accept quest for later', action:() => prepare(undefined, true) }];
      choices.push({ label:'Come back later', action:() => {} });
      UI.openActionCard(quest.title, choices);
    });
  }

  function chronicleData() {
    const present = worldContext().partyNames;
    const pairs = Object.entries(DATA.BOND_VIGNETTES).flatMap(([id, vignette]) => {
      const members = id.split('-').map(key => DATA.CHAR_TEMPLATES[key]);
      if (!members.every(member => present.includes(member.name))) return [];
      return [{ id, title:members.map(member => member.name).join(' & '), points:bonds[id],
        rank:DATA.getBondRank(bonds[id]), bonus:DATA.getBondBonus(...members, bonds),
        vignette:vignette.title, seen:seenVignettes[id] === true }];
    });
    const quests = Object.entries(sideQuests).map(([id, entry]) => {
      const quest = DATA.SIDE_QUESTS[id];
      const choice = DATA.resolveQuestChoice(id, entry.choice);
      const detail = entry.status === 'completed' ? choice.victory[0] : choice.consequence;
      return { title:quest.title, status:entry.status, text:detail || quest.summary };
    });
    return { lore:DATA.unlockedLore(actProgress, fieldActionsDone, sideQuests), quests, pairs,
      playVignette(id) {
        if (!pairs.some(pair => pair.id === id && pair.rank > 0)) return;
        UI.startDialogue(DATA.BOND_VIGNETTES[id].lines.map(([key, line]) => DATA.characterLine(key, line)), () => {
          seenVignettes[id] = true;
          UI.reopenChronicle();
        });
      },
    };
  }

  // ── Shop (Phase 3a economy) ──────────────────────────────────
  // Open a town merchant. `stock` is an array of item keys the shop sells
  // (equipment or consumables). main owns gold/inventory mutations; UI just
  // renders and calls these callbacks.
  function openShop(npc) {
    const { name: shopName = npc.name, stock = [] } = npc.shop;
    const discount = DATA.shopDiscount(npc.id, fieldActionsDone);
    const buyPrice = price => DATA.shopBuyPrice(price, npc.id, fieldActionsDone);
    // A row for the shop UI: unify equipment + consumables.
    const rowFor = (key) => {
      const eq = DATA.EQUIPMENT[key], cons = DATA.CONSUMABLES[key];
      const src = eq || cons; if (!src) return null;
      return { key, name: src.name, desc: src.desc, price: src.price || 0,
               chars: eq ? eq.chars : null, isConsumable: !!cons };
    };
    setState('SHOP');
    UI.openShop({
      shopName: discount ? `${shopName} · ${discount}% off` : shopName,
      getGold: () => gold,
      // Buy list: the shop's fixed stock (equipment shown only if not already owned).
      getStock: () => stock.map(rowFor).filter(r => r &&
        (r.isConsumable || !inventory.includes(r.key))).map(r => ({ ...r, price:buyPrice(r.price) })),
      // Sell list: consumables in partyInventory + equipment in inventory (unequipped-tradeable).
      getSellables: () => {
        const out = [];
        for (const k in partyInventory) {
          const r = rowFor(k); if (r) { r.count = partyInventory[k]; out.push(r); }
        }
        for (const k of inventory) {
          const r = rowFor(k); if (r) out.push(r);
        }
        return out;
      },
      buy: (key) => {
        const r = stock.includes(key) && rowFor(key); if (!r) return { ok:false, reason:'No such item.' };
        r.price = buyPrice(r.price);
        if (gold < r.price) return { ok:false, reason:'Not enough gold.' };
        if (r.isConsumable) {
          partyInventory[key] = (partyInventory[key] || 0) + 1;
        } else {
          if (inventory.includes(key)) return { ok:false, reason:'Already owned.' };
          inventory.push(key);
        }
        gold -= r.price;
        AUDIO.sfx.chestOpen && AUDIO.sfx.chestOpen();
        return { ok:true };
      },
      sell: (key) => {
        const r = rowFor(key); if (!r) return { ok:false, reason:'No such item.' };
        const value = Math.floor((r.price || 0) / 2);
        if (r.isConsumable) {
          if (!partyInventory[key]) return { ok:false, reason:'None to sell.' };
          partyInventory[key]--; if (partyInventory[key] <= 0) delete partyInventory[key];
        } else {
          const idx = inventory.indexOf(key);
          if (idx < 0) return { ok:false, reason:'Not owned.' };
          // Don't sell gear currently equipped by a party member.
          if (party.some(p => p.equipment && Object.values(p.equipment).includes(key)))
            return { ok:false, reason:'Currently equipped.' };
          inventory.splice(idx, 1);
        }
        gold += value;
        AUDIO.sfx.chestOpen && AUDIO.sfx.chestOpen();
        return { ok:true, gold:value };
      },
    });
  }

  // NOTE: battle start/end lives in the "Battle start / end" section below
  // (startBattle / onBattleEnd / onBattleDefeat / retryBattle). An earlier
  // duplicate set of these was removed — the versions below are the live ones.

  function activateTitleMenuItem(item) {
    if (!item) return;
    AUDIO.sfx.menuOpen();
    if (item.action === 'new') {
      console.log('[NEW GAME] Starting fadeOut...');
      UI.fadeOut(() => {
        console.log('[NEW GAME] FadeOut complete, initializing game state...');
        inventory          = [];
        // 2 Sunflare Vials — the dying Elder's gift ("your father left something
        // for you"). Granted unconditionally so a skipped dialogue can't lose them;
        // they're the early tool for probing light-weak foes (e.g. the B2 wraith).
        partyInventory     = { hp_potion: 2, mp_potion: 1, sunflare_vial: 2 };
        bestiary           = {};
        gold               = 50;   // a small purse to start
        actProgress        = 0;
        actTriggered       = {};
        storyFlags         = {};
        sideQuests         = {};
        fieldActionsDone   = {};
        bonds              = DATA.normalizeSave().bonds;
        seenVignettes      = {};
        finalChoiceResult  = null;
        varethChoiceResult = null;
        kingFreed          = false;
        initParty();
        console.log('[NEW GAME] Party initialized:', party);
        WORLD.init();
        console.log('[NEW GAME] World initialized');
        setState('WORLD');
        console.log('[NEW GAME] State set to WORLD');
        AUDIO.crossfadeTo('world', 1200);
        setTimeout(() => {
          console.log('[NEW GAME] Triggering Act 1...');
          triggerAct1();
        }, 400);
        console.log('[NEW GAME] Starting fadeIn...');
        UI.fadeIn();
      });
    } else if (item.action === 'load') {
      UI.fadeOut(() => loadFromSave(item.slot));
    } else if (item.action === 'cycleDifficulty') {
      // Cycle through difficulties
      const diffs = ['casual', 'normal', 'hardcore'];
      const idx = diffs.indexOf(difficulty);
      difficulty = diffs[(idx + 1) % diffs.length];
      rebuildTitleMenu();
      AUDIO.sfx.menuSelect();
    } else if (item.action === 'settings') {
      openOptions('settings');
    }
    // 'empty' does nothing
  }

  function awardExp(expAmount) {
    const lines = [];
    for (const ch of party) {
      if (ch.dead) continue;
      ch.exp += expAmount;
      const expNeeded = DATA.expForLevel(ch.level);
      if (ch.exp >= expNeeded) {
        ch.exp -= expNeeded;
        ch.level++;
        // Stat gains
        ch.baseMaxHp += 5; ch.baseMaxMp += 3;
        ch.baseAtk   += 1 + Math.floor(Math.random()*2);
        ch.baseDef   += 1 + Math.floor(Math.random()*2);
        ch.baseMag   += 1 + Math.floor(Math.random()*2);
        ch.baseSPD   += Math.random() < 0.4 ? 1 : 0;
        // Re-apply equipment
        DATA.applyEquipment(ch, ch.equipment);
        ch.hp = ch.maxHp; ch.mp = ch.maxMp;
        // Check skill unlock
        const charKey = ch.name.toLowerCase();
        const unlocks = DATA.LEVEL_SKILL_UNLOCKS[charKey];
        if (unlocks && unlocks[ch.level] && !ch.skills.includes(unlocks[ch.level])) {
          ch.skills.push(unlocks[ch.level]);
          const sk = DATA.SKILLS[unlocks[ch.level]];
          lines.push(`${ch.name} Lv.${ch.level}! Learned: ${sk ? sk.name : unlocks[ch.level]}!`);
        } else {
          lines.push(`${ch.name} reached Level ${ch.level}!`);
        }
        UI.spawnParticles(400 + (party.indexOf(ch)-1)*100, 300, 'levelup', 12);
      }
    }
    return lines;
  }

  function restorePartyAfterBattle(survivingUnits) {
    // Copy HP/MP from battle survivors
    if (survivingUnits) {
      for (const su of survivingUnits) {
        const pm = party.find(p => p.name === su.name);
        if (pm) {
          pm.hp = su.hp; pm.mp = su.mp; pm.dead = su.dead;
          pm.wounded = su.wounded;
          DATA.applyEquipment(pm, pm.equipment);
        }
      }
    }
    // Partial restore: 30% HP, 50% MP
    for (const ch of party) {
      if (!ch.dead) {
        ch.hp = Math.min(ch.maxHp, ch.hp + Math.floor(ch.maxHp * 0.30));
        ch.mp = Math.min(ch.maxMp, ch.mp + Math.floor(ch.maxMp * 0.50));
      } else {
        // Revive dead party members with 1 HP (they were defeated in battle)
        ch.dead = false; ch.hp = 1;
      }
      ch.buffs = []; ch.statusEffects = [];
      ch.shieldActive = false; ch.barrierActive = false;
      ch.doubleNextAtk = false; ch.isGuarding = false;
    }
  }

  function healAtShrine(x, y) {
    for (const member of party) {
      member.wounded = false;
      member.dead = false;
      DATA.applyEquipment(member, member.equipment);
      member.hp = member.maxHp;
      member.mp = member.maxMp;
    }
    UI.spawnParticles(x, y, 'holy', 24);
    AUDIO.sfx.holy();
    UI.showNotif('Sanctuary · Party restored', '#ffe5a1', 2400);
  }

  // ── World trigger check ──────────────────────────────────────
  function checkWorldTrigger() {
    if (UI.isDialogueActive() || UI.isFading()) return;
    const { tx, ty } = WORLD.getPlayerTile();

    // Act 1 — Ember Village (fires at start)
    if (!actTriggered['act2'] && actProgress === 1) {
      // Mirewood Forest trigger
      if (tx >= 9 && tx <= 18 && ty >= 6 && ty <= 13) {
        actTriggered['act2'] = true;
        triggerAct2();
      }
    }
    // Act 2 shrine — east forest
    if (!actTriggered['act2shrine'] && actProgress === 2) {
      if (tx >= 14 && tx <= 16 && ty >= 7 && ty <= 9) {
        actTriggered['act2shrine'] = true;
        WORLD.clearTapPath();
        UI.startDialogue(DATA.STORY.act2Shrine, checkWorldTrigger);
        UI.onChoice(handleStoryChoice);
        return;
      }
    }
    // Act 3 — Thornhaven
    if (!actTriggered['act3'] && actProgress === 2) {
      if (tx >= 11 && tx <= 13 && ty >= 7 && ty <= 9) {
        if (!actTriggered.act2shrine) {
          UI.showNotif('Visit the shrine in eastern Mirewood first.', '#ddbbff', 2200);
          return;
        }
        actTriggered['act3'] = true;
        triggerAct3();
      }
    }
    // Act 4 — Selvara
    if (!actTriggered['act4'] && actProgress === 3) {
      if (tx >= 25 && tx <= 29 && ty >= 6 && ty <= 10) {
        actTriggered['act4'] = true;
        triggerAct4();
      }
    }
    // Act 4 optional battle — tax collector
    if (!actTriggered['act4opt'] && actProgress >= 3) {
      if (tx >= 26 && tx <= 28 && ty >= 8 && ty <= 10) {
        actTriggered['act4opt'] = true;
        triggerAct4Optional();
      }
    }
    // Act 5 — Observatory
    if (!actTriggered['act5'] && actProgress === 4) {
      if (tx >= 7 && tx <= 8 && ty >= 1 && ty <= 3) {
        actTriggered['act5'] = true;
        triggerAct5();
      }
    }
    // Act 6 — Undercity / Castle approach
    if (!actTriggered['act6'] && actProgress === 5) {
      if (tx >= 19 && tx <= 22 && ty >= 4 && ty <= 7) {
        actTriggered['act6'] = true;
        triggerAct6();
      }
    }
    // Act 7 — Stasis chamber
    if (!actTriggered['act7'] && actProgress === 6) {
      if (tx >= 19 && tx <= 22 && ty >= 1 && ty <= 4) {
        actTriggered['act7'] = true;
        triggerAct7();
      }
    }
    // Act 8 — Throne room (Aldric speech)
    if (!actTriggered['act8'] && actProgress === 7) {
      if (tx >= 20 && tx <= 21 && ty >= 2 && ty <= 3) {
        actTriggered['act8'] = true;
        triggerAct8();
      }
    }
    // Act 9 — Vault
    if (!actTriggered['act9'] && actProgress === 8) {
      if (tx >= 20 && tx <= 22 && ty >= 5 && ty <= 7) {
        actTriggered['act9'] = true;
        triggerAct9();
      }
    }
    // Act 10 — Final choice
    if (!actTriggered['act10'] && actProgress === 9) {
      if (tx >= 20 && tx <= 21 && ty >= 5 && ty <= 7) {
        actTriggered['act10'] = true;
        triggerAct10();
      }
    }
  }

  // ── Act trigger functions ────────────────────────────────────

  function triggerAct1() {
    console.log('[ACT 1] Triggering Act 1...');
    actTriggered['act1'] = true;
    UI.showActBanner('Act I — Ashes and Oaths', 'Ember Village');
    console.log('[ACT 1] Starting dialogue...');
    UI.startDialogue(DATA.STORY.act1Pre, () => {
      console.log('[ACT 1] Dialogue complete, starting battle...');
      startBattle('battle1', (result, survivors) => {
        onBattleEnd(result, survivors, 'battle1');
      });
    });
  }

  function triggerAct2() {
    UI.showActBanner('Act II — The Whispering Trees', 'Mirewood Forest');
    UI.startDialogue(DATA.STORY.act2Pre, () => {
      startBattle('battle2', (result, survivors) => {
        onBattleEnd(result, survivors, 'battle2');
      });
    });
  }

  function triggerAct3() {
    UI.showActBanner("Act III — The Healer's Price", 'Thornhaven');
    const reaction = DATA.STORY.shrineOfferingReactions[storyFlags.shrineOffering];
    const lines = DATA.STORY.act3Pre.map((line, i) => {
      if (i !== 0 || !reaction) return line;
      return { ...line, text: line.text + ' ' + reaction.act3 };
    });
    UI.startDialogue(lines, () => {
      startBattle('battle3', (result, survivors) => {
        onBattleEnd(result, survivors, 'battle3');
      });
    });
  }

  function storyWithEcho(act, lines) {
    const echo = DATA.choiceEcho(act, storyFlags, sideQuests);
    return echo ? [...lines, echo] : lines;
  }

  function triggerAct4() {
    UI.showActBanner('Act IV — The City of Masks', 'Selvara');
    UI.startDialogue(storyWithEcho(4, DATA.STORY.act4Pre), () => {
      startBattle('battle4', (result, survivors) => {
        if (result === 'defeat') { onBattleDefeat('battle4'); return; }
        // After guild job, immediately into ambush
        restorePartyAfterBattle(survivors);
        const expLines = awardExp(DATA.BATTLES.battle4.expReward || 55);
        const lines = ['The guildhouse is cleared.', 'But the night is young...', ...expLines];
        showBattleVictory(lines, () => {
          setTimeout(() => {
            startBattle('battle5', (result2, survivors2) => {
              onBattleEnd(result2, survivors2, 'battle5');
            });
          }, 300);
        });
      });
    });
  }

  function triggerAct4Optional() {
    // Optional side battle
    UI.startDialogue([
      { name:'', color:'#888', portrait:'none', text:'A tax collector is harassing refugees on the road ahead.' },
      { name:'Kael', color:'#4488ff', portrait:'kael', text:'...We deal with this.' },
    ], () => {
      startBattle('battle5opt', (result, survivors) => {
        if (result === 'victory') {
          restorePartyAfterBattle(survivors);
          const expLines = awardExp(30);
          showBattleVictory(['Justice served.', 'Refugees freed.', ...expLines], () => {
            setState('WORLD');
            AUDIO.crossfadeTo('world', 1200);
            if (!inventory.includes('luckyCharm')) { inventory.push('luckyCharm'); UI.showNotif("Found: Lucky Charm!", '#ffdd44', 2000); }
          });
        } else onBattleDefeat('battle5opt');
      });
    });
  }

  function triggerAct5() {
    UI.showActBanner("Act V — The Cartographer's Truth", "Malachar's Observatory");
    UI.startDialogue(storyWithEcho(5, DATA.STORY.act5Pre), () => {
      // Guardian battle
      UI.startDialogue(DATA.STORY.act5Guardian, () => {
        startBattle('battleGuardians', (result, survivors) => {
          onBattleEnd(result, survivors, 'battle5_guardian');
        });
      });
    });
  }

  function triggerAct6() {
    UI.showActBanner('Act VI — What the Shadows Remember', 'Castle Undercity');
    UI.startDialogue(storyWithEcho(6, DATA.STORY.act6Pre), () => {
      startBattle('battle6', (result, survivors) => {
        onBattleEnd(result, survivors, 'battle6');
      });
    });
  }

  function triggerAct7() {
    UI.showActBanner("Act VII — The King's Prison", 'Castle Valdris');
    UI.startDialogue(storyWithEcho(7, DATA.STORY.act7Pre), () => {
      // Break stasis dialogue
      UI.startDialogue(DATA.STORY.act7BreakStasis, () => {
        kingFreed = true;
        startBattle('battle7', (result, survivors) => {
          onBattleEnd(result, survivors, 'battle7');
        });
      });
    });
  }

  function triggerAct8() {
    UI.showActBanner('Act VIII — The Architecture of Lies', 'Throne Room');
    UI.startDialogue(storyWithEcho(8, DATA.STORY.act8Speech), () => {
      startBattle('battle8', (result, survivors) => {
        onBattleEnd(result, survivors, 'battle8');
      });
    });
  }

  function triggerAct9() {
    UI.showActBanner('Act IX — What Sleeps Beneath', 'The Ancient Vault');
    UI.startDialogue(DATA.STORY.act9Pre, () => {
      startBattle('battle9', (result, survivors, varethAccepted) => {
        varethChoiceResult = varethAccepted ? 1 : 0;
        onBattleEnd(result, survivors, 'battle9');
      });
    });
  }

  function triggerAct10() {
    UI.showActBanner('Act X — The Weight of Crowns', 'Vault Inner Chamber');
    UI.startDialogue(DATA.STORY.act10Conversations, () => {
      // This is called when dialogue finishes — finalChoiceResult already set by choice callback
      if (finalChoiceResult === 1) {
        triggerAct10PathB();
      } else {
        triggerAct10PathA();
      }
    });
    UI.onChoice(handleStoryChoice);
  }

  function handleStoryChoice(id, value) {
    if (id === 'finalChoice') finalChoiceResult = value;
    if (id === 'shrineOffering') storyFlags.shrineOffering = value === 0 ? 'candle' : 'stone';
  }

  function triggerAct10PathA() {
    UI.startDialogue(DATA.STORY.act10PathA, () => {
      flashScreenGold();
      setTimeout(() => {
        UI.startDialogue(DATA.STORY.act10PathAResult, () => {
          UI.startDialogue(DATA.STORY.act10Convergence, () => {
            actProgress = 11;
            triggerAct11();
          });
        });
      }, 1000);
    });
  }

  function triggerAct10PathB() {
    // Big battle — Vareth Manifests
    startBattle('battle10b', (result, survivors) => {
      if (result === 'defeat') { onBattleDefeat('battle10b'); return; }
      restorePartyAfterBattle(survivors);
      const expLines = awardExp(150);
      showBattleVictory(['Vareth is sealed!', ...expLines], () => {
        setState('WORLD');
        AUDIO.crossfadeTo('world', 1200);
        UI.startDialogue(DATA.STORY.act10PathBSuccess, () => {
          UI.startDialogue(DATA.STORY.act10Convergence, () => {
            actProgress = 11;
            triggerAct11();
          });
        });
      });
    });
  }

  function triggerAct11() {
    UI.showActBanner('Act XI — Aftermath', 'Castle Valdris, one week later');
    WORLD.setPlayerPos(20, 4);
    // Walk through the castle talking to people — use existing NPC interaction
    // Auto-trigger the character conversations
    UI.startDialogue(DATA.STORY.act11Theron, () => {
      UI.startDialogue(DATA.STORY.act11Lyra, () => {
        UI.startDialogue(DATA.STORY.act11Sera, () => {
          UI.startDialogue(DATA.STORY.act11Malachar, () => {
            UI.startDialogue(DATA.STORY.act11Letter, () => {
              actProgress = 12;
              triggerAct12();
            });
          });
        });
      });
    });
  }

  function triggerAct12() {
    UI.showActBanner('Act XII — New Roads', 'Epilogue');
    setTimeout(() => {
      UI.startDialogue(DATA.STORY.epilogueFinal, () => {
        // Begin ending scroll
        UI.fadeOut(() => {
          setState('ENDING');
          UI.startEnding();
          UI.fadeIn(800);
        }, 1000);
      });
    }, 500);
  }

  function flashScreenGold() {
    // Flash effect for Path A sealing
    const canvas2 = document.getElementById('game-canvas');
    const ctx2 = canvas2.getContext('2d');
    let alpha = 0.8;
    function flash() {
      alpha -= 0.05;
      if (alpha <= 0) return;
      ctx2.fillStyle = `rgba(255,220,80,${alpha})`;
      ctx2.fillRect(0, 0, W, H);
      requestAnimationFrame(flash);
    }
    flash();
  }

  // ── Battle start / end ───────────────────────────────────────
  // Boss battle keys that get boss music
  const BOSS_BATTLES = new Set(['battle8','battle10b','battleGuardians']);

  function startBattle(battleKey, cb) {
    const battleDef = DATA.BATTLES[battleKey];
    if (!battleDef) { if (cb) cb('victory', party); return; }
    lastBattleDef = battleDef;
    lastBattleKey = battleKey;
    lastBattleCb = cb;
    lastGoldEarned = 0;
    lastBattleStats = null;
    lastDropLines = [];

    const musicTrack = BOSS_BATTLES.has(battleKey) ? 'boss' : 'battle';
    UI.fadeOut(() => {
      setState('BATTLE');
      AUDIO.crossfadeTo(musicTrack, 800);
      // Fold victory rewards and the remaining supplies into the campaign.
      const battleParty = battleDef.spar ? party.filter(ch => ch.name === 'Kael')
        .map(ch => ({ ...ch, hp:ch.maxHp, mp:ch.maxMp, dead:false })) : party;
      BATTLE.startBattle(battleDef, battleParty, (result, survivors, varAcc, inv, drops, stats) => {
        if (!battleDef.spar) persistBattleStats(stats);
        if (result === 'victory') {
          if (inv && !battleDef.spar) partyInventory = inv;
          if (!battleDef.spar) {
            for (const [key, points] of Object.entries(stats?.bondPoints || {})) bonds[key] += points;
            earnBonds((survivors || []).map(unit => unit.name), 3);
          }
          lastGoldEarned = stats?.goldEarned || 0;
          gold += lastGoldEarned;
          lastBattleStats = stats;
          const totals = new Map();
          for (const { key, count } of drops || []) {
            if (DATA.EQUIPMENT[key]) {
              if (!inventory.includes(key)) inventory.push(key);
              totals.set(key, 1);
            } else if (DATA.CONSUMABLES[key]) {
              partyInventory[key] = (partyInventory[key] || 0) + count;
              totals.set(key, (totals.get(key) || 0) + count);
            }
          }
          lastDropLines = [...totals].map(([key, count]) =>
            'Found: ' + (DATA.EQUIPMENT[key] || DATA.CONSUMABLES[key]).name + (count > 1 ? ' ×' + count : ''));
        }
        if (cb) cb(result, survivors, varAcc, inv, drops, stats);
      }, difficulty, battleDef.spar ? {} : partyInventory, bonds);
      UI.fadeIn(300);
    }, 400);
  }

  // Fold a finished battle's stats into the persistent bestiary, including
  // weaknesses the party discovered. Safe to call with partial/undefined stats.
  function persistBattleStats(stats) {
    if (!stats) return;
    for (const key of (stats.enemiesSeen || [])) {
      if (!bestiary[key]) bestiary[key] = { seen: true, count: 0 };
    }
    for (const key in (stats.enemiesKilled || {})) {
      if (!bestiary[key]) bestiary[key] = { seen: true, count: 0 };
      bestiary[key].count += stats.enemiesKilled[key];
    }
    for (const key in (stats.weaknessesFound || {})) {
      if (!bestiary[key]) bestiary[key] = { seen: true, count: 0 };
      const known = bestiary[key].weakKnown = bestiary[key].weakKnown || [];
      for (const t of stats.weaknessesFound[key]) {
        if (!known.includes(t)) known.push(t);
      }
    }
  }

  function onBattleEnd(result, survivors, actKey) {
    if (result === 'defeat') {
      onBattleDefeat(actKey);
      return;
    }
    // Victory
    AUDIO.sfx.victoryJingle();
    restorePartyAfterBattle(survivors);
    const expAmount = lastBattleDef ? (lastBattleDef.expReward || 30) : 30;
    const expLines  = awardExp(expAmount);

    // Level-up sfx
    if (expLines.some(l => l.includes('Level') || l.includes('Learned')))
      setTimeout(() => AUDIO.sfx.levelUp(), 600);

    showBattleVictory([`+${expAmount} EXP`, ...expLines], () => {
      UI.fadeOut(() => {
        setState('WORLD');
        AUDIO.crossfadeTo('world', 1200);
        doPostBattleStory(actKey);
        UI.fadeIn(400);
      }, 500);
    });
  }

  function showBattleVictory(lines, cb) {
    const goldLine = lastGoldEarned > 0 ? [`+${lastGoldEarned} Gold`] : [];
    UI.showVictory([...goldLine, ...lines, ...lastDropLines], cb, lastBattleStats, party);
  }

  function onBattleDefeat(actKey) {
    for (const ch of party) {
      ch.wounded = true;
      DATA.applyEquipment(ch, ch.equipment);
    }
    AUDIO.crossfadeTo('gameover', 1000);
    setState('GAMEOVER');
    UI.resetGameOver();
  }

  function retryBattle() {
    if (!lastBattleKey || UI.isFading()) return;
    // Restore party
    for (const ch of party) {
      ch.hp = ch.maxHp; ch.mp = ch.maxMp;
      ch.dead = false; ch.buffs = []; ch.statusEffects = [];
      ch.shieldActive = false; ch.barrierActive = false;
    }
    UI.resetGameOver();
    startBattle(lastBattleKey, lastBattleCb);
  }

  function doPostBattleStory(actKey) {
    switch (actKey) {
      case 'battle1':
        actProgress = 1;
        addToParty('lyra');
        // Give lyra starting equip
        const lyra = party.find(p=>p.name==='Lyra');
        if (lyra && lyra.startEquip) {
          lyra.equipment = Object.assign({}, lyra.startEquip);
          for (const slot of Object.values(lyra.equipment)) {
            if (slot && !inventory.includes(slot)) inventory.push(slot);
          }
          DATA.applyEquipment(lyra, lyra.equipment);
          lyra.hp = lyra.maxHp; lyra.mp = lyra.maxMp;
        }
        UI.startDialogue(DATA.STORY.act1Post, () => {
          UI.showNotif('Lyra joined the party!', '#bb55ff', 2500);
          WORLD.setPlayerPos(7, 8);
          setTimeout(() => saveGame(0), 800);
        });
        break;

      case 'battle2':
        actProgress = 2;
        addToParty('theron');
        const theron = party.find(p=>p.name==='Theron');
        if (theron && theron.startEquip) {
          theron.equipment = Object.assign({}, theron.startEquip);
          for (const slot of Object.values(theron.equipment)) {
            if (slot && !inventory.includes(slot)) inventory.push(slot);
          }
          DATA.applyEquipment(theron, theron.equipment);
          theron.hp = theron.maxHp; theron.mp = theron.maxMp;
        }
        UI.startDialogue(DATA.STORY.act2Post, () => {
          UI.showNotif('Theron joined the party!', '#ff4444', 2500);
          WORLD.setPlayerPos(12, 10);
          setTimeout(() => saveGame(0), 800);
        });
        break;

      case 'battle3':
        actProgress = 3;
        addToParty('sera');
        const sera = party.find(p=>p.name==='Sera');
        if (sera && sera.startEquip) {
          sera.equipment = Object.assign({}, sera.startEquip);
          for (const slot of Object.values(sera.equipment)) {
            if (slot && !inventory.includes(slot)) inventory.push(slot);
          }
          DATA.applyEquipment(sera, sera.equipment);
          sera.hp = sera.maxHp; sera.mp = sera.maxMp;
        }
        UI.startDialogue(DATA.STORY.act3Post, () => {
          UI.showNotif('Sera joined the party!', '#ffdd44', 2500);
          WORLD.setPlayerPos(14, 12);
          setTimeout(() => saveGame(0), 800);
        });
        break;

      case 'battle5':  // Second Selvara battle — night ambush
        actProgress = 4;
        UI.startDialogue(DATA.STORY.act4Post, () => {
          UI.showNotif('Head to the Observatory in the mountains...', '#ccaa66', 3000);
          WORLD.setPlayerPos(15, 7);
          setTimeout(() => saveGame(0), 800);
        });
        break;

      case 'battle5_guardian':  // Observatory guardians
        actProgress = 5;
        UI.startDialogue(DATA.STORY.act5Post, () => {
          UI.showNotif('Head to Castle Valdris...', '#ccaa66', 3000);
          WORLD.setPlayerPos(18, 6);
          setTimeout(() => saveGame(0), 800);
        });
        break;

      case 'battle6':  // Undercity patrol
        actProgress = 6;
        UI.startDialogue(DATA.STORY.act6Post, () => {
          WORLD.setPlayerPos(20, 5);
          setTimeout(() => saveGame(0), 800);
        });
        break;

      case 'battle7':  // King's guard
        actProgress = 7;
        UI.startDialogue(DATA.STORY.act7Post, () => {
          WORLD.setPlayerPos(20, 3);
          setTimeout(() => saveGame(0), 800);
        });
        break;

      case 'battle8':  // Aldric confronted
        actProgress = 8;
        UI.startDialogue(DATA.STORY.act8Post, () => {
          WORLD.setPlayerPos(21, 6);
          setTimeout(() => saveGame(0), 800);
        });
        break;

      case 'battle9':  // Vault
        actProgress = 9;
        UI.startDialogue(DATA.STORY.act9Post, () => {
          // Player now at act10 trigger zone
          WORLD.setPlayerPos(20, 6);
        });
        break;

      default:
        break;
    }
  }

  // ── Main loop ────────────────────────────────────────────────
  let lastTime = 0;

  function loop(ts) {
    const dt = Math.min(50, ts - lastTime);
    lastTime = ts;

    update(dt);
    const battlePhase = BATTLE.getPhase();
    pauseButton.hidden = !canPause();
    waitButton.hidden = state !== 'BATTLE' || UI.isDialogueActive() ||
      !(battlePhase.startsWith('player') || battlePhase === 'itemTarget');
    draw(dt);

    INPUT.flush();
    requestAnimationFrame(loop);
  }

  let lastLoggedState = null;
  function update(dt) {
    if (options.open || UI.isWorldPanelOpen()) return;
    UI.updateFade(dt);
    if (UI.updateActBanner(dt)) return;
    UI.updateNotif(dt);
    UI.updateVictory(dt);
    UI.updateParticles(dt);

    // Log state changes
    if (state !== lastLoggedState) {
      console.log('[STATE] Changed to:', state);
      lastLoggedState = state;
    }

    switch (state) {
      case 'PROLOGUE':
        if (UI.isFading()) break;
        if (INPUT.wasPressed('Escape') || INPUT.wasPressed('Enter') || INPUT.consumeClick()) {
          console.log('[PROLOGUE] Skipping to title screen...');
          UI.fadeOut(() => { setState('TITLE'); titleTime = 0; rebuildTitleMenu(); UI.fadeIn(); }, 300);
          return;
        }
        const pDone = UI.updatePrologue(dt);
        if (pDone) {
          UI.fadeOut(() => { setState('TITLE'); titleTime = 0; rebuildTitleMenu(); UI.fadeIn(); }, 600);
        }
        break;

      case 'TITLE':
        titleTime += dt;
        if (UI.isFading()) break;

        if (INPUT.wasPressed('ArrowUp') || INPUT.wasPressed('w') || INPUT.wasPressed('W')) {
          titleMenuIdx = (titleMenuIdx - 1 + titleMenuItems.length) % titleMenuItems.length;
          AUDIO.sfx.menuSelect();
        }
        if (INPUT.wasPressed('ArrowDown') || INPUT.wasPressed('s') || INPUT.wasPressed('S')) {
          titleMenuIdx = (titleMenuIdx + 1) % titleMenuItems.length;
          AUDIO.sfx.menuSelect();
        }

        const click = INPUT.consumeClick();
        if (click) {
          const index = UI.titleHit(click, titleMenuItems.length);
          if (index >= 0) {
            if (titleMenuIdx !== index) AUDIO.sfx.menuSelect();
            titleMenuIdx = index;
            activateTitleMenuItem(titleMenuItems[index]);
            break;
          }
        }

        if (INPUT.wasPressed('Enter') || INPUT.wasPressed(' ')) {
          activateTitleMenuItem(titleMenuItems[titleMenuIdx]);
        }
        break;

      case 'WORLD':
        const wasInDialogue = UI.isDialogueActive();
        UI.updateDialogue(dt);
        if (wasInDialogue || state !== 'WORLD') break;
        if (UI.isMenuOpen()) {
          UI.updateMenu(dt, inventory);
        } else {
          WORLD.update(dt, {
            checkWorldTrigger,
            party,
            actProgress,
            interactWithNpc,
            collectItem,
            healAtShrine,
          });
        }
        break;

      case 'SHOP':
        UI.updateShop(dt);
        if (!UI.isShopOpen()) setState('WORLD');
        break;

      case 'BATTLE': {
        const p = BATTLE.getPhase();
        if (canPause() && (INPUT.wasPressed('Tab') ||
          ((p === 'playerMenu' || p === 'enemyTurn') && INPUT.wasPressed('Escape')))) {
          openOptions('pause');
          break;
        }
        if (!UI.isFading()) BATTLE.update(dt, settings.battleSpeed);
        UI.updateDialogue(dt);
        break;
      }

      case 'GAMEOVER':
        if (INPUT.wasPressed('Enter') || INPUT.wasPressed(' ') || INPUT.consumeClick()) {
          retryBattle();
        }
        break;

      case 'ENDING':
        // Ending scroll — press any key to skip to title
        if (!UI.isFading() && (INPUT.wasPressed('Enter') || INPUT.wasPressed(' ') || INPUT.wasPressed('Escape') || INPUT.consumeClick())) {
          AUDIO.crossfadeTo('title', 1500);
          UI.fadeOut(() => { setState('TITLE'); titleTime = 0; rebuildTitleMenu(); UI.fadeIn(); }, 600);
        }
        break;
    }
  }

  function draw(dt) {
    // Keep logical game coordinates while matching the display's pixel density.
    const scale = Math.max(1, Math.min(2.5, ((canvas.clientWidth || W) * (window.devicePixelRatio || 1)) / W));
    const backingWidth = Math.round(W * scale), backingHeight = Math.round(H * scale);
    if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, W, H);

    switch (state) {
      case 'PROLOGUE':
        UI.drawPrologue();
        UI.drawFade();
        break;

      case 'TITLE':
        UI.drawTitle(titleTime, titleMenuItems, titleMenuIdx);
        UI.drawFade();
        break;

      case 'WORLD':
        try {
          WORLD.draw(worldContext());
          UI.drawWorldHUD(party, WORLD.getLocationName(WORLD.getPlayerTile().tx, WORLD.getPlayerTile().ty, actProgress), actProgress);
          UI.drawParticles();
          if (UI.isMenuOpen()) UI.drawMenu(party, inventory);
          UI.drawDialogue();
          UI.drawActBanner();
          UI.drawVictory();
          UI.drawNotif();
          UI.drawFade();
        } catch (err) {
          console.error('[DRAW ERROR] Error drawing WORLD state:', err);
        }
        break;

      case 'SHOP':
        try {
          WORLD.draw(worldContext());            // town visible behind the shop
          UI.drawShop();
          UI.drawNotif();
          UI.drawFade();
        } catch (err) {
          console.error('[DRAW ERROR] Error drawing SHOP state:', err);
        }
        break;

      case 'BATTLE':
        BATTLE.draw();
        UI.drawDialogue();
        UI.drawVictory();
        UI.drawNotif();
        UI.drawActBanner();
        UI.drawFade();
        break;

      case 'GAMEOVER':
        // Draw world as backdrop
        WORLD.draw(worldContext());
        UI.drawGameOver();
        UI.drawFade();
        break;

      case 'ENDING':
        const done = UI.drawEnding(dt);
        if (done) {
          setTimeout(() => {
            if (state !== 'ENDING' || UI.isFading()) return;
            AUDIO.crossfadeTo('title', 1500);
            UI.fadeOut(() => { setState('TITLE'); titleTime = 0; rebuildTitleMenu(); UI.fadeIn(); }, 600);
          }, 2000);
        }
        UI.drawFade();
        break;
    }
  }

  // ── Boot ────────────────────────────────────────────────────
  function start() {
    AUDIO.init();
    applySettings(false);
    UI.setSettingsCallback(() => openOptions('settings'));
    rebuildTitleMenu();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline cache registration failed', error));
    }

    AUDIO.installUnlock('title');
    UI.setSaveCallback((slot) => saveGame(slot));
    UI.setBestiaryCallback(() => bestiary);
    UI.setChronicleCallback(chronicleData);
    UI.startPrologue();
    requestAnimationFrame(loop);
  }

  return { start, getBestiary: () => bestiary };
})();

// ── Launch ──────────────────────────────────────────────────
GAME.start();
