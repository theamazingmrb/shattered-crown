// ============================================================
// sprites.js — Kenney asset integration (all CC0)
//   Tiny Dungeon: world terrain + character sprites
//   UI Pack RPG Expansion: panels + item slot icons
// ============================================================

const SPRITES = (() => {

  // ── Tiny Dungeon packed tilemap (16×16, 12 cols) ─────────
  const SRC_SIZE = 16;
  const COLS     = 12;
  const tdImg    = new Image();
  let   tdReady  = false;
  tdImg.onload   = () => { tdReady = true; };
  tdImg.src      = 'assets/Tilemap/tilemap_packed.png';

  // ── Kenney Roguelike/RPG pack (16×16 tiles, 1px margin → 17px step) ──
  const RL_STEP  = 17;
  const RL_SRC   = 16;
  const rlImg    = new Image();
  let   rlReady  = false;
  rlImg.onload   = () => { rlReady = true; };
  rlImg.src      = 'assets/roguelike-rpg/Spritesheet/roguelikeSheet_transparent.png';

  function rlBlit(ctx, col, row, dx, dy, dw, dh) {
    if (!rlReady) return false;
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(rlImg, col * RL_STEP, row * RL_STEP, RL_SRC, RL_SRC, dx, dy, dw, dh);
    ctx.imageSmoothingEnabled = prev;
    return true;
  }

  // World tile type → roguelike sheet [col, row]
  // Only tiles whose procedural overlay is additive (transparent details on top)
  const RL_TERRAIN_MAP = {
    1: [5, 0],   // grass — bright green base
    2: [5, 0],   // forest — same green base; procedural trees draw on top
  };

  function blit(ctx, idx, dx, dy, dw, dh) {
    if (!tdReady) return false;
    const col  = idx % COLS;
    const row  = Math.floor(idx / COLS);
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tdImg, col * SRC_SIZE, row * SRC_SIZE, SRC_SIZE, SRC_SIZE, dx, dy, dw, dh);
    ctx.imageSmoothingEnabled = prev;
    return true;
  }

  // World tile type → tilemap index (null = keep fully procedural)
  const TERRAIN_MAP = {
    4:  48,   // dirt path — sandy tan floor
    7:  24,   // ruins     — rough stone floor
    8:  36,   // vault     — grey stone floor
  };

  // World map NPC sprite pool (84 = player; 85–98 = NPCs)
  const NPC_POOL = [85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98];

  // Battle sprite type → tilemap index
  const BATTLE_MAP = {
    knight:  87,   // blue armoured warrior  (Kael)
    rogue:   93,   // hooded figure          (Lyra)
    mage:    84,   // purple mage            (Theron)
    healer:  88,   // brown healer           (Sera)
    bandit:  86,   // red enemy
    spirit: 121,   // white ghost / wraith
    boss:    91,   // dark red boss
    vareth:  97,   // dark purple (Vareth)
    enemy:   90,   // generic enemy
  };

  // ── UI Pack RPG Expansion images ─────────────────────────
  function loadImg(src) {
    const img  = new Image();
    let   rdy  = false;
    img.onload = () => { rdy = true; };
    img.src    = src;
    return { img, isReady: () => rdy };
  }

  const panelBrown = loadImg('assets/ui-rpg/PNG/panel_brown.png');
  const panelBeige = loadImg('assets/ui-rpg/PNG/panel_beige.png');
  const iconSword  = loadImg('assets/ui-rpg/PNG/cursorSword_gold.png');
  const iconArmor  = loadImg('assets/ui-rpg/PNG/cursorGauntlet_bronze.png');
  const iconRing   = loadImg('assets/ui-rpg/PNG/iconCircle_brown.png');

  // 9-slice panel: corners stay fixed, middle stretches to any size
  function draw9Slice(ctx, res, dx, dy, dw, dh, b) {
    if (!res.isReady()) return false;
    const i = res.img;
    const sw = i.naturalWidth, sh = i.naturalHeight;
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(i,    0,    0,  b,      b,      dx,       dy,       b,      b     );
    ctx.drawImage(i,    b,    0,  sw-2*b, b,      dx+b,     dy,       dw-2*b, b     );
    ctx.drawImage(i, sw-b,    0,  b,      b,      dx+dw-b,  dy,       b,      b     );
    ctx.drawImage(i,    0,    b,  b,      sh-2*b, dx,       dy+b,     b,      dh-2*b);
    ctx.drawImage(i,    b,    b,  sw-2*b, sh-2*b, dx+b,     dy+b,     dw-2*b, dh-2*b);
    ctx.drawImage(i, sw-b,    b,  b,      sh-2*b, dx+dw-b,  dy+b,     b,      dh-2*b);
    ctx.drawImage(i,    0, sh-b,  b,      b,      dx,       dy+dh-b,  b,      b     );
    ctx.drawImage(i,    b, sh-b,  sw-2*b, b,      dx+b,     dy+dh-b,  dw-2*b, b     );
    ctx.drawImage(i, sw-b, sh-b,  b,      b,      dx+dw-b,  dy+dh-b,  b,      b     );
    ctx.imageSmoothingEnabled = prev;
    return true;
  }

  function layer(width, height, paint, scale = 2) {
    const surface = document.createElement('canvas');
    surface.width = width * scale;
    surface.height = height * scale;
    const ink = surface.getContext('2d');
    ink.scale(scale, scale);
    paint(ink);
    return surface;
  }

  function polygon(ink, points, fill, stroke) {
    ink.beginPath();
    ink.moveTo(...points[0]);
    for (const point of points.slice(1)) ink.lineTo(...point);
    ink.closePath();
    ink.fillStyle = fill;
    ink.fill();
    if (stroke) { ink.strokeStyle = stroke; ink.stroke(); }
  }

  function halo(ink, x, y, radius, color) {
    const light = ink.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, color);
    light.addColorStop(1, 'transparent');
    ink.fillStyle = light;
    ink.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  function randomFrom(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function flagstones(ink, x, y, size, random, colors) {
    ink.fillStyle = colors[0];
    ink.fillRect(x, y, size, size);
    const step = size / 4;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 3; col++) {
        const left = Math.max(0, (col - (row % 2) * 0.5) * size / 2);
        const right = Math.min(size, (col + 1 - (row % 2) * 0.5) * size / 2);
        if (left >= right) continue;
        const top = y + row * step + 0.6;
        const fill = ink.createLinearGradient(0, top, 0, top + step);
        fill.addColorStop(0, colors[1 + Math.floor(random() * (colors.length - 1))]);
        fill.addColorStop(1, colors[0]);
        polygon(ink, [[x+left+0.7,top+2],[x+left+2,top],[x+right-2,top],[x+right-0.7,top+2],
          [x+right-1,top+step-1],[x+left+1,top+step-1]], fill);
        ink.fillStyle = '#ffddab21';
        ink.fillRect(x+left+2, top+0.5, Math.max(0, right-left-4), 0.8);
      }
    }
  }

  const STONE = {
    village: ['#332723', '#75604c', '#876955', '#535441'],
    town: ['#282528', '#756353', '#66665b', '#6e574d'],
    selvara: ['#28272d', '#8f6b55', '#746254', '#565b59'],
    selvara_night: ['#22243c', '#565781', '#48576c', '#575064'],
    undercity: ['#242132', '#4d4263', '#495363', '#3d4c50'],
    castle_hall: ['#272736', '#646783', '#5b6177', '#515067'],
    throne_room: ['#311f2b', '#755361', '#635661', '#6f4f52'],
    vault_cracking: ['#251c38', '#5f437b', '#5a3e70', '#41365d'],
    vault_final: ['#19172d', '#583981', '#4d3880', '#36315c'],
  };

  function grasses(ink, x, y, size, random, count) {
    for (let i = 0; i < count; i++) {
      const gx = x + random() * size, gy = y + random() * size;
      const height = size * (0.05 + random() * 0.1);
      ink.strokeStyle = ['#152f22', '#629052', '#466f47', '#98a35c'][i % 4];
      ink.lineWidth = 0.65;
      ink.beginPath();
      ink.moveTo(gx, gy);
      ink.quadraticCurveTo(gx-1, gy-height*0.7, gx-height*0.45, gy-height);
      ink.moveTo(gx, gy);
      ink.lineTo(gx+height*0.45, gy-height*0.65);
      ink.stroke();
      if (i % 9 === 0) {
        ink.fillStyle = i % 2 ? '#e5cc87' : '#d2a5e8';
        ink.fillRect(gx-2, gy-height-1, 2, 2);
      }
    }
  }

  function rune(ink, x, y, r, color) {
    ink.strokeStyle = color;
    ink.lineWidth = 0.85;
    ink.beginPath();
    ink.arc(x, y, r, 0, Math.PI * 2);
    ink.moveTo(x+r*0.73, y);
    ink.arc(x, y, r*0.73, 0, Math.PI * 2);
    for (let i = 0; i < 8; i++) {
      const angle = Math.PI * i / 4;
      ink.moveTo(x+r*Math.cos(angle), y+r*Math.sin(angle));
      ink.lineTo(x+(r+3)*Math.cos(angle), y+(r+3)*Math.sin(angle));
    }
    ink.stroke();
    polygon(ink, [[x,y-r*0.58],[x+r*0.45,y],[x,y+r*0.58],[x-r*0.45,y]], '#ffffff12', color);
  }

  function paintBattleTile(ink, biome, type, x, y, size, seed) {
    const random = randomFrom(seed + 918);
    const colors = STONE[biome] || STONE.village;
    const grass = type === 'forest' || (type === 'normal' && biome === 'forest');
    ink.save();
    ink.beginPath();
    ink.rect(x, y, size, size);
    ink.clip();
    if (type === 'water' || grass) {
      const base = ink.createLinearGradient(x, y, x+size, y+size);
      base.addColorStop(0, grass ? '#415d42' : '#28627a');
      base.addColorStop(0.65, grass ? '#203b34' : '#153d58');
      base.addColorStop(1, grass ? '#182f2c' : '#102a40');
      ink.fillStyle = base; ink.fillRect(x,y,size,size);
      if (grass) grasses(ink, x, y, size, random, type === 'forest' ? 23 : 14);
    } else if (biome === 'village' && type === 'normal' && seed % 4 === 0) {
      ink.fillStyle = '#392721'; ink.fillRect(x,y,size,size);
      for (let i = 0; i < 6; i++) {
        const top = y + i * size / 6;
        ink.fillStyle = i % 2 ? '#79563c' : '#66503e';
        ink.fillRect(x+1, top+1, size-2, size/6-1.5);
        ink.fillStyle = '#d2a67450';
        ink.fillRect(x+2, top+2, size-4, 1);
        for (let j = 0; j < 7; j++) {
          ink.fillStyle = j % 2 ? '#d2a67434' : '#281b1b50';
          ink.fillRect(x+random()*size, top+2+random()*5, random()*13+3, 0.75);
        }
      }
    } else {
      flagstones(ink, x, y, size, random, colors);
      if (type === 'ruins' || biome.startsWith('vault')) {
        halo(ink, x+size/2, y+size/2, size*0.48, '#995dff54');
        rune(ink, x+size/2, y+size/2, size*0.25, '#bf94fbb5');
      }
      if (type === 'elevated') {
        polygon(ink, [[x+2,y+size-12],[x+size-9,y+size-12],[x+size-3,y+size-4],[x+7,y+size-3]], '#251e24', '#b68c574f');
        ink.fillStyle = '#f0ce7d66'; ink.fillRect(x+3,y+size-13,size-12,1.5);
        ink.strokeStyle = '#f9cf81'; ink.lineWidth = 1.25;
        for (let off = 0; off < 8; off += 4) {
          ink.beginPath();
          ink.moveTo(x+size-15,y+10+off); ink.lineTo(x+size-11,y+6+off); ink.lineTo(x+size-7,y+10+off);
          ink.stroke();
        }
      } else if (seed % 3 === 0) {
        grasses(ink, x, y+size*0.65, size*0.35, random, 9);
      }
    }
    for (let i = 0; i < 85; i++) {
      ink.fillStyle = i % 3 ? '#00000021' : '#ffeac52b';
      ink.fillRect(x+random()*size, y+random()*size, random()*2+0.5, 0.55+random());
    }
    ink.strokeStyle = '#ffda8455';
    ink.lineWidth = 0.8;
    ink.strokeRect(x+0.45,y+0.45,size-0.9,size-0.9);
    ink.restore();
  }

  function waterShine(ink, x, y, size, t) {
    for (let i = 0; i < 3; i++) {
      const phase = t*1.8+i*2+x*0.03+y*0.05;
      const sx = x+size*(0.36+0.16*Math.sin(phase));
      const sy = y+size*(0.24+i*0.25);
      ink.strokeStyle = i === 1 ? '#b6edff9a' : '#7bbce768';
      ink.lineWidth = i === 1 ? 1.15 : 0.65;
      ink.beginPath();
      ink.moveTo(sx-size*0.13,sy);
      ink.quadraticCurveTo(sx+size*0.05, sy-2*Math.cos(phase), sx+size*0.29, sy);
      ink.stroke();
    }
  }

  const HEROES = {
    kael: { cloth:'#234984', trim:'#bedcff', hair:'#322c39', skin:'#dda27e', gear:'#a9e5ff' },
    lyra: { cloth:'#634375', trim:'#d7a5ed', hair:'#261c38', skin:'#b47e75', gear:'#f1caff' },
    theron: { cloth:'#87404c', trim:'#ffd2a0', hair:'#5e494d', skin:'#cc9376', gear:'#ffc17e' },
    sera: { cloth:'#307477', trim:'#c0ffed', hair:'#e5bf85', skin:'#e3ae88', gear:'#a9fff1' },
  };

  const heroArt = new Map();
  function drawHero(ink, key, x, y, size, left) {
    const palette = HEROES[key] || HEROES.kael;
    if (!heroArt.has(key)) {
      heroArt.set(key, layer(64,64, art => {
        art.translate(32,32);
        art.lineWidth = 2.2;
        art.lineJoin = 'round';
        const edge = '#0a0e19';
        const cloak = art.createLinearGradient(-14,0,16,16);
        cloak.addColorStop(0,palette.cloth); cloak.addColorStop(1,'#151626');
        polygon(art,[[-9,-6],[-14,0],[-20,22],[-10,19],[1,22],[13,18],[10,-7]],cloak,edge);
        polygon(art,[[-9,7],[8,7],[8,23],[2,23],[1,15],[-2,15],[-4,23],[-11,23]],'#25273a',edge);
        const armor = art.createLinearGradient(-8,-7,10,13);
        armor.addColorStop(0,palette.trim); armor.addColorStop(0.3,palette.cloth); armor.addColorStop(1,'#272236');
        polygon(art,[[-11,-9],[-16,-3],[-13,5],[-8,3],[-7,13],[7,14],[11,4],[15,2],[14,-5],[8,-9]],armor,edge);
        polygon(art,[[-9,7],[8,8],[7,12],[-8,11]],'#372035',edge);
        art.fillStyle = palette.trim; art.fillRect(-1,8,4,3);
        polygon(art,[[-8,-19],[-1,-24],[7,-22],[11,-17],[10,-9],[4,-5],[-4,-7],[-9,-12]],palette.skin,edge);
        polygon(art,[[-11,-9],[-13,-17],[-8,-25],[1,-27],[8,-23],[12,-18],[10,-15],[3,-19],[-3,-15],[-6,-8]],palette.hair,edge);
        art.fillStyle = '#111827'; art.fillRect(4,-15,5,2);
        art.fillStyle = palette.trim; art.fillRect(6,-15,1.5,1);
        art.lineWidth = 1.25;
        if (key === 'sera') {
          polygon(art,[[15,20],[17,-15],[20,-15],[18,21]],'#c7a56d',edge);
          polygon(art,[[18,-28],[25,-19],[19,-11],[13,-18]],palette.gear,edge);
          polygon(art,[[18,-26],[21,-19],[18,-14]],'#f8fff4');
          polygon(art,[[-5,-21],[2,-19],[8,-22],[5,-17],[-1,-17]],'#ffe6a5',edge);
        } else if (key === 'lyra') {
          polygon(art,[[-11,-8],[-14,-17],[-10,-25],[0,-28],[9,-23],[12,-18],[0,-20],[-7,-15],[-6,-7]],palette.cloth,edge);
          polygon(art,[[12,9],[18,-6],[20,-13],[22,-8],[20,0],[15,11]],palette.gear,edge);
          polygon(art,[[-12,10],[-20,15],[-24,12],[-15,7]],palette.gear,edge);
        } else {
          polygon(art,[[13,7],[20,-20],[26,-26],[24,-15],[16,8]],palette.gear,edge);
          polygon(art,[[16,0],[22,-20],[25,-25],[20,-11]],'#fff9e7');
          polygon(art,[[11,3],[21,6],[20,9],[10,6]],'#ffd28a',edge);
          if (key === 'theron') {
            polygon(art,[[-22,-3],[-11,-9],[-4,-2],[-5,12],[-14,19],[-22,11]],'#643441',edge);
            polygon(art,[[-19,-2],[-11,-5],[-8,0],[-9,10],[-14,15],[-19,9]],'#c18b69','#ffdda5');
            polygon(art,[[-13,-1],[-10,4],[-14,10],[-17,4]],'#53334b');
          }
        }
      }));
    }
    ink.save();
    ink.translate(x,y);
    if (left) ink.scale(-1,1);
    ink.drawImage(heroArt.get(key),-size/2,-size/2,size,size);
    ink.restore();
  }

  function vista(ink, width, height, palette, horizon = 0.72, stars = 110) {
    const random = randomFrom(418);
    const base = height * horizon;
    const sky = ink.createLinearGradient(0,0,0,height);
    sky.addColorStop(0,palette[0]); sky.addColorStop(horizon,palette[1]); sky.addColorStop(1,palette[2]);
    ink.fillStyle = sky; ink.fillRect(0,0,width,height);
    halo(ink,width*0.60,base*0.66,height*0.62,palette[3]);
    halo(ink,width*0.24,base*0.36,height*0.5,palette[4]);
    for (let i = 0; i < stars; i++) {
      const x = random()*width, y = random()*base;
      ink.fillStyle = i % 8 === 0 ? '#fff0d9db' : '#cad3ec6e';
      ink.fillRect(x,y,i % 8 === 0 ? 1.8 : 0.85,i % 8 === 0 ? 1.8 : 0.85);
    }
    const moonX = width*0.79, moonY = base*0.25, moonR = Math.max(11, height*0.086);
    halo(ink,moonX,moonY,moonR*3,'#ffcf9a69');
    ink.beginPath();
    ink.arc(moonX,moonY,moonR,-1.14,1.61,true);
    ink.bezierCurveTo(moonX-moonR*0.75,moonY+moonR*0.32,moonX-moonR*0.44,moonY-moonR*0.61,moonX+moonR*0.42,moonY-moonR*0.91);
    ink.fillStyle = '#ffe2b7'; ink.fill();
    for (let ridge = 0; ridge < 3; ridge++) {
      const points = [[0,height]];
      for (let i = 0; i <= 20; i++) {
        points.push([i*width/20, base + ridge*height*0.10 - random()*height*(0.14-ridge*0.022)]);
      }
      points.push([width,height]);
      polygon(ink, points, ['#52465e','#343047','#1c2031'][ridge]);
    }
    const keep = width*0.75;
    const ground = base+height*0.10;
    const unit = height*0.058;
    ink.fillStyle = '#151528';
    ink.fillRect(keep-unit*3.7,ground-unit*1.7,unit*7.6,unit*2.2);
    for (let tower = -3; tower <= 3; tower++) {
      const x = keep+tower*unit*1.15;
      const top = ground-unit*(1.8+random()*2+(tower===0 ? 2 : 0));
      polygon(ink, [[x-unit*0.43,ground],[x-unit*0.48,top],[x-unit*0.62,top-unit*0.2],
        [x-unit*0.19,top-unit*(tower===0 ? 0.9 : 0.55)],[x+unit*0.09,top-unit*0.31],
        [x+unit*0.48,top-unit*0.68],[x+unit*0.52,ground]],'#151528');
      ink.fillStyle = '#f6bd736d'; ink.fillRect(x,top+unit*0.64,unit*0.08,unit*0.39);
    }
    ink.lineWidth = Math.max(2,unit*0.21);
    ink.strokeStyle = '#151528';
    for (let i = 0; i < 4; i++) {
      const x = keep-unit*(4.4+i*1.35);
      ink.beginPath();
      ink.moveTo(x-unit*0.5,ground);
      ink.lineTo(x-unit*0.5,ground-unit);
      ink.arc(x,ground-unit,unit*0.5,Math.PI,Math.PI*2);
      ink.lineTo(x+unit*0.5,ground);
      ink.stroke();
    }
  }

  return {
    layer, polygon, halo, randomFrom, flagstones, grasses, rune,
    paintBattleTile, waterShine, drawHero, vista,

    // ── World map ───────────────────────────────────────────

    terrain(ctx, tileType, x, y, size) {
      // Roguelike/RPG pack base (grass, forest floor)
      const rl = RL_TERRAIN_MAP[tileType];
      if (rl) return rlBlit(ctx, rl[0], rl[1], x, y, size, size);
      // Tiny Dungeon fallback (path, ruins, vault)
      const idx = TERRAIN_MAP[tileType];
      return idx != null && blit(ctx, idx, x, y, size, size);
    },

    player(ctx, x, y, size) {
      return blit(ctx, 84, x, y, size, size);
    },

    npc(ctx, npcObj, x, y, size) {
      const hash = ((npcObj.tx * 7 + npcObj.ty * 13) >>> 0) % NPC_POOL.length;
      if (!tdReady) return false;
      ctx.save();
      ctx.shadowColor = '#080b12';
      ctx.shadowBlur = 1.5;
      ctx.shadowOffsetY = 1;
      const drawn = blit(ctx, NPC_POOL[hash], x, y, size, size);
      ctx.restore();
      return drawn;
    },

    // ── Battle ──────────────────────────────────────────────

    // Draw battle character sprite (cx/cy = centre, r = radius)
    battle(ctx, spriteType, cx, cy, r) {
      const idx = BATTLE_MAP[spriteType] ?? BATTLE_MAP.enemy;
      return blit(ctx, idx, cx - r, cy - r, r * 2, r * 2);
    },

    // ── UI ──────────────────────────────────────────────────

    // Draw a Kenney panel border with a dark centre for text readability.
    // type: 'brown' | 'beige'   border: corner size in px (default 20)
    drawPanel(ctx, type, x, y, w, h, border) {
      const b     = border ?? 20;
      const panel = type === 'beige' ? panelBeige : panelBrown;
      if (!draw9Slice(ctx, panel, x, y, w, h, b)) return false;
      // Dark overlay on centre so game text stays readable
      ctx.fillStyle = 'rgba(6,4,14,0.90)';
      ctx.fillRect(x + b, y + b, w - 2 * b, h - 2 * b);
      return true;
    },

    // Draw an item-slot icon.  slot: 'weapon' | 'armor' | 'accessory'
    drawItemIcon(ctx, slot, x, y, size) {
      const map = { weapon: iconSword, armor: iconArmor, accessory: iconRing };
      const res = map[slot];
      if (!res || !res.isReady()) return false;
      const i    = res.img;
      const prev = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(i, 0, 0, i.naturalWidth, i.naturalHeight, x, y, size, size);
      ctx.imageSmoothingEnabled = prev;
      return true;
    },
  };
})();
