// ============================================================
// battle.js  —  Tactical grid battle system
//              12×7 grid, CT-based turns, full skill set,
//              terrain, status effects, AI profiles,
//              floating damage, particles, animations
// ============================================================

const BATTLE = (() => {
  const canvas = document.getElementById('game-canvas');
  const ctx    = canvas.getContext('2d');

  // ── Layout constants ─────────────────────────────────────────
  const GRID_COLS = 12;
  const GRID_ROWS = 7;
  const CELL      = 52;
  const GRID_X    = 8;
  const GRID_Y    = 54;
  const PANEL_X   = GRID_X + GRID_COLS * CELL + 6;  // right panel x
  const PANEL_W   = 900 - PANEL_X - 4;

  // ── State ────────────────────────────────────────────────────
  let units           = [];
  let currentUnitIdx  = -1;
  let phase = 'init'; // init|playerMenu|playerMove|playerTarget|playerItems|itemTarget|enemyTurn|victory|defeat|animating|vChoice
  let background      = 'village';
  let battleLabel      = '';
  let waterTiles       = [];
  let terrainMap      = {};   // "col,row" -> terrain type
  let dynamicTerrainTick = 0;
  let difficulty      = 'normal';  // Difficulty mode for damage calculations

  let selectedSkillKey = null;
  // Momentum (boost) — how much banked momentum to spend on the next action.
  const MOMENTUM_MAX = 5;
  let pendingBoost     = 0;
  // Latent Power — signature ultimate, charges from damage dealt/taken.
  const LATENT_MAX = 100;
  let moveHighlight    = [];
  let targetHighlight  = [];
  let pendingMove      = null;
  let pendingCell      = null;
  let skillPage = 0;
  let battleId = null;
  const QUICK_SAVE_KEY = 'shattered_crown_battle_save';
  const SKILLS_PER_PAGE = 5;

  let floatingTexts    = [];
  let onBattleEnd      = null;
  let canRetreat = false;
  let sparEncounter = false;
  let campaignBonds = {};
  let presentNames     = [];   // names of party members in the current battle (banter filter)

  let pulseT           = 0;
  let aiDelay          = 0;
  let battleTurnCount  = 0;   // increments each unit turn
  let globalTurn       = 0;   // increments when all units have gone once

  // Battle-specific flags
  let nightBonus         = false;
  let varethChoiceDone   = false;
  let varethChoiceAct    = false;   // triggered at start
  let theronBerseked     = false;
  let revive50Triggered  = {};      // unit name -> bool
  let bossEndsAtOneHP    = null;    // unit key string

  // Theron Vareth result
  let varethPowerAccepted = false;

  // Visual: screen flash
  let flashAlpha = 0, flashColor = '#ffffff';
  let flashTimer = 0, flashPeak = 0;
  // Hit-stop: ms the sim stays frozen for impact
  let hitStopTimer = 0;
  let effects = [];
  let battleTimers = [];
  let terrainArt = null;

  function afterBattleTime(run, ms) {
    battleTimers.push({ run, ms });
  }

  function tickBattleTimers(dt) {
    const ready = [];
    battleTimers = battleTimers.filter(timer => {
      timer.ms -= dt;
      if (timer.ms <= 0) ready.push(timer);
      return timer.ms > 0;
    });
    for (const timer of ready) timer.run();
  }

  // Turn queue preview (next 8)
  let turnQueue = [];
  let battleInventory = {}; // consumable key -> count
  let selectedItemKey = null;
  let battleDrops = []; // items dropped by defeated enemies
  let encounterDrops = [];

  // Battle stats tracking
  let battleStats = {
    damageDealt: {},  // char name -> total damage
    damageTaken: {},  // char name -> total damage taken
    itemsUsed: 0,
    turnsTaken: 0,
    startTime: 0,
    enemiesDefeated: 0,
    enemiesSeen: [],     // enemy template keys encountered
    enemiesKilled: {},   // enemy template key -> count defeated
    weaknessesFound: {}, // enemy template key -> [discovered tokens]
  };

  // Battle log - last 20 combat actions
  let battleLog = [];
  const MAX_LOG_ENTRIES = 20;

  // Weather conditions
  let weather = null; // 'rain', 'fog', 'storm', or null
  let weatherTimer = 0; // For storm lightning timing
  let currentWeather = null; // For draw function

  // ── Setup ────────────────────────────────────────────────────
  function startBattle(battleDef, partyState, cb, difficultyMode, consumables, bonds) {
    units           = [];
    effects = [];
    battleTimers = [];
    terrainArt = null;
    battleId        = battleDef.id;
    pendingCell     = null;
    hoveredUnit     = null;
    floatingTexts   = [];
    if (UI.clearProjectiles) UI.clearProjectiles();
    selectedSkillKey = null;
    selectedItemKey = null;
    moveHighlight   = [];
    targetHighlight = [];
    pendingMove     = null;
    background      = battleDef.background || 'village';
    battleLabel     = battleDef.label;
    waterTiles      = (battleDef.terrain || []).filter(tile => tile.type === 'water');
    onBattleEnd     = cb;
    sparEncounter = !!battleDef.spar;
    canRetreat = sparEncounter || !!battleDef.retreat;
    campaignBonds = { ...bonds };
    battleTurnCount = 0;
    globalTurn      = 0;
    nightBonus      = battleDef.nightBonus || false;
    varethChoiceDone  = false;
    varethChoiceAct   = battleDef.varethChoice || false;
    varethPowerAccepted = false;
    theronBerseked    = false;
    revive50Triggered = {};
    bossEndsAtOneHP   = battleDef.bossEndsAtOneHP || null;
    dynamicTerrainTick = 0;
    flashAlpha = 0;
    flashTimer = 0;
    hitStopTimer = 0;
    difficulty = difficultyMode || 'normal';  // Store difficulty for damage calcs
    battleInventory = consumables ? {...consumables} : {};
    battleDrops = [];
    encounterDrops = battleDef.drops || [];
    battleStats = {
      damageDealt: {},
      damageTaken: {},
      itemsUsed: 0,
      turnsTaken: 0,
      startTime: Date.now(),
      enemiesDefeated: 0,
      enemiesSeen: [],
      enemiesKilled: {},
      weaknessesFound: {},
      bondPoints: {},
    };
    battleLog = []; // Reset battle log
    weather = battleDef.weather || null;
    currentWeather = weather;
    weatherTimer = 0;


    // Build terrain map
    terrainMap = {};
    if (battleDef.terrain) {
      for (const t of battleDef.terrain) {
        terrainMap[`${t.col},${t.row}`] = t.type;
      }
    }

    // Place party
    const reserve = battleDef.theron_reinforcement && partyState.find(p => p.name === 'Theron' && !p.dead);
    const partyFilter = partyState.filter(member => !member.dead && member !== reserve &&
      (!battleDef.partyOverride || battleDef.partyOverride.includes(member.name.toLowerCase())));

    // Names of characters actually in this battle — used to filter banter so
    // absent party members don't chime in (e.g. Lyra in the Kael-only fight).
    presentNames = partyFilter.map(p => p.name);

    // ── Battle start banter ─────────────────────────────────────
    const startBanter = DATA.getBanter('battleStart', presentNames);
    if (startBanter) {
      afterBattleTime(() => {
        UI.showBattleQuote(startBanter.speaker, startBanter.text, 2500);
      }, 600);
    }

    const partyRows = evenlySpace(partyFilter.length, GRID_ROWS);
    partyFilter.forEach((ch, i) => {
      const u = deepClone(ch);
      u.col = i % 2;
      u.row = partyRows[i];
      u.ct  = 0;
      u.isPlayer = true;
      u.hasActedThisRound = false;
      u.momentum = 1;           // Momentum: banked boost resource (start 1, cap MOMENTUM_MAX)
      u.facing = 'R';           // players start facing right (toward enemies)
      u.latent = 0;             // Latent Power gauge (0..100); charges within each battle
      units.push(u);
    });

    // Place enemies
    battleDef.enemies.forEach((eDef, i) => {
      const tmpl = DATA.ENEMY_TEMPLATES[eDef.key];
      if (!tmpl) return;
      // Track enemy seen
      if (!battleStats.enemiesSeen.includes(eDef.key)) {
        battleStats.enemiesSeen.push(eDef.key);
      }
      const u = deepClone(tmpl);
      u.hp = u.maxHp; u.mp = u.maxMp || 0;
      u.col = eDef.col !== undefined ? eDef.col : 11 - (i % 2);
      u.row = eDef.row !== undefined ? eDef.row : evenlySpace(battleDef.enemies.length, GRID_ROWS)[i];
      u.ct  = 0;
      u.isPlayer = false;
      if (tmpl.isBoss || tmpl.aiType === 'boss') {
        u.portrait = /vareth/i.test(u.name) ? 'vareth' : /aldric/i.test(u.name) ? 'aldric' : 'captain';
      }
      u.buffs = []; u.statusEffects = [];
      u.shieldActive = false; u.shieldPct = 0;
      u.barrierActive = false;
      u.dead = false;
      u.hasActedThisRound = false;
      u.aiType = tmpl.aiType || 'aggressive';
      u.reviveTriggered = false;
      u.templateKey = eDef.key;  // Track for drops
      // Stagger (Phase 1c): guard depletes on weakness hits; 0 → staggered.
      u.guardMax = tmpl.guardMax || 0;
      u.guard    = u.guardMax;
      u.staggered = false;
      u.intentCycle = i;
      u.facing = 'L';           // enemies start facing left (toward party)
      units.push(u);
    });

    // Theron reinforcement (battle3)
    if (reserve) {
      units._theronReinforceScheduled = true;
      units._theronReinforceUnit = reserve;
    }

    phase = 'init';
    advanceCT();
  }

  function deepClone(u) {
    const c = Object.assign({}, u);
    c.buffs         = (u.buffs || []).map(b => Object.assign({}, b));
    c.statusEffects = (u.statusEffects || []).map(s => Object.assign({}, s));
    if (u.skills) c.skills = u.skills.slice();
    c.equipment = u.equipment ? Object.assign({}, u.equipment) : { weapon:null, armor:null, accessory:null };
    return c;
  }

  function evenlySpace(count, rows) {
    if (count === 1) return [Math.floor(rows/2)];
    const result = [];
    for (let i = 0; i < count; i++) {
      result.push(Math.round(i * (rows-1) / Math.max(1,count-1)));
    }
    return result;
  }

  // ── Turn queue ───────────────────────────────────────────────
  function buildTurnQueue() {
    // Simulate CT advancement without consuming the real buffs or stagger.
    refreshIntents();
    const actingEnemy = phase === 'enemyTurn' ? units[currentUnitIdx] : null;
    const sim = units.filter(u => !u.dead).map(u => ({
      name: u.name, color: u.color, portrait: u.portrait, spd: u.spd, ct: u.ct, isPlayer: u.isPlayer,
      buffs: u.buffs.filter(b => b.stat === 'spd').map(b => ({ ...b })),
      skip: !u.isPlayer && u !== actingEnemy && u.staggerSkipPending,
    }));
    turnQueue = [];
    if (!sim.length) return;
    let safety = 0;
    while (turnQueue.length < 8 && safety++ < 50000) {
      for (const s of sim) {
        s.ct += getBuffedStat(s, 'spd');
        if (s.ct >= 100) {
          s.ct = 0;
          tickBuffs(s);
          if (s.skip) s.skip = false;
          else turnQueue.push({ name: s.name, color: s.color, portrait: s.portrait, isPlayer: s.isPlayer });
          // advanceCT starts the next scan from the first unit.
          break;
        }
      }
    }
  }

  // ── CT system ────────────────────────────────────────────────
  function advanceCT() {
    if (checkBattleOver()) return;
    let safety = 0;
    while (safety++ < 20000) {
      const alive = units.filter(u => !u.dead);
      for (const u of alive) {
        u.ct += getBuffedStat(u, 'spd');
        if (u.ct >= 100) {
          u.ct = 0;
          battleTurnCount++;
          startUnitTurn(u);
          return;
        }
      }
    }
  }

  function startUnitTurn(unit) {
    pendingCell = null;
    hoveredUnit = null;
    if (unit.isPlayer) INPUT.clearClicks();
    // Tick statuses BEFORE acting
    if (unit.evasionTurns > 0 && --unit.evasionTurns === 0) unit.evasionBonus = 0;
    tickStatusEffects(unit);
    if (unit.dead) { advanceCT(); return; }

    // Theron reinforcement on turn 3
    if (units._theronReinforceScheduled && battleTurnCount >= 3) {
      units._theronReinforceScheduled = false;
      const theronTmpl = units._theronReinforceUnit;
      if (theronTmpl) {
        const u = deepClone(theronTmpl);
        const entry = getUnitAt(0,3) && getMoveRange({ col:0, row:3, move:3 })[0];
        u.col = entry ? entry.col : 0;
        u.row = entry ? entry.row : 3;
        u.ct  = 0; u.isPlayer = true; u.facing = 'R';
        u.momentum = 1; u.latent = 0;
        u.hasActedThisRound = false;
        units.push(u);
        UI.showNotif('Theron arrives!', '#ff4444', 2000);
        UI.spawnParticles(GRID_X + (u.col+0.5)*CELL, GRID_Y + (u.row+0.5)*CELL, 'fire', 12);
      }
    }

    currentUnitIdx = units.indexOf(unit);
    // Vareth choice at start of battle9 (first enemy turn after battle starts)
    if (varethChoiceAct && !varethChoiceDone && !unit.isPlayer) {
      varethChoiceDone = true;
      varethChoiceAct  = false;
      phase = 'vChoice';
      buildTurnQueue();
      let choiceValue = 0;
      UI.startDialogue(DATA.STORY.act9TheronChoice, () => handleVarethChoice(choiceValue));
      UI.onChoice((id, value) => { if (id === 'varethChoice') choiceValue = value; });
      return;
    }

    unit.hasActedThisRound = false;

    if (unit.isPlayer) {
      phase = 'playerMenu';
      skillPage = 0;
      selectedItemKey = null;
      pendingMove      = null;
      selectedSkillKey = null;
      moveHighlight    = [];
      targetHighlight  = [];
      // Gain +1 Momentum each turn (capped); reset any pending boost.
      unit.momentum = Math.min(MOMENTUM_MAX, (unit.momentum || 0) + 1);
      pendingBoost  = 0;
    } else {
      phase = 'enemyTurn';
      aiDelay = 380;
    }
    buildTurnQueue();
  }

  function handleVarethChoice(choiceVal) {
    const theron = units.find(u => u.name === 'Theron' && u.isPlayer);
    if (choiceVal === 1) {
      // Accept Vareth's power
      varethPowerAccepted = true;
      if (theron) {
        theron.color = '#cc44ff';
        theron.atk   = Math.floor(theron.atk * 2);
        theron.mag   = Math.floor(theron.mag * 2.5);
        theron.buffs.push({ stat:'atk', mult:2,   turnsLeft:99 });
        theron.buffs.push({ stat:'mag', mult:2.5, turnsLeft:99 });
        flashBang('#aa00ff', 0.7);
        UI.screenShake(8, 5);
        UI.spawnParticles(GRID_X + theron.col*CELL + CELL/2, GRID_Y + theron.row*CELL + CELL/2, 'void', 20);
        UI.startDialogue(DATA.STORY.act9AcceptVareth, () => {
          phase = 'init'; advanceCT();
        });
      }
    } else {
      // Resist
      if (theron) {
        UI.spawnParticles(GRID_X + theron.col*CELL + CELL/2, GRID_Y + theron.row*CELL + CELL/2, 'magic', 12);
      }
      UI.startDialogue(DATA.STORY.act9ResistVareth, () => {
        phase = 'init'; advanceCT();
      });
    }
  }

  // ── Status effect ticking ────────────────────────────────────
  function tickStatusEffects(unit) {
    const newSE = [];
    for (const e of unit.statusEffects) {
      let keep = true;
      switch (e.type) {
        case 'poison':
          applyRawDamage(unit, e.value);
          addFloat(unit, `-${e.value}`, '#aa44ff');
          e.turnsLeft--;
          keep = e.turnsLeft > 0;
          break;
        case 'burn':
          const burnDmg = Math.floor(unit.maxHp * 0.1);
          applyRawDamage(unit, burnDmg);
          addFloat(unit, `-${burnDmg}`, '#ff6600');
          e.turnsLeft--;
          keep = e.turnsLeft > 0;
          break;
        case 'regen':
          const regenAmt = Math.floor(unit.maxHp * 0.12);
          unit.hp = Math.min(unit.maxHp, unit.hp + regenAmt);
          addFloat(unit, `+${regenAmt}`, '#44ff88');
          e.turnsLeft--;
          keep = e.turnsLeft > 0;
          break;
        case 'stun':
        case 'freeze':
        case 'berserk':
          e.turnsLeft--;
          keep = e.turnsLeft > 0;
          break;
        case 'blind':
        case 'evasion':
          e.turnsLeft--;
          keep = e.turnsLeft > 0;
          break;
        default:
          e.turnsLeft = (e.turnsLeft || 1) - 1;
          keep = e.turnsLeft > 0;
      }
      if (keep) newSE.push(e);
    }
    unit.statusEffects = newSE;
    tickBuffs(unit);

  }

  function tickBuffs(unit) {
    unit.buffs = unit.buffs.filter(b => { b.turnsLeft--; return b.turnsLeft > 0; });
  }

  // ── Battle-over check ────────────────────────────────────────
  function checkBattleOver() {
    if (phase === 'victory' || phase === 'defeat') return true;
    const playerAlive = units.filter(u => u.isPlayer && !u.dead);
    const enemyAlive  = units.filter(u => !u.isPlayer && !u.dead);
    if (playerAlive.length === 0) {
      phase = 'defeat';
      clearQuickSave();
      INPUT.clearClicks();
      return true;
    }
    if (enemyAlive.length === 0) {
      phase = 'victory';
      clearQuickSave();
      INPUT.clearClicks();
      // Collect drops + gold from defeated enemies
      battleDrops = DATA.rollDrops(encounterDrops);
      battleStats.goldEarned = 0;
      for (const u of units) {
        if (!u.isPlayer && u.dead && u.templateKey) {
          const tmpl = DATA.ENEMY_TEMPLATES[u.templateKey];
          if (tmpl && tmpl.drops) {
            const drops = DATA.rollDrops(tmpl.drops);
            battleDrops.push(...drops);
          }
          if (tmpl && tmpl.gold) battleStats.goldEarned += tmpl.gold;
        }
      }
      // Victory banter
      const victoryBanter = DATA.getBanter('victory', presentNames);
      if (victoryBanter) {
        afterBattleTime(() => UI.showBattleQuote(victoryBanter.speaker, victoryBanter.text, 2500), 600);
      }
      afterBattleTime(() => {
        battleStats.duration = Math.floor((Date.now() - battleStats.startTime) / 1000);
        if (onBattleEnd) onBattleEnd('victory', units.filter(u => u.isPlayer), varethPowerAccepted, battleInventory, battleDrops, battleStats);
      }, 1400);
      UI.spawnParticles(450, 300, 'victory', 25);
      return true;
    }
    return false;
  }

  // ── Update ───────────────────────────────────────────────────
  function update(dt, speed = 1) {
    if (phase === 'defeat') {
      if (INPUT.wasPressed('Enter') || INPUT.wasPressed(' ') || INPUT.consumeClick()) {
        const finish = onBattleEnd;
        onBattleEnd = null;
        finish?.('defeat', null, false, null, null, battleStats);
      }
      return;
    }
    // Hit-stop: briefly freeze the sim for impact. Flash/shake keep ticking
    // (updated below) so the frozen frame still reads as a deliberate punch.
    if (hitStopTimer > 0) {
      hitStopTimer -= dt;
      if (flashTimer > 0) { flashTimer -= dt; flashAlpha = Math.max(0, flashTimer / 200) * flashPeak; }
      UI.updateShake();
      return;
    }

    dt *= speed;
    tickBattleTimers(dt);
    effects = effects.filter(effect => (effect.life -= dt) > 0);
    pulseT += dt * 0.003;
    if (flashTimer > 0) {
      flashTimer -= dt;
      flashAlpha = Math.max(0, flashTimer / 200) * flashPeak;
    }
    dynamicTerrainTick += dt;

    // Weather effects
    if (weather === 'storm' && phase !== 'defeat' && phase !== 'victory') {
      weatherTimer += dt;
      // Random lightning strike every 8-12 seconds
      if (weatherTimer > 8000 + Math.random() * 4000) {
        weatherTimer = 0;
        doLightningStrike();
        checkBattleOver();
      }
    }
    // Save weather for draw function
    currentWeather = weather;

    if (!INPUT.isTouch() && phase !== 'victory' && phase !== 'defeat') {
      if (INPUT.wasPressed('F5')) quickSave();
      if (INPUT.wasPressed('F9')) quickLoad();
    }

    if (INPUT.isTouch()) {
      const point = INPUT.consumeLongPress();
      if (point) updateTooltip(point.x, point.y);
      else if (INPUT.peekClick()) hoveredUnit = null;
    } else {
      const point = INPUT.getMousePos();
      if (point) updateTooltip(point.x, point.y); else hoveredUnit = null;
    }

    // Floating texts
    floatingTexts = floatingTexts.filter(ft => {
      ft.life -= dt;
      ft.y    -= 0.6 * (dt / 16);
      ft.x    += ft.vx || 0;
      return ft.life > 0;
    });

    UI.updateProjectiles(dt);
    UI.updateShake();
    UI.updateBattleQuote(dt);  // Update battle banter quotes

    if (phase === 'victory') return;
    if (UI.isDialogueActive()) return;
    if (phase === 'vChoice') return;

    if (phase === 'enemyTurn') {
      aiDelay -= dt;
      if (aiDelay <= 0) doEnemyTurn();
      return;
    }
    if (phase === 'playerMenu' || phase === 'playerMove' || phase === 'playerTarget' ||
        phase === 'playerItems' || phase === 'itemTarget') {
      handlePlayerInput();
    }
  }

  // ── Player input handling ────────────────────────────────────
  function handlePlayerInput() {
    const cu = currentUnit();
    if (!cu || cu.dead) { endPlayerTurn(); return; }
    if (INPUT.wasPressed('Escape') && phase !== 'playerMenu') { cancelTargeting(); return; }
    if (INPUT.wasPressed('End')) { endPlayerTurn(); return; }
    if (pendingCell && INPUT.didAdvance()) {
      const { col, row } = pendingCell;
      selectCell(cu, col, row);
      return;
    }
    const click = INPUT.consumeClick();
    if (!click) return;

    // Right panel
    if (click.x >= PANEL_X) {
      handlePanelClick(click, cu);
      return;
    }

    // Grid click
    const gx = click.x - GRID_X, gy = click.y - GRID_Y;
    const col = Math.floor(gx / CELL), row = Math.floor(gy / CELL);
    if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) {
      pendingCell = null;
      return;
    }
    selectCell(cu, col, row);
  }

  function selectCell(cu, col, row) {
    const cells = phase === 'playerMove' ? moveHighlight : targetHighlight;
    const cell = cells.find(c => c.col === col && c.row === row);
    if (!cell) { pendingCell = null; return; }
    if (INPUT.isTouch() && (pendingCell?.col !== col || pendingCell?.row !== row)) {
      pendingCell = { col, row };
      return;
    }
    pendingCell = null;

    if (phase === 'playerMove') {
      if (col !== cu.col) cu.facing = col > cu.col ? 'R' : 'L';
      cu.col = col; cu.row = row;
      moveHighlight = [];
      pendingMove = { col, row };
      refreshIntents();
      phase = 'playerMenu';
    } else if (phase === 'playerTarget') {
      executeSkill(cu, selectedSkillKey, col, row);
    } else if (phase === 'itemTarget' && cell.unit && useConsumable(cu, selectedItemKey, cell.unit)) {
      if (checkBattleOver()) return;
      phase = 'animating';
      afterBattleTime(cancelTargeting, 400);
    }
  }

  function cancelTargeting() {
    phase = 'playerMenu';
    pendingCell = null;
    moveHighlight = [];
    targetHighlight = [];
    selectedSkillKey = null;
    selectedItemKey = null;
  }

  function visibleSkills(unit) {
    const start = skillPage * SKILLS_PER_PAGE;
    return (unit.skills || []).slice(start, start + SKILLS_PER_PAGE);
  }

  function handlePanelClick(click, cu) {
    const my = click.y;

    // Latent Power activation (glowing button when gauge full)
    if (cu.isPlayer && phase === 'playerMenu' && (cu.latent || 0) >= LATENT_MAX) {
      if (my >= LATENT_Y && my <= LATENT_Y + LATENT_H &&
          click.x >= PANEL_X + 4 && click.x <= PANEL_X + PANEL_W - 4) {
        if (typeof AUDIO !== 'undefined') AUDIO.sfx.menuSelect();
        useLatent(cu);
        return;
      }
    }

    // Momentum boost −/+ (fixed strip near panel bottom; playerMenu/playerTarget)
    if (cu.isPlayer && (phase === 'playerMenu' || phase === 'playerTarget')) {
      const ctrlY = MOM_Y + 30;
      const minusX = PANEL_X + 8, plusX = PANEL_X + PANEL_W - 8 - MOM_BTN_W;
      const maxBoost = Math.min(3, cu.momentum || 0);
      if (UI.hit(click, minusX, ctrlY, MOM_BTN_W, MOM_BTN_H)) {
        if (pendingBoost > 0) { pendingBoost--; AUDIO.sfx.menuSelect(); }
        return;
      }
      if (UI.hit(click, plusX, ctrlY, MOM_BTN_W, MOM_BTN_H)) {
        if (pendingBoost < maxBoost) { pendingBoost++; AUDIO.sfx.menuSelect(); }
        return;
      }
    }

    // ACTION_Y matches the dynamic y value at start of action menu in drawPanel:
    // 10 (start) + 56 (portrait) + 14 (name) + 18 (class) + 18 (hp) + 20 (mp)
    // + 14 (turns label) + 22 (turn queue) + 6 (divider) = 178
    const ACTION_Y = 178;

    if (phase === 'playerMenu' || phase === 'playerTarget') {
      let y = ACTION_Y;

      // MOVE button: h=28
      if (my >= y && my <= y+28) {
        if (phase === 'playerMenu' && !pendingMove) {
          if (typeof AUDIO !== 'undefined') AUDIO.sfx.menuSelect();
          moveHighlight = getMoveRange(cu);
          phase = 'playerMove';
        }
        return;
      }
      y += 32;

      // ITEMS button: h=22
      if (my >= y && my <= y+22) {
        if (phase === 'playerMenu') {
          const hasItems = Object.keys(battleInventory).length > 0;
          if (!hasItems) { UI.showNotif('No items!', '#ff4444', 1200); return; }
          if (typeof AUDIO !== 'undefined') AUDIO.sfx.menuSelect();
          phase = 'playerItems';
        }
        return;
      }
      y += 26;

      // Abilities header and page controls.
      const pages = Math.ceil((cu.skills || []).length / SKILLS_PER_PAGE);
      if (pages > 1 && my >= y - 2 && my < y + 18) {
        if (click.x >= PANEL_X + PANEL_W - 86) {
          const delta = click.x < PANEL_X + PANEL_W - 45 ? -1 : 1;
          skillPage = Math.max(0, Math.min(pages - 1, skillPage + delta));
        }
        return;
      }
      y += 18;

      // Skill buttons: each h=40, spaced 44px
      const skills = visibleSkills(cu);
      const skillsStartY = y;
      for (let i = 0; i < skills.length; i++) {
        const sy = skillsStartY + i * 44;
        if (my >= sy && my <= sy+40) {
          const skKey = skills[i];
          const sk    = DATA.SKILLS[skKey];
          if (!sk) return;
          if (cu.mp < sk.mp) { UI.showNotif('Not enough MP!', '#ff4444', 1500); return; }
          if (typeof AUDIO !== 'undefined') AUDIO.sfx.menuSelect();
          pendingCell = null;
          selectedSkillKey = skKey;
          targetHighlight  = getTargetRange(cu, sk);
          phase = 'playerTarget';
          return;
        }
      }
      y = skillsStartY + skills.length * 44;

      // WAIT button: y+4, h=28
      const waitY = y + 4;
      if (my >= waitY && my <= waitY+28) {
        if (typeof AUDIO !== 'undefined') AUDIO.sfx.menuBack();
        endPlayerTurn(); return;
      }

      // CANCEL button (playerTarget only): waitY+32, h=26
      if (phase === 'playerTarget') {
        const cancelY = waitY + 32;
        if (my >= cancelY && my <= cancelY+26) {
          cancelTargeting();
        }
      }
    } else if (phase === 'playerMove') {
      // CANCEL: ACTION_Y+34, h=24
      const cancelY = ACTION_Y + 34;
      if (my >= cancelY && my <= cancelY+24) {
        cancelTargeting();
      }
    } else if (phase === 'playerItems' || phase === 'itemTarget') {
      let y = ACTION_Y + 16; // past ITEMS label
      const itemKeys = Object.keys(battleInventory);
      for (let i = 0; i < itemKeys.length; i++) {
        const iy = y + i * 34;
        if (my >= iy && my <= iy+30) {
          const itemKey = itemKeys[i];
          const item = DATA.CONSUMABLES[itemKey];
          if (!item) return;
          if (typeof AUDIO !== 'undefined') AUDIO.sfx.menuSelect();
          pendingCell = null;
          selectedItemKey = itemKey;
          targetHighlight = getItemTargetRange(cu, itemKey);
          phase = 'itemTarget';
          return;
        }
      }
      // CANCEL button
      const cancelY = y + itemKeys.length * 34 + 8;
      if (my >= cancelY && my <= cancelY+24) {
        cancelTargeting();
      }
    }
  }

  function endPlayerTurn() {
    moveHighlight    = [];
    targetHighlight  = [];
    pendingMove      = null;
    pendingCell      = null;
    battleStats.turnsTaken++;
    selectedSkillKey = null;
    selectedItemKey  = null;
    const cu = currentUnit();
    if (cu) {
      cu.hasActedThisRound = true;
      for (const ally of adjacentPartners(cu)) recordBondAssist(cu, ally);
      const latent = adjacentBondBonus(cu).latent;
      if (latent) gainLatent(cu, latent);
    }
    phase = 'init';
    advanceCT();
  }

  // ── Battle Log ────────────────────────────────────────────────
  function addBattleLog(text, type = 'normal') {
    const entry = {
      text,
      type, // 'attack', 'heal', 'item', 'status', 'normal'
      turn: battleStats.turnsTaken,
      time: Date.now(),
    };
    battleLog.push(entry);
    if (battleLog.length > MAX_LOG_ENTRIES) {
      battleLog.shift(); // Remove oldest entry
    }
  }

  // ── Consumable items ─────────────────────────────────────────
  function useConsumable(user, itemKey, target) {
    const item = DATA.CONSUMABLES[itemKey];
    if (!item) return false;
    if (!battleInventory[itemKey] || battleInventory[itemKey] <= 0) return false;

    // Decrement count
    battleInventory[itemKey]--;
    if (battleInventory[itemKey] <= 0) delete battleInventory[itemKey];

    // Offensive throwable (e.g. Sunflare Vial): route through applyHit so it
    // exploits weakness, chips guard toward Stagger, and plays the projectile —
    // exactly like an element-tagged skill. Synthesise a skill from the item.
    if (item.offensive && target && !target.isPlayer && !target.dead) {
      const throwSk = { name:item.name, element:item.element, type:'magic' };
      addBattleLog(`${user.name} hurled ${item.name} at ${target.name}!`, 'item');
      applyHit(user, target, item.dmg || 20, throwSk, 'magic');
      battleStats.itemsUsed++;
      return true;
    }

    // Apply effects
    if (item.healHp && target) {
      const amt = Math.min(item.healHp, target.maxHp - target.hp);
      if (amt > 0) recordBondAssist(user, target, 2);
      target.hp += amt;
      addFloat(target, `+${amt} HP`, '#44ff88');
      UI.spawnParticles(target.col * CELL + GRID_X + CELL/2, target.row * CELL + GRID_Y + CELL/2, 'heal', 8);
      if (typeof AUDIO !== 'undefined') AUDIO.sfx.heal();
    }
    if (item.healMp && target) {
      const amt = Math.min(item.healMp, target.maxMp - target.mp);
      target.mp += amt;
      addFloat(target, `+${amt} MP`, '#4488ff');
    }
    if (item.reviveHp && target && target.dead) {
      target.dead = false;
      target.hp = Math.floor(target.maxHp * item.reviveHp);
      buildTurnQueue();
      addFloat(target, 'REVIVED!', '#ffdd44');
      UI.spawnParticles(target.col * CELL + GRID_X + CELL/2, target.row * CELL + GRID_Y + CELL/2, 'holy', 10);
      if (typeof AUDIO !== 'undefined') AUDIO.sfx.heal();
    }
    if (item.cure && target) {
      // Remove status effects
      if (target.statusEffects) {
        target.statusEffects = target.statusEffects.filter(se => se.type !== item.cure);
      }
      addFloat(target, `Cured!`, '#88ff88');
    }

    // Award skill XP for using item
    if (user && user.isPlayer && !user._itemXpGiven) {
      user._itemXpGiven = true; // Only once per battle to prevent farming
    }

    // Track items used
    battleStats.itemsUsed++;

    // Log item usage
    const targetName = target ? target.name : 'self';
    addBattleLog(`${user.name} used ${item.name} on ${targetName}`, 'item');

    return true;
  }

  function getItemTargetRange(user, itemKey) {
    const item = DATA.CONSUMABLES[itemKey];
    if (!item) return [];
    const targets = [];
    // Offensive items (e.g. Sunflare Vial) target living enemies.
    if (item.offensive) {
      for (const u of units) {
        if (u.isPlayer || u.dead) continue;
        targets.push({ col: u.col, row: u.row, unit: u });
      }
      return targets;
    }
    // Support items target allies (living for heal/mp, dead for revive).
    for (const u of units) {
      if (!u.isPlayer) continue;
      if (item.reviveHp && u.dead) targets.push({ col: u.col, row: u.row, unit: u });
      else if (!item.reviveHp && !u.dead) targets.push({ col: u.col, row: u.row, unit: u });
    }
    return targets;
  }

  // ── Terrain helpers ─────────────────────────────────────────
  function getTerrainAt(col, row) {
    return terrainMap[`${col},${row}`] || 'normal';
  }

  function terrainMoveBonus(col, row) {
    const t = getTerrainAt(col, row);
    if (t === 'water') return -1;
    return 0;
  }

  function terrainAtkBonus(col, row) {
    const t = getTerrainAt(col, row);
    if (t === 'elevated') return 0.15;
    if (t === 'ruins')    return 0.15; // ruins boost MAG
    return 0;
  }

  function terrainEvasion(col, row) {
    const t = getTerrainAt(col, row);
    if (t === 'forest') return 20;
    return 0;
  }

  // ── Move range ───────────────────────────────────────────────
  function getMoveRange(unit) {
    const moveRange = (unit.move || 3) + terrainMoveBonus(unit.col, unit.row);
    const cells = [];
    for (let c = 0; c < GRID_COLS; c++) {
      for (let r = 0; r < GRID_ROWS; r++) {
        const dist = Math.abs(c - unit.col) + Math.abs(r - unit.row);
        if (dist <= moveRange && dist > 0 && !getUnitAt(c, r)) {
          cells.push({ col:c, row:r });
        }
      }
    }
    return cells;
  }

  function getTargetRange(unit, sk) {
    const cells = [];
    const isOffensive = sk.type === 'physical' || sk.type === 'magic' || sk.type === 'hybrid';
    const isHeal   = sk.type === 'heal';
    const isRevive = sk.type === 'revive';
    const isRevAll = sk.type === 'reviveAll';
    const isSelf   = sk.target === 'self';
    const isBuff   = sk.type === 'buff' && !isHeal;
    const isDebuff = sk.type === 'debuff';

    if (isRevive) {
      for (const u of units) {
        if (u.dead && u.isPlayer === unit.isPlayer) cells.push({ col:u.col, row:u.row });
      }
      return cells;
    }
    if (isRevAll) {
      cells.push({ col:unit.col, row:unit.row });
      return cells;
    }
    if (isSelf || sk.target === 'party' || sk.target === 'allAlly') {
      cells.push({ col:unit.col, row:unit.row });
      return cells;
    }
    if (sk.target === 'ally') {
      for (const u of units) {
        if (!u.dead && u.isPlayer === unit.isPlayer) cells.push({ col:u.col, row:u.row });
      }
      return cells;
    }
    if (sk.target === 'deadAlly') {
      for (const u of units) {
        if (u.dead && u.isPlayer === unit.isPlayer) cells.push({ col:u.col, row:u.row });
      }
      return cells;
    }
    if (sk.target === 'allEnemy') {
      cells.push({ col:unit.col, row:unit.row });
      return cells;
    }
    if (sk.target === 'allPlayers') {
      cells.push({ col:unit.col, row:unit.row });
      return cells;
    }
    if (sk.target === 'adjAll') {
      // All adjacent enemies
      for (const u of units) {
        if (!u.dead && u.isPlayer !== unit.isPlayer) {
          if (Math.abs(u.col-unit.col)<=1 && Math.abs(u.row-unit.row)<=1)
            cells.push({ col:u.col, row:u.row });
        }
      }
      return cells;
    }
    if (sk.target === 'aoe3x3' || sk.target === 'aoe2') {
      for (const u of units) {
        if (!u.dead && (isDebuff ? u.isPlayer !== unit.isPlayer : u.isPlayer !== unit.isPlayer))
          cells.push({ col:u.col, row:u.row });
      }
      return cells;
    }
    // Single target
    for (const u of units) {
      if (u.dead) continue;
      if (isOffensive && u.isPlayer === unit.isPlayer) continue;
      if (!isOffensive && u.isPlayer !== unit.isPlayer) continue;
      if (sk.range && sk.range !== 99) {
        const dist = Math.abs(u.col - unit.col) + Math.abs(u.row - unit.row);
        if (dist > sk.range) continue;
      }
      cells.push({ col:u.col, row:u.row });
    }
    return cells;
  }

  function getUnitAt(col, row) {
    return units.find(u => !u.dead && u.col === col && u.row === row) || null;
  }

  function currentUnit() {
    return currentUnitIdx >= 0 && currentUnitIdx < units.length ? units[currentUnitIdx] : null;
  }

  // ── Skill execution ─────────────────────────────────────────
  function executeSkill(caster, skKey, targetCol, targetRow) {
    const sk = DATA.SKILLS[skKey];
    if (!sk) return endPlayerTurn();
    if (sk.type === 'magic' || sk.type === 'heal') {
      addImpact('spell', caster, caster, sk.type === 'heal' ? '#c4ffd5' : '#c4a6ff', 410);
    }

    caster.mp = Math.max(0, caster.mp - sk.mp);

    // ── Momentum boost: spend banked momentum to amplify this action ──
    // boost 0..3 → damage/heal ×(1 + 0.5·boost), break power +boost.
    const boost = caster.isPlayer ? Math.min(pendingBoost, caster.momentum || 0) : 0;
    if (boost > 0) {
      caster.momentum -= boost;
      AUDIO.sfx.momentum(boost);
      addFloat(caster, `BOOST ×${boost + 1}`, '#ffdd55');
      UI.screenShake(2 + boost, 3);
    }
    pendingBoost = 0;
    const boostMult  = 1 + 0.5 * boost;


    const tBonus = terrainAtkBonus(caster.col, caster.row);

    // ── SFX dispatch ────────────────────────────────────────────
    if (typeof AUDIO !== 'undefined') {
      if (sk.type === 'physical')                    AUDIO.sfx.sword();
      else if (sk.type === 'magic') {
        const sn = skKey;
        if (sn === 'fireball' || sn === 'supernova') AUDIO.sfx.fire();
        else if (sn === 'blizzard')                  AUDIO.sfx.ice();
        else if (sn === 'holyLight')                 AUDIO.sfx.holy();
        else if (sn === 'gravityWell')               AUDIO.sfx.gravity();
        else if (sn.startsWith('eVoid') || sn === 'eRealityCrack' || sn === 'eVoidMaw') AUDIO.sfx.void();
        else                                         AUDIO.sfx.magic();
      }
      else if (sk.type === 'heal')                   AUDIO.sfx.heal();
      else if (sk.type === 'buff' || sk.type === 'debuff') AUDIO.sfx.menuSelect();
    }

    switch (sk.type) {
      case 'physical': {
        const target = getUnitAt(targetCol, targetRow);
        if (target) {
          let mult = sk.mult * boostMult;
          // Double next attack (Lyra's twinShadow)
          if (caster.doubleNextAtk) { mult *= 2; caster.doubleNextAtk = false; }
          // Assassinate: only if target hasn't acted
          if (skKey === 'assassinate' && target.hasActedThisRound) {
            UI.showNotif('Target already acted!', '#ff4444', 1500);
            caster.mp += sk.mp; // refund
            caster.momentum += boost; // refund momentum too
            return;
          }
          let dmg = calcPhysDmg(caster, target, mult, tBonus);
          // Crit
          if (Math.random() * 100 < 5 + (caster.luck || 0) / 10 + adjacentBondBonus(caster).crit) {
            dmg = Math.floor(dmg * 1.5);
            addFloatXY(targetCol*CELL+GRID_X+CELL/2-14, targetRow*CELL+GRID_Y+CELL/2-30, 'CRIT!', '#ffff44');
            hitStop(70); flashBang('#ffffaa', 0.3); UI.screenShake(5, 4);
            // Critical hit banter
            if (caster.isPlayer) {
              // The attacker delivers the crit line (fall back to any present speaker).
              const critBanter = DATA.getBanter('criticalHit', [caster.name])
                              || DATA.getBanter('criticalHit', presentNames);
              if (critBanter) {
                afterBattleTime(() => UI.showBattleQuote(critBanter.speaker, critBanter.text, 2000), 300);
              }
            }
          }
          applyHit(caster, target, dmg, sk, 'physical', boost);
          // Blade Storm: hit ALL adjacent
          if (skKey === 'bladeStorm') {
            for (const u of units) {
              if (!u.dead && !u.isPlayer && u !== target) {
                if (Math.abs(u.col-caster.col)<=1 && Math.abs(u.row-caster.row)<=1) {
                  const dmg2 = calcPhysDmg(caster, u, mult, tBonus);
                  applyHit(caster, u, dmg2, sk, 'physical', boost);
                }
              }
            }
          }
        }
        break;
      }
      case 'magic': {
        if (sk.target === 'aoe3x3') {
          for (const u of units) {
            if (!u.dead && u.isPlayer !== caster.isPlayer) {
              if (Math.abs(u.col-targetCol)<=1 && Math.abs(u.row-targetRow)<=1) {
                const dmg = calcMagDmg(caster, u, sk.mult * boostMult, tBonus);
                applyHit(caster, u, dmg, sk, 'magic', boost);
              }
            }
          }
        } else if (sk.target === 'allEnemy') {
          // Supernova
          for (const u of units) {
            if (!u.dead && u.isPlayer !== caster.isPlayer) {
              const dmg = calcMagDmg(caster, u, sk.mult * boostMult, tBonus);
              applyHit(caster, u, dmg, sk, 'magic', boost);
            }
          }
          // Recoil
          if (sk.recoilPct) {
            const recoil = Math.floor(caster.maxHp * sk.recoilPct);
            applyRawDamage(caster, recoil);
            addFloat(caster, `-${recoil} recoil`, '#ff8800');
          }
        } else if (sk.target === 'allPlayers') {
          for (const u of units) {
            if (!u.dead && u.isPlayer !== caster.isPlayer) {
              const dmg = calcMagDmg(caster, u, sk.mult, tBonus);
              applyHit(caster, u, dmg, sk, 'magic');
            }
          }
          // Also in enemy version (Reality Crack) — hits all party
          if (sk.name === 'Reality Crack') {
            for (const u of units) {
              if (!u.dead && u.isPlayer) {
                const dmg = calcMagDmg(caster, u, sk.mult, tBonus);
                applyHit(caster, u, dmg, sk, 'magic');
              }
            }
          }
        } else {
          const target = getUnitAt(targetCol, targetRow);
          if (target) {
            let dmgMult = sk.mult * boostMult;
            if (sk.vsCorrupted && !target.isPlayer) dmgMult *= 1.4;
            const dmg = calcMagDmg(caster, target, dmgMult, tBonus);
            applyHit(caster, target, dmg, sk, 'magic', boost);
          }
        }
        break;
      }
      case 'hybrid': {
        // Starlight Strike: 3x ATK + 1x MAG
        const target = getUnitAt(targetCol, targetRow);
        if (target) {
          const physDmg = calcPhysDmg(caster, target, sk.mult * boostMult, tBonus);
          const magDmg  = calcMagDmg(caster, target, (sk.magMult || 1.0) * boostMult, tBonus);
          const total = physDmg + magDmg;
          applyRawDamage(target, total);
          addFloat(target, `-${total}`, '#ffcc44');
          UI.spawnParticles(GRID_X+target.col*CELL+CELL/2, GRID_Y+target.row*CELL+CELL/2, 'void', 15);
          UI.screenShake(4, 3);
        }
        break;
      }
      case 'heal': {
        if (sk.target === 'allAlly') {
          let totalHealed = 0;
          for (const u of units) {
            if (!u.dead && u.isPlayer === caster.isPlayer) {
              const amt = Math.floor((sk.healBase + caster.mag) * boostMult);
              if (u.hp < u.maxHp) recordBondAssist(caster, u, 2);
              u.hp = Math.min(u.maxHp, u.hp + amt);
              totalHealed += amt;
              addFloat(u, `+${amt}`, '#44ff88');
              UI.spawnParticles(GRID_X+u.col*CELL+CELL/2, GRID_Y+u.row*CELL+CELL/2, 'heal', 6);
            }
          }
          addBattleLog(`${caster.name} healed allies for ${totalHealed} HP`, 'heal');
        } else {
          const target = getUnitAt(targetCol, targetRow);
          if (target) {
            const amt = Math.floor((sk.healBase + caster.mag) * boostMult);
            if (target.hp < target.maxHp) recordBondAssist(caster, target, 2);
            target.hp = Math.min(target.maxHp, target.hp + amt);
            addFloat(target, `+${amt}`, '#44ff88');
            UI.spawnParticles(GRID_X+target.col*CELL+CELL/2, GRID_Y+target.row*CELL+CELL/2, 'heal', 8);
            addBattleLog(`${caster.name} healed ${target.name} for ${amt} HP`, 'heal');
          }
        }
        break;
      }
      case 'revive': {
        const dead = units.find(u => u.dead && u.isPlayer === caster.isPlayer && u.col === targetCol && u.row === targetRow);
        if (dead) {
          dead.dead = false;
          dead.hp   = Math.floor(dead.maxHp * sk.revivePercent);
          buildTurnQueue();
          addFloatXY(GRID_X+dead.col*CELL+CELL/2, GRID_Y+dead.row*CELL+CELL/2-20, 'REVIVED!', '#ffffff');
          UI.spawnParticles(GRID_X+dead.col*CELL+CELL/2, GRID_Y+dead.row*CELL+CELL/2, 'heal', 14);
          addBattleLog(`${caster.name} revived ${dead.name}!`, 'heal');
        }
        break;
      }
      case 'reviveAll': {
        // Miracle
        let revivedCount = 0;
        for (const u of units) {
          if (u.dead && u.isPlayer === caster.isPlayer) {
            u.dead = false;
            u.hp   = Math.floor(u.maxHp * sk.reviveAllPercent);
            addFloat(u, 'MIRACLE!', '#ffffff');
            UI.spawnParticles(GRID_X+u.col*CELL+CELL/2, GRID_Y+u.row*CELL+CELL/2, 'heal', 10);
            revivedCount++;
          }
        }
        if (revivedCount) buildTurnQueue();
        for (const u of units) {
          if (!u.dead && u.isPlayer === caster.isPlayer) {
            u.hp = Math.floor(u.maxHp * sk.healLivingPct);
            addFloat(u, '+MIRACLE', '#44ff88');
          }
        }
        addBattleLog(`${caster.name} cast Miracle! (revived ${revivedCount})`, 'heal');
        break;
      }
      case 'buff': {
        applyBuff(caster, sk, targetCol, targetRow);
        break;
      }
      case 'debuff': {
        applyDebuff(caster, sk, targetCol, targetRow);
        break;
      }
      case 'move': {
        // Shadow Step
        if (!getUnitAt(targetCol, targetRow)) {
          caster.col = targetCol; caster.row = targetRow;
          UI.spawnParticles(GRID_X+targetCol*CELL+CELL/2, GRID_Y+targetRow*CELL+CELL/2, 'void', 8);
        }
        break;
      }
    }

    // Boss special: Vareth 50% HP revive adds
    for (const u of units) {
      if (!u.dead && !u.isPlayer && u.reviveAddsAt50 && !u.reviveTriggered) {
        if (u.hp <= u.maxHp * 0.5) {
          u.reviveTriggered = true;
          reviveVoidShards(u);
          if (typeof AUDIO !== 'undefined') { AUDIO.sfx.varethWake(); AUDIO.crossfadeTo('boss', 800); }
        }
      }
    }

    // Boss ends at 1 HP
    if (bossEndsAtOneHP) {
      const boss = units.find(u => !u.isPlayer && u.name === 'Lord Aldric' && u.hp <= 1);
      if (boss) {
        boss.hp = 1;
        phase = 'victory';
        clearQuickSave();
        INPUT.clearClicks();
        afterBattleTime(() => {
          battleStats.duration = Math.floor((Date.now() - battleStats.startTime) / 1000);
          if (onBattleEnd) onBattleEnd('victory', units.filter(u => u.isPlayer), varethPowerAccepted,
            battleInventory, battleDrops, battleStats);
        }, 1200);
        return;
      }
    }

    checkBattleOver();
    if (phase !== 'victory' && phase !== 'defeat') endPlayerTurn();
  }

  function applyBuff(caster, sk, targetCol, targetRow) {
    if (sk.effect === 'atkBuff' && sk.target === 'party') {
      for (const u of units) {
        if (!u.dead && u.isPlayer === caster.isPlayer) {
          u.buffs.push({ stat:'atk', mult:1+sk.buffAmt, turnsLeft:sk.buffTurns });
          addFloat(u, 'ATK↑', '#44ff44');
        }
      }
      addBattleLog(`${caster.name} boosted party ATK!`, 'status');
    } else if (sk.effect === 'guardBuff') {
      caster.isGuarding = true;
      caster.buffs.push({ stat:'guard', mult:1, turnsLeft:sk.buffTurns });
      addFloat(caster, 'GUARD', '#4488ff');
      addBattleLog(`${caster.name} is guarding allies!`, 'status');
    } else if (sk.effect === 'shield') {
      const target = getUnitAt(targetCol, targetRow);
      if (target) {
        target.shieldActive = true;
        target.shieldPct    = sk.shieldPct || 0.5;
        addFloat(target, 'SHIELD', '#4488ff');
        addBattleLog(`${caster.name} shielded ${target.name}!`, 'status');
      }
    } else if (sk.effect === 'magAtkBuff') {
      const target = getUnitAt(targetCol, targetRow);
      if (target) {
        target.buffs.push({ stat:'mag', mult:1+sk.buffAmt, turnsLeft:sk.buffTurns });
        target.buffs.push({ stat:'atk', mult:1+sk.buffAmt, turnsLeft:sk.buffTurns });
        addFloat(target, `ATK/MAG↑${Math.floor(sk.buffAmt*100)}%`, '#88ff44');
      }
    } else if (sk.effect === 'barrier') {
      const target = getUnitAt(targetCol, targetRow);
      if (target) {
        target.barrierActive = true;
        addFloat(target, 'BARRIER', '#88aaff');
        addBattleLog(`${caster.name} gave ${target.name} magic barrier!`, 'status');
      }
    } else if (sk.effect === 'doubleNext') {
      caster.doubleNextAtk = true;
      addFloat(caster, 'SHADOW↑↑', '#aa44ff');
      addBattleLog(`${caster.name} prepares shadow strike!`, 'status');
    } else if (sk.effect === 'defBuff') {
      const target = getUnitAt(targetCol, targetRow);
      if (target) {
        target.buffs.push({ stat:'def', mult:1+(sk.buffAmt||0.2), turnsLeft:sk.buffTurns||2 });
        addFloat(target, 'DEF↑', '#44ffaa');
      }
    } else if (sk.effect === 'atkBuff') {
      const target = getUnitAt(targetCol, targetRow);
      if (target) {
        target.buffs.push({ stat:'atk', mult:1+(sk.buffAmt||0.3), turnsLeft:sk.buffTurns||2 });
        addFloat(target, 'ATK↑', '#44ff44');
      }
    } else if (sk.effect === 'evasion') {
      caster.evasionBonus = sk.evasionAmt || 40;
      caster.evasionTurns = sk.evasionTurns || 2;
      addFloat(caster, 'EVASIVE', '#aaaaff');
    } else if (sk.target === 'self') {
      addFloat(caster, sk.name, '#44ffaa');
    }
  }

  function applyDebuff(caster, sk, targetCol, targetRow) {
    if (sk.target === 'aoe3x3' || sk.target === 'aoe2') {
      const radius = sk.target === 'aoe2' ? 2 : 1;
      for (const u of units) {
        if (!u.dead && u.isPlayer !== caster.isPlayer) {
          if (Math.abs(u.col-targetCol)<=radius && Math.abs(u.row-targetRow)<=radius) {
            applyStatusEffect(u, sk);
          }
        }
      }
    } else if (sk.target === 'allPlayers') {
      for (const u of units) {
        if (!u.dead && u.isPlayer) applyStatusEffect(u, sk);
      }
    } else {
      const target = getUnitAt(targetCol, targetRow);
      if (target) applyStatusEffect(target, sk);
    }
  }

  function applyStatusEffect(target, sk) {
    if (target.barrierActive) {
      target.barrierActive = false;
      addFloat(target, 'BARRIER BLOCKED', '#88aaff');
      return;
    }
    const e = sk.effect;
    const tx = GRID_X+target.col*CELL+CELL/2;
    const ty = GRID_Y+target.row*CELL+CELL/2;
    
    if (e === 'stun') { 
      target.statusEffects.push({ type:'stun', turnsLeft:1 }); 
      addFloat(target,'STUN','#ffff44');
      UI.spawnParticles(tx, ty, 'buff', 8);
      addBattleLog(`${target.name} was STUNNED!`, 'status');
    }
    else if (e === 'freeze') { 
      target.statusEffects.push({ type:'freeze', turnsLeft:1 }); 
      addFloat(target,'FREEZE','#88ccff');
      UI.spawnParticles(tx, ty, 'magic', 10);
      addBattleLog(`${target.name} was FROZEN!`, 'status');
    }
    else if (e === 'poison') { 
      target.statusEffects.push({ type:'poison', value: sk.poisonDmg||5, turnsLeft: sk.poisonTurns||3 }); 
      addFloat(target,'POISON','#aa44ff');
      UI.spawnParticles(tx, ty, 'poison', 8);
      addBattleLog(`${target.name} was POISONED!`, 'status');
    }
    else if (e === 'burn')  { 
      target.statusEffects.push({ type:'burn', turnsLeft:2 }); 
      addFloat(target,'BURN','#ff6600');
      UI.spawnParticles(tx, ty, 'fire', 10);
      addBattleLog(`${target.name} was BURNED!`, 'status');
    }
    else if (e === 'blind') { 
      target.statusEffects.push({ type:'blind', turnsLeft: sk.blindTurns||2 }); 
      addFloat(target,'BLIND','#888888');
      UI.spawnParticles(tx, ty, 'debuff', 6);
      addBattleLog(`${target.name} was BLINDED!`, 'status');
    }
    else if (e === 'berserk') { 
      target.statusEffects.push({ type:'berserk', turnsLeft: sk.berserkTurns||2 }); 
      addFloat(target,'BERSERK','#ff4444');
      UI.spawnParticles(tx, ty, 'fire', 8);
      addBattleLog(`${target.name} went BERSERK!`, 'status');
    }
    else if (e === 'blindAtkDown') {
      target.statusEffects.push({ type:'blind',  turnsLeft:2 });
      target.buffs.push({ stat:'atk', mult:0.75, turnsLeft:2 });
      addFloat(target,'NIGHTMARE','#440055');
      UI.spawnParticles(tx, ty, 'void', 12);
      addBattleLog(`${target.name} was afflicted with NIGHTMARE!`, 'status');
    }
    else if (e === 'defDebuff') { 
      target.buffs.push({ stat:'def', mult:1+(sk.buffAmt||-.3), turnsLeft:sk.buffTurns||2 }); 
      addFloat(target,'DEF↓','#ff4444');
      UI.spawnParticles(tx, ty, 'debuff', 6);
      addBattleLog(`${target.name}'s DEFENSE was lowered!`, 'status');
    }
    else if (e === 'atkDebuff') { 
      target.buffs.push({ stat:'atk', mult:1+(sk.buffAmt||-.3), turnsLeft:sk.buffTurns||2 }); 
      addFloat(target,'ATK↓','#ff8844');
      UI.spawnParticles(tx, ty, 'debuff', 6);
      addBattleLog(`${target.name}'s ATTACK was lowered!`, 'status');
    }
    else if (e === 'defDown')   { 
      target.buffs.push({ stat:'def', mult:0.7, turnsLeft:2 }); 
      addFloat(target,'DEF↓','#ff4444');
      UI.spawnParticles(tx, ty, 'debuff', 6);
      addBattleLog(`${target.name}'s DEFENSE was lowered!`, 'status');
    }
    else if (e === 'defShred')  { 
      target.buffs.push({ stat:'def', mult:0, turnsLeft:2 }); 
      addFloat(target,'SHRED!','#ff0000');
      UI.spawnParticles(tx, ty, 'debuff', 10);
      addBattleLog(`${target.name}'s DEFENSE was SHREDDED!`, 'status');
    }
    else if (e === 'steal')     { addFloat(target,'STOLEN!','#ffaa00'); }
    else if (e === 'mpDrain')   {
      const amt = Math.min(target.mp, sk.drainAmt || 20);
      target.mp = Math.max(0, target.mp - amt);
      addFloat(target, `-${amt} MP`, '#aa66ff');
      UI.spawnParticles(tx, ty, 'magic', 6);
      addBattleLog(`${target.name} lost ${amt} MP!`, 'status');
    }
    else if (e === 'guardAlly') { 
      addFloat(target, 'LOYALTY', '#ffcc44');
      UI.spawnParticles(tx, ty, 'buff', 6);
      addBattleLog(`${target.name} is protected by LOYALTY!`, 'status');
    }
  }

  // ── Damage calculation ───────────────────────────────────────
  function adjacentPartners(unit) {
    return unit.isPlayer && !unit.dead ? units.filter(ally => ally.isPlayer && !ally.dead &&
      Math.abs(unit.col - ally.col) + Math.abs(unit.row - ally.row) === 1) : [];
  }

  function adjacentBondBonus(unit) {
    let strongest = DATA.getBondBonus();
    for (const ally of adjacentPartners(unit)) {
      const bonus = DATA.getBondBonus(unit, ally, campaignBonds);
      if (bonus.atk > strongest.atk) strongest = bonus;
    }
    return strongest;
  }

  function recordBondAssist(unit, ally, points = 1) {
    if (!unit.isPlayer || !ally.isPlayer) return;
    const key = DATA.getBondKey(unit, ally);
    if (key) battleStats.bondPoints[key] = Math.min(8, (battleStats.bondPoints[key] || 0) + points);
  }

  function getBuffedStat(unit, stat) {
    let val = unit[stat] || 0;
    for (const b of unit.buffs) {
      if (b.stat === stat) val = Math.floor(val * b.mult);
    }
    // Support Bond (Phase 1b): each adjacent ally shores up DEF (+8%, cap +24%).
    if (stat === 'def' || stat === 'atk') {
      const support = stat === 'def' ? 8 * Math.min(3, DATA.adjacentAllies(unit, units)) : 0;
      val = Math.floor(val * (100 + support + adjacentBondBonus(unit)[stat]) / 100);
    }
    return Math.max(0, val);
  }

  // Difficulty damage modifiers
  const DIFFICULTY_MODS = {
    casual:   { dmgMult: 0.70 },
    normal:    { dmgMult: 1.00 },
    hardcore:  { dmgMult: 1.20 },
  };

  function calcPhysDmg(caster, target, mult, terrainMult, isRanged, roll = Math.random()) {
    const atkStat = getBuffedStat(caster, 'atk');
    const defStat = getBuffedStat(target, 'def');
    // Terrain / physical resist
    const physResist = target.physResist || 0;
    const base = Math.max(1, atkStat * mult * (1 + terrainMult) - defStat * 0.5);
    const rand = 0.88 + roll * 0.24;
    let dmg = Math.max(1, Math.floor(base * rand * (1 - physResist)));
    // Fog weather: melee attacks get +10% damage (crit bonus)
    if (weather === 'fog' && !isRanged) {
      dmg = Math.floor(dmg * 1.1);
    }
    // Apply difficulty modifier for player targets
    if (target.isPlayer && !caster.isPlayer) {
      const mod = DIFFICULTY_MODS[difficulty] || DIFFICULTY_MODS.normal;
      dmg = Math.floor(dmg * mod.dmgMult);
    }
    return dmg;
  }

  function calcMagDmg(caster, target, mult, terrainMult, roll = Math.random()) {
    if (typeof mult !== 'number') mult = 1;
    const magStat = getBuffedStat(caster, 'mag');
    const defStat = getBuffedStat(target, 'def') * 0.3;
    const base = Math.max(1, magStat * mult * (1 + terrainMult) - defStat);
    const rand = 0.88 + roll * 0.24;
    let dmg = Math.max(1, Math.floor(base * rand));
    // Apply difficulty modifier for player targets
    if (target.isPlayer && !caster.isPlayer) {
      const mod = DIFFICULTY_MODS[difficulty] || DIFFICULTY_MODS.normal;
      dmg = Math.floor(dmg * mod.dmgMult);
    }
    return dmg;
  }

  // Called when an attack hits a target's weakness. Records the discovered
  // token for the bestiary and depletes the target's guard (Stagger).
  function onWeaknessHit(caster, target, sk, breakPower) {
    if (target.isPlayer || !target.templateKey) return;
    const tokens = [sk.weaponType, sk.element].filter(t => t && t !== 'none');
    if (!battleStats.weaknessesFound[target.templateKey]) {
      battleStats.weaknessesFound[target.templateKey] = [];
    }
    const found = battleStats.weaknessesFound[target.templateKey];
    for (const t of tokens) {
      if (DATA.counterMult({ weaponType: sk.weaponType===t?t:undefined, element: sk.element===t?t:undefined }, target) > 1
          && !found.includes(t)) {
        found.push(t);
      }
    }
    // ── Stagger: deplete guard; at 0 the target breaks ──
    if (target.guardMax > 0 && !target.staggered) {
      target.guard = Math.max(0, target.guard - (breakPower || 1));
      if (target.guard === 0) triggerStagger(target);
    }
  }

  // Break a target: it is staggered (takes +50% damage) and skips its next
  // turn. Recovery + guard refill happen in doEnemyTurn when the skip is spent.
  function triggerStagger(target) {
    target.staggered = true;
    target.staggerSkipPending = true;  // consumed on its next turn
    buildTurnQueue();
    addFloat(target, 'BREAK!', '#ff5566');
    flashBang('#ff88aa', 0.4);
    UI.screenShake(6, 5);
    hitStop(68);
    addImpact('break', target, target, '#ff7187', 440);
    if (typeof AUDIO !== 'undefined') AUDIO.sfx.break();
    addBattleLog(`${target.name} was BROKEN!`, 'status');
  }

  function computeHitMods(caster, target, sk, boost = 0, dmgType = sk?.type) {
    const positional = (dmgType === 'physical' || dmgType === 'hybrid') && caster?.col != null;
    const back = positional ? DATA.backAttackMult(caster, target) : 1;
    const flank = positional && DATA.isFlanked(caster, target, units);
    const counter = sk ? DATA.counterMult(sk, target) : 1;
    const breakPower = (boost ? 1 + boost : (sk?.breakPower || 1)) + Number(flank);
    const guardLoss = counter > 1 && !target.isPlayer && target.templateKey && target.guardMax > 0 &&
      !target.staggered ? Math.min(target.guard, breakPower) : 0;
    const kael = units.find(u => u.name === 'Kael' && u.isPlayer && !u.dead && u.isGuarding);
    const guard = kael && target.isPlayer && target !== kael &&
      Math.abs(kael.col - target.col) + Math.abs(kael.row - target.row) <= 1 ? kael : null;
    return {
      positional, back, flank, counter, breakPower, guardLoss, guard,
      stagger: target.staggered ? 1.5 : 1,
      shield: target.shieldActive ? 1 - (target.shieldPct || 0.5) : 1,
      frozen: target.statusEffects.some(e => e.type === 'freeze') ? 1.2 : 1,
    };
  }

  function modifiedDamage(dmg, mods) {
    if (dmg <= 0) return dmg;
    dmg = Math.floor(dmg * mods.stagger);
    dmg = Math.floor(dmg * mods.back);
    if (mods.flank) dmg = Math.floor(dmg * 1.2);
    if (mods.counter > 1) return Math.floor(dmg * mods.counter);
    if (mods.counter < 1) return Math.max(1, Math.floor(dmg * mods.counter));
    return dmg;
  }

  function finalDamage(dmg, mods) {
    const shielded = Math.floor(dmg * mods.shield);
    const absorbed = mods.guard ? Math.floor(shielded * 0.5) : 0;
    return { absorbed, damage: Math.floor((shielded - absorbed) * mods.frozen) };
  }

  function hitEvasion(target) {
    const status = target.statusEffects.find(e => e.type === 'evasion');
    return terrainEvasion(target.col, target.row) + (target.evasionBonus || 0)
      + (status ? status.val || 40 : 0) + (nightBonus && !target.isPlayer ? 10 : 0)
      + Math.min(3, DATA.adjacentAllies(target, units)) * 3 + adjacentBondBonus(target).eva;
  }

  function applyHit(caster, target, dmg, sk, dmgType, boost = 0) {
    if (Math.random() * 100 < hitEvasion(target)) {
      addFloat(target, 'MISS', '#999999');
      return;
    }

    const mods = computeHitMods(caster, target, sk, boost, dmgType);
    if (dmg > 0) {
      if (mods.positional && caster.col !== target.col) caster.facing = caster.col < target.col ? 'R' : 'L';
      if (mods.back > 1) addFloat(target, 'BACK!', '#ff9944');
      if (mods.flank) addFloat(target, 'FLANK!', '#ffbb33');
      if (mods.counter > 1) {
        addFloat(target, 'WEAK!', '#ffcc33');
        onWeaknessHit(caster, target, sk, mods.breakPower);
      } else if (mods.counter < 1) {
        addFloat(target, 'RESIST', '#88aacc');
      }
    }
    const result = finalDamage(modifiedDamage(dmg, mods), mods);
    if (target.shieldActive) {
      target.shieldActive = false;
      addFloat(target, 'SHIELD!', '#4488ff');
    }
    if (mods.guard) {
      if (result.absorbed > 0) recordBondAssist(mods.guard, target, 2);
      applyRawDamage(mods.guard, result.absorbed);
      addFloat(mods.guard, `-${result.absorbed} (guard)`, '#4488ff');
    }
    dmg = result.damage;

    applyRawDamage(target, dmg);

    if (dmg > 0 && caster.col != null) {
      const melee = dmgType === 'physical' && Math.abs(caster.col - target.col) + Math.abs(caster.row - target.row) <= 2;
      addImpact(melee ? 'slash' : 'spell', caster, target, melee ? '#ffdf9b' : '#b5caff', melee ? 260 : 365);
      if (dmg >= 30 || target.dead) {
        hitStop(target.dead ? 64 : 48);
        UI.screenShake(5, 5, target.col - caster.col, target.row - caster.row);
      }
    }

    // Track battle stats
    if (caster && caster.name) {
      battleStats.damageDealt[caster.name] = (battleStats.damageDealt[caster.name] || 0) + dmg;
    }
    if (target && target.name) {
      battleStats.damageTaken[target.name] = (battleStats.damageTaken[target.name] || 0) + dmg;
    }

    // ── Latent Power charge (Phase 1e) ──
    // Dealer charges on damage dealt; taker charges (more) on damage taken.
    if (caster && caster.isPlayer && !target.isPlayer) gainLatent(caster, dmg * 0.25);
    if (target && target.isPlayer) gainLatent(target, dmg * 0.40);

    // Log attack with skill name
    const skillName = sk && sk.name ? sk.name : 'Attack';
    addBattleLog(`${caster.name} hit ${target.name} with ${skillName} for ${dmg}`, 'attack');

    const color = dmgType==='magic' ? '#ff8844' : '#ff4444';
    addFloat(target, `-${dmg}`, color);
    // Element-aware impact burst (falls back to melee/magic default).
    const impactType = elementParticle(sk && sk.element, dmgType);
    const tcx = GRID_X+target.col*CELL+CELL/2, tcy = GRID_Y+target.row*CELL+CELL/2;
    const impact = () => UI.spawnParticles(tcx, tcy, impactType, 6);

    // Ranged / non-adjacent hits get a traveling bolt from caster → target so
    // the damage reads as coming from somewhere, not appearing out of thin air.
    // Melee (adjacent) keeps the instant burst. Bolt is decorative; damage is
    // already applied above — the burst just lands in sync on arrival.
    const hasPos = caster && Number.isInteger(caster.col) && Number.isInteger(caster.row);
    const cheb = hasPos ? Math.max(Math.abs(caster.col-target.col), Math.abs(caster.row-target.row)) : 1;
    if (hasPos && cheb > 1) {
      const style = (sk && sk.element) ? sk.element : (dmgType==='magic' ? 'arcane' : 'blade');
      UI.spawnProjectile(
        GRID_X+caster.col*CELL+CELL/2, GRID_Y+caster.row*CELL+CELL/2,
        tcx, tcy, style, impact);
    } else {
      impact();
    }

    // Kill impact — a satisfying beat when a unit falls
    if (target.dead) {
      hitStop(65);
      UI.spawnParticles(GRID_X+target.col*CELL+CELL/2, GRID_Y+target.row*CELL+CELL/2,
        target.isPlayer ? 'magic' : 'fire', 14);
    }

    // Apply skill effects
    if (sk.effect === 'stun')   applyStatusEffect(target, sk);
    if (sk.effect === 'poison') applyStatusEffect(target, sk);
    if (sk.effect === 'burn')   applyStatusEffect(target, sk);
    if (sk.effect === 'freeze') applyStatusEffect(target, sk);
    if (sk.effect === 'defShred') applyStatusEffect(target, sk);
    if (sk.effect === 'defDown')  applyStatusEffect(target, sk);

    // Lifesteal
    if (sk.effect === 'lifesteal') {
      const ls = Math.floor(dmg * (sk.lifestealPct || 0.3));
      caster.hp = Math.min(caster.maxHp, caster.hp + ls);
      addFloat(caster, `+${ls}`, '#44ff88');
    }

    // Counter-attack passive
    if (!target.dead && !target.isPlayer && target.skills && target.skills.includes('eCounter')) {
      if (Math.random() < 0.5) {
        const counterDmg = calcPhysDmg(target, caster, 1.0, 0);
        applyRawDamage(caster, counterDmg);
        addFloat(caster, `-${counterDmg} CTR`, '#ff8800');
      }
    }

    if (target.hp <= 0) {
      UI.spawnParticles(GRID_X+target.col*CELL+CELL/2, GRID_Y+target.row*CELL+CELL/2, 'death', 8);
      if (typeof AUDIO !== 'undefined') AUDIO.sfx.death();
      // Track enemy defeated
      if (!target.isPlayer) {
        battleStats.enemiesDefeated++;
        // Track specific enemy type killed for bestiary
        if (target.templateKey) {
          battleStats.enemiesKilled[target.templateKey] = (battleStats.enemiesKilled[target.templateKey] || 0) + 1;
        }
      }
      // Ally death banter — a living survivor reacts (not the one who fell).
      if (target.isPlayer) {
        const survivors = units.filter(u => u.isPlayer && !u.dead && u.name !== target.name).map(u => u.name);
        const deathBanter = survivors.length && DATA.getBanter('allyDeath', survivors);
        if (deathBanter) {
          afterBattleTime(() => UI.showBattleQuote(deathBanter.speaker, deathBanter.text, 2500), 400);
        }
      }
    }

  }

  function applyRawDamage(unit, dmg) {
    unit.hp = Math.max(0, unit.hp - dmg);
    if (unit.hp <= 0 && !unit.dead) {
      unit.dead = true;
      if (unit.isPlayer && !unit.wounded) {
        unit.wounded = true;
        unit.maxHp = Math.max(1, Math.floor(unit.maxHp * 0.85));
      }
      buildTurnQueue();
    }
  }

  // ── Latent Power (Phase 1e) ──────────────────────────────────
  function gainLatent(unit, amt) {
    if (!unit || !unit.isPlayer) return;
    const was = unit.latent || 0;
    unit.latent = Math.min(LATENT_MAX, was + amt);
    if (was < LATENT_MAX && unit.latent >= LATENT_MAX) {
      addFloat(unit, 'LATENT READY!', '#ffee66');
      if (typeof AUDIO !== 'undefined') AUDIO.sfx.latentReady();
    }
  }

  // Per-character signature ultimate. Fires the effect, empties the gauge,
  // and ends the caster's turn. Reuses existing effect primitives.
  function useLatent(caster) {
    if (!caster || !caster.isPlayer || (caster.latent || 0) < LATENT_MAX) return;
    caster.latent = 0;
    const name = caster.name;
    flashBang('#ffee88', 0.7); UI.screenShake(7, 6);
    const ccx = GRID_X + caster.col*CELL + CELL/2, ccy = GRID_Y + caster.row*CELL + CELL/2;

    if (name === 'Kael') {
      // Aegis Vow — party gains a strong shield + moderate heal.
      for (const u of units) {
        if (!u.dead && u.isPlayer) {
          u.shieldActive = true; u.shieldPct = 0.6;
          const heal = Math.floor(u.maxHp * 0.35);
          u.hp = Math.min(u.maxHp, u.hp + heal);
          addFloat(u, 'AEGIS', '#66aaff');
          UI.spawnParticles(GRID_X+u.col*CELL+CELL/2, GRID_Y+u.row*CELL+CELL/2, 'heal', 8);
        }
      }
      addBattleLog(`${name} invokes Aegis Vow — the party is shielded!`, 'status');

    } else if (name === 'Lyra') {
      // Shadow Flurry — refund full Momentum + a free boosted strike on nearest enemy.
      caster.momentum = MOMENTUM_MAX;
      const tgt = units.filter(u => !u.dead && !u.isPlayer)
        .sort((a,b)=>(Math.abs(a.col-caster.col)+Math.abs(a.row-caster.row))-(Math.abs(b.col-caster.col)+Math.abs(b.row-caster.row)))[0];
      if (tgt) {
        for (let i=0;i<3;i++) {
          const dmg = calcPhysDmg(caster, tgt, 1.6, terrainAtkBonus(caster.col,caster.row));
          applyHit(caster, tgt, dmg, { name:'Shadow Flurry', weaponType:'dagger', breakPower:2 }, 'physical');
        }
      }
      addBattleLog(`${name} unleashes Shadow Flurry! Momentum restored.`, 'status');

    } else if (name === 'Theron') {
      // Vareth Surge — heavy dark burst to ALL enemies.
      for (const u of units) {
        if (!u.dead && !u.isPlayer) {
          const dmg = calcMagDmg(caster, u, 3.0, terrainAtkBonus(caster.col,caster.row));
          applyHit(caster, u, dmg, { name:'Vareth Surge', element:'dark', breakPower:2 }, 'magic');
        }
      }
      UI.spawnParticles(ccx, ccy, 'void', 24);
      addBattleLog(`${name} channels the Vareth Surge!`, 'status');

    } else if (name === 'Sera') {
      // Dawn's Grace — revive all fallen allies + full-heal the living.
      let revived = 0;
      for (const u of units) {
        if (u.isPlayer && u.dead) { u.dead=false; u.hp=Math.floor(u.maxHp*0.6); addFloat(u,'DAWN!','#ffffcc'); revived++; }
        else if (u.isPlayer) { u.hp=u.maxHp; addFloat(u,'+FULL','#66ff99'); }
        if (u.isPlayer) UI.spawnParticles(GRID_X+u.col*CELL+CELL/2, GRID_Y+u.row*CELL+CELL/2, 'heal', 10);
      }
      if (revived) buildTurnQueue();
      addBattleLog(`${name} calls Dawn's Grace! (revived ${revived})`, 'heal');
    }

    checkBattleOver();
    if (phase !== 'victory' && phase !== 'defeat') endPlayerTurn();
  }

  function reviveVoidShards(boss) {
    const shards = units.filter(u => u.dead && !u.isPlayer && u.name === 'Void Shard');
    for (const s of shards) {
      s.dead = false;
      s.hp   = s.maxHp;
      addFloat(s, 'REBORN!', '#cc44ff');
    }
    if (shards.length) buildTurnQueue();
    addFloatXY(GRID_X + boss.col*CELL + CELL/2, GRID_Y + boss.row*CELL - 20, 'VOID SHARDS REBORN!', '#cc44ff');
    flashBang('#440066', 0.5);
  }

  // ── Enemy AI ─────────────────────────────────────────────────
  function doEnemyTurn() {
    const eu = units[currentUnitIdx];
    if (!eu || eu.dead) { endEnemyTurn(); return; }

    // Stunned / frozen / berserk handling
    const stunned = eu.statusEffects.find(e => e.type==='stun' || e.type==='freeze');
    if (stunned) {
      addFloat(eu, stunned.type==='freeze' ? 'FROZEN' : 'STUNNED', '#88ccff');
      endEnemyTurn(); return;
    }
    // Stagger skip: broken enemies lose this turn, then recover (guard refills).
    if (eu.staggerSkipPending) {
      eu.staggerSkipPending = false;
      eu.staggered = false;
      eu.guard = eu.guardMax;
      addFloat(eu, 'STAGGERED', '#ff8888');
      addBattleLog(`${eu.name} is staggered and loses a turn!`, 'status');
      endEnemyTurn(); return;
    }
    const berserk = eu.statusEffects.find(e => e.type==='berserk');
    if (berserk) {
      // Force attack nearest unit regardless of side
      const target = units.filter(u => !u.dead && u !== eu)
        .sort((a,b) => (Math.abs(a.col-eu.col)+Math.abs(a.row-eu.row)) - (Math.abs(b.col-eu.col)+Math.abs(b.row-eu.row)))[0];
      if (target) {
        const dmg = Math.floor(calcPhysDmg(eu, target, 1.3, 0));
        applyHit(eu, target, dmg, { type:'physical', mult:1.3 }, 'physical');
      }
      endEnemyTurn(); return;
    }

    for (let act = 0; act < (eu.actionsPerTurn || 1); act++) {
      if (eu.dead || phase === 'victory' || phase === 'defeat') break;
      const intent = act === 0 ? eu.intent : predictEnemyIntent(eu);
      if (intent) doSingleEnemyAction(eu, intent);
      eu.intentCycle = (eu.intentCycle || 0) + 1;
    }
    endEnemyTurn();
  }

  function predictEnemyIntent(unit) {
    if (unit.isPlayer || unit.dead || unit.staggerSkipPending ||
        unit.statusEffects.some(effect => ['stun', 'freeze', 'berserk'].includes(effect.type) && effect.turnsLeft > 1)) return null;
    const players = units.filter(u => u.isPlayer && !u.dead);
    if (!players.length) return null;
    const distance = (a, b) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
    const allies = units.filter(u => !u.isPlayer && !u.dead && distance(unit, u) > 0);
    const skills = unit.skills.filter(key => {
      const skill = DATA.SKILLS[key];
      return skill && !['passive', 'move'].includes(skill.type) && skill.effect !== 'steal' &&
        ((skill.target !== 'adjAlly' && skill.effect !== 'guardAlly') ||
          allies.some(ally => distance(unit, ally) <= 2));
    });
    const skillKey = skills[(unit.intentCycle || 0) % skills.length];
    const skill = DATA.SKILLS[skillKey];
    if (!skill) return null;
    const area = ['allPlayers', 'aoe2'].includes(skill.target);
    const type = skill.type === 'buff' ? 'buff' : area ? 'aoe' : skill.type === 'physical' ? 'attack' : 'skill';
    const tactical = ['boss', 'tactical'].includes(unit.aiType);
    let target = [...players].sort((a, b) => tactical ? a.hp - b.hp || distance(unit, a) - distance(unit, b)
      : distance(unit, a) - distance(unit, b) || a.hp - b.hp)[0];
    let origin = unit;
    if (type === 'buff') {
      target = skill.target === 'adjAlly' || skill.effect === 'guardAlly'
        ? allies.find(ally => distance(unit, ally) <= 2) : unit;
    } else if (skill.target !== 'allPlayers' && distance(unit, target) > (skill.range || (area ? 2 : 1))) {
      origin = getMoveRange(unit).reduce((best, cell) => distance(cell, target) < distance(best, target) ? cell : best, unit);
    }
    const threatenedCells = DATA.enemyThreatCells(skill, origin, target, GRID_COLS, GRID_ROWS);
    const advances = !threatenedCells.length && type !== 'buff';
    return {
      type, skillKey, label: advances ? 'Advance' : skill.name,
      targetCol: target.col, targetRow: target.row,
      moveCol: origin.col, moveRow: origin.row, threatenedCells,
    };
  }

  function refreshIntents() {
    for (const unit of units) {
      if (!unit.isPlayer) unit.intent = predictEnemyIntent(unit);
    }
  }

  function doSingleEnemyAction(enemy, intent) {
    const skill = DATA.SKILLS[intent.skillKey];
    if (intent.moveCol !== enemy.col) enemy.facing = intent.moveCol > enemy.col ? 'R' : 'L';
    enemy.col = intent.moveCol;
    enemy.row = intent.moveRow;
    if (intent.type === 'buff') {
      const ally = getUnitAt(intent.targetCol, intent.targetRow);
      if (!ally) return;
      if (skill.effect === 'shield') {
        ally.shieldActive = true;
        ally.shieldPct = skill.shieldPct;
        addFloat(ally, 'SHIELD', '#8acbff');
      } else if (skill.effect === 'atkBuff' || skill.effect === 'defBuff') {
        ally.buffs.push({ stat: skill.effect.slice(0, 3), mult: 1 + skill.buffAmt, turnsLeft: skill.buffTurns });
        addFloat(ally, skill.effect === 'atkBuff' ? 'ATK↑' : 'DEF↑', '#a6ffd4');
      } else if (skill.effect === 'evasion') {
        enemy.evasionBonus = skill.evasionAmt;
        enemy.evasionTurns = skill.evasionTurns;
        addFloat(enemy, 'EVASIVE', '#aaaaff');
      } else if (skill.effect === 'guardAlly') {
        ally.shieldActive = true;
        ally.shieldPct = Math.max(ally.shieldPct || 0,0.35);
        addFloat(ally, 'LOYALTY', '#ffe0a1');
      }
    } else {
      const bonus = terrainAtkBonus(enemy.col, enemy.row);
      for (const { col, row } of intent.threatenedCells) {
        const target = getUnitAt(col, row);
        if (!target?.isPlayer) continue;
        if (skill.type === 'physical') {
          AUDIO.sfx.sword();
          applyHit(enemy, target, calcPhysDmg(enemy, target, skill.mult, bonus), skill, 'physical');
        } else if (skill.type === 'magic') {
          AUDIO.sfx.magic();
          applyHit(enemy, target, skill.fixedDmg ?? calcMagDmg(enemy, target, skill.mult, bonus), skill, 'magic');
        } else {
          applyStatusEffect(target, skill);
        }
      }
    }
    if (enemy.reviveAddsAt50 && !enemy.reviveTriggered && enemy.hp <= enemy.maxHp * 0.5) {
      enemy.reviveTriggered = true;
      reviveVoidShards(enemy);
    }
    checkBattleOver();
  }

  function endEnemyTurn() {
    if (phase === 'victory' || phase === 'defeat') return;
    phase   = 'init';
    aiDelay = 0;
    battleStats.turnsTaken++;
    advanceCT();
  }

  // ── Quick-save / Quick-load (Single slot) ────────────────────
  function clearQuickSave() {
    try {
      const saved = JSON.parse(localStorage.getItem(QUICK_SAVE_KEY));
      if (saved?.battleId === battleId) {
        localStorage.removeItem(QUICK_SAVE_KEY);
      }
    } catch (e) { /* Quick saves are optional. */ }
  }

  function canQuickSave() {
    return phase.startsWith('player') || phase === 'itemTarget' || phase === 'enemyTurn';
  }

  function readQuickSave() {
    const snapshot = JSON.parse(localStorage.getItem(QUICK_SAVE_KEY));
    if (!snapshot || snapshot.battleId !== battleId) return null;
    const active = snapshot.units?.[snapshot.currentUnitIdx];
    if (!active || active.dead || !snapshot.battleStats ||
        !Array.isArray(snapshot.battleLog) || !snapshot.battleInventory ||
        !snapshot.units.every(u => Number.isFinite(u.hp) && Array.isArray(u.buffs) && Array.isArray(u.statusEffects))) {
      throw new Error('Invalid battle snapshot');
    }
    return snapshot;
  }

  function canQuickLoad() {
    try { return canQuickSave() && !!readQuickSave(); }
    catch (e) { return false; }
  }

  function quickSave() {
    if (!canQuickSave()) {
      UI.showNotif('Quick-save unavailable during this action.', '#ff6644', 2000);
      return;
    }
    const saveData = {
      battleId,
      units,
      reinforcement: units._theronReinforceScheduled ? units._theronReinforceUnit : null,
      battleInventory, battleStats, phase, currentUnitIdx, difficulty, battleLog,
      pendingMove, pendingBoost, battleTurnCount, globalTurn,
      varethChoiceAct, varethChoiceDone, varethPowerAccepted, theronBerseked,
      revive50Triggered, weatherTimer, dynamicTerrainTick,
    };
    try {
      localStorage.setItem(QUICK_SAVE_KEY, JSON.stringify(saveData));
      UI.showNotif('Battle Saved!', '#88aaff', 2000);
    } catch (e) {
      UI.showNotif('Could not quick-save.', '#ff6644', 2000);
    }
  }

  function quickLoad() {
    if (!canQuickSave() || UI.isDialogueActive()) {
      UI.showNotif('Quick-load unavailable during this action.', '#ff6644', 2000);
      return;
    }
    try {
      const data = readQuickSave();
      if (!data) {
        UI.showNotif('No quick-save for this battle.', '#ff6644', 2000);
        return;
      }
      const active = data.units[data.currentUnitIdx];
      battleTimers = [];
      effects = [];
      hitStopTimer = 0;
      flashTimer = 0;
      flashAlpha = 0;

      units = data.units;
      units._theronReinforceScheduled = !!data.reinforcement;
      units._theronReinforceUnit = data.reinforcement;
      battleInventory = data.battleInventory;
      battleStats = data.battleStats;
      battleStats.bondPoints ||= {};
      battleLog = data.battleLog;
      currentUnitIdx = data.currentUnitIdx;
      difficulty = data.difficulty;
      battleTurnCount = data.battleTurnCount;
      globalTurn = data.globalTurn;
      varethChoiceAct = data.varethChoiceAct;
      varethChoiceDone = data.varethChoiceDone;
      varethPowerAccepted = data.varethPowerAccepted;
      theronBerseked = data.theronBerseked;
      revive50Triggered = data.revive50Triggered;
      weatherTimer = data.weatherTimer;
      dynamicTerrainTick = data.dynamicTerrainTick;
      floatingTexts = [];
      hoveredUnit = null;
      UI.clearProjectiles();
      cancelTargeting();
      pendingMove = data.pendingMove || null;
      pendingBoost = data.pendingBoost;
      skillPage = 0;
      aiDelay = 380;
      if (!active.isPlayer) phase = 'enemyTurn';
      buildTurnQueue();
      INPUT.clearClicks();
      UI.showNotif('Battle Loaded!', '#88ff88', 2000);
    } catch (e) {
      UI.showNotif('Failed to load quick-save.', '#ff6644', 2000);
    }
  }

  // ── Weather effects ─────────────────────────────────────────
  function doLightningStrike() {
    // Pick a random non-elevated unit to strike (elevated terrain is safe)
    const targets = units.filter(u => !u.dead && terrainMap[`${u.col},${u.row}`] !== 'elevated');
    if (targets.length === 0) return;
    const target = targets[Math.floor(Math.random() * targets.length)];
    const dmg = Math.floor(25 + Math.random() * 15); // 25-40 damage
    applyRawDamage(target, dmg);
    addFloat(target, `-${dmg} LIGHTNING!`, '#ffff44');
    UI.spawnParticles(GRID_X+target.col*CELL+CELL/2, GRID_Y+target.row*CELL+CELL/2, 'lightning', 12);
    flashBang('#ffffaa', 0.6);
    UI.screenShake(4, 4);
    addBattleLog(`Lightning struck ${target.name} for ${dmg} damage!`, 'normal');
  }

  // ── Flash / visual effects ───────────────────────────────────
  function flashBang(color, alpha) {
    flashColor = color || '#ffffff';
    flashPeak = alpha ?? 0.8;
    flashAlpha = flashPeak;
    flashTimer = 200;
  }

  // Freeze the sim briefly for impact (crit/break/kill). Capped so it can't stall.
  function hitStop(ms) {
    hitStopTimer = Math.min(120, Math.max(hitStopTimer, ms || 60));
  }

  // ── Floating text helpers ────────────────────────────────────
  function addFloat(unit, text, color) {
    addFloatXY(GRID_X+unit.col*CELL+CELL/2, GRID_Y+unit.row*CELL+CELL/4, text, color);
  }

  function addFloatXY(x, y, text, color) {
    floatingTexts.push({
      x, y, text, color,
      vx: (Math.random()-0.5)*0.5,
      life:1100, maxLife:1100
    });
  }

  // ── Drawing ─────────────────────────────────────────────────
  function draw() {
    UI.updateShake();
    ctx.save();
    UI.applyShake();

    drawBackground();
    drawGridMotion();
    drawGrade();
    drawIntentTiles();
    drawTerrainHighlights();
    drawHighlights();
    drawPendingCell();
    drawUnits();
    drawWeather();
    drawImpacts();
    drawFloatingTexts();
    UI.drawParticles();
    UI.drawProjectiles();
    drawPanel();
    if (pendingCell) drawForecast();
    UI.drawBattleQuote();  // Draw battle banter quotes

    // Battle log (drawn outside shake transform)
    drawBattleLog();

    // Tooltip (drawn outside shake transform to keep it stable)
    ctx.restore();
    if (hoveredUnit) drawTooltip();

    ctx.save();
    UI.applyShake();
    if (phase === 'defeat') drawDefeatOverlay();

    // Flash effect — additive for a bloom-like pop over the whole frame
    if (flashAlpha > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = flashColor.startsWith('#')
        ? UI.hexAlpha(flashColor, flashAlpha * 0.7) : flashColor;
      ctx.fillRect(0, 0, 900, 620);
      ctx.restore();
    }

    ctx.restore();
  }

  // ── Cinematic color grade + vignette (HD-2D-style depth) ──────
  // Per-scene tint (multiply-ish via low-alpha overlay) + radial vignette,
  // drawn over the battlefield diorama only (left of the right panel).
  const GRADE = {
    village:       { tint:'rgba(255,220,150,0.10)', vig:0.42 },
    forest:        { tint:'rgba(120,200,140,0.12)', vig:0.50 },
    town:          { tint:'rgba(255,210,140,0.10)', vig:0.44 },
    selvara:       { tint:'rgba(255,190,120,0.12)', vig:0.46 },
    selvara_night: { tint:'rgba(70,90,180,0.18)',   vig:0.58 },
    undercity:     { tint:'rgba(80,90,150,0.20)',   vig:0.62 },
    castle_hall:   { tint:'rgba(180,170,210,0.12)', vig:0.52 },
    throne_room:   { tint:'rgba(255,205,110,0.14)', vig:0.50 },
    vault_cracking:{ tint:'rgba(200,90,220,0.16)',  vig:0.60 },
    vault_final:   { tint:'rgba(170,70,210,0.20)',  vig:0.64 },
  };
  function drawGrade() {
    const g = GRADE[background] || GRADE.village;
    const w = PANEL_X, h = 620;
    // Color tint
    ctx.fillStyle = g.tint;
    ctx.fillRect(0, 0, w, h);
    // Radial vignette — bright centre, dark edges
    const cx = w/2, cy = h/2;
    const vg = ctx.createRadialGradient(cx, cy, h*0.25, cx, cy, h*0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(0,0,0,${g.vig})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }

  const SKIES = {
    village: ['#100d25','#8c4a47','#201929','#ff915568','#7c65b663'],
    forest: ['#081828','#376160','#131e2b','#8ed3ac46','#367aa141'],
    town: ['#14162d','#745548','#231d29','#efbd7760','#895c9a50'],
    selvara: ['#141b31','#935d56','#282135','#ffc28b68','#6a81b069'],
    selvara_night: ['#0a1027','#514675','#141b30','#ac91ff5e','#6097c766'],
    undercity: ['#110c24','#534068','#1b1829','#c48bf660','#54a2a050'],
    castle_hall: ['#100c22','#654a6b','#1b1828','#ebbc865e','#6977a867'],
    throne_room: ['#180d20','#813738','#211626','#ff785766','#794d7a55'],
    vault_cracking: ['#10102e','#683b87','#1b1631','#cb66ff65','#616af463'],
    vault_final: ['#0c0e2a','#76456f','#160f29','#ee6bbd57','#6165f764'],
  };

  function drawBackground() {
    if (!terrainArt) {
      const sky = SKIES[background] || SKIES.village;
      terrainArt = SPRITES.layer(640,620, ink => {
        SPRITES.vista(ink,640,270,sky,0.32,55);
        const lower = ink.createLinearGradient(0,270,0,620);
        lower.addColorStop(0,'#1c2031'); lower.addColorStop(1,'#080b17');
        ink.fillStyle = lower; ink.fillRect(0,270,640,350);
        const forest = background === 'forest';
        for (let i = 0; i < 10; i++) {
          const x = i * 73 - 22;
          if (forest) {
            for (let tier = 0; tier < 4; tier++) {
              const y = 5 + tier*8 + (i*7)%19;
              SPRITES.polygon(ink,[[x+20,y-14],[x+48+tier*2,y+30],[x-tier*2,y+30]], tier%2 ? '#152f36' : '#203f44');
            }
          } else if (background.includes('vault') || background.includes('room') || background.includes('hall')) {
            ink.fillStyle = '#171424'; ink.fillRect(x+27,0,16,55);
            ink.fillStyle = '#9d697447'; ink.fillRect(x+30,0,3,55);
            SPRITES.polygon(ink,[[x+45,6],[x+58,6],[x+58,42],[x+51,37],[x+45,42]],'#752e51','#ba7772');
          }
        }
        ink.fillStyle = '#18121e'; ink.fillRect(GRID_X-3,GRID_Y-3,630,375);
        ink.strokeStyle = '#c19a6b'; ink.lineWidth=1.25;
        ink.strokeRect(GRID_X-3,GRID_Y-3,630,371);
        ink.fillStyle = '#47344a'; ink.fillRect(GRID_X-2,GRID_Y+GRID_ROWS*CELL,628,5);
        for (let row = 0; row < GRID_ROWS; row++) {
          for (let col = 0; col < GRID_COLS; col++) {
            SPRITES.paintBattleTile(ink, background, getTerrainAt(col,row),
              GRID_X+col*CELL, GRID_Y+row*CELL, CELL, col*43+row*117);
          }
        }
        const violet = background.includes('vault') || background === 'undercity';
        for (const [x,y] of [[24,69],[606,99],[595,382],[44,391]]) {
          SPRITES.halo(ink,x,y,103,violet ? '#bc6fff56' : '#ffb05055');
          SPRITES.polygon(ink,[[x-2,y+1],[x+3,y+1],[x+2,y+15],[x-2,y+15]],'#29202a','#99715d');
        }
      });
    }
    ctx.drawImage(terrainArt,0,0,640,620);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#120f20bc'; ctx.fillRect(8,7,420,36);
    ctx.strokeStyle = '#aa815b'; ctx.strokeRect(8.5,7.5,419,35);
    ctx.fillStyle = '#ffe1ac'; ctx.font = 'bold 21px Georgia';
    ctx.fillText(battleLabel,20,25,395);
    ctx.textBaseline = 'top';
  }

  function drawGridMotion() {
    const time = dynamicTerrainTick/1000;
    for (const tile of waterTiles) {
      SPRITES.waterShine(ctx,GRID_X+tile.col*CELL,GRID_Y+tile.row*CELL,CELL,time);
    }
    const violet = background.includes('vault') || background === 'undercity';
    for (const [x,y] of [[24,69],[606,99],[595,382],[44,391]]) {
      SPRITES.halo(ctx,x,y-2,22+Math.sin(time*4+x)*3,violet ? '#d99bff87' : '#ffc0649c');
      SPRITES.polygon(ctx,[[x-3,y+2],[x+Math.sin(time*7+x)*3,y-8],[x+3,y+2]],violet ? '#e7beff' : '#ffdc88');
    }
    for (let i = 0; i < 24; i++) {
      const x = (i*173.3+time*(5+i%4))%630;
      const y = 48+(i*57-time*9%350+350)%350;
      ctx.globalAlpha = 0.22+0.22*Math.sin(time*2+i);
      ctx.fillStyle = violet ? '#cda7ff' : '#ffd183';
      ctx.fillRect(x,y,i%4===0 ? 2.25 : 1.2,1.35);
    }
    ctx.globalAlpha = 1;
  }

  function drawIntentTiles() {
    let area = false;
    for (const unit of units) {
      const intent = unit.intent;
      if (!intent || unit.dead) continue;
      if (intent.moveCol !== unit.col || intent.moveRow !== unit.row) {
        const x = GRID_X+(intent.moveCol+0.5)*CELL, y = GRID_Y+(intent.moveRow+0.5)*CELL;
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(Math.atan2(intent.moveRow-unit.row,intent.moveCol-unit.col));
        ctx.lineWidth = 1.1;
        SPRITES.polygon(ctx,[[-10,-7],[-3,-7],[8,0],[-3,7],[-10,7],[-1,0]],'#92624f98','#ffca7d');
        ctx.restore();
      }
      if (intent.threatenedCells.length === GRID_ROWS * GRID_COLS) {
        area = true;
        continue;
      }
      const isArea = intent.type === 'aoe';
      ctx.fillStyle = isArea ? '#ffa54528' : '#fb3f633f';
      ctx.strokeStyle = isArea ? '#ffba6dc5' : '#ff829be8';
      ctx.lineWidth = 1.25;
      for (const cell of intent.threatenedCells) {
        const x = GRID_X+cell.col*CELL, y = GRID_Y+cell.row*CELL;
        ctx.fillRect(x+2,y+2,CELL-4,CELL-4);
        ctx.strokeRect(x+3,y+3,CELL-6,CELL-6);
      }
    }
    if (area) {
      ctx.fillStyle = '#f86d4526';
      ctx.fillRect(GRID_X,GRID_Y,GRID_COLS*CELL,GRID_ROWS*CELL);
      ctx.strokeStyle = '#ffae65';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(GRID_X+1,GRID_Y+1,GRID_COLS*CELL-2,GRID_ROWS*CELL-2);
    }
  }

  function drawIntentBadge(unit, x, y) {
    if (unit.dead || unit.isPlayer) return;
    const intent = unit.intent;
    const color = intent?.type === 'buff' ? '#91e5e0' : intent?.type === 'aoe' ? '#ffbc78' : '#ff9baf';
    const glyph = intent?.label === 'Advance' ? '➜' :
      ({ attack:'⚔︎', skill:'✦', buff:'⛨', aoe:'☠︎' })[intent?.type] || '–';
    ctx.fillStyle = '#181324';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.35;
    roundRect2(x-9,y-8,18,16,3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 14px Arial';
    ctx.fillText(glyph,x,y+0.5);
  }

  function addImpact(type, source, target, color, length) {
    const distance = Math.hypot(target.col-source.col,target.row-source.row) || 1;
    effects.push({
      type, source, target, color, life:length, length,
      x:GRID_X+(target.col+0.5)*CELL, y:GRID_Y+(target.row+0.5)*CELL,
      dx:(target.col-source.col)/distance, dy:(target.row-source.row)/distance,
    });
  }

  function drawImpacts() {
    for (const effect of effects) {
      const progress = 1 - effect.life/effect.length;
      ctx.save();
      ctx.translate(effect.x,effect.y);
      ctx.globalAlpha = Math.min(1,(1-progress)*1.65);
      if (effect.type === 'slash') {
        ctx.rotate(Math.atan2(effect.dy,effect.dx));
        const flare = ctx.createLinearGradient(-21,-28,24,23);
        flare.addColorStop(0,'transparent'); flare.addColorStop(0.55,effect.color); flare.addColorStop(0.73,'#fff9e5'); flare.addColorStop(1,'transparent');
        ctx.beginPath();
        ctx.moveTo(-11,-29);
        ctx.quadraticCurveTo(55,0,-15,29);
        ctx.quadraticCurveTo(31,0,-11,-29);
        ctx.fillStyle = flare; ctx.fill();
      } else if (effect.type === 'spell') {
        SPRITES.halo(ctx,0,0,37,effect.color+'79');
        ctx.rotate(progress*1.25);
        SPRITES.rune(ctx,0,0,12+17*progress,effect.color);
      } else {
        ctx.strokeStyle = effect.color;
        ctx.lineWidth = 3.5*(1-progress)+0.5;
        ctx.beginPath();
        ctx.ellipse(0,5,13+57*progress,9+37*progress,0,0,Math.PI*2);
        ctx.stroke();
        SPRITES.rune(ctx,0,5,9+42*progress,'#ffd3ad');
      }
      ctx.restore();
    }
  }

  function drawTerrainHighlights() {
    // Small icon badge in top-left corner of every non-normal terrain cell
    const tColors  = { elevated:'#ffdd88', water:'#88bbff', forest:'#66ee66', ruins:'#bb88ff' };
    const tIcons   = { elevated:'▲', water:'≋', forest:'♣', ruins:'⌖' };
    ctx.font = '9px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let r=0; r<GRID_ROWS; r++) {
      for (let c=0; c<GRID_COLS; c++) {
        const ttype = getTerrainAt(c, r);
        if (ttype === 'normal') continue;
        const x = GRID_X + c*CELL, y = GRID_Y + r*CELL;
        // Small dark pill badge
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x+2, y+2, 16, 11, 3) : ctx.fillRect(x+2, y+2, 16, 11);
        ctx.fill();
        ctx.fillStyle = tColors[ttype] || '#fff';
        ctx.fillText(tIcons[ttype] || '?', x+10, y+3);
      }
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  }

  function drawHighlights() {
    const p2 = 0.5 + 0.5*Math.sin(pulseT * 4);
    for (const cell of moveHighlight) {
      const x=GRID_X+cell.col*CELL, y=GRID_Y+cell.row*CELL;
      ctx.fillStyle=`rgba(50,120,255,${0.18+p2*0.18})`; ctx.fillRect(x,y,CELL,CELL);
      ctx.strokeStyle=`rgba(100,180,255,${0.6+p2*0.35})`; ctx.lineWidth=2;
      ctx.strokeRect(x+1,y+1,CELL-2,CELL-2);
    }
    for (const cell of targetHighlight) {
      const x=GRID_X+cell.col*CELL, y=GRID_Y+cell.row*CELL;
      ctx.fillStyle=`rgba(255,50,50,${0.18+p2*0.2})`; ctx.fillRect(x,y,CELL,CELL);
      ctx.strokeStyle=`rgba(255,100,80,${0.7+p2*0.3})`; ctx.lineWidth=2;
      ctx.strokeRect(x+1,y+1,CELL-2,CELL-2);
    }
  }

  function drawUnits() {
    for (const u of units) {
      if (u.dead) continue;
      drawUnit(u);
    }
  }

  // ── Idle animation offset ───────────────────────────────────
  function getIdleBob(u) {
    // Staggered breathing animation, different per unit type
    if (u.isPlayer) {
      return Math.sin(pulseT * 2.5 + u.col * 0.8) * 2.5;
    } else {
      return Math.sin(pulseT * 3.0 + u.col * 1.2) * 1.5;
    }
  }

  function drawCharacterSprite(u, cx, cy, r) {
    if (u.isPlayer) {
      SPRITES.drawHero(ctx, u.name.toLowerCase(), cx, cy, r*2.72, u.facing === 'L');
      return;
    }
    const boss = u.aiType === 'boss';
    const sprite = u.templateKey?.includes('vareth') ? 'vareth' : boss ? 'boss' :
      u.guardType === 'sword' ? 'bandit' : u.element === 'dark' || /spirit|wraith|shard/i.test(u.name) ? 'spirit' : 'enemy';
    const size = boss ? r+5 : r+1;
    if (boss) {
      SPRITES.halo(ctx,cx,cy,32,'#f0459164');
      ctx.strokeStyle = '#ff6ca0a0';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(cx,cy+12,22,9,0,0,Math.PI*2); ctx.stroke();
    }
    ctx.save();
    ctx.translate(cx,cy);
    if (u.facing === 'L') ctx.scale(-1,1);
    ctx.shadowColor = '#080612'; ctx.shadowBlur = 2.5; ctx.shadowOffsetY = 1;
    if (!SPRITES.battle(ctx,sprite,0,0,size)) {
      SPRITES.polygon(ctx,[[-16,15],[-10,-10],[0,-19],[10,-10],[16,15]],u.color,'#0a0a18');
    }
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    if (boss) {
      SPRITES.polygon(ctx,[[-11,-13],[-13,-23],[-5,-17],[0,-26],[5,-17],[13,-23],[11,-13]],'#d99461','#401b3b');
      ctx.fillStyle = '#ffd0f0'; ctx.fillRect(-6,-8,4,2); ctx.fillRect(3,-8,4,2);
    }
    ctx.restore();
  }

  function drawUnit(u) {
    const homeX = GRID_X + u.col*CELL + CELL/2;
    const homeY = GRID_Y + u.row*CELL + CELL/2;
    let cx = homeX, cy = homeY + getIdleBob(u)*0.48;
    let flash = 0;
    for (const fx of effects) {
      if (fx.source === u && fx.type === 'slash' && fx.target !== u) {
        cx += fx.dx*16*fx.life/fx.length;
        cy += fx.dy*16*fx.life/fx.length;
      } else if (fx.target === u && fx.type !== 'break') {
        const recoil = fx.life/fx.length;
        cx += fx.dx*6*recoil; cy += fx.dy*6*recoil;
        if (recoil > 0.85) flash = 0.65;
      }
    }
    const r = 19;
    const active = units[currentUnitIdx] === u;
    ctx.beginPath(); ctx.ellipse(homeX,homeY+12,19,6,0,0,Math.PI*2);
    ctx.fillStyle = '#07090ebb'; ctx.fill();
    if (active) {
      SPRITES.halo(ctx,homeX,homeY+10,26,'#ffd07262');
      ctx.beginPath(); ctx.ellipse(homeX,homeY+11,23,8,0,0,Math.PI*2);
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#ffe39a'; ctx.stroke();
    }
    drawCharacterSprite(u,cx,cy-1,r);
    if (flash) SPRITES.halo(ctx,cx,cy,18,`rgba(255,242,220,${flash})`);
    const dir = u.facing === 'L' ? -1 : 1;
    const fx = homeX+dir*19, fy = homeY+7;
    if (active || !u.isPlayer) {
      SPRITES.polygon(ctx,[[fx,fy-4],[fx+dir*6,fy],[fx,fy+4]],
        active ? '#ffe295' : '#ffac93','#221423');
    }
    drawIntentBadge(u,homeX+15,homeY-22);
    if (u.wounded) {
      ctx.fillStyle = '#8d3651'; ctx.fillRect(homeX-24,homeY-19,9,10);
      ctx.fillStyle = '#ffe4e9'; ctx.font = 'bold 9px Arial';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('+', homeX-19.5,homeY-14);
    }

    // Status icons (small dots above unit)
    const statusDots = [];
    if (u.statusEffects.find(e=>e.type==='poison'))  statusDots.push('#aa44ff');
    if (u.statusEffects.find(e=>e.type==='burn'))    statusDots.push('#ff6600');
    if (u.statusEffects.find(e=>e.type==='freeze'))  statusDots.push('#88ccff');
    if (u.statusEffects.find(e=>e.type==='stun'))    statusDots.push('#ffff44');
    if (u.statusEffects.find(e=>e.type==='berserk')) statusDots.push('#ff4444');
    if (u.statusEffects.find(e=>e.type==='blind'))   statusDots.push('#888888');
    if (u.statusEffects.find(e=>e.type==='regen'))   statusDots.push('#44ff88');
    if (u.shieldActive)   statusDots.push('#4488ff');
    if (u.barrierActive)  statusDots.push('#88aaff');
    if (u.doubleNextAtk)  statusDots.push('#ff88ff');
    for (let di=0; di<statusDots.length; di++) {
      ctx.beginPath(); ctx.arc(cx - (statusDots.length-1)*5 + di*10, cy-r-4, 4, 0, Math.PI*2);
      ctx.fillStyle=statusDots[di]; ctx.fill();
    }

    // HP bar
    const bw = CELL-6, bh = 7;
    const bx = GRID_X+u.col*CELL+3, by = GRID_Y+u.row*CELL+CELL-bh-2;
    ctx.fillStyle='#220000'; ctx.fillRect(bx,by,bw,bh);
    const hpPct = u.hp/u.maxHp;
    ctx.fillStyle = hpPct>0.5 ? '#22cc44' : hpPct>0.25 ? '#eecc00' : '#cc2222';
    ctx.fillRect(bx, by, Math.floor(bw*Math.max(0,hpPct)), bh);
    ctx.strokeStyle='#333'; ctx.lineWidth=1; ctx.strokeRect(bx,by,bw,bh);
    if (u.isPlayer) {
      ctx.fillStyle = '#111427'; ctx.fillRect(bx,by+bh,bw,3);
      ctx.fillStyle = '#9abaff'; ctx.fillRect(bx,by+bh,bw*u.mp/(u.maxMp || 1),2);
    }
    // HP number
    ctx.fillStyle='#ffffff'; ctx.font='bold 12px Arial'; ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(`${u.hp}`, bx+bw/2, by+bh/2);

    // Guard pips (Stagger) — just above the HP bar, enemies only
    if (!u.isPlayer && u.guardMax > 0) {
      const pipR = 2.5, gap = 7;
      const totalW = (u.guardMax - 1) * gap;
      const gx0 = cx - totalW/2, gy = by - 5;
      for (let i = 0; i < u.guardMax; i++) {
        ctx.beginPath();
        ctx.arc(gx0 + i*gap, gy, pipR, 0, Math.PI*2);
        ctx.fillStyle = i < u.guard ? '#ffcc33' : 'rgba(120,90,40,0.5)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.75; ctx.stroke();
      }
    }
    // Staggered ring — pulsing red outline
    if (u.staggered) {
      const p = 0.5 + 0.5*Math.sin(Date.now()*0.012);
      ctx.strokeStyle = `rgba(255,70,90,${0.5 + 0.4*p})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, r+5, 0, Math.PI*2); ctx.stroke();
    }

    ctx.textAlign='left'; ctx.textBaseline='top';
  }

  function elementParticle(element, dmgType) {
    switch (element) {
      case 'fire':      return 'fire';
      case 'ice':       return 'ice';
      case 'lightning': return 'lightning';
      case 'wind':      return 'spark';
      case 'light':     return 'holy';
      case 'dark':      return 'void';
      default:          return dmgType === 'magic' ? 'magic' : 'blood';
    }
  }

  // Keyword popups that deserve extra emphasis (bigger + glow + pop).
  const EMPHATIC = { 'CRIT!':1, 'WEAK!':1, 'BREAK!':1, 'BACK!':1, 'FLANK!':1, 'RESIST':1, 'LATENT READY!':1 };

  function drawFloatingTexts() {
    for (const ft of floatingTexts) {
      const alpha = ft.life / ft.maxLife;
      const emph  = EMPHATIC[ft.text];
      // Entry pop: scale overshoots then settles over the first ~180ms.
      const age   = ft.maxLife - ft.life;
      const pop   = age < 180 ? 1 + 0.6 * (1 - age/180) : 1;
      const size  = (emph ? 18 : 14) * pop;

      ctx.save();
      ctx.globalAlpha = Math.min(1, alpha * 2);
      ctx.translate(ft.x, ft.y);
      ctx.font = `bold ${size.toFixed(1)}px Arial`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (emph) {
        // Additive glow halo for punch
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.shadowColor = ft.color; ctx.shadowBlur = 12;
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, 0, 0);
        ctx.restore();
      }
      ctx.lineJoin = 'round';
      ctx.strokeStyle = emph ? '#39182f' : '#100f20';
      ctx.lineWidth = emph ? 5 : 3;
      ctx.strokeText(ft.text, 0, 0);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  }

  // ── Right panel ──────────────────────────────────────────────
  function drawPendingCell() {
    if (!pendingCell) return;
    const { col, row } = pendingCell;
    ctx.save();
    ctx.strokeStyle = '#ffe0a3';
    ctx.lineWidth = 3;
    ctx.strokeRect(GRID_X + col * CELL + 3, GRID_Y + row * CELL + 3, CELL - 6, CELL - 6);
    ctx.restore();
  }

  function forecastLines(caster) {
    const { col, row } = pendingCell;
    if (phase === 'playerMove') {
      return ['Move', `Column ${col + 1} · Row ${row + 1}`, getTerrainAt(col, row)];
    }
    const item = phase === 'itemTarget' ? DATA.CONSUMABLES[selectedItemKey] : null;
    const sk = item ? { name: item.name, type: item.offensive ? 'magic' : 'item', element: item.element }
                    : DATA.SKILLS[selectedSkillKey];
    if (!sk) return [];
    const area = ['allEnemy', 'allPlayers', 'aoe3x3'].includes(sk.target);
    let target = phase === 'itemTarget' ? targetHighlight.find(c => c.col === col && c.row === row)?.unit
                                        : getUnitAt(col, row);
    if (sk.target === 'allEnemy' || sk.target === 'allPlayers') {
      target = units.find(u => !u.dead && u.isPlayer !== caster.isPlayer);
    }

    const lines = [sk.name, target ? target.name + (area ? ' · Area attack' : '') : 'Selected tile'];
    const boost = item || sk.target === 'allPlayers' ? 0 : Math.min(pendingBoost, caster.momentum || 0);
    const mult = 1 + 0.5 * boost;
    if (item && !item.offensive) {
      if (item.healHp) lines.push(`Restore up to ${item.healHp} HP`);
      if (item.healMp) lines.push(`Restore up to ${item.healMp} MP`);
      if (item.reviveHp) lines.push(`Revive with ${Math.round(item.reviveHp * 100)}% HP`);
      if (item.cure) lines.push(`Cure ${item.cure}`);
      return lines;
    }
    if (sk.type === 'heal') {
      lines.push(`Heal up to ${Math.floor((sk.healBase + caster.mag) * mult)} HP`);
      return lines;
    }
    if (!target || !['physical', 'magic', 'hybrid'].includes(sk.type)) return lines;

    if (sk.requiresUnacted && target.hasActedThisRound) return [...lines, 'Target already acted'];
    const terrain = terrainAtkBonus(caster.col, caster.row);
    if (sk.type === 'hybrid') {
      const raw = roll => calcPhysDmg(caster, target, sk.mult * mult, terrain, false, roll)
        + calcMagDmg(caster, target, (sk.magMult || 1) * mult, terrain, roll);
      return [...lines, `${raw(0)}–${raw(1 - Number.EPSILON)} damage`, 'Guard ±0'];
    }

    const mods = computeHitMods(caster, target, sk, boost);
    const damage = roll => {
      let raw;
      if (item) raw = item.dmg || 20;
      else if (sk.type === 'physical') {
        raw = calcPhysDmg(caster, target, sk.mult * mult * (caster.doubleNextAtk ? 2 : 1), terrain, false, roll);
      } else {
        raw = calcMagDmg(caster, target, sk.mult * mult * (sk.vsCorrupted && !target.isPlayer ? 1.4 : 1), terrain, roll);
      }
      return finalDamage(modifiedDamage(raw, mods), mods).damage;
    };
    const min = damage(0), max = damage(1 - Number.EPSILON);
    lines.push(`${min === max ? min : min + '–' + max} damage on hit`);
    const tags = [];
    if (mods.counter > 1) tags.push('Weak');
    if (mods.counter < 1) tags.push('Resist');
    if (mods.back > 1) tags.push('Back');
    if (mods.flank) tags.push('Flank');
    if (mods.stagger > 1) tags.push('Staggered');
    if (mods.shield < 1) tags.push('Shield');
    if (mods.frozen > 1) tags.push('Frozen');
    if (tags.length) lines.push(tags.join(' · '));
    const hit = Math.max(0, Math.min(100, 100 - hitEvasion(target)));
    lines.push(`Guard ${mods.guardLoss ? '−' + mods.guardLoss : '±0'} · ${hit}% hit`);
    return lines;
  }

  function drawForecast() {
    const caster = currentUnit();
    if (!caster) return;
    const lines = forecastLines(caster);
    const x = PANEL_X + 6, width = PANEL_W - 12;
    ctx.save();
    ctx.fillStyle = '#20142e';
    roundRect2(x, 9, width, 160, 6); ctx.fill();
    ctx.strokeStyle = '#b98bd8'; ctx.lineWidth = 1;
    roundRect2(x, 9, width, 160, 6); ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#f3c987'; ctx.font = 'bold 16px Georgia';
    ctx.fillText('FORECAST', x + 11, 20);
    lines.forEach((line, index) => {
      ctx.fillStyle = index === 0 ? '#fff1da' : '#e0c5ef';
      ctx.font = index === 0 ? 'bold 20px Georgia' : '17px Georgia';
      ctx.fillText(line, x + 11, 44 + index * 21, width - 22);
    });
    ctx.fillStyle = '#c5a7db'; ctx.font = '15px Georgia';
    ctx.fillText('Tap again or press A', x + 11, 147);
    ctx.restore();
  }

  function drawPanel() {
    const px = PANEL_X, pw = PANEL_W;
    // Background with subtle gradient
    const grad = ctx.createLinearGradient(px, 0, px+pw, 620);
    grad.addColorStop(0, '#2d2036');
    grad.addColorStop(0.58, '#181627');
    grad.addColorStop(1, '#100f1e');
    ctx.fillStyle = grad;
    ctx.fillRect(px, 0, pw+2, 620);
    // Outer border
    ctx.strokeStyle = '#b58a60'; ctx.lineWidth=2;
    ctx.strokeRect(px, 0, pw+1, 620);
    // Inner decorative border
    ctx.strokeStyle = '#6e4e4b'; ctx.lineWidth=1;
    ctx.strokeRect(px+4, 4, pw-7, 612);
    // Top accent bar
    ctx.fillStyle = 'rgba(140,120,100,0.3)';
    ctx.fillRect(px+6, 6, pw-11, 2);

    const cu = currentUnit();
    if (!cu) return;

    let y = 10;
    // Active unit portrait + name
    if (cu.isPlayer && cu.portrait && cu.portrait !== 'none') {
      UI.drawPortrait(cu.portrait, px+pw/2, y+26, 22);
    } else {
      ctx.beginPath(); ctx.arc(px+pw/2, y+26, 22, 0, Math.PI*2);
      ctx.fillStyle = cu.color; ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth=1.5; ctx.stroke();
    }
    y += 56;
    ctx.fillStyle = cu.color; ctx.font = 'bold 18px Georgia';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillText(cu.name, px+pw/2, y,pw-12);
    y += 14;
    ctx.fillStyle = '#888'; ctx.font = '13px Georgia';
    if (cu.wounded) UI.drawWoundBadge(px+pw/2,y+6,80);
    else {
      ctx.font = 'bold 15px Georgia';
      ctx.fillStyle = cu.isPlayer ? '#dac6b8' : '#ffb9ac';
      ctx.fillText(cu.isPlayer ? (cu.class || '') : (cu.intent?.label || 'Recovering'),px+pw/2,y,pw-25);
    }
    y += 18;

    ctx.textAlign = 'left'; ctx.textBaseline = 'top';

    // HP / MP bars with modern styling
    drawPanelBarV2(px+3, y, pw-6, 14, cu.hp, cu.maxHp, '#44aa44', '#1a1122', `HP ${cu.hp}/${cu.maxHp}`, '#88cc88');
    y += 18;
    drawPanelBarV2(px+3, y, pw-6, 14, cu.mp, cu.maxMp||0, '#4488cc', '#1a1122', `MP ${cu.mp}/${cu.maxMp||0}`, '#88bbee');
    y += 20;

    // Turn queue - moved higher to prevent overlap
    ctx.fillStyle='#e7c38d'; ctx.font='bold 14px Georgia';
    ctx.fillText('NEXT TURNS', px+8, y-1); y += 14;
    const qShow = Math.min(turnQueue.length, 6);
    for (let i=0;i<qShow;i++) {
      const qu = turnQueue[i];
      const qx = px+22+i*(pw-14)/qShow;
      const qr = 10;
      if (qu.portrait && qu.portrait !== 'none') UI.drawPortrait(qu.portrait,qx,y+10,qr);
      else {
        ctx.fillStyle = '#3b2038'; ctx.strokeStyle = '#be746f';
        roundRect2(qx-qr,y,qr*2,20,3); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ffd4b7'; ctx.font='bold 13px Arial';
        ctx.textAlign='center'; ctx.textBaseline='middle';
        ctx.fillText(qu.name[0],qx,y+10);
      }
    }
    ctx.textAlign='left'; ctx.textBaseline='top';
    y += 22;

    // Divider
    ctx.strokeStyle='#332211'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(px+3,y); ctx.lineTo(px+pw-3,y); ctx.stroke();
    y += 6;

    if (!cu.isPlayer) {
      ctx.fillStyle='#666'; ctx.font='15px Georgia';
      ctx.fillText('Enemy acting...', px+5, y);
      return;
    }

    // Player action menu — all positions flow from dynamic `y` (after divider)
    // y = 178 at this point (portrait 56 + name 14 + class 18 + hp 18 + mp 20 + turns 36 + divider 6 + start 10)
    const bw = pw-8;
    if (phase === 'playerMenu' || phase === 'playerTarget') {
      // MOVE button
      ctx.fillStyle = pendingMove ? '#226622' : '#2a3344';
      roundRect2(px+4, y, bw, 28, 3); ctx.fill();
      ctx.strokeStyle = pendingMove ? '#44aa44' : '#446688'; ctx.lineWidth=1;
      roundRect2(px+4, y, bw, 28, 3); ctx.stroke();
      ctx.fillStyle = pendingMove ? '#88ff88' : '#aaddff';
      ctx.font = 'bold 18px Georgia'; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText(pendingMove ? '✓ MOVED' : 'MOVE', px+4+bw/2, y+14);
      ctx.textAlign='left'; ctx.textBaseline='top';
      y += 32;

      // ITEMS button
      const hasItems = Object.keys(battleInventory).length > 0;
      ctx.fillStyle = hasItems ? '#2a4433' : '#1a1a1a';
      roundRect2(px+4, y, bw, 22, 3); ctx.fill();
      ctx.strokeStyle = hasItems ? '#44aa66' : '#333'; ctx.lineWidth=1;
      roundRect2(px+4, y, bw, 22, 3); ctx.stroke();
      ctx.fillStyle = hasItems ? '#88ffaa' : '#555';
      ctx.font = 'bold 10px Georgia'; ctx.textAlign='center'; ctx.textBaseline='middle';
      const itemCount = Object.values(battleInventory).reduce((a,b)=>a+b,0);
      ctx.fillText(hasItems ? `ITEMS (${itemCount})` : 'ITEMS (0)', px+4+bw/2, y+11);
      ctx.textAlign='left'; ctx.textBaseline='top';
      y += 26;

      // ABILITIES section header
      ctx.fillStyle='rgba(180,160,140,0.6)'; ctx.font='bold 10px Georgia';
      ctx.fillText('ABILITIES', px+8, y);
      const pages = Math.ceil((cu.skills || []).length / SKILLS_PER_PAGE);
      if (pages > 1) {
        ctx.fillStyle = '#e6c2ff';
        ctx.font = 'bold 14px Georgia';
        ctx.fillText(`‹   ${skillPage + 1}/${pages}   ›`, px+pw-84, y - 2);
      }
      ctx.strokeStyle='rgba(140,120,100,0.3)'; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(px+8, y+12); ctx.lineTo(px+pw-8, y+12); ctx.stroke();
      y += 18;

      // Skill buttons
      const skills = visibleSkills(cu);
      const skillsStartY = y;
      for (let i=0;i<skills.length;i++) {
        const sk = DATA.SKILLS[skills[i]]; if (!sk) continue;
        const sy = skillsStartY + i*44;
        const hasMP = cu.mp >= sk.mp;
        const isSel = selectedSkillKey === skills[i];
        const btnGrad = ctx.createLinearGradient(px+4, sy, px+4, sy+40);
        if (isSel) {
          btnGrad.addColorStop(0, '#6a3a2a'); btnGrad.addColorStop(1, '#4a2a1a');
        } else if (hasMP) {
          btnGrad.addColorStop(0, '#2a3a4e'); btnGrad.addColorStop(1, '#1a2535');
        } else {
          btnGrad.addColorStop(0, '#1a1a22'); btnGrad.addColorStop(1, '#121218');
        }
        ctx.fillStyle = btnGrad;
        roundRect2(px+4, sy, bw, 40, 4); ctx.fill();
        ctx.strokeStyle = isSel ? '#ffaa66' : hasMP ? '#4a5a6e' : '#2a2a32';
        ctx.lineWidth = isSel ? 2 : 1;
        roundRect2(px+4, sy, bw, 40, 4); ctx.stroke();
        ctx.fillStyle = hasMP ? '#e8e4e0' : '#666';
        ctx.font = INPUT.isTouch() ? 'bold 17px Georgia' : 'bold 18px Georgia'; ctx.textAlign='left'; ctx.textBaseline='top';
        ctx.fillText(sk.name, px+10, sy+3);
        const mpText = `${sk.mp} MP`;
        ctx.font = '9px Arial';
        const mpWidth = ctx.measureText(mpText).width + 8;
        ctx.fillStyle = hasMP ? 'rgba(68,136,187,0.3)' : 'rgba(60,60,70,0.5)';
        roundRect2(px+10, sy+22, mpWidth, 14, 7); ctx.fill();
        ctx.fillStyle = hasMP ? '#88bbee' : '#555';
        ctx.textAlign='left'; ctx.textBaseline='middle';
        ctx.fillText(mpText, px+14, sy+29);
        ctx.fillStyle = isSel ? '#ffaa66' : hasMP ? '#5a7a9e' : '#3a3a42';
        ctx.fillRect(px+bw-18, sy+8, 10, 10);
        ctx.strokeStyle = isSel ? '#ffcc88' : hasMP ? '#88aacc' : '#555';
        ctx.lineWidth=1; ctx.strokeRect(px+bw-18, sy+8, 10, 10);
      }
      y = skillsStartY + skills.length*44;

      // WAIT button
      const waitY = y + 4;
      ctx.fillStyle='#28200c'; roundRect2(px+4, waitY, bw, 28, 3); ctx.fill();
      ctx.strokeStyle='#554422'; ctx.lineWidth=1; roundRect2(px+4, waitY, bw, 28, 3); ctx.stroke();
      ctx.fillStyle='#ccaa66'; ctx.font='bold 18px Georgia'; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText('WAIT', px+4+bw/2, waitY+14);
      ctx.textAlign='left'; ctx.textBaseline='top';

      if (phase === 'playerTarget') {
        const cancelY = waitY + 32;
        ctx.fillStyle='#280000'; roundRect2(px+4, cancelY, bw, 26, 3); ctx.fill();
        ctx.strokeStyle='#882222'; ctx.lineWidth=1; roundRect2(px+4, cancelY, bw, 26, 3); ctx.stroke();
        ctx.fillStyle='#ff6644'; ctx.textAlign='center'; ctx.textBaseline='middle';
        ctx.fillText('CANCEL', px+4+bw/2, cancelY+13);
        ctx.textAlign='left'; ctx.textBaseline='top';
        if (selectedSkillKey) {
          const sk = DATA.SKILLS[selectedSkillKey];
          if (sk) {
            ctx.fillStyle='#88aacc'; ctx.font='13px Georgia';
            ctx.fillText(`→ ${sk.name}: ${sk.desc||''}`, px+4, cancelY+34);
          }
        }
      }
    } else if (phase === 'playerItems' || phase === 'itemTarget') {
      ctx.fillStyle='#776655'; ctx.font='13px Georgia';
      ctx.fillText('ITEMS', px+5, y);
      y += 16;
      const itemKeys = Object.keys(battleInventory);
      for (let i=0;i<itemKeys.length;i++) {
        const itemKey = itemKeys[i];
        const item = DATA.CONSUMABLES[itemKey]; if (!item) continue;
        const iy = y + i*34;
        const isSel = selectedItemKey === itemKey;
        ctx.fillStyle = isSel ? '#2a3322' : '#1e2d3e';
        roundRect2(px+4, iy, bw, 30, 3); ctx.fill();
        ctx.strokeStyle = isSel ? '#88ff44' : '#334455'; ctx.lineWidth=1;
        roundRect2(px+4, iy, bw, 30, 3); ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10px Georgia'; ctx.textAlign='left'; ctx.textBaseline='top';
        ctx.fillText(item.name, px+8, iy+3);
        ctx.fillStyle = '#778899';
        ctx.font = '9px Georgia';
        ctx.fillText(`x${battleInventory[itemKey]} — ${item.desc.substring(0,24)}`, px+8, iy+16);
      }
      const cancelY = y + itemKeys.length*34 + 8;
      ctx.fillStyle='#280000'; roundRect2(px+4, cancelY, bw, 24, 3); ctx.fill();
      ctx.strokeStyle='#882222'; ctx.lineWidth=1; roundRect2(px+4, cancelY, bw, 24, 3); ctx.stroke();
      ctx.fillStyle='#ff6644'; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText('CANCEL', px+4+bw/2, cancelY+12);
      ctx.textAlign='left'; ctx.textBaseline='top';
      if (phase === 'itemTarget' && selectedItemKey) {
        const item = DATA.CONSUMABLES[selectedItemKey];
        if (item) {
          ctx.fillStyle='#88ffaa'; ctx.font='13px Georgia';
          const tgtWord = item.offensive ? 'enemy' : 'ally';
          const action = INPUT.isTouch() ? `Tap ${tgtWord} twice` : `Click ${tgtWord} to use`;
          ctx.fillText(`→ ${item.name}: ${action}`, px+4, cancelY+32, pw-8);
        }
      }
    } else if (phase === 'playerMove') {
      ctx.fillStyle='#aabbcc'; ctx.font='12px Georgia';
      ctx.fillText(INPUT.isTouch() ? 'Tap a blue tile twice' : 'Click blue tile', px+4, y);
      ctx.fillText('to move.', px+4, y+16);
      const cancelY = y + 34;
      ctx.fillStyle='#280000'; roundRect2(px+4, cancelY, pw-8, 24, 3); ctx.fill();
      ctx.strokeStyle='#882222'; ctx.lineWidth=1; roundRect2(px+4, cancelY, pw-8, 24, 3); ctx.stroke();
      ctx.fillStyle='#ff6644'; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText('CANCEL', px+(pw-8)/2+4, cancelY+12);
      ctx.textAlign='left'; ctx.textBaseline='top';
    }

    // Momentum strip (fixed position near panel bottom, above enemy note)
    if (cu.isPlayer && (phase === 'playerMenu' || phase === 'playerTarget')) {
      drawMomentumStrip(cu, px, pw);
    }
  }

  // Layout constants for the momentum boost control (also used by click handler)
  const MOM_Y      = 556;   // strip top
  const MOM_BTN_W  = 26;
  const MOM_BTN_H  = 22;
  const LATENT_Y   = 522;   // latent gauge/button row (above momentum)
  const LATENT_H   = 26;
  const LATENT_NAMES = { Kael:'AEGIS VOW', Lyra:'SHADOW FLURRY', Theron:'VARETH SURGE', Sera:"DAWN'S GRACE" };

  function drawLatentBar(cu, px, pw) {
    const pct = (cu.latent || 0) / LATENT_MAX;
    const ready = pct >= 1;
    const bx = px + 4, by = LATENT_Y, bw = pw - 8;
    if (ready) {
      // Glowing activatable button
      const pulse = 0.5 + 0.5*Math.sin(Date.now()*0.006);
      ctx.fillStyle = `rgba(120,90,20,${0.85})`;
      roundRect2(bx, by, bw, LATENT_H, 4); ctx.fill();
      ctx.strokeStyle = `rgba(255,230,${100+Math.floor(80*pulse)},1)`; ctx.lineWidth = 2;
      roundRect2(bx, by, bw, LATENT_H, 4); ctx.stroke();
      ctx.fillStyle = '#ffee88'; ctx.font = 'bold 11px Georgia';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★ ' + (LATENT_NAMES[cu.name] || 'LATENT') + ' ★', px + pw/2, by + LATENT_H/2);
    } else {
      // Charging gauge
      ctx.fillStyle = 'rgba(200,180,120,0.7)'; ctx.font = 'bold 9px Georgia';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText('LATENT', bx + 4, by - 1);
      const gy = by + 11, gw = bw - 8, gh = 8;
      ctx.fillStyle = '#1a1626'; roundRect2(bx+4, gy, gw, gh, 3); ctx.fill();
      const grad = ctx.createLinearGradient(bx, 0, bx+gw, 0);
      grad.addColorStop(0, '#8866cc'); grad.addColorStop(1, '#ffcc55');
      ctx.fillStyle = grad; roundRect2(bx+4, gy, Math.max(2, gw*pct), gh, 3); ctx.fill();
      ctx.strokeStyle = 'rgba(120,100,80,0.5)'; ctx.lineWidth = 1;
      roundRect2(bx+4, gy, gw, gh, 3); ctx.stroke();
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  }

  function drawMomentumStrip(cu, px, pw) {
    drawLatentBar(cu, px, pw);
    const mom = cu.momentum || 0;
    const y = MOM_Y;
    // Label
    ctx.fillStyle = 'rgba(200,180,120,0.7)'; ctx.font = 'bold 10px Georgia';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('MOMENTUM', px + 8, y);
    // Pips
    const pipY = y + 18, pipR = 5, gap = 15;
    for (let i = 0; i < MOMENTUM_MAX; i++) {
      const cx = px + 12 + i * gap;
      ctx.beginPath(); ctx.arc(cx, pipY, pipR, 0, Math.PI*2);
      // spent-this-action portion shown dimmer-gold; available bright; empty grey
      if (i < mom - pendingBoost)      ctx.fillStyle = '#ffdd55';           // available
      else if (i < mom)                ctx.fillStyle = 'rgba(255,180,60,0.5)'; // queued to spend
      else                             ctx.fillStyle = 'rgba(90,80,60,0.5)';   // empty
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 1; ctx.stroke();
    }
    // −  Boost ×N  +  controls
    const ctrlY = y + 30;
    const minusX = px + 8, plusX = px + pw - 8 - MOM_BTN_W;
    const maxBoost = Math.min(3, mom);
    // minus
    drawMomBtn(minusX, ctrlY, '−', pendingBoost > 0);
    // plus
    drawMomBtn(plusX, ctrlY, '+', pendingBoost < maxBoost);
    // center label
    ctx.fillStyle = pendingBoost > 0 ? '#ffdd55' : '#99aabb';
    ctx.font = 'bold 12px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(pendingBoost > 0 ? `BOOST ×${pendingBoost + 1}` : 'Boost ×1',
                 px + pw/2, ctrlY + MOM_BTN_H/2);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  }

  function drawMomBtn(bx, by, label, enabled) {
    ctx.fillStyle = enabled ? '#3a2f14' : '#1c1810';
    roundRect2(bx, by, MOM_BTN_W, MOM_BTN_H, 3); ctx.fill();
    ctx.strokeStyle = enabled ? '#8a6a2a' : '#333'; ctx.lineWidth = 1;
    roundRect2(bx, by, MOM_BTN_W, MOM_BTN_H, 3); ctx.stroke();
    ctx.fillStyle = enabled ? '#ffcc66' : '#555';
    ctx.font = 'bold 15px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + MOM_BTN_W/2, by + MOM_BTN_H/2);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  }

  // ── Weather Drawing ──────────────────────────────────────────
  function drawWeather() {
    if (!currentWeather) return;

    // Weather overlay on grid area
    const gridW = GRID_COLS * CELL;
    const gridH = GRID_ROWS * CELL;

    if (currentWeather === 'rain') {
      // Rain overlay - semi-transparent blue tint
      ctx.fillStyle = 'rgba(100,120,180,0.15)';
      ctx.fillRect(GRID_X, GRID_Y, gridW, gridH);
      // Rain drops
      ctx.strokeStyle = 'rgba(150,180,220,0.4)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 30; i++) {
        const rx = GRID_X + Math.random() * gridW;
        const ry = GRID_Y + Math.random() * gridH;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 3, ry + 8);
        ctx.stroke();
      }
    } else if (currentWeather === 'fog') {
      // Fog overlay - gray mist
      ctx.fillStyle = 'rgba(180,180,200,0.2)';
      ctx.fillRect(GRID_X, GRID_Y, gridW, gridH);
      // Fog particles
      ctx.fillStyle = 'rgba(200,200,220,0.3)';
      for (let i = 0; i < 15; i++) {
        const fx = GRID_X + Math.random() * gridW;
        const fy = GRID_Y + Math.random() * gridH;
        ctx.beginPath();
        ctx.arc(fx, fy, 20 + Math.random() * 30, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (currentWeather === 'storm') {
      // Storm overlay - dark with lightning flashes
      ctx.fillStyle = 'rgba(40,40,60,0.25)';
      ctx.fillRect(GRID_X, GRID_Y, gridW, gridH);
      // Heavy rain
      ctx.strokeStyle = 'rgba(180,180,220,0.5)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 50; i++) {
        const rx = GRID_X + Math.random() * gridW;
        const ry = GRID_Y + Math.random() * gridH;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 5, ry + 12);
        ctx.stroke();
      }
    }

    // Weather indicator in corner
    const weatherIcons = { rain: '🌧️', fog: '🌫️', storm: '⛈️' };
    ctx.font = '14px Arial';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(weatherIcons[currentWeather] || '', GRID_X + 5, GRID_Y + 20);
  }

  // ── Battle Log Display ───────────────────────────────────────
  function drawBattleLog() {
    if (battleLog.length === 0) return;

    const logX = 10;
    const logY = 432;
    const logW = 380;  // Widened from 200
    const logH = 140;
    const lineH = 14;

    // Background
    ctx.fillStyle = 'rgba(4,3,12,0.92)';
    ctx.fillRect(logX, logY, logW, logH);
    ctx.strokeStyle = 'rgba(100,80,60,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(logX, logY, logW, logH);

    // Title
    ctx.fillStyle = '#ccbb88';
    ctx.font = 'bold 11px Georgia';
    ctx.textAlign = 'left';
    ctx.fillText('BATTLE LOG', logX + 6, logY + 14);

    // Log entries (newest at bottom)
    const entriesToShow = Math.min(battleLog.length, Math.floor((logH - 28) / lineH));
    const startIdx = Math.max(0, battleLog.length - entriesToShow);

    for (let i = 0; i < entriesToShow; i++) {
      const entry = battleLog[startIdx + i];
      const y = logY + 28 + i * lineH;

      // Color based on type
      const typeColors = {
        attack: '#ffaa88',
        heal: '#88ff88',
        item: '#ffdd44',
        status: '#88aaff',
        normal: '#aaaaaa'
      };
      ctx.fillStyle = typeColors[entry.type] || '#aaaaaa';
      ctx.font = '10px Georgia';

      // Truncate text if too long (increased limit for wider box)
      let text = entry.text;
      if (text.length > 58) text = text.substring(0, 55) + '...';
      ctx.fillText(text, logX + 6, y);
    }

    ctx.textAlign = 'left';
  }

  function drawPanelBarV2(x,y,w,h,val,max,fill,bg,label,glowColor) {
    const r = h/2; // corner radius
    // Background
    ctx.fillStyle=bg;
    roundRect2(x,y,w,h,r); ctx.fill();
    // Fill bar
    const pct=max>0?val/max:0;
    const fillW=Math.floor(w*Math.max(0,pct));
    if (fillW > 0) {
      ctx.save();
      ctx.beginPath();
      roundRect2(x,y,fillW,h,r);
      ctx.clip();
      // Gradient fill
      const grad=ctx.createLinearGradient(x,y,x,y+h);
      grad.addColorStop(0, fill); grad.addColorStop(1, adjustBrightness(fill,-20));
      ctx.fillStyle=grad; ctx.fillRect(x,y,fillW,h);
      ctx.restore();
    }
    // Border
    ctx.strokeStyle='rgba(60,60,80,0.8)'; ctx.lineWidth=1;
    roundRect2(x,y,w,h,r); ctx.stroke();
    // Label with shadow
    ctx.shadowColor='rgba(0,0,0,0.8)'; ctx.shadowBlur=2;
    ctx.shadowOffsetX=1; ctx.shadowOffsetY=1;
    ctx.fillStyle='#e0e0e0'; ctx.font='bold 12px Arial';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(label, x+w/2, y+h/2);
    ctx.shadowBlur=0; ctx.shadowOffsetX=0; ctx.shadowOffsetY=0;
    ctx.textAlign='left'; ctx.textBaseline='top';
  }

  // Helper to darken/lighten a hex color
  function adjustBrightness(hex, amt) {
    const num = parseInt(hex.replace('#',''),16);
    const r = Math.max(0, Math.min(255, (num>>16)+amt));
    const g = Math.max(0, Math.min(255, ((num>>8)&0x00FF)+amt));
    const b = Math.max(0, Math.min(255, (num&0x0000FF)+amt));
    return '#'+((r<<16)|(g<<8)|b).toString(16).padStart(6,'0');
  }

  function roundRect2(x,y,w,h,r) {
    ctx.beginPath();
    ctx.moveTo(x+r,y); ctx.lineTo(x+w-r,y); ctx.arcTo(x+w,y,x+w,y+r,r);
    ctx.lineTo(x+w,y+h-r); ctx.arcTo(x+w,y+h,x+w-r,y+h,r);
    ctx.lineTo(x+r,y+h); ctx.arcTo(x,y+h,x,y+h-r,r);
    ctx.lineTo(x,y+r); ctx.arcTo(x,y,x+r,y,r); ctx.closePath();
  }

  // ── Unit tooltip on mouse hover ─────────────────────────────
  let hoveredUnit = null;
  let tooltipX = 0, tooltipY = 0;

  function updateTooltip(mouseX, mouseY) {
    hoveredUnit = null;
    if (mouseX < GRID_X || mouseX >= GRID_X + GRID_COLS*CELL) return;
    if (mouseY < GRID_Y || mouseY >= GRID_Y + GRID_ROWS*CELL) return;
    const col = Math.floor((mouseX - GRID_X) / CELL);
    const row = Math.floor((mouseY - GRID_Y) / CELL);
    const u = getUnitAt(col, row);
    if (u && !u.dead) {
      hoveredUnit = u;
      tooltipX = mouseX;
      tooltipY = mouseY;
    }
  }

  function drawTooltip() {
    if (!hoveredUnit) return;
    const u = hoveredUnit;
    const scale = INPUT.isTouch() ? 1.55 : 1;
    const tw = 158 * scale, th = 130 * scale;
    let tx = tooltipX + 14;
    let ty = tooltipY - th - 8;
    if (tx + tw > 900) tx = tooltipX - tw - 4;
    if (ty < 0) ty = tooltipY + 20;

    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);
    tx = ty = 0;

    // Background
    ctx.fillStyle = 'rgba(4,3,14,0.96)';
    roundRect2(tx, ty, 158, 130, 4); ctx.fill();
    ctx.strokeStyle = u.isPlayer ? '#4477aa' : '#aa4444'; ctx.lineWidth=1;
    roundRect2(tx, ty, 158, 130, 4); ctx.stroke();

    // Name header
    ctx.fillStyle = u.color; ctx.font = 'bold 12px Georgia';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(u.name, tx+8, ty+6);
    ctx.fillStyle = '#666'; ctx.font = '10px Georgia';
    if (u.wounded) UI.drawWoundBadge(tx+51,ty+26,81);
    else ctx.fillText(u.isPlayer ? (u.class||'Player') : (u.intent?.label || 'Enemy'), tx+8, ty+20);

    // Stats
    ctx.fillStyle = '#aabbcc'; ctx.font = '10px Georgia';
    const stats = [
      [`HP: ${u.hp}/${u.maxHp}`, `ATK: ${u.atk}`],
      [`MP: ${u.mp}/${u.maxMp||0}`, `DEF: ${u.def}`],
      [`SPD: ${u.spd}`, `MAG: ${u.mag}`],
      [`MOV: ${u.move||3}`, `LCK: ${u.luck||0}`],
    ];
    for (let row2=0; row2<stats.length; row2++) {
      const [left, right] = stats[row2];
      ctx.fillStyle = '#99aacc';
      ctx.fillText(left, tx+8, ty+36+row2*14);
      ctx.fillText(right, tx+88, ty+36+row2*14);
    }

    // Status effects
    const seNames = (u.statusEffects||[]).map(e=>e.type).join(', ');
    if (seNames) {
      ctx.fillStyle = '#ffaa44'; ctx.font = '10px Georgia';
      ctx.fillText(`Status: ${seNames}`, tx+8, ty+96);
    }

    // Terrain bonus if on special terrain
    const tt = getTerrainAt(u.col, u.row);
    if (tt !== 'normal') {
      const tDesc = { elevated:'Elevated: +15% ATK', water:'Water: -1 MOV', forest:'Forest: +20% EVA', ruins:'Ruins: +15% MAG' };
      ctx.fillStyle = '#88ccaa'; ctx.font = '9px Georgia';
      ctx.fillText(tDesc[tt] || tt, tx+8, ty+110);
    }
    ctx.restore();
  }

  function drawDefeatOverlay() {
    ctx.fillStyle='rgba(0,0,0,0.65)'; ctx.fillRect(0,0,900,620);
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillStyle='#cc2222'; ctx.font='bold 52px Georgia';
    ctx.shadowColor='#ff0000'; ctx.shadowBlur=40;
    ctx.fillText(sparEncounter ? 'BOUT ENDED' : 'DEFEATED', 450, 260);
    ctx.shadowBlur=0;
    ctx.fillStyle='#ffffff'; ctx.font='18px Georgia';
    ctx.fillText(canRetreat ? 'Tap or press Enter to return' :
      INPUT.isTouch() ? 'Tap or press Enter to retry' : 'Press Space / Enter to retry', 450, 324);
    ctx.textAlign='left'; ctx.textBaseline='top';
  }

  return {
    startBattle,
    canQuickSave, canQuickLoad, quickSave, quickLoad, predictEnemyIntent,
    getTacticalState: () => ({
      phase, units: units.map(u => ({ ...u })), currentUnitIdx,
      moveCells: moveHighlight, targetCells: targetHighlight,
      inventory: { ...battleInventory }, battleTurnCount,
    }),
    update,
    draw,
    getPhase: () => phase,
    isVarethPowerAccepted: () => varethPowerAccepted,
  };
})();
