// ============================================================
// ui.js  —  All UI rendering: dialogue, portraits, title,
//           menus, HUD, equipment, ending, banners, particles
// ============================================================

const UI = (() => {
  const canvas = document.getElementById('game-canvas');
  const ctx    = canvas.getContext('2d');
  const W = 900, H = 620;

  // ── Particle system ─────────────────────────────────────────
  let particles = [];

  function spawnParticles(x, y, type, count) {
    const configs = {
      heal:     { colors:['#44ff88','#88ffaa','#22cc66','#aaffcc'], vy:-2.5, spread:1.5, size:4, life:900 },
      fire:     { colors:['#ff8800','#ff4400','#ffcc00','#ff6600'], vy:-1.5, spread:3,   size:5, life:700 },
      ice:      { colors:['#88ccff','#4488ff','#aaddff','#cceeFF'], vy:-1,   spread:2.5, size:4, life:800 },
      death:    { colors:['#888888','#555555','#aaaaaa','#333333'], vy:-1,   spread:3,   size:4, life:800 },
      levelup:  { colors:['#ffdd00','#ffaa00','#ffffff','#ffff88'], vy:-3,   spread:2,   size:5, life:1200 },
      victory:  { colors:['#ffdd00','#ff8800','#ffffff','#ff44aa','#44ffdd'], vy:-2, spread:5, size:5, life:1500 },
      magic:    { colors:['#aa44ff','#8833cc','#ff88ff','#cc66ff'], vy:-2,   spread:2,   size:4, life:700 },
      void:     { colors:['#4444aa','#224488','#8844cc','#6633bb'], vy:-1.5, spread:3,   size:5, life:900 },
      // New types
      holy:     { colors:['#ffffaa','#ffeecc','#ffffff','#ffd700'], vy:-3,   spread:2,   size:4, life:1000 },
      lightning:{ colors:['#ffffff','#ddddff','#aaaaff','#ccccff'], vy:-4,   spread:1,   size:3, life:400 },
      shard:    { colors:['#8888ff','#6644ff','#4422cc','#aa88ff'], vy:-2,   spread:4,   size:4, life:1100 },
      explosion:{ colors:['#ff6600','#ff8800','#ffaa00','#ff3300','#fff'], vy:-0.5, spread:6, size:6, life:600 },
      smoke:    { colors:['#888888','#999999','#777777','#aaaaaa'], vy:-0.8, spread:2,   size:6, life:1200 },
      blood:    { colors:['#cc0000','#880000','#aa0000','#dd2200'], vy:-1,   spread:2,   size:4, life:700 },
      spark:    { colors:['#ffdd00','#ffaa00','#ffffff','#ffcc44'], vy:-2.5, spread:4,   size:2, life:500 },
      rune:     { colors:['#8844ff','#aa66ff','#cc88ff','#6622cc'], vy:-1.5, spread:1.5, size:3, life:1300 },
    };
    const cfg = configs[type] || configs.magic;
    for (let i = 0; i < count; i++) {
      particles.push({
        x, y,
        vx: (Math.random()-0.5) * cfg.spread * 2,
        vy: cfg.vy + (Math.random()-0.5),
        color: cfg.colors[Math.floor(Math.random() * cfg.colors.length)],
        size: cfg.size * (0.6 + Math.random() * 0.8),
        life: cfg.life, maxLife: cfg.life,
        spin: (Math.random()-0.5) * 0.3,
        glow: type === 'holy' || type === 'rune' || type === 'shard',
      });
    }
  }

  function updateParticles(dt) {
    particles = particles.filter(p => {
      p.life -= dt;
      p.x += p.vx * (dt / 16);
      p.y += p.vy * (dt / 16);
      p.vx *= 0.98;
      p.vy += 0.04;
      return p.life > 0;
    });
  }

  function drawParticles() {
    for (const p of particles) {
      const alpha = p.life / p.maxLife;
      ctx.globalAlpha = alpha;
      if (p.glow) {
        ctx.shadowColor = p.color;
        ctx.shadowBlur  = p.size * 3 * alpha;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI*2);
      ctx.fillStyle = p.color;
      ctx.fill();
      if (p.glow) { ctx.shadowBlur = 0; }
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur  = 0;
  }

  // ── Projectiles ─────────────────────────────────────────────
  // Decorative bolts that travel from a caster to a target for ranged /
  // non-adjacent attacks, so a hit reads as "it came from over there"
  // instead of a bare damage number. Purely visual; damage is applied
  // instantly by battle.js — the bolt is a fast lead-in and an onArrive
  // callback lands the impact burst in sync.
  let projectiles = [];

  // Per-element look. Falls back to `arcane` for untyped magic, `blade` melee.
  const PROJECTILE_STYLES = {
    fire:      { core:'#ffcc44', edge:'#ff5500', size:5, trail:'fire',      glow:true,  shape:'orb'  },
    ice:       { core:'#cceeff', edge:'#4488ff', size:5, trail:'ice',       glow:true,  shape:'shard'},
    lightning: { core:'#ffffff', edge:'#aaaaff', size:3, trail:'lightning', glow:true,  shape:'bolt' },
    light:     { core:'#ffffff', edge:'#ffdd44', size:5, trail:'holy',      glow:true,  shape:'orb'  },
    holy:      { core:'#ffffff', edge:'#ffdd44', size:5, trail:'holy',      glow:true,  shape:'orb'  },
    dark:      { core:'#cc88ff', edge:'#331166', size:5, trail:'void',      glow:true,  shape:'orb'  },
    void:      { core:'#cc88ff', edge:'#331166', size:5, trail:'void',      glow:true,  shape:'orb'  },
    arcane:    { core:'#ffaaff', edge:'#aa44ff', size:4, trail:'magic',     glow:true,  shape:'orb'  },
    blade:     { core:'#ffeecc', edge:'#cc9955', size:3, trail:null,        glow:false, shape:'streak'},
  };

  // sx,sy → tx,ty in canvas px. `style` is an element/style key above.
  // onArrive() fires once when the bolt lands.
  function spawnProjectile(sx, sy, tx, ty, style, onArrive) {
    const cfg = PROJECTILE_STYLES[style] || PROJECTILE_STYLES.arcane;
    const dx = tx - sx, dy = ty - sy;
    const dist = Math.hypot(dx, dy) || 1;
    // Speed scales gently with distance so long shots don't crawl and short
    // ones don't teleport; clamp travel to a snappy 120–260ms.
    const dur = Math.max(120, Math.min(260, dist * 0.9));
    projectiles.push({
      x:sx, y:sy, sx, sy, tx, ty,
      ang: Math.atan2(dy, dx),
      t:0, dur, cfg, style,
      onArrive: onArrive || null,
      arrived:false,
    });
  }

  function updateProjectiles(dt) {
    projectiles = projectiles.filter(p => {
      p.t += dt;
      const k = Math.min(1, p.t / p.dur);
      p.x = p.sx + (p.tx - p.sx) * k;
      p.y = p.sy + (p.ty - p.sy) * k;
      // Emit a short trail as it flies.
      if (p.cfg.trail && Math.random() < 0.6) spawnParticles(p.x, p.y, p.cfg.trail, 1);
      if (k >= 1 && !p.arrived) {
        p.arrived = true;
        if (p.onArrive) p.onArrive();
        return false;
      }
      return k < 1;
    });
  }

  function drawProjectiles() {
    for (const p of projectiles) {
      const { cfg } = p;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.ang);
      if (cfg.glow) { ctx.shadowColor = cfg.edge; ctx.shadowBlur = cfg.size * 3; }
      if (cfg.shape === 'streak' || cfg.shape === 'bolt') {
        // Elongated along travel direction.
        const len = cfg.size * (cfg.shape === 'bolt' ? 5 : 4);
        const grad = ctx.createLinearGradient(-len, 0, cfg.size, 0);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, cfg.edge);
        ctx.strokeStyle = grad; ctx.lineWidth = cfg.size; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-len, 0); ctx.lineTo(0, 0); ctx.stroke();
        ctx.fillStyle = cfg.core;
        ctx.beginPath(); ctx.arc(0, 0, cfg.size * 0.6, 0, Math.PI*2); ctx.fill();
      } else if (cfg.shape === 'shard') {
        ctx.fillStyle = cfg.edge;
        ctx.beginPath();
        ctx.moveTo(cfg.size*1.4,0); ctx.lineTo(0,cfg.size); ctx.lineTo(-cfg.size,0); ctx.lineTo(0,-cfg.size);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = cfg.core;
        ctx.beginPath(); ctx.arc(0,0,cfg.size*0.5,0,Math.PI*2); ctx.fill();
      } else { // orb
        const grad = ctx.createRadialGradient(0,0,0, 0,0,cfg.size*1.4);
        grad.addColorStop(0, cfg.core);
        grad.addColorStop(1, cfg.edge);
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(0,0,cfg.size*1.4,0,Math.PI*2); ctx.fill();
      }
      ctx.restore();
    }
    ctx.shadowBlur = 0;
  }

  function clearProjectiles() { projectiles = []; }

  // ── Screen shake ─────────────────────────────────────────────
  let shakeFrames = 0, shakeAmt = 0;
  let shakeX = 0, shakeY = 0;
  let shakeDirX = 0, shakeDirY = 0;

  function screenShake(frames, amt, dx = 0, dy = 0) {
    const length = Math.hypot(dx,dy) || 1;
    shakeDirX = dx/length;
    shakeDirY = dy/length;
    shakeFrames = frames;
    shakeAmt    = amt;
  }

  function updateShake() {
    if (shakeFrames > 0) {
      shakeFrames--;
      shakeX = (Math.random()-0.5) * shakeAmt * 2;
      shakeY = (Math.random()-0.5) * shakeAmt * 2;
      const kick = (shakeFrames % 2 ? 1 : -0.5) * shakeAmt * 1.6;
      shakeX += shakeDirX*kick; shakeY += shakeDirY*kick;
    } else {
      shakeX = 0; shakeY = 0;
    }
  }

  function applyShake() {
    if (shakeX !== 0 || shakeY !== 0) ctx.translate(shakeX, shakeY);
  }

  // ── Portrait drawing ─────────────────────────────────────────
  const portraitArt = new Map();

  function drawPortrait(key, cx, cy, radius = 28) {
    if (!portraitArt.has(key)) {
      portraitArt.set(key, SPRITES.layer(128,128,ink => drawPortraitArt(ink,key,64,64,58)));
    }
    const size = radius*2.20;
    ctx.drawImage(portraitArt.get(key),cx-size/2,cy-size/2,size,size);
  }

  function drawPortraitArt(ctx, key, cx, cy, radius) {
    const r = radius || 28;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI*2);
    ctx.clip();

    const portraits = {
      kael: () => {
        // Background (blue)
        ctx.fillStyle = '#1a2e5a'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Hair — spiky dark
        ctx.fillStyle = '#1a1008';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.2, r*0.75, r*0.65, 0, 0, Math.PI*2); ctx.fill();
        // Spikes
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath();
          ctx.moveTo(cx + i*r*0.18, cy - r*0.6);
          ctx.lineTo(cx + i*r*0.18 - r*0.1, cy - r*0.3);
          ctx.lineTo(cx + i*r*0.18 + r*0.1, cy - r*0.3);
          ctx.fill();
        }
        // Face
        ctx.fillStyle = '#d4956a';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.1, r*0.52, r*0.58, 0, 0, Math.PI*2); ctx.fill();
        // Eyes — blue
        ctx.fillStyle = '#3366cc';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.05, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.05, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.05, r*0.055, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.05, r*0.055, 0, Math.PI*2); ctx.fill();
        // Scar
        ctx.strokeStyle = '#c07050'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx+r*0.1, cy-r*0.2); ctx.lineTo(cx+r*0.25, cy+r*0.05); ctx.stroke();
        // Jawline / chin
        ctx.strokeStyle = '#b07858'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx-r*0.35, cy+r*0.25); ctx.quadraticCurveTo(cx, cy+r*0.62, cx+r*0.35, cy+r*0.25); ctx.stroke();
      },
      lyra: () => {
        ctx.fillStyle = '#1a0e28'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Hood/back hair
        ctx.fillStyle = '#3a1a08';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.15, r*0.88, r*0.75, 0, 0, Math.PI*2); ctx.fill();
        // Red hair
        ctx.fillStyle = '#cc3300';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.18, r*0.7, r*0.6, 0, 0, Math.PI*2); ctx.fill();
        // Short hair wisps
        ctx.strokeStyle = '#ee4400'; ctx.lineWidth = 2;
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath(); ctx.moveTo(cx + i*r*0.25, cy-r*0.7);
          ctx.quadraticCurveTo(cx + i*r*0.4, cy-r*0.5, cx + i*r*0.35, cy-r*0.3); ctx.stroke();
        }
        // Face
        ctx.fillStyle = '#d08878';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.12, r*0.5, r*0.55, 0, 0, Math.PI*2); ctx.fill();
        // Sharp eyes
        ctx.fillStyle = '#224422';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.02, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.02, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.02, r*0.055, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.02, r*0.055, 0, Math.PI*2); ctx.fill();
        // Smirk
        ctx.strokeStyle = '#c07060'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx-r*0.2, cy+r*0.2); ctx.quadraticCurveTo(cx+r*0.05, cy+r*0.3, cx+r*0.25, cy+r*0.18); ctx.stroke();
      },
      theron: () => {
        ctx.fillStyle = '#0d100d'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Gray hair
        ctx.fillStyle = '#888888';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.18, r*0.72, r*0.62, 0, 0, Math.PI*2); ctx.fill();
        // Gray streak
        ctx.fillStyle = '#cccccc';
        ctx.beginPath(); ctx.ellipse(cx-r*0.2, cy-r*0.3, r*0.12, r*0.35, -0.3, 0, Math.PI*2); ctx.fill();
        // Face
        ctx.fillStyle = '#c8a882';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.1, r*0.52, r*0.58, 0, 0, Math.PI*2); ctx.fill();
        // Glasses (thin circles)
        ctx.strokeStyle = '#888866'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.04, r*0.14, 0, Math.PI*2); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.04, r*0.14, 0, Math.PI*2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx-r*0.06, cy-r*0.04); ctx.lineTo(cx+r*0.06, cy-r*0.04); ctx.stroke();
        // Eyes behind glasses — intense
        ctx.fillStyle = '#882200';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.04, r*0.07, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.04, r*0.07, 0, Math.PI*2); ctx.fill();
        // Furrowed brow
        ctx.strokeStyle = '#a07050'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx-r*0.35, cy-r*0.25); ctx.lineTo(cx-r*0.08, cy-r*0.2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx+r*0.35, cy-r*0.25); ctx.lineTo(cx+r*0.08, cy-r*0.2); ctx.stroke();
      },
      sera: () => {
        ctx.fillStyle = '#0a0818'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Blonde hair
        ctx.fillStyle = '#d4a800';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.18, r*0.78, r*0.68, 0, 0, Math.PI*2); ctx.fill();
        // Hair sides (soft)
        ctx.beginPath(); ctx.ellipse(cx-r*0.65, cy+r*0.1, r*0.22, r*0.5, -0.2, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(cx+r*0.65, cy+r*0.1, r*0.22, r*0.5, 0.2, 0, Math.PI*2); ctx.fill();
        // Face — soft features
        ctx.fillStyle = '#e8b88a';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.08, r*0.5, r*0.55, 0, 0, Math.PI*2); ctx.fill();
        // Kind eyes
        ctx.fillStyle = '#3366aa';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.05, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.05, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.05, r*0.055, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.05, r*0.055, 0, Math.PI*2); ctx.fill();
        // Gentle smile
        ctx.strokeStyle = '#c09070'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx-r*0.2, cy+r*0.2); ctx.quadraticCurveTo(cx, cy+r*0.32, cx+r*0.2, cy+r*0.2); ctx.stroke();
        // Earrings
        ctx.fillStyle = '#ffcc44';
        ctx.beginPath(); ctx.arc(cx-r*0.6, cy+r*0.02, r*0.06, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.6, cy+r*0.02, r*0.06, 0, Math.PI*2); ctx.fill();
      },
      malachar: () => {
        ctx.fillStyle = '#04040f'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // White hair/beard
        ctx.fillStyle = '#ddddcc';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.15, r*0.72, r*0.62, 0, 0, Math.PI*2); ctx.fill();
        // Beard
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.5, r*0.42, r*0.38, 0, 0, Math.PI*2); ctx.fill();
        // Face — deeply lined
        ctx.fillStyle = '#b89070';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.12, r*0.5, r*0.58, 0, 0, Math.PI*2); ctx.fill();
        // Eyes — deep-set, piercing
        ctx.fillStyle = '#001133';
        ctx.beginPath(); ctx.ellipse(cx-r*0.2, cy-r*0.06, r*0.12, r*0.08, 0, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(cx+r*0.2, cy-r*0.06, r*0.12, r*0.08, 0, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#6688aa';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.06, r*0.07, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.06, r*0.07, 0, Math.PI*2); ctx.fill();
        // Deep wrinkles
        ctx.strokeStyle = '#907060'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx-r*0.35, cy-r*0.15); ctx.lineTo(cx-r*0.08, cy-r*0.1); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx+r*0.35, cy-r*0.15); ctx.lineTo(cx+r*0.08, cy-r*0.1); ctx.stroke();
      },
      aldric: () => {
        ctx.fillStyle = '#08030a'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Slicked back gray hair
        ctx.fillStyle = '#888880';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.22, r*0.68, r*0.55, 0, 0, Math.PI*2); ctx.fill();
        // Hair slicked — sharp lines
        ctx.strokeStyle = '#aaaaaa'; ctx.lineWidth = 1;
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath(); ctx.moveTo(cx + i*r*0.2, cy-r*0.7);
          ctx.lineTo(cx + i*r*0.25, cy-r*0.3); ctx.stroke();
        }
        // Angular face
        ctx.fillStyle = '#c8a888';
        ctx.beginPath(); ctx.moveTo(cx-r*0.48, cy-r*0.1); ctx.lineTo(cx-r*0.5, cy+r*0.2);
        ctx.lineTo(cx-r*0.25, cy+r*0.6); ctx.lineTo(cx+r*0.25, cy+r*0.6);
        ctx.lineTo(cx+r*0.5, cy+r*0.2); ctx.lineTo(cx+r*0.48, cy-r*0.1);
        ctx.lineTo(cx, cy-r*0.6); ctx.closePath(); ctx.fill();
        // Cold eyes
        ctx.fillStyle = '#335533';
        ctx.beginPath(); ctx.arc(cx-r*0.22, cy-r*0.05, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.22, cy-r*0.05, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath(); ctx.arc(cx-r*0.22, cy-r*0.05, r*0.05, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.22, cy-r*0.05, r*0.05, 0, Math.PI*2); ctx.fill();
        // Thin lips
        ctx.strokeStyle = '#a08060'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx-r*0.2, cy+r*0.22); ctx.lineTo(cx+r*0.2, cy+r*0.22); ctx.stroke();
      },
      elder: () => {
        // Elder Brennan — wise, weathered village elder
        ctx.fillStyle = '#1a1510'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // White/gray hair and beard
        ctx.fillStyle = '#ccccbb';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.2, r*0.75, r*0.6, 0, 0, Math.PI*2); ctx.fill();
        // Full beard
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.45, r*0.55, r*0.45, 0, 0, Math.PI*2); ctx.fill();
        // Side beard wisps
        ctx.beginPath(); ctx.ellipse(cx-r*0.5, cy+r*0.2, r*0.18, r*0.4, -0.3, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(cx+r*0.5, cy+r*0.2, r*0.18, r*0.4, 0.3, 0, Math.PI*2); ctx.fill();
        // Weathered face
        ctx.fillStyle = '#c4a080';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.05, r*0.48, r*0.55, 0, 0, Math.PI*2); ctx.fill();
        // Kind, tired eyes
        ctx.fillStyle = '#4a4a4a';
        ctx.beginPath(); ctx.arc(cx-r*0.18, cy-r*0.05, r*0.09, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.18, cy-r*0.05, r*0.09, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath(); ctx.arc(cx-r*0.18, cy-r*0.05, r*0.05, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.18, cy-r*0.05, r*0.05, 0, Math.PI*2); ctx.fill();
        // Wrinkles (age lines)
        ctx.strokeStyle = '#a08060'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx-r*0.35, cy-r*0.2); ctx.quadraticCurveTo(cx-r*0.15, cy-r*0.15, cx-r*0.05, cy-r*0.18); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx+r*0.35, cy-r*0.2); ctx.quadraticCurveTo(cx+r*0.15, cy-r*0.15, cx+r*0.05, cy-r*0.18); ctx.stroke();
        // Gentle concerned expression
        ctx.strokeStyle = '#b09070'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx-r*0.15, cy+r*0.25); ctx.quadraticCurveTo(cx, cy+r*0.2, cx+r*0.15, cy+r*0.25); ctx.stroke();
      },
      // Ghostly echo of Kael's father
      echo_father: () => {
        ctx.fillStyle = '#0a1a2e'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Translucent ghostly blue-white hair
        ctx.fillStyle = '#88aabb';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.18, r*0.72, r*0.58, 0, 0, Math.PI*2); ctx.fill();
        // Ghostly face — similar to Kael but older, ethereal
        ctx.fillStyle = '#aaccdd';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.1, r*0.5, r*0.58, 0, 0, Math.PI*2); ctx.fill();
        // Eyes — distant, memory-like
        ctx.fillStyle = '#ddeeff';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.05, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.05, r*0.1, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#6688aa';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.05, r*0.055, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.05, r*0.055, 0, Math.PI*2); ctx.fill();
        // Faded scar like Kael's
        ctx.strokeStyle = '#99bbcc'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx+r*0.1, cy-r*0.2); ctx.lineTo(cx+r*0.25, cy+r*0.05); ctx.stroke();
        // Gentle expression — fond memory
        ctx.strokeStyle = '#bbccdd'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx-r*0.2, cy+r*0.2); ctx.quadraticCurveTo(cx, cy+r*0.25, cx+r*0.2, cy+r*0.2); ctx.stroke();
      },
      // Ghostly echo of Malachar
      echo_malachar: () => {
        ctx.fillStyle = '#1a0a2e'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Translucent white hair
        ctx.fillStyle = '#aa99cc';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.15, r*0.7, r*0.55, 0, 0, Math.PI*2); ctx.fill();
        // Beard — ghostly
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.4, r*0.4, r*0.35, 0, 0, Math.PI*2); ctx.fill();
        // Ethereal face
        ctx.fillStyle = '#bbaadd';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.1, r*0.48, r*0.52, 0, 0, Math.PI*2); ctx.fill();
        // Ghostly eyes
        ctx.fillStyle = '#ddccff';
        ctx.beginPath(); ctx.ellipse(cx-r*0.2, cy-r*0.06, r*0.11, r*0.07, 0, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(cx+r*0.2, cy-r*0.06, r*0.11, r*0.07, 0, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#8866aa';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.06, r*0.06, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.06, r*0.06, 0, Math.PI*2); ctx.fill();
        // Faded wrinkles
        ctx.strokeStyle = '#9988bb'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx-r*0.35, cy-r*0.15); ctx.lineTo(cx-r*0.08, cy-r*0.1); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx+r*0.35, cy-r*0.15); ctx.lineTo(cx+r*0.08, cy-r*0.1); ctx.stroke();
      },
      // King Valdris — royal, regal but weary
      king: () => {
        ctx.fillStyle = '#1a1810'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Golden crown
        ctx.fillStyle = '#ddaa22';
        ctx.beginPath(); ctx.moveTo(cx-r*0.5, cy-r*0.3); ctx.lineTo(cx-r*0.4, cy-r*0.6);
        ctx.lineTo(cx-r*0.2, cy-r*0.45); ctx.lineTo(cx, cy-r*0.65);
        ctx.lineTo(cx+r*0.2, cy-r*0.45); ctx.lineTo(cx+r*0.4, cy-r*0.6);
        ctx.lineTo(cx+r*0.5, cy-r*0.3); ctx.closePath(); ctx.fill();
        // Crown jewels
        ctx.fillStyle = '#cc2222';
        ctx.beginPath(); ctx.arc(cx, cy-r*0.55, r*0.08, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#2222cc';
        ctx.beginPath(); ctx.arc(cx-r*0.3, cy-r*0.45, r*0.05, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.3, cy-r*0.45, r*0.05, 0, Math.PI*2); ctx.fill();
        // Gray-gold hair
        ctx.fillStyle = '#bbaa88';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.15, r*0.65, r*0.5, 0, 0, Math.PI*2); ctx.fill();
        // Royal face — noble but tired
        ctx.fillStyle = '#d4b890';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.1, r*0.48, r*0.55, 0, 0, Math.PI*2); ctx.fill();
        // Wise, sad eyes
        ctx.fillStyle = '#664422';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.02, r*0.09, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.02, r*0.09, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.02, r*0.05, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.02, r*0.05, 0, Math.PI*2); ctx.fill();
        // Age lines — ten years in stasis
        ctx.strokeStyle = '#a08060'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx-r*0.3, cy-r*0.18); ctx.lineTo(cx-r*0.1, cy-r*0.15); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx+r*0.3, cy-r*0.18); ctx.lineTo(cx+r*0.1, cy-r*0.15); ctx.stroke();
        // Gentle, weary smile
        ctx.strokeStyle = '#b09070'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx-r*0.2, cy+r*0.22); ctx.quadraticCurveTo(cx, cy+r*0.28, cx+r*0.2, cy+r*0.22); ctx.stroke();
      },
      // Undercity Elder — underground dweller, suspicious
      undercity_elder: () => {
        ctx.fillStyle = '#151520'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Dark hair, slightly unkempt
        ctx.fillStyle = '#4a4a55';
        ctx.beginPath(); ctx.ellipse(cx, cy-r*0.2, r*0.7, r*0.55, 0, 0, Math.PI*2); ctx.fill();
        // Messy wisps
        ctx.strokeStyle = '#555560'; ctx.lineWidth = 2;
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath(); ctx.moveTo(cx + i*r*0.15, cy-r*0.6);
          ctx.quadraticCurveTo(cx + i*r*0.25, cy-r*0.4, cx + i*r*0.2, cy-r*0.25); ctx.stroke();
        }
        // Pale underground complexion
        ctx.fillStyle = '#b8a898';
        ctx.beginPath(); ctx.ellipse(cx, cy+r*0.08, r*0.5, r*0.55, 0, 0, Math.PI*2); ctx.fill();
        // Suspicious, watchful eyes
        ctx.fillStyle = '#554433';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.02, r*0.09, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.02, r*0.09, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath(); ctx.arc(cx-r*0.2, cy-r*0.02, r*0.05, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.2, cy-r*0.02, r*0.05, 0, Math.PI*2); ctx.fill();
        // Caution lines
        ctx.strokeStyle = '#806050'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx-r*0.25, cy-r*0.15); ctx.lineTo(cx-r*0.05, cy-r*0.12); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx+r*0.25, cy-r*0.15); ctx.lineTo(cx+r*0.05, cy-r*0.12); ctx.stroke();
        // Stern, closed mouth
        ctx.strokeStyle = '#806050'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx-r*0.18, cy+r*0.25); ctx.lineTo(cx+r*0.18, cy+r*0.25); ctx.stroke();
      },
      // Vareth — the dark god, cosmic entity
      vareth: () => {
        ctx.fillStyle = '#0a0515'; ctx.fillRect(cx-r, cy-r, r*2, r*2);
        // Void essence — swirling dark purple
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, '#442288');
        grad.addColorStop(0.5, '#221144');
        grad.addColorStop(1, '#0a0515');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(cx, cy, r*0.9, 0, Math.PI*2); ctx.fill();
        // Eyes — glowing void orbs
        ctx.fillStyle = '#cc44ff';
        ctx.shadowColor = '#ff00ff'; ctx.shadowBlur = 15;
        ctx.beginPath(); ctx.ellipse(cx-r*0.22, cy-r*0.05, r*0.12, r*0.15, 0, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(cx+r*0.22, cy-r*0.05, r*0.12, r*0.15, 0, 0, Math.PI*2); ctx.fill();
        ctx.shadowBlur = 0;
        // Dark pupils
        ctx.fillStyle = '#110022';
        ctx.beginPath(); ctx.arc(cx-r*0.22, cy-r*0.05, r*0.06, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx+r*0.22, cy-r*0.05, r*0.06, 0, Math.PI*2); ctx.fill();
        // No mouth — entity beyond speech
        // Shard-like cracks emanating from center
        ctx.strokeStyle = '#8844cc'; ctx.lineWidth = 1;
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI / 2) + 0.3;
          ctx.beginPath();
          ctx.moveTo(cx, cy+r*0.3);
          ctx.lineTo(cx + Math.cos(ang)*r*0.5, cy + Math.sin(ang)*r*0.5);
          ctx.stroke();
        }
      },
    };

    const drawFn = portraits[key];
    if (drawFn) {
      drawFn();
    } else {
      // Armored antagonist portrait.
      ctx.fillStyle = '#211827'; ctx.fillRect(cx-r,cy-r,2*r,2*r);
      SPRITES.halo(ctx,cx,cy,r,'#db665794');
      const metal = ctx.createLinearGradient(cx-r,cy,cx+r,cy);
      metal.addColorStop(0,'#28283e'); metal.addColorStop(0.5,'#9c7583'); metal.addColorStop(1,'#271d31');
      ctx.lineWidth = 2.5;
      SPRITES.polygon(ctx,[[cx-r*0.71,cy+r*0.16],[cx-r*0.58,cy-r*0.48],[cx,cy-r*0.85],
        [cx+r*0.54,cy-r*0.52],[cx+r*0.7,cy+r*0.19],[cx,cy+r*0.66]],metal,'#130f22');
      SPRITES.polygon(ctx,[[cx-r*0.57,cy-r*0.12],[cx+r*0.57,cy-r*0.12],[cx+r*0.38,cy+r*0.18],
        [cx-r*0.38,cy+r*0.18]],'#171427');
      ctx.fillStyle = '#ffab91'; ctx.fillRect(cx-r*0.34,cy-r*0.045,r*0.23,r*0.045);
      ctx.fillRect(cx+r*0.11,cy-r*0.045,r*0.23,r*0.045);
    }
    const trim = ({ kael:'#a4cafa', lyra:'#c790e8', theron:'#e7a475', sera:'#95e9d6',
      elder:'#edd1a5', vareth:'#f595fc', aldric:'#dba9da' })[key] || '#d4ab80';
    const rim = ctx.createLinearGradient(cx-r,cy-r,cx+r,cy+r);
    rim.addColorStop(0,'#ffe2a133'); rim.addColorStop(0.43,'transparent'); rim.addColorStop(1,'#08101d6e');
    ctx.fillStyle = rim; ctx.fillRect(cx-r,cy-r,r*2,r*2);
    if (key !== 'vareth') {
      ctx.lineWidth = 1.4;
      SPRITES.polygon(ctx,[[cx-r,cy+r],[cx-r*0.8,cy+r*0.44],[cx-r*0.43,cy+r*0.36],
        [cx,cy+r*0.72],[cx+r*0.43,cy+r*0.40],[cx+r*0.86,cy+r*0.52],[cx+r,cy+r]],'#1d2037',trim);
      SPRITES.polygon(ctx,[[cx,cy+r*0.67],[cx+r*0.11,cy+r*0.79],[cx,cy+r*0.91],[cx-r*0.11,cy+r*0.79]],trim,'#141425');
    }
    ctx.restore();
    // Border
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2);
    ctx.strokeStyle = '#c39864'; ctx.lineWidth = 2.8; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx,cy,r+3,0,Math.PI*2);
    ctx.lineWidth = 1; ctx.strokeStyle = trim; ctx.stroke();
  }

  // ── Dialogue system ─────────────────────────────────────────
  let dialogueQueue    = [];
  let currentLine      = null;
  let charIndex        = 0;
  let charTimer        = 0;
  let largeText = false;
  const CHAR_DELAY     = 19; // ms per character
  let dialogueActive   = false;
  let onDialogueDone   = null;
  let waitingForChoice = false;
  let choiceHighlight  = 0;
  let pendingChoiceId  = null;

  let choiceCallback = null;
  function onChoice(cb) { choiceCallback = cb; }

  function choose(index) {
    const id = pendingChoiceId;
    const cb = choiceCallback || window._GAME_choiceCallback;
    choiceCallback = null;
    window._GAME_choiceCallback = null;
    pendingChoiceId = null;
    if (cb && id) cb(id, index);
    advanceDialogue();
  }

  function choiceRect(index) {
    const step = largeText || INPUT.isTouch() ? 53 : 41;
    return { x: 132, y: H - 20 - currentLine.choices.length * step + index * step, w: W - 155, h:step-5 };
  }

  function startDialogue(lines, cb) {
    if (!lines || lines.length === 0) { if (cb) cb(); return; }
    INPUT.clearClicks();
    choiceCallback = null;
    dialogueQueue  = lines.slice();
    onDialogueDone = cb || null;
    dialogueActive = true;
    waitingForChoice = false;
    choiceHighlight  = 0;
    advanceDialogue();
  }

  function advanceDialogue() {
    if (dialogueQueue.length === 0) {
      dialogueActive = false;
      currentLine    = null;
      waitingForChoice = false;
      if (onDialogueDone) {
        const cb = onDialogueDone;
        onDialogueDone = null;
        cb();
      }
      return;
    }
    currentLine = dialogueQueue.shift();
    charIndex   = 0;
    charTimer   = 0;
    waitingForChoice = false;
    if (currentLine.isChoice) {
      charIndex = currentLine.text.length; // show full text immediately
      waitingForChoice = true;
      pendingChoiceId  = currentLine.choiceId;
      choiceHighlight  = 0;
    }
  }

  // ── Battle Quote (banter) system ─────────────────────────────
  let battleQuote    = null;  // { speaker, text, life, maxLife }
  function showBattleQuote(speaker, text, duration) {
    battleQuote = { speaker, text, life: duration || 2500, maxLife: duration || 2500 };
  }
  function updateBattleQuote(dt) {
    if (battleQuote) {
      battleQuote.life -= dt;
      if (battleQuote.life <= 0) battleQuote = null;
    }
  }
  function drawBattleQuote() {
    if (!battleQuote) return;
    const alpha = Math.min(1, battleQuote.life / 500);
    const x = 404, y = 434, w = 228;
    ctx.save();
    ctx.globalAlpha = alpha;
    ornateFrame(x,y,w,114);
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#ffdb9c'; ctx.font = 'bold 16px Georgia';
    ctx.fillText(battleQuote.speaker,x+12,y+11,w-24);
    ctx.fillStyle = '#fff0d8'; ctx.font = '17px Georgia';
    drawWrappedText(ctx,battleQuote.text,x+12,y+34,w-24,19,4);
    ctx.restore();
  }

  function updateDialogue(dt) {
    if (!dialogueActive || !currentLine) return;

    if (waitingForChoice) {
      // Arrow keys to navigate choice
      if (INPUT.wasPressed('ArrowUp')   || INPUT.wasPressed('w')) choiceHighlight = Math.max(0, choiceHighlight - 1);
      if (INPUT.wasPressed('ArrowDown') || INPUT.wasPressed('s')) choiceHighlight = Math.min((currentLine.choices||[]).length - 1, choiceHighlight + 1);
      if (INPUT.didAdvance()) { choose(choiceHighlight); return; }
      const click = INPUT.consumeClick();
      if (click) {
        const rects = currentLine.choices.map((_, i) => choiceRect(i));
        const index = hitIndex(click, rects);
        if (index >= 0) choose(index);
      }
      return;
    }

    if (charIndex < currentLine.text.length) {
      charTimer += dt;
      while (charTimer >= CHAR_DELAY && charIndex < currentLine.text.length) {
        charIndex++;
        charTimer -= CHAR_DELAY;
        // Tick sfx every few chars (not spaces)
        if (charIndex % 3 === 0 && currentLine.text[charIndex-1] !== ' ') {
          if (typeof AUDIO !== 'undefined') AUDIO.sfx.dialogue();
        }
      }
    }

    if (INPUT.didAdvance()) {
      if (charIndex < currentLine.text.length) {
        charIndex = currentLine.text.length;
      } else {
        advanceDialogue();
      }
      return;
    }
    // Also allow click to advance
    const click = INPUT.consumeClick();
    if (click && (INPUT.isTouch() || click.y > H - 160)) {
      if (charIndex < currentLine.text.length) {
        charIndex = currentLine.text.length;
      } else {
        advanceDialogue();
      }
    }
  }

  let dialogueLayout = null;
  function layoutDialogue(text, size, width) {
    if (dialogueLayout?.text === text && dialogueLayout.size === size) return dialogueLayout.lines;
    const lines = [];
    let row = '';
    for (const word of text.split(' ')) {
      const next = row ? row + ' ' + word : word;
      if (row && ctx.measureText(next).width > width) {
        lines.push(row);
        row = word;
      } else row = next;
    }
    if (row) lines.push(row);
    dialogueLayout = { text, size, lines };
    return lines;
  }

  function drawDialogue() {
    if (!dialogueActive || !currentLine) return;
    const fontSize = largeText ? 34 : INPUT.isTouch() ? 27 : 23;
    const lineHeight = fontSize+3;
    const x = 9, w = W-18;
    ctx.font = `${fontSize}px Georgia`;
    const lines = layoutDialogue(currentLine.text,fontSize,w-148);
    const choiceHeight = waitingForChoice ? currentLine.choices.length * (largeText || INPUT.isTouch() ? 53 : 41) : 0;
    const h = Math.max(149,80+lines.length*lineHeight)+choiceHeight;
    const y = H-h-7;
    const speaker = currentLine.color || '#e9c68e';
    const echo = /echo|vareth|malachar/i.test(currentLine.name || '');
    const tint = ctx.createRadialGradient(W/2,y*0.38,80,W/2,y*0.55,W*0.65);
    tint.addColorStop(0,echo ? '#7767cf28' : '#da9c4a09');
    tint.addColorStop(1,echo ? '#120b24b9' : '#170b1ba9');
    ctx.fillStyle = tint; ctx.fillRect(0,0,W,y+12);
    ornateFrame(x,y,w,h);
    ctx.fillStyle = speaker; ctx.fillRect(x+5,y+13,3,h-26);

    const portKey = currentLine.portrait || 'none';
    if (portKey !== 'none') drawPortrait(portKey,x+65,y+78,49);
    else {
      ctx.beginPath(); ctx.arc(x+65,y+78,43,0,Math.PI*2);
      ctx.fillStyle = '#262238'; ctx.fill();
      ctx.strokeStyle = '#af8564'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = speaker; ctx.font = 'bold 38px Georgia';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((currentLine.name || '?')[0],x+65,y+78);
    }

    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.font = 'bold 23px Georgia';
    const name = (currentLine.name || '').toUpperCase();
    const nameWidth = ctx.measureText(name).width+30;
    ctx.fillStyle = hexAlpha(speaker,0.22); ctx.fillRect(x+120,y+12,nameWidth,31);
    ctx.strokeStyle = hexAlpha(speaker,0.75); ctx.strokeRect(x+120.5,y+12.5,nameWidth,30);
    ctx.fillStyle = '#ffe7c5'; ctx.fillText(name,x+132,y+16);
    ctx.fillStyle = '#fff3e3';
    ctx.font = `${fontSize}px Georgia`;
    let remaining = charIndex;
    for (const [index, line] of lines.entries()) {
      if (remaining <= 0) break;
      ctx.fillText(line.substring(0,remaining),x+123,y+49+index*lineHeight);
      remaining -= line.length+1;
    }

    // Choice buttons
    if (waitingForChoice && currentLine.choices) {
      for (let i = 0; i < currentLine.choices.length; i++) {
        const { x, y: by, w, h } = choiceRect(i);
        const isHl = i === choiceHighlight;
        ctx.fillStyle = isHl ? 'rgba(80,60,120,0.95)' : 'rgba(20,16,36,0.9)';
        ctx.fillRect(x, by, w, h);
        ctx.strokeStyle = isHl ? '#aa88ff' : '#554466';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, by, w, h);
        ctx.fillStyle = isHl ? '#ffffff' : '#ccbbdd';
        ctx.font = (isHl ? 'bold ' : '') + (largeText ? '29px' : '23px') + ' Georgia';
        ctx.textAlign = 'left';
        ctx.fillText((isHl ? '▶  ' : '   ') + currentLine.choices[i], x+14, by+8,w-28);
      }
    }

    // Advance hint
    if (!waitingForChoice && charIndex >= currentLine.text.length) {
      if (Math.floor(Date.now() / 400) % 2 === 0) {
        ctx.fillStyle = '#ffdd88';
        ctx.font = 'bold 16px Georgia';
        ctx.textAlign = 'right';
        ctx.fillText(INPUT.isTouch() ? 'Tap or press A ›' : 'Enter to continue ›', w - 7, y + h - 22);
      }
    }
    ctx.textAlign = 'left';
  }

  // ── Title screen ─────────────────────────────────────────────
  let stars = [];
  function initStars() {
    stars = [];
    for (let i = 0; i < 200; i++) {
      stars.push({
        x: Math.random() * W, y: Math.random() * H,
        r: Math.random() * 1.8 + 0.2,
        phase: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.4 + 0.08,
      });
    }
  }
  initStars();

  function titleRow(i) {
    return { x: 250, y: 353 + i * 35, w: 400, h: 35 };
  }

  function titleHit(click, count) {
    return hitIndex(click, Array.from({ length: count }, (_, i) => titleRow(i)));
  }

  let titleBackdrop = null;
  function drawTitleVista(t) {
    if (!titleBackdrop) {
      titleBackdrop = SPRITES.layer(W,H, ink => {
        SPRITES.vista(ink,W,H,['#090d23','#82526b','#171a2f','#ef9b986c','#7c7ada52'],0.59,230);
        const random = SPRITES.randomFrom(213);
        for (let i = 0; i < 68; i++) {
          const x = random()*W, y = 180+random()*245;
          if (i%5 === 0) SPRITES.halo(ink,x,y,14+random()*13,'#e79d9561');
          ink.fillStyle = i%3 ? '#ffdaaa65' : '#e6beff9a';
          ink.fillRect(x,y,1+random()*2,0.8+random());
        }
        const mist = ink.createLinearGradient(0,290,0,H);
        mist.addColorStop(0,'transparent'); mist.addColorStop(0.43,'#29233e25'); mist.addColorStop(1,'#080a16');
        ink.fillStyle = mist; ink.fillRect(0,290,W,H-290);
        const vignette = ink.createRadialGradient(450,255,190,450,280,535);
        vignette.addColorStop(0,'transparent'); vignette.addColorStop(1,'#050712b8');
        ink.fillStyle=vignette; ink.fillRect(0,0,W,H);
        ink.strokeStyle = '#bc96634d';
        ink.strokeRect(9,9,W-18,H-18);
        ink.strokeStyle = '#d3ac7275';
        for (const x of [16,W-16]) for (const y of [16,H-16]) {
          SPRITES.polygon(ink,[[x-5,y],[x,y-5],[x+5,y],[x,y+5]],'#604657','#d3ac72');
        }
      });
    }
    ctx.drawImage(titleBackdrop,0,0,W,H);
    for (let i = 0; i < 33; i++) {
      const x = (i*137+t*(0.007+i%3*0.002))%W;
      const y = 65+(i*43+390-(t*(0.012+i%4*0.002))%390)%390;
      ctx.fillStyle = hexAlpha(i%4 ? '#ffc568' : '#ffebc6',0.35+Math.sin(t*0.002+i)*0.25);
      ctx.fillRect(x,y,i%4 ? 1.8 : 3.5,i%4 ? 1.2 : 2.8);
    }
  }

  function drawTitle(t, menuItems, menuSelIdx = 0) {
    drawTitleVista(t);

    // Crown
    drawTitleCrown(450, 148, t);

    // Title
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = '#070516'; ctx.shadowBlur = 14;
    const grad = ctx.createLinearGradient(0, 245, 0, 300);
    grad.addColorStop(0, '#fff1c8');
    grad.addColorStop(0.48, '#ffe1a5');
    grad.addColorStop(0.52, '#dbaa6c');
    grad.addColorStop(1, '#ffd185');
    ctx.fillStyle = grad;
    ctx.font = 'bold 67px Georgia';
    ctx.strokeStyle = '#1d1229'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
    ctx.strokeText('SHATTERED CROWN',450,280,848);
    ctx.lineWidth = 1.6; ctx.strokeStyle = '#fff1ca';
    ctx.strokeText('SHATTERED CROWN',450,278,848);
    ctx.fillText('SHATTERED CROWN',450,280,848);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#ffe1b5';
    ctx.font = 'italic 29px Georgia';
    ctx.fillText('Echoes of Valdris', 450, 322);

    // Decorative lines
    ctx.strokeStyle = '#d1a57b';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(160, 342); ctx.lineTo(740, 342); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(180, 345); ctx.lineTo(720, 345); ctx.stroke();

    // Menu items (passed in from main.js)

    if (menuItems && menuItems.length) {
      for (let i = 0; i < menuItems.length; i++) {
        const item = menuItems[i];
        const { y: iy, h: menuItemH } = titleRow(i);
        const sel  = i === menuSelIdx;
        ctx.fillStyle = '#151225d9';
        ctx.fillRect(250,iy-2,400,menuItemH-4);
        ctx.strokeStyle = '#ab7f5d76'; ctx.lineWidth = 1;
        ctx.strokeRect(250,iy-2,400,menuItemH-4);
        // Hover background
        if (sel) {
          ctx.fillStyle = 'rgba(180,120,20,0.25)';
          ctx.fillRect(250, iy - 2, 400, menuItemH - 4);
          ctx.strokeStyle = 'rgba(220,160,40,0.5)';
          ctx.lineWidth = 1;
          ctx.strokeRect(250, iy - 2, 400, menuItemH - 4);
        }
        // Arrow indicator
        if (sel) {
          ctx.fillStyle = '#ffcc44';
          ctx.font = 'bold 16px Georgia';
          ctx.textAlign = 'left';
          ctx.fillText('▶', 258, iy + menuItemH / 2 - 6);
        }
        // Item label
        const isLoad   = item.action === 'load';
        const isEmpty  = item.action === 'empty';
        ctx.fillStyle  = sel ? '#ffe898' : isEmpty ? '#ab9ba5' : isLoad ? '#aaddff' : '#ccbb88';
        ctx.font       = (sel ? 'bold ' : '') + (INPUT.isTouch() ? '25px' : '20px') + ' Georgia';
        ctx.textAlign  = 'center';
        ctx.fillText(item.label, 450, iy + menuItemH / 2 - 5);
      }
    } else {
      // Fallback: original blink prompt
      if (Math.floor(t / 550) % 2 === 0) {
        ctx.fillStyle = 'rgba(255,255,200,0.88)';
        ctx.font = '18px Georgia';
        ctx.fillText('Press Enter to Begin', 450, 396);
      }
    }

    // Lore flavor text cycling (pushed down if menu shown)
    const loreY = menuItems ? titleRow(menuItems.length).y + 12 : 432;
    const loreLines = [
      '"The Crown was not made to be worn. It was made to hold a dream in place."',
      '"Do not let it wake."  — Oldest inscription, Valdris founding vault',
      '"The shard knows its bloodline. The bloodline does not always know itself."',
      '"I have watched three kings and one tyrant. The differences are smaller than they appear."  — Malachar',
      '"A kingdom is not its ruler. A kingdom is every person who has to live in the decisions a ruler makes."',
    ];
    const loreIdx = Math.floor(t * 0.0002) % loreLines.length;
    const loreCycle = (t * 0.0002) % 1;
    const loreAlpha = loreCycle < 0.1 ? loreCycle / 0.1 : loreCycle > 0.85 ? (1 - loreCycle) / 0.15 : 1;
    if (loreY < 590) {
      ctx.globalAlpha = loreAlpha * 0.50;
      ctx.fillStyle = '#aa9977';
      ctx.font = 'italic 12px Georgia';
      ctx.textAlign = 'center';
      ctx.fillText(loreLines[loreIdx], 450, loreY);
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = '#a39483';
    ctx.font = INPUT.isTouch() ? '17px Georgia' : '12px Georgia';
    ctx.textAlign = 'center';
    ctx.fillText(INPUT.isTouch() ? 'Tap a menu option' : '↑↓ Navigate  ·  Enter Select', 450, 608);

    drawParticles();
    ctx.textAlign = 'left';
    ctx.shadowBlur = 0;
  }

  function drawTitleCrown(cx, cy, t) {
    ctx.save();
    ctx.translate(cx, cy + Math.sin(t*0.002)*4);
    SPRITES.halo(ctx,0,0,142,'#dba5e76c');
    SPRITES.halo(ctx,0,13,89,'#ffbf6d75');
    ctx.lineWidth = 0.8;
    SPRITES.rune(ctx,0,-3,77,'#f0bb8748');
    ctx.save();
    ctx.rotate(t*0.00012);
    ctx.setLineDash([2,7,38,8]);
    ctx.strokeStyle = '#e5b3f6ba';
    ctx.beginPath(); ctx.arc(0,-3,91,0,Math.PI*2); ctx.stroke();
    ctx.restore();
    for (let i = 0; i < 3; i++) {
      const phase = t*0.0007+i*2.09;
      const x = 105*Math.cos(phase), y = 27*Math.sin(phase)+6;
      ctx.strokeStyle = '#ffd7b86f';
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.quadraticCurveTo(x*0.8,y-20,-x*0.38,y-45);
      ctx.stroke();
    }

    const metal = ctx.createLinearGradient(-70,-55,50,43);
    metal.addColorStop(0,'#7d4a4d'); metal.addColorStop(0.26,'#ffcf83');
    metal.addColorStop(0.47,'#fff4bb'); metal.addColorStop(0.61,'#ad6746');
    metal.addColorStop(0.77,'#ffdb83'); metal.addColorStop(1,'#845140');
    ctx.lineWidth = 2;
    for (const points of [
      [[-55,31],[-68,-8],[-78,-16],[-53,-18],[-41,4],[-32,-41],[-19,-12],[-24,10],[-13,4],[-19,27]],
      [[-14,29],[-5,6],[-10,-13],[0,-55],[13,-15],[8,5],[19,27],[4,33]],
      [[24,27],[17,6],[28,11],[31,-17],[43,-35],[47,5],[57,-13],[78,-15],[65,0],[56,31],[35,35]],
      [[-56,36],[-19,32],[-10,38],[4,38],[17,33],[35,40],[56,36],[49,46],[15,49],[-11,46],[-48,47]],
    ]) SPRITES.polygon(ctx,points,metal,'#ffe6b2');

    const gems = [[-53,-23,'#76dbff'],[-25,-55,'#d8a1ff'],[8,-67,'#ffd769'],[47,-45,'#ff93b9']];
    for (let i = 0; i < gems.length; i++) {
      const [x,y,color] = gems[i];
      const yy = y+Math.sin(t*0.003+i)*5;
      SPRITES.halo(ctx,x,yy,23,color+'99');
      SPRITES.polygon(ctx,[[x,yy-11],[x+7,yy-1],[x+2,yy+11],[x-7,yy+3]],color,'#fff4df');
      SPRITES.polygon(ctx,[[x,yy-9],[x+1,yy+2],[x-5,yy+3]],'#fffdf3b0');
    }
    ctx.restore();
  }

  // ── Prologue ─────────────────────────────────────────────────
  let prologueFrame = 0;
  let prologueTimer = 0;
  let prologueFade  = 0;  // 0=fade in, 1=visible, 2=fade out
  let prologueFadeAmt = 0;
  let prologueDone  = false;
  let prologueNarrated = [];  // track which frames have been narrated

  function startPrologue() {
    prologueFrame = 0;
    prologueTimer = 0;
    prologueFade  = 0;
    prologueFadeAmt = 0;
    prologueDone  = false;
    prologueNarrated = [];
  }

  function narrateText(text) {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();  // Stop any ongoing speech
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.9;  // Slightly slower for dramatic effect
      utterance.pitch = 0.95;  // Slightly lower pitch
      utterance.volume = 0.8;
      window.speechSynthesis.speak(utterance);
    }
  }

  function updatePrologue(dt) {
    if (prologueDone) return true;
    prologueTimer += dt;

    if (prologueFade === 0) {
      prologueFadeAmt = Math.min(1, prologueTimer / 600);
      if (prologueFadeAmt >= 1) { 
        prologueFade = 1; 
        prologueTimer = 0;
      }
    } else if (prologueFade === 1) {
      const frame = DATA.STORY.prologueFrames[prologueFrame];
      if (!frame) { prologueDone = true; return true; }
      if (prologueTimer >= frame.duration || INPUT.wasPressed(' ') || INPUT.wasPressed('Enter')) {
        prologueFade = 2; prologueTimer = 0;
      }
    } else if (prologueFade === 2) {
      prologueFadeAmt = 1 - Math.min(1, prologueTimer / 600);
      if (prologueFadeAmt <= 0) {
        prologueFrame++;
        if (prologueFrame >= DATA.STORY.prologueFrames.length) {
          prologueDone = true;
          return true;
        }
        prologueFade = 0; prologueFadeAmt = 0; prologueTimer = 0;
      }
    }
    return false;
  }

  function drawPrologueScene(scene, alpha) {
    const t = Date.now() * 0.001;
    
    switch(scene) {
      case 'stars':
        // Enhanced starfield with shooting stars
        for (const s of stars) {
          const twinkle = 0.3 + 0.7 * Math.abs(Math.sin(t * 0.5 + s.phase));
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r * 0.6, 0, Math.PI*2);
          ctx.fillStyle = `rgba(220,220,200,${alpha * twinkle * 0.5})`;
          ctx.fill();
        }
        // Shooting star easter egg
        const shootingStar = (t * 0.3) % 1;
        if (shootingStar < 0.2) {
          const sx = shootingStar * 5 * W;
          const sy = 100 + shootingStar * 200;
          ctx.strokeStyle = `rgba(255,255,200,${alpha * (1 - shootingStar / 0.2)})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx - 60, sy - 30);
          ctx.lineTo(sx, sy);
          ctx.stroke();
        }
        break;
        
      case 'vault':
        // Dark stone vault with actual crown drawing
        ctx.fillStyle = `rgba(10,8,15,${alpha})`;
        ctx.fillRect(0, 0, W, H);
        
        // Stone archway
        ctx.fillStyle = `rgba(40,35,45,${alpha * 0.5})`;
        ctx.fillRect(W/2-150, H/2-100, 20, 200);
        ctx.fillRect(W/2+130, H/2-100, 20, 200);
        ctx.beginPath();
        ctx.arc(W/2, H/2-100, 150, Math.PI, 0);
        ctx.fill();
        
        // Draw the Starlight Crown
        const cx = W/2, cy = H/2-50;
        const pulse = 0.8 + 0.2 * Math.sin(t * 2);
        
        // Crown glow
        const crownGlow = ctx.createRadialGradient(cx, cy, 10, cx, cy, 80);
        crownGlow.addColorStop(0, `rgba(255,220,100,${alpha * 0.6 * pulse})`);
        crownGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = crownGlow;
        ctx.fillRect(0, 0, W, H);
        
        // Crown base
        ctx.fillStyle = `rgba(255,220,80,${alpha})`;
        ctx.fillRect(cx-40, cy+10, 80, 8);
        
        // Crown points
        for (let i = 0; i < 5; i++) {
          const px = cx - 40 + i * 20;
          ctx.beginPath();
          ctx.moveTo(px, cy+10);
          ctx.lineTo(px+10, cy-20 - (i === 2 ? 15 : 0));
          ctx.lineTo(px+20, cy+10);
          ctx.fill();
          
          // Gems
          ctx.fillStyle = `rgba(150,200,255,${alpha * pulse})`;
          ctx.beginPath();
          ctx.arc(px+10, cy-15 - (i === 2 ? 15 : 0), 4, 0, Math.PI*2);
          ctx.fill();
          ctx.fillStyle = `rgba(255,220,80,${alpha})`;
        }
        break;
        
      case 'betrayal': {
        // Torch-lit vault chamber — moment of betrayal
        ctx.fillStyle = `rgba(8,4,12,${alpha})`;
        ctx.fillRect(0, 0, W, H);

        // Torchlight from upper-left — warm amber cone
        const torchG = ctx.createRadialGradient(120, 80, 10, 120, 80, 380);
        torchG.addColorStop(0, `rgba(255,160,50,${alpha * 0.28})`);
        torchG.addColorStop(0.5, `rgba(200,80,20,${alpha * 0.10})`);
        torchG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = torchG; ctx.fillRect(0, 0, W, H);

        // Ominous red seeping from Crown shard on pedestal (centre)
        const shardG = ctx.createRadialGradient(W/2, H/2+40, 5, W/2, H/2+40, 130);
        shardG.addColorStop(0, `rgba(220,60,80,${alpha * 0.5 + 0.15 * Math.sin(t*2.2)})`);
        shardG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = shardG; ctx.fillRect(0, 0, W, H);

        // Stone floor
        ctx.fillStyle = `rgba(18,14,22,${alpha * 0.8})`;
        ctx.fillRect(0, H*0.62, W, H*0.38);
        // Floor cracks
        ctx.strokeStyle = `rgba(80,60,100,${alpha * 0.3})`; ctx.lineWidth = 1;
        for (let i=0;i<6;i++) {
          ctx.beginPath(); ctx.moveTo(100+i*120, H*0.62); ctx.lineTo(140+i*120+i*10, H); ctx.stroke();
        }

        // Stone pedestal (centre-bottom)
        ctx.fillStyle = `rgba(30,24,40,${alpha * 0.9})`;
        ctx.fillRect(W/2-22, H/2+20, 44, 55);
        ctx.fillRect(W/2-30, H/2+70, 60, 12);
        // Crown shard on pedestal — pulsing gem
        const gemPulse = 0.7 + 0.3*Math.sin(t*3);
        ctx.fillStyle = `rgba(220,60,80,${alpha * gemPulse})`;
        ctx.beginPath(); ctx.moveTo(W/2, H/2+10); ctx.lineTo(W/2+12, H/2+24); ctx.lineTo(W/2, H/2+38); ctx.lineTo(W/2-12, H/2+24); ctx.closePath(); ctx.fill();
        const gemGlow = ctx.createRadialGradient(W/2, H/2+24, 2, W/2, H/2+24, 30);
        gemGlow.addColorStop(0, `rgba(255,80,100,${alpha*0.7})`);
        gemGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle=gemGlow; ctx.fillRect(W/2-32, H/2, 64, 64);

        const drawFigure = (cx2, groundY, headR, bodyW, bodyH, color, cloakFlare) => {
          // Legs
          ctx.fillStyle = color;
          ctx.fillRect(cx2 - bodyW*0.3, groundY - bodyH*0.35, bodyW*0.28, bodyH*0.35);
          ctx.fillRect(cx2 + bodyW*0.02, groundY - bodyH*0.35, bodyW*0.28, bodyH*0.35);
          // Body
          ctx.beginPath();
          ctx.moveTo(cx2 - bodyW/2, groundY - bodyH*0.35);
          ctx.lineTo(cx2 - bodyW/2 * 0.7, groundY - bodyH);
          ctx.lineTo(cx2 + bodyW/2 * 0.7, groundY - bodyH);
          ctx.lineTo(cx2 + bodyW/2, groundY - bodyH*0.35);
          ctx.closePath(); ctx.fill();
          // Cloak
          ctx.beginPath();
          ctx.moveTo(cx2 - bodyW/2 * 0.7, groundY - bodyH);
          ctx.lineTo(cx2 - bodyW/2 - cloakFlare, groundY);
          ctx.lineTo(cx2 + bodyW/2 + cloakFlare, groundY);
          ctx.lineTo(cx2 + bodyW/2 * 0.7, groundY - bodyH);
          ctx.closePath(); ctx.fill();
          // Head
          ctx.beginPath();
          ctx.arc(cx2, groundY - bodyH - headR * 0.8, headR, 0, Math.PI*2);
          ctx.fill();
        }

        const groundY = H * 0.78;
        // King — left, tall, crown on head
        drawFigure(W/2 - 130, groundY, 22, 56, 130, `rgba(70,80,130,${alpha*0.82})`, 18);
        // Crown on king's head
        const kx = W/2-130, ky = groundY - 130 - 22 - 10;
        ctx.fillStyle = `rgba(200,180,60,${alpha*0.6})`;
        ctx.fillRect(kx-18, ky, 36, 7);
        for (let i=0;i<5;i++) { ctx.beginPath(); ctx.moveTo(kx-18+i*9, ky); ctx.lineTo(kx-14+i*9, ky-10-(i===2?5:0)); ctx.lineTo(kx-9+i*9, ky); ctx.fill(); }

        // Aldric — right, reaching forward with hand extended
        drawFigure(W/2 + 130, groundY, 20, 50, 120, `rgba(100,45,45,${alpha*0.88})`, 14);
        // Extended arm toward Crown
        ctx.fillStyle = `rgba(110,50,50,${alpha*0.88})`;
        ctx.beginPath();
        ctx.moveTo(W/2+105, groundY - 100);
        ctx.lineTo(W/2+50, groundY - 60);
        ctx.lineTo(W/2+44, groundY - 50);
        ctx.lineTo(W/2+96, groundY - 88);
        ctx.closePath(); ctx.fill();
        // Hand reaching toward gem
        ctx.beginPath(); ctx.arc(W/2+42, groundY-47, 9, 0, Math.PI*2); ctx.fill();

        // Shadow stretched on floor
        ctx.fillStyle = `rgba(0,0,0,${alpha*0.35})`;
        ctx.beginPath();
        ctx.ellipse(W/2-130, groundY, 30, 8, 0, 0, Math.PI*2); ctx.fill();
        ctx.beginPath();
        ctx.ellipse(W/2+130, groundY, 28, 8, 0, 0, Math.PI*2); ctx.fill();
        break;
      }
        
      case 'shatter':
        // Crown exploding into shards
        ctx.fillStyle = `rgba(5,5,10,${alpha})`;
        ctx.fillRect(0, 0, W, H);
        
        // Explosion flash
        const flashIntensity = Math.max(0, 1 - t * 0.5) * alpha;
        ctx.fillStyle = `rgba(255,255,200,${flashIntensity * 0.3})`;
        ctx.fillRect(0, 0, W, H);
        
        // Four shards flying outward
        for (let i = 0; i < 4; i++) {
          const angle = (i / 4) * Math.PI * 2 + t * 0.3;
          const dist = 80 + t * 30 + Math.sin(t + i) * 15;
          const x = W/2 + Math.cos(angle) * dist;
          const y = H/2 + Math.sin(angle) * dist;
          
          // Shard trail
          ctx.strokeStyle = `rgba(200,180,255,${alpha * 0.3})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(W/2, H/2);
          ctx.lineTo(x, y);
          ctx.stroke();
          
          // Shard
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(angle + t);
          ctx.fillStyle = `rgba(255,220,100,${alpha})`;
          ctx.beginPath();
          ctx.moveTo(0, -12);
          ctx.lineTo(8, 0);
          ctx.lineTo(0, 12);
          ctx.lineTo(-8, 0);
          ctx.closePath();
          ctx.fill();
          
          // Shard glow
          const shardGlow = ctx.createRadialGradient(0, 0, 5, 0, 0, 30);
          shardGlow.addColorStop(0, `rgba(200,180,255,${alpha * 0.8})`);
          shardGlow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = shardGlow;
          ctx.fillRect(-30, -30, 60, 60);
          ctx.restore();
        }
        break;
        
      case 'prince': {
        // Moonlit night — exiled prince departing
        const princeSky = ctx.createLinearGradient(0,0,0,H);
        princeSky.addColorStop(0, `rgba(2,4,18,${alpha})`);
        princeSky.addColorStop(0.7, `rgba(6,8,28,${alpha})`);
        princeSky.addColorStop(1, `rgba(8,12,22,${alpha})`);
        ctx.fillStyle=princeSky; ctx.fillRect(0,0,W,H);

        // Stars
        for (const s of stars) {
          const tw = 0.35+0.65*Math.abs(Math.sin(t*0.45+s.phase));
          ctx.beginPath(); ctx.arc(s.x, s.y*0.65, s.r*0.55, 0, Math.PI*2);
          ctx.fillStyle=`rgba(200,200,220,${alpha*tw*0.65})`; ctx.fill();
        }

        // Moon — high right
        const mX = W*0.72, mY = H*0.14;
        ctx.fillStyle=`rgba(215,220,200,${alpha*0.55})`;
        ctx.beginPath(); ctx.arc(mX, mY, 48, 0, Math.PI*2); ctx.fill();
        // Moon surface detail
        ctx.fillStyle=`rgba(180,185,165,${alpha*0.3})`;
        ctx.beginPath(); ctx.arc(mX-10, mY-8, 12, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(mX+16, mY+10, 7, 0, Math.PI*2); ctx.fill();
        // Moon glow halo
        const mG = ctx.createRadialGradient(mX,mY,30,mX,mY,180);
        mG.addColorStop(0,`rgba(180,190,160,${alpha*0.22})`);
        mG.addColorStop(1,'rgba(0,0,0,0)');
        ctx.fillStyle=mG; ctx.fillRect(0,0,W,H);

        // Moonbeam rays cast across the scene (light-blue streaks)
        ctx.save();
        ctx.globalAlpha = alpha * 0.06;
        for (let i=-2; i<=2; i++) {
          ctx.fillStyle = '#c0d0ff';
          ctx.beginPath();
          ctx.moveTo(mX + i*22, mY+48);
          ctx.lineTo(mX + i*22 - 160 + i*60, H);
          ctx.lineTo(mX + i*22 + 22 - 160 + i*60, H);
          ctx.lineTo(mX + i*22 + 18, mY+48);
          ctx.closePath(); ctx.fill();
        }
        ctx.restore();

        // Ground with road
        ctx.fillStyle=`rgba(8,12,8,${alpha*0.9})`; ctx.fillRect(0,H*0.70,W,H*0.30);
        // Dirt path catching moonlight
        const roadG = ctx.createLinearGradient(0,H*0.70,0,H);
        roadG.addColorStop(0,`rgba(40,38,28,${alpha*0.5})`);
        roadG.addColorStop(1,`rgba(28,26,18,${alpha*0.5})`);
        ctx.fillStyle=roadG;
        ctx.beginPath(); ctx.moveTo(W*0.38,H*0.70); ctx.lineTo(W*0.62,H*0.70); ctx.lineTo(W*0.80,H); ctx.lineTo(W*0.20,H); ctx.closePath(); ctx.fill();

        // Ground mist (wisps drifting left)
        for (let i=0;i<5;i++) {
          const mx2 = (W*0.1 + i*W*0.18 + t*12)%W;
          const ma = 0.06+0.04*Math.sin(t*0.3+i);
          ctx.fillStyle=`rgba(140,150,180,${alpha*ma})`;
          ctx.beginPath(); ctx.ellipse(mx2, H*0.74, 80+i*20, 14, 0, 0, Math.PI*2); ctx.fill();
        }

        // Prince silhouette — detailed hooded traveller
        const px = W*0.45, py = H*0.76;
        const fig = `rgba(18,18,30,${alpha*0.92})`;
        const figL = `rgba(28,28,48,${alpha*0.85})`;  // lighter side (moonlit)
        // Legs / boots
        ctx.fillStyle=fig; ctx.fillRect(px-14, py-52, 16, 52); ctx.fillRect(px+2, py-52, 16, 52);
        // Body
        ctx.fillStyle=figL;
        ctx.beginPath(); ctx.moveTo(px-22,py-52); ctx.lineTo(px-18,py-115); ctx.lineTo(px+18,py-115); ctx.lineTo(px+22,py-52); ctx.closePath(); ctx.fill();
        // Cloak spreading wide
        ctx.fillStyle=fig;
        ctx.beginPath();
        ctx.moveTo(px-18,py-110); ctx.lineTo(px-58,py-2); ctx.lineTo(px-30,py); ctx.lineTo(px-18,py-52); ctx.closePath(); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(px+18,py-110); ctx.lineTo(px+60,py-5); ctx.lineTo(px+32,py); ctx.lineTo(px+18,py-52); ctx.closePath(); ctx.fill();
        // Hood peak
        ctx.fillStyle=fig;
        ctx.beginPath(); ctx.moveTo(px-22,py-110); ctx.lineTo(px,py-148); ctx.lineTo(px+22,py-110); ctx.closePath(); ctx.fill();
        // Head inside hood
        ctx.beginPath(); ctx.arc(px, py-118, 18, 0, Math.PI*2); ctx.fill();
        // Travelling pack on back (right shoulder)
        ctx.fillStyle=`rgba(40,28,16,${alpha*0.8})`;
        ctx.beginPath(); ctx.arc(px+26, py-98, 14, 0, Math.PI*2); ctx.fill();
        // Walking stick
        ctx.strokeStyle=`rgba(60,40,20,${alpha*0.7})`; ctx.lineWidth=3;
        ctx.beginPath(); ctx.moveTo(px+36,py-86); ctx.lineTo(px+48,py+2); ctx.stroke();

        // Shadow on ground
        ctx.fillStyle=`rgba(0,0,0,${alpha*0.28})`;
        ctx.beginPath(); ctx.ellipse(px+6,py,28,7,0,0,Math.PI*2); ctx.fill();
        break;
      }
        
      case 'village': {
        // Night sky with stars
        const villageSky = ctx.createLinearGradient(0,0,0,H);
        villageSky.addColorStop(0, `rgba(4,6,20,${alpha})`);
        villageSky.addColorStop(0.6, `rgba(10,18,35,${alpha})`);
        villageSky.addColorStop(1, `rgba(20,30,15,${alpha})`);
        ctx.fillStyle = villageSky; ctx.fillRect(0,0,W,H);

        // Stars
        for (const s of stars) {
          const tw = 0.4 + 0.6*Math.abs(Math.sin(t*0.4+s.phase));
          ctx.beginPath(); ctx.arc(s.x, s.y * 0.6, s.r*0.5, 0, Math.PI*2);
          ctx.fillStyle = `rgba(210,210,190,${alpha*tw*0.6})`; ctx.fill();
        }

        // Moon low on horizon
        const moonX = W*0.78, moonY = H*0.22;
        ctx.fillStyle = `rgba(220,215,180,${alpha*0.5})`;
        ctx.beginPath(); ctx.arc(moonX, moonY, 38, 0, Math.PI*2); ctx.fill();
        // Moon glow
        const moonG = ctx.createRadialGradient(moonX, moonY, 20, moonX, moonY, 120);
        moonG.addColorStop(0, `rgba(200,200,140,${alpha*0.18})`);
        moonG.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle=moonG; ctx.fillRect(moonX-130,moonY-130,260,260);

        // Distant hills (rolling silhouette)
        ctx.fillStyle = `rgba(12,22,10,${alpha*0.9})`;
        ctx.beginPath(); ctx.moveTo(0, H*0.58);
        ctx.bezierCurveTo(W*0.1, H*0.44, W*0.2, H*0.52, W*0.35, H*0.50);
        ctx.bezierCurveTo(W*0.5, H*0.48, W*0.6, H*0.55, W*0.75, H*0.46);
        ctx.bezierCurveTo(W*0.88, H*0.38, W*0.95, H*0.50, W, H*0.52);
        ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();

        // Ground
        ctx.fillStyle = `rgba(15,28,12,${alpha})`;
        ctx.fillRect(0, H*0.66, W, H*0.34);
        // Path of moonlight on ground
        ctx.fillStyle = `rgba(180,180,120,${alpha*0.04})`;
        ctx.beginPath(); ctx.moveTo(moonX-80,H*0.66); ctx.lineTo(moonX+80,H*0.66); ctx.lineTo(W,H); ctx.lineTo(0,H); ctx.closePath(); ctx.fill();

        // Draw a village house
        const drawHouse = (hx, hy, w, h, roofH, wallColor, roofColor, winAlpha) => {
          // Wall
          ctx.fillStyle = wallColor; ctx.fillRect(hx, hy, w, h);
          // Shading (left darker)
          ctx.fillStyle = `rgba(0,0,0,0.2)`; ctx.fillRect(hx, hy, w*0.3, h);
          // Roof
          ctx.fillStyle = roofColor;
          ctx.beginPath(); ctx.moveTo(hx-6, hy); ctx.lineTo(hx+w/2, hy-roofH); ctx.lineTo(hx+w+6, hy); ctx.closePath(); ctx.fill();
          // Roof ridge shadow
          ctx.fillStyle = `rgba(0,0,0,0.2)`;
          ctx.beginPath(); ctx.moveTo(hx-6, hy); ctx.lineTo(hx+w/2, hy-roofH); ctx.lineTo(hx+w*0.45, hy-roofH); ctx.lineTo(hx, hy); ctx.closePath(); ctx.fill();
          // Windows
          const winW = w*0.18, winH = h*0.28, winFlicker = 0.55+0.2*Math.sin(t*1.8+hx);
          ctx.fillStyle = `rgba(255,190,80,${winAlpha*winFlicker})`;
          ctx.fillRect(hx+w*0.18, hy+h*0.28, winW, winH);
          ctx.fillRect(hx+w*0.58, hy+h*0.28, winW, winH);
          // Window cross
          ctx.strokeStyle = `rgba(60,40,10,${winAlpha*0.5})`; ctx.lineWidth=1;
          ctx.beginPath(); ctx.moveTo(hx+w*0.18+winW/2, hy+h*0.28); ctx.lineTo(hx+w*0.18+winW/2, hy+h*0.28+winH); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(hx+w*0.18, hy+h*0.28+winH/2); ctx.lineTo(hx+w*0.18+winW, hy+h*0.28+winH/2); ctx.stroke();
          // Door
          ctx.fillStyle = `rgba(50,30,10,${alpha*0.9})`;
          ctx.fillRect(hx+w*0.42, hy+h*0.6, w*0.18, h*0.4);
          // Chimney
          ctx.fillStyle = `rgba(40,30,20,${alpha*0.8})`;
          ctx.fillRect(hx+w*0.68, hy-roofH*0.5, w*0.10, roofH*0.5+8);
          // Chimney smoke
          for (let s2=0;s2<3;s2++) {
            ctx.fillStyle = `rgba(80,80,70,${alpha*0.12*(1-s2/3)})`;
            ctx.beginPath();
            ctx.arc(hx+w*0.73+Math.sin(t*0.6+s2+hx)*4, hy-roofH*0.5-8-s2*14, 6+s2*3, 0, Math.PI*2);
            ctx.fill();
          }
        }

        const baseY = H*0.82;
        // Background houses (smaller, darker)
        drawHouse(W*0.08, baseY-55, 70, 55, 34, `rgba(25,18,12,${alpha*0.7})`, `rgba(35,18,8,${alpha*0.7})`, alpha*0.25);
        drawHouse(W*0.78, baseY-48, 62, 48, 30, `rgba(25,18,12,${alpha*0.7})`, `rgba(35,18,8,${alpha*0.7})`, alpha*0.2);
        // Foreground houses
        drawHouse(W*0.22, baseY-75, 90, 75, 46, `rgba(55,38,22,${alpha*0.9})`, `rgba(80,38,15,${alpha*0.9})`, alpha*0.5);
        drawHouse(W*0.42, baseY-90, 105, 90, 55, `rgba(60,40,22,${alpha*0.9})`, `rgba(90,42,16,${alpha*0.9})`, alpha*0.55);
        drawHouse(W*0.63, baseY-68, 82, 68, 40, `rgba(52,35,20,${alpha*0.9})`, `rgba(75,36,14,${alpha*0.9})`, alpha*0.45);

        // Warm green glow at ground (fireflies / hearth light spillover)
        const vg = ctx.createRadialGradient(W/2, H*0.82, 20, W/2, H*0.82, 220);
        vg.addColorStop(0, `rgba(80,120,40,${alpha*0.08})`);
        vg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle=vg; ctx.fillRect(0,H*0.55,W,H*0.45);
        break;
      }
        
      case 'castle': {
        // Overcast night — Aldric's seat of power
        const castleSky = ctx.createLinearGradient(0,0,0,H);
        castleSky.addColorStop(0, `rgba(4,4,14,${alpha})`);
        castleSky.addColorStop(0.55, `rgba(8,6,20,${alpha})`);
        castleSky.addColorStop(1, `rgba(14,10,25,${alpha})`);
        ctx.fillStyle=castleSky; ctx.fillRect(0,0,W,H);

        // A few dim stars breaking through clouds
        for (const s of stars) {
          if (s.phase < 1.2) continue;
          ctx.beginPath(); ctx.arc(s.x, s.y*0.4, s.r*0.4, 0, Math.PI*2);
          ctx.fillStyle=`rgba(160,155,180,${alpha*0.3*(0.3+0.7*Math.abs(Math.sin(t*0.3+s.phase)))})`; ctx.fill();
        }

        // Rolling dark cloud layers
        for (let cl=0;cl<3;cl++) {
          const cloudAlpha = 0.12 + cl*0.06;
          const cloudX = (t * (8+cl*4) * (cl%2?1:-1)) % (W+200) - 100;
          ctx.fillStyle=`rgba(20,16,32,${alpha*cloudAlpha})`;
          for (let ci=0;ci<5;ci++) {
            ctx.beginPath(); ctx.arc((cloudX+ci*180+cl*120)%W, 60+cl*55, 80+ci*20, 0, Math.PI*2); ctx.fill();
          }
        }

        // Distant mountain silhouette behind castle
        ctx.fillStyle=`rgba(8,6,16,${alpha*0.85})`;
        ctx.beginPath(); ctx.moveTo(0,H*0.65);
        ctx.bezierCurveTo(W*0.08,H*0.40, W*0.18,H*0.50, W*0.28,H*0.42);
        ctx.bezierCurveTo(W*0.38,H*0.34, W*0.45,H*0.44, W*0.50,H*0.38);
        ctx.bezierCurveTo(W*0.56,H*0.32, W*0.62,H*0.46, W*0.72,H*0.40);
        ctx.bezierCurveTo(W*0.82,H*0.35, W*0.90,H*0.48, W,H*0.52);
        ctx.lineTo(W,H); ctx.lineTo(0,H); ctx.closePath(); ctx.fill();

        // Ground mist
        for (let mi=0;mi<4;mi++) {
          ctx.fillStyle=`rgba(60,55,80,${alpha*0.07})`;
          ctx.beginPath(); ctx.ellipse(W*0.25+mi*W*0.18, H*0.80, 120+mi*30, 22, 0, 0, Math.PI*2); ctx.fill();
        }

        // Castle base / ground
        ctx.fillStyle=`rgba(10,8,18,${alpha})`; ctx.fillRect(0,H*0.72,W,H*0.28);

        const cx2 = W/2, base = H*0.72;
        const dark = (a2) => `rgba(16,12,24,${alpha*a2})`;
        const mid =  (a2) => `rgba(22,17,34,${alpha*a2})`;

        // --- Castle structure (back to front) ---
        // Far wing walls (very dark)
        ctx.fillStyle=dark(0.7);
        ctx.fillRect(cx2-220, base-80, 55, 80);
        ctx.fillRect(cx2+165, base-80, 55, 80);
        // Far wing battlements
        ctx.fillStyle=dark(0.8);
        for (let i=0;i<4;i++) { ctx.fillRect(cx2-220+i*14, base-88, 8, 10); }
        for (let i=0;i<4;i++) { ctx.fillRect(cx2+165+i*14, base-88, 8, 10); }

        // Outer flanking towers
        ctx.fillStyle=mid(0.8);
        ctx.fillRect(cx2-170, base-160, 45, 160);
        ctx.fillRect(cx2+125, base-160, 45, 160);
        // Conical tower roofs
        ctx.fillStyle=dark(0.9);
        ctx.beginPath(); ctx.moveTo(cx2-170, base-160); ctx.lineTo(cx2-147, base-210); ctx.lineTo(cx2-125, base-160); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx2+125, base-160); ctx.lineTo(cx2+147, base-210); ctx.lineTo(cx2+170, base-160); ctx.closePath(); ctx.fill();
        // Tower battlements
        for (let i=0;i<4;i++) {
          ctx.fillStyle=dark(0.95);
          ctx.fillRect(cx2-170+i*11, base-168, 8, 10);
          ctx.fillRect(cx2+125+i*11, base-168, 8, 10);
        }

        // Main curtain wall
        ctx.fillStyle=mid(0.9);
        ctx.fillRect(cx2-130, base-120, 260, 120);
        // Wall battlements
        ctx.fillStyle=dark(0.95);
        for (let i=0;i<12;i++) { ctx.fillRect(cx2-130+i*22, base-130, 12, 12); }

        // Gate archway (dark opening)
        ctx.fillStyle=`rgba(0,0,0,${alpha*0.95})`;
        ctx.fillRect(cx2-26, base-65, 52, 65);
        ctx.beginPath(); ctx.arc(cx2, base-65, 26, Math.PI, 0); ctx.fill();
        // Portcullis bars
        ctx.strokeStyle=`rgba(14,10,20,${alpha*0.8})`; ctx.lineWidth=2.5;
        for (let i=0;i<4;i++) { ctx.beginPath(); ctx.moveTo(cx2-18+i*12, base-90); ctx.lineTo(cx2-18+i*12, base); ctx.stroke(); }
        ctx.beginPath(); ctx.moveTo(cx2-26, base-60); ctx.lineTo(cx2+26, base-60); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx2-26, base-45); ctx.lineTo(cx2+26, base-45); ctx.stroke();

        // Central keep (tallest structure)
        ctx.fillStyle=dark(0.95);
        ctx.fillRect(cx2-55, base-260, 110, 260);
        // Keep battlements
        for (let i=0;i<6;i++) { ctx.fillRect(cx2-55+i*18, base-272, 11, 14); }
        // Keep side shading (moonlit right face)
        ctx.fillStyle=`rgba(32,26,48,${alpha*0.4})`;
        ctx.fillRect(cx2+10, base-260, 45, 260);

        // Narrow spire atop keep
        ctx.fillStyle=dark(0.98);
        ctx.beginPath(); ctx.moveTo(cx2-8, base-260); ctx.lineTo(cx2, base-320); ctx.lineTo(cx2+8, base-260); ctx.closePath(); ctx.fill();
        // Flag
        const flagWave = Math.sin(t*1.8)*4;
        ctx.fillStyle=`rgba(130,20,20,${alpha*0.8})`;
        ctx.beginPath(); ctx.moveTo(cx2, base-318); ctx.lineTo(cx2+28+flagWave, base-318); ctx.lineTo(cx2+28+flagWave, base-306); ctx.lineTo(cx2, base-306); ctx.closePath(); ctx.fill();

        // Ominous lit windows — blood red flicker
        const castleWin = (wx, wy, wr) => {
          const flicker = 0.6 + 0.4*Math.sin(t*2.5+wx);
          ctx.fillStyle=`rgba(200,60,40,${alpha*flicker*0.7})`;
          ctx.beginPath(); ctx.arc(wx, wy, wr, 0, Math.PI*2); ctx.fill();
          const wg = ctx.createRadialGradient(wx,wy,1,wx,wy,wr*3.5);
          wg.addColorStop(0,`rgba(200,50,30,${alpha*flicker*0.3})`);
          wg.addColorStop(1,'rgba(0,0,0,0)');
          ctx.fillStyle=wg; ctx.fillRect(wx-wr*4,wy-wr*4,wr*8,wr*8);
        }
        castleWin(cx2, base-220, 7);
        castleWin(cx2-80, base-100, 5);
        castleWin(cx2+82, base-108, 5);
        castleWin(cx2-148, base-100, 4);
        castleWin(cx2+148, base-106, 4);

        // Wall torches (amber glow pools)
        for (let ti=0;ti<3;ti++) {
          const tx2 = cx2-120+ti*120, ty2 = base-40;
          const tg = ctx.createRadialGradient(tx2,ty2,3,tx2,ty2,35);
          tg.addColorStop(0,`rgba(255,150,30,${alpha*(0.35+0.1*Math.sin(t*3+ti))})`);
          tg.addColorStop(1,'rgba(0,0,0,0)');
          ctx.fillStyle=tg; ctx.fillRect(tx2-36,ty2-36,72,72);
          ctx.fillStyle=`rgba(255,200,80,${alpha*0.8})`; ctx.fillRect(tx2-2,ty2-4,4,8);
        }
        break;
      }
        
      case 'fire':
        // Actual animated fire
        ctx.fillStyle = `rgba(10,5,0,${alpha})`;
        ctx.fillRect(0, 0, W, H);
        
        // Multiple fire sources
        for (let fx = 0; fx < 5; fx++) {
          const fireX = 150 + fx * 150;
          const fireY = H/2 + 100;
          
          // Fire particles
          for (let i = 0; i < 15; i++) {
            const flicker = Math.sin(t * 5 + i + fx) * 0.5 + 0.5;
            const fy = fireY - i * 8 - Math.sin(t * 3 + i) * 10;
            const fsize = (15 - i) * (0.8 + flicker * 0.4);
            
            // Flame colors
            const colors = [
              `rgba(255,100,20,${alpha * (1 - i/15) * 0.8})`,
              `rgba(255,180,50,${alpha * (1 - i/15) * 0.6})`,
              `rgba(255,220,100,${alpha * (1 - i/15) * 0.4})`
            ];
            
            ctx.fillStyle = colors[i % 3];
            ctx.beginPath();
            ctx.arc(fireX + Math.sin(t * 2 + i) * 15, fy, fsize, 0, Math.PI*2);
            ctx.fill();
          }
        }
        
        // Burning building silhouette
        ctx.fillStyle = `rgba(20,10,5,${alpha * 0.8})`;
        ctx.fillRect(W/2-60, H/2+50, 120, 80);
        ctx.beginPath();
        ctx.moveTo(W/2-70, H/2+50);
        ctx.lineTo(W/2, H/2+10);
        ctx.lineTo(W/2+70, H/2+50);
        ctx.fill();
        
        // Smoke
        for (let s = 0; s < 8; s++) {
          const smokeY = H/2 - s * 30 - t * 20;
          const smokeX = W/2 + Math.sin(t + s) * 40;
          ctx.fillStyle = `rgba(60,50,40,${alpha * 0.3 * (1 - s/8)})`;
          ctx.beginPath();
          ctx.arc(smokeX, smokeY % H, 20 + s * 5, 0, Math.PI*2);
          ctx.fill();
        }
        break;
        
      case 'fade':
      default:
        // Just stars
        for (const s of stars) {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r * 0.4, 0, Math.PI*2);
          ctx.fillStyle = `rgba(200,200,180,${alpha * 0.25})`;
          ctx.fill();
        }
        break;
    }
  }

  function drawPrologue() {
    // Deep black background
    ctx.fillStyle = '#02020a';
    ctx.fillRect(0, 0, W, H);

    const frame = DATA.STORY.prologueFrames[prologueFrame];
    if (!frame) return;

    // Draw scene background
    drawPrologueScene(frame.scene || 'stars', prologueFadeAmt);

    ctx.globalAlpha = prologueFadeAmt;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Text with shadow for better readability
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 20;
    
    const totalH = frame.lines.length * 34;
    let startY = H/2 - totalH/2;
    for (const line of frame.lines) {
      ctx.fillStyle = '#d4c8a8';
      ctx.font = line.startsWith('Ten') || line.startsWith('And') ? 'italic 22px Georgia' : '20px Georgia';
      ctx.fillText(line, W/2, startY);
      startY += 34;
    }
    
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;

    // Cinematic letterbox bars (widescreen film look)
    const barH = 56;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, barH);
    ctx.fillRect(0, H - barH, W, barH);

    // Frame counter / skip hint (inside bottom bar)
    ctx.fillStyle = `rgba(120,100,70,${prologueFadeAmt * 0.65})`;
    ctx.font = '11px Georgia';
    ctx.fillText(INPUT.isTouch() ? 'Tap to skip' : 'Enter to skip · Space for next scene', W/2, H - barH/2);
    ctx.textAlign = 'left';
  }

  // ── Shop (Phase 3a economy) ──────────────────────────────────
  // A town merchant. main.js owns gold/inventory; the shop calls back to
  // buy/sell and reads live gold via getters passed at open time.
  let shopOpen = false;
  let shopTab  = 0;     // 0 = Buy, 1 = Sell
  let shopIdx  = 0;
  let shopApi  = null;  // { getGold, getStock, getSellables, buy, sell, shopName }
  let shopMsg  = '';    // transient feedback line
  let shopMsgT = 0;

  function openShop(api) {
    shopApi  = api;
    shopOpen = true;
    shopTab  = 0;
    shopIdx  = 0;
    shopMsg  = '';
    if (typeof AUDIO !== 'undefined' && AUDIO.sfx) AUDIO.sfx.menuOpen();
  }
  function closeShop() { shopOpen = false; shopApi = null; }
  function isShopOpen() { return shopOpen; }

  // Rows currently shown for the active tab.
  function shopRows() {
    if (!shopApi) return [];
    return shopTab === 0 ? shopApi.getStock() : shopApi.getSellables();
  }

  function setShopMsg(t) { shopMsg = t; shopMsgT = 1600; }

  function updateShop(dt) {
    if (!shopOpen || !shopApi) return;
    if (shopMsgT > 0) shopMsgT -= dt; else shopMsg = '';

    if (INPUT.wasPressed('Escape')) { closeShop(); return; }
    // Left/right (or Q/E) toggles the Buy/Sell tab.
    if (INPUT.wasPressed('ArrowLeft') || INPUT.wasPressed('q') || INPUT.wasPressed('Q') ||
        INPUT.wasPressed('ArrowRight')|| INPUT.wasPressed('e') || INPUT.wasPressed('E')) {
      shopTab = shopTab === 0 ? 1 : 0; shopIdx = 0;
    }
    const rows = shopRows();
    if (INPUT.wasPressed('ArrowUp')   || INPUT.wasPressed('w') || INPUT.wasPressed('W'))
      shopIdx = Math.max(0, shopIdx - 1);
    if (INPUT.wasPressed('ArrowDown') || INPUT.wasPressed('s') || INPUT.wasPressed('S'))
      shopIdx = Math.min(Math.max(0, rows.length - 1), shopIdx + 1);

    let acted = INPUT.didAdvance();
    const click = INPUT.consumeClick();
    if (click) {
      if (hit(click, W-140, H-48, 100, 28)) { closeShop(); return; }
      const tab = hitIndex(click, [0, 1].map(i => ({ x: 60 + i * 140, y: 70, w: 130, h: 26 })));
      if (tab >= 0) { shopTab = tab; shopIdx = 0; return; }
      const { size, height, start } = shopPage();
      if (hit(click, 650, 478, 82, 46)) {
        shopIdx = Math.max(0, start - size);
        return;
      }
      if (hit(click, 754, 478, 82, 46)) {
        if (start + size < rows.length) shopIdx = start + size;
        return;
      }
      const rects = rows.slice(start, start + size).map((_, i) =>
        ({ x: 46, y: 120 + i * height, w: 578, h: height - 2 }));
      const index = hitIndex(click, rects);
      if (index >= 0) {
        const row = start + index;
        acted = shopIdx === row;
        shopIdx = row;
      }
    }

    if (acted && rows[shopIdx]) {
      const row = rows[shopIdx];
      if (shopTab === 0) {
        const r = shopApi.buy(row.key);
        setShopMsg(r.ok ? `Bought ${row.name}.` : (r.reason || 'Cannot buy.'));
      } else {
        const r = shopApi.sell(row.key);
        setShopMsg(r.ok ? `Sold ${row.name} for ${r.gold}g.` : (r.reason || 'Cannot sell.'));
        const nr = shopRows();
        if (shopIdx >= nr.length) shopIdx = Math.max(0, nr.length - 1);
      }
      shopIdx = Math.min(shopIdx, Math.max(0, shopRows().length - 1));
    }
  }

  function shopPage() {
    const height = INPUT.isTouch() ? 44 : 30;
    const size = Math.floor(420 / height);
    return { size, height, start: Math.floor(shopIdx / size) * size };
  }

  function drawShop() {
    if (!shopOpen || !shopApi) return;
    // Backdrop
    ctx.fillStyle = 'rgba(10,6,3,0.92)';
    ctx.fillRect(0, 0, W, H);
    // Frame
    ctx.strokeStyle = '#7a5530'; ctx.lineWidth = 2;
    roundRect(ctx, 30, 24, W-60, H-56, 6); ctx.stroke();

    // Title + gold
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#e8c877'; ctx.font = 'bold 20px Georgia';
    ctx.fillText(shopApi.shopName || 'Merchant', 50, 52);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffdd66'; ctx.font = 'bold 16px Georgia';
    ctx.fillText(`Gold: ${shopApi.getGold()}`, W-50, 52);
    ctx.textAlign = 'left';

    // Tabs
    const tabs = ['Buy', 'Sell'];
    for (let i = 0; i < 2; i++) {
      const tx = 60 + i * 140, ty = 70;
      ctx.fillStyle = shopTab === i ? '#5a3d1f' : 'rgba(40,28,16,0.6)';
      roundRect(ctx, tx, ty, 130, 26, 4); ctx.fill();
      ctx.strokeStyle = shopTab === i ? '#c89b4a' : '#4a3520'; ctx.lineWidth = 1;
      roundRect(ctx, tx, ty, 130, 26, 4); ctx.stroke();
      ctx.fillStyle = shopTab === i ? '#ffe9b0' : '#998866';
      ctx.font = '14px Georgia'; ctx.textAlign = 'center';
      ctx.fillText(tabs[i], tx + 65, ty + 18);
    }
    ctx.textAlign = 'left';

    // Rows
    const rows = shopRows();
    const rowY0 = 120;
    if (rows.length === 0) {
      ctx.fillStyle = '#887766'; ctx.font = 'italic 14px Georgia';
      ctx.fillText(shopTab === 0 ? 'Nothing in stock.' : 'You have nothing to sell.', 60, rowY0 + 20);
    }
    const { size, height, start } = shopPage();
    const rowTextY = INPUT.isTouch() ? 27 : 16;
    for (let i = start; i < Math.min(start + size, rows.length); i++) {
      const r = rows[i], y = rowY0 + (i - start) * height;
      const sel = i === shopIdx;
      if (sel) { ctx.fillStyle = 'rgba(120,80,30,0.45)'; roundRect(ctx, 46, y, 578, height - 2, 4); ctx.fill(); }
      ctx.fillStyle = sel ? '#ffe9b0' : '#ccbb99'; ctx.font = INPUT.isTouch() ? '18px Georgia' : '14px Georgia';
      ctx.fillText(r.name + (r.count ? ` ×${r.count}` : ''), 56, y + rowTextY);
      ctx.fillStyle = '#99aa88'; ctx.font = '11px Georgia';
      ctx.fillText(r.desc || '', 265, y + rowTextY, 320);
      // Price (buy = full, sell = half shown)
      ctx.textAlign = 'right';
      ctx.fillStyle = shopTab === 0
        ? (shopApi.getGold() >= r.price ? '#ffdd66' : '#aa5544')
        : '#88cc88';
      ctx.font = 'bold 13px Georgia';
      ctx.fillText(`${shopTab === 0 ? r.price : Math.floor(r.price/2)}g`, 616, y + rowTextY);
      ctx.textAlign = 'left';
    }

    // Detail / stats of the selected item
    const selRow = rows[shopIdx];
    if (selRow) {
      ctx.strokeStyle = '#4a3520'; ctx.lineWidth = 1;
      roundRect(ctx, 640, 116, W-690, H-176, 5); ctx.stroke();
      ctx.fillStyle = '#e8c877'; ctx.font = 'bold 13px Georgia';
      ctx.fillText(selRow.name, 654, 138);
      ctx.fillStyle = '#bbaa88'; ctx.font = '11px Georgia';
      ctx.fillText(selRow.desc || '', 654, 158);
      if (selRow.chars) {
        ctx.fillStyle = '#8899aa';
        ctx.fillText('For: ' + selRow.chars.join(', '), 654, 200);
      }
    }

    if (rows.length > size) {
      drawPageControl(650, 478, '‹', start > 0, 82);
      drawPageControl(754, 478, '›', start + size < rows.length, 82);
    }

    // Message + controls
    if (shopMsg) {
      ctx.fillStyle = '#ffcc66'; ctx.font = 'italic 13px Georgia';
      ctx.fillText(shopMsg, 50, H-58);
    }
    ctx.fillStyle = '#777'; ctx.font = '11px Georgia';
    ctx.fillText(INPUT.isTouch() ? 'Tap a row to select, then tap again or press A' : '↑↓ Select  ·  ←→ Buy/Sell  ·  Enter Confirm  ·  Esc Leave', 50, H-30);
    // Exit button
    ctx.fillStyle = 'rgba(80,30,20,0.7)'; roundRect(ctx, W-140, H-48, 100, 28, 4); ctx.fill();
    ctx.strokeStyle = '#aa5544'; roundRect(ctx, W-140, H-48, 100, 28, 4); ctx.stroke();
    ctx.fillStyle = '#ffbbaa'; ctx.font = '13px Georgia'; ctx.textAlign = 'center';
    ctx.fillText('Leave', W-90, H-30); ctx.textAlign = 'left';
  }

  // ── World HUD ────────────────────────────────────────────────
  function drawWorldHUD(party, locationName, actProgress) {
    // Location name (bottom left) with fade
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    roundRect(ctx, 8, H-38, 260, 30, 4); ctx.fill();
    ctx.strokeStyle = '#443322'; ctx.lineWidth=1;
    roundRect(ctx, 8, H-38, 260, 30, 4); ctx.stroke();
    ctx.fillStyle = '#ccaa66';
    ctx.font = '13px Georgia';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(locationName || 'Valdris', 16, H-23);

    // Act progress indicator (bottom left, above location)
    if (actProgress > 0) {
      const actLabel = actProgress >= 12 ? 'Epilogue' :
                       actProgress >= 10 ? `Act ${actProgress} — Endgame` :
                       `Act ${actProgress}`;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      roundRect(ctx, 8, H-68, 160, 22, 3); ctx.fill();
      ctx.fillStyle = '#887744'; ctx.font = 'italic 11px Georgia';
      ctx.fillText(`${actLabel}`, 14, H-57);
    }

    // Controls hint
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    roundRect(ctx, 278, H-38, 370, 30, 4); ctx.fill();
    ctx.fillStyle = '#777777';
    ctx.font = '11px Georgia';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(INPUT.isTouch() ? 'Tap to walk or talk · Hold to inspect' : 'WASD/Arrows: Move  |  Enter/Space: Talk  |  Tab/I: Menu', 286, H-23);

    // Party status panel (top right)
    const px = W - 190, py = 8;
    const ph = party.length * 28 + 14;
    ctx.fillStyle = 'rgba(0,0,0,0.80)';
    roundRect(ctx, px-4, py-4, 194, ph+8, 4); ctx.fill();
    ctx.strokeStyle = '#443322'; ctx.lineWidth = 1;
    roundRect(ctx, px-4, py-4, 194, ph+8, 4); ctx.stroke();
    ctx.strokeStyle = '#665533'; ctx.lineWidth = 0.5;
    roundRect(ctx, px-2, py-2, 190, ph+4, 3); ctx.stroke();

    for (let i = 0; i < party.length; i++) {
      const ch = party[i];
      const ry = py + 4 + i * 28;
      const isDead = ch.dead || ch.hp <= 0;

      // Color dot (portrait-style mini circle)
      ctx.beginPath(); ctx.arc(px+9, ry+9, 7, 0, Math.PI*2);
      const dotGrad = ctx.createRadialGradient(px+7, ry+7, 1, px+9, ry+9, 7);
      dotGrad.addColorStop(0, isDead ? '#444' : hexAlpha(ch.color, 0.9));
      dotGrad.addColorStop(1, isDead ? '#222' : hexAlpha(ch.color, 0.5));
      ctx.fillStyle = dotGrad; ctx.fill();
      ctx.strokeStyle = isDead ? '#333' : '#888'; ctx.lineWidth=1; ctx.stroke();

      // Name & level
      ctx.fillStyle = isDead ? '#555' : (ch.color || '#fff');
      ctx.font = 'bold 11px Georgia';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(ch.name, px+20, ry+1);
      ctx.fillStyle = isDead ? '#443333' : '#aaa888';
      ctx.font = '9px Georgia';
      ctx.fillText(`Lv${ch.level}`, px+20, ry+12);

      // HP bar (wider)
      const bw = 80, bh = 5;
      const bx = px+68, by = ry+2;
      ctx.fillStyle = '#220000'; ctx.fillRect(bx, by, bw, bh);
      const hp = isDead ? 0 : (ch.hp / ch.maxHp);
      ctx.fillStyle = hp > 0.6 ? '#33cc44' : hp > 0.3 ? '#eecc00' : hp > 0 ? '#cc2222' : '#440000';
      ctx.fillRect(bx, by, Math.floor(bw * Math.max(0,hp)), bh);
      ctx.strokeStyle = '#444'; ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bw, bh);

      // HP number overlay
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font='7px Arial';
      ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText(`${ch.hp}/${ch.maxHp}`, bx+bw/2, by+bh/2);

      // MP bar
      const mpbh = 4;
      const mpbx = bx, mpby = by + 7;
      ctx.fillStyle = '#001133'; ctx.fillRect(mpbx, mpby, bw, mpbh);
      const maxMp = ch.maxMp || 1;
      const mp = Math.max(0, ch.mp / maxMp);
      ctx.fillStyle = '#2255cc';
      ctx.fillRect(mpbx, mpby, Math.floor(bw * Math.max(0,mp)), mpbh);
      ctx.strokeStyle = '#222244'; ctx.lineWidth = 1;
      ctx.strokeRect(mpbx, mpby, bw, mpbh);

      if (ch.wounded) drawWoundBadge(px+115,ry+20,65);

      // DEAD indicator
      if (isDead) {
        ctx.fillStyle = 'rgba(180,0,0,0.7)';
        ctx.font = 'bold 9px Arial'; ctx.textAlign='center'; ctx.textBaseline='middle';
        ctx.fillText('KO', bx+bw/2, by+bh/2+2);
      }
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  }

  // Native controls keep the world panels usable at any canvas scale.
  const worldPanel = document.getElementById('world-panel');
  const worldPanelTitle = document.getElementById('world-panel-title');
  const worldPanelContent = document.getElementById('world-panel-content');
  const chronicleLauncher = document.getElementById('chronicle-open');
  let panelUsesArrows = false;
  let chronicleCallback = null;
  let chronicleTab = 0;
  let chroniclePage = 0;

  document.getElementById('world-panel-close').addEventListener('click', () => worldPanel.close());
  chronicleLauncher.addEventListener('click', () => {
    chronicleLauncher.blur();
    openChronicle();
  });
  worldPanel.addEventListener('keydown', event => {
    if (!panelUsesArrows || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const buttons = [...worldPanelContent.querySelectorAll('button:not(:disabled)')];
    if (!buttons.length) return;
    const current = buttons.indexOf(document.activeElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const next = current < 0 ? (delta === 1 ? 0 : buttons.length - 1)
      : (current + delta + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next].focus();
  });

  function panelElement(tag, text, parent, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    parent.append(element);
    return element;
  }

  function panelButton(parent, label, action, detail) {
    const button = panelElement('button', label, parent);
    button.type = 'button';
    button.disabled = !action;
    if (detail) panelElement('small', detail, button);
    if (action) button.addEventListener('click', action);
    return button;
  }

  function openActionCard(title, choices, prompt) {
    panelUsesArrows = true;
    worldPanelTitle.textContent = title;
    worldPanelContent.replaceChildren();
    if (prompt) panelElement('p', prompt, worldPanelContent);
    const actions = panelElement('div', '', worldPanelContent, 'world-panel-actions');
    for (const { label, action, detail } of choices) {
      panelButton(actions, label, action && (() => {
        worldPanel.close();
        action();
      }), detail);
    }
    INPUT.clearClicks();
    if (!worldPanel.open) worldPanel.showModal();
    actions.querySelector('button:not(:disabled)')?.focus();
  }

  function openChronicle() {
    if (!menuOpen || dialogueActive || !chronicleCallback) return;
    menuTab = 5;
    panelUsesArrows = false;
    renderChronicle();
    INPUT.clearClicks();
    if (!worldPanel.open) worldPanel.showModal();
    worldPanelContent.querySelector('[aria-pressed="true"]')?.focus();
  }

  function renderChronicle() {
    const data = chronicleCallback();
    const entries = [data.lore, data.quests, data.pairs][chronicleTab];
    chroniclePage = Math.max(0, Math.min(chroniclePage, entries.length - 1));
    worldPanelTitle.textContent = 'Chronicle';
    worldPanelContent.replaceChildren();
    const tabs = panelElement('nav', '', worldPanelContent, 'world-panel-tabs');
    tabs.setAttribute('aria-label', 'Chronicle sections');
    ['Lore', 'Quests', 'Bonds'].forEach((label, index) => {
      const button = panelButton(tabs, label, () => {
        chronicleTab = index;
        chroniclePage = 0;
        renderChronicle();
        worldPanelContent.querySelector('[aria-pressed="true"]').focus();
      });
      button.setAttribute('aria-pressed', String(index === chronicleTab));
    });
    const entry = entries[chroniclePage];
    const body = panelElement('section', '', worldPanelContent, 'world-panel-entry');
    body.setAttribute('aria-live', 'polite');
    if (!entry) {
      panelElement('p', ['No lore recorded.', 'No side quests accepted yet.', 'Recruit a companion to form a Bond.'][chronicleTab], body);
      return;
    }
    panelElement('h3', entry.title, body);
    if (chronicleTab === 2) {
      const nextRank = DATA.BOND_THRESHOLDS[entry.rank + 1];
      const rankLabel = nextRank ? `Rank ${entry.rank} · ${entry.points} / ${nextRank} points`
        : `Rank 3 · ${entry.points} points · Max rank`;
      panelElement('p', rankLabel, body);
      const progress = panelElement('progress', '', body);
      progress.max = nextRank || DATA.BOND_THRESHOLDS[3];
      progress.value = Math.min(entry.points, progress.max);
      progress.setAttribute('aria-label', rankLabel);
      const bonus = entry.bonus;
      let bonusText = bonus.atk ? `Adjacent · +${bonus.atk}% ATK and DEF` : 'Rank 1 unlocks adjacent combat bonuses.';
      if (bonus.crit) bonusText += ` · +${bonus.crit} pp Crit and EVA`;
      if (bonus.latent) bonusText += ` · +${bonus.latent} Latent per turn`;
      panelElement('p', bonusText, body);
      panelButton(body, entry.rank ? `${entry.seen ? 'Replay' : 'Watch'} · ${entry.vignette}` : 'Campfire unlocks at Rank 1',
        entry.rank && (() => {
          worldPanel.close();
          data.playVignette(entry.id);
        }));
    } else {
      if (entry.status) panelElement('strong', entry.status === 'active' ? 'Active' : 'Completed', body);
      panelElement('p', entry.text, body);
    }
    panelPagination(chroniclePage, entries.length, delta => {
      chroniclePage += delta;
      renderChronicle();
    });
  }

  function panelPagination(index, count, renderPage) {
    if (count <= 1) return;
    const pages = panelElement('nav', '', worldPanelContent, 'world-panel-pages');
    pages.setAttribute('aria-label', 'Chronicle pages');
    const pageChange = delta => {
      renderPage(delta);
      const buttons = worldPanelContent.querySelectorAll('.world-panel-pages button');
      const button = buttons[delta < 0 ? 0 : 1];
      (button.disabled ? buttons[delta < 0 ? 1 : 0] : button).focus();
    };
    panelButton(pages, '‹ Previous', index > 0 && (() => pageChange(-1)));
    panelElement('span', `${index + 1} / ${count}`, pages);
    panelButton(pages, 'Next ›', index < count - 1 && (() => pageChange(1)));
  }

  function openBestiary() {
    const known = Object.entries(menuBestiaryCallback?.() || {}).filter(([, entry]) => entry.seen);
    let page = 0;
    const renderPage = delta => {
      page += delta;
      worldPanelContent.replaceChildren();
      const entry = panelElement('section', '', worldPanelContent, 'world-panel-entry');
      entry.setAttribute('aria-live', 'polite');
      if (!known.length) {
        panelElement('p', 'No enemies discovered yet.', entry);
        return;
      }
      const [key, stats] = known[page];
      const enemy = DATA.ENEMY_TEMPLATES[key];
      panelElement('h3', enemy.name, entry);
      panelElement('p', `HP ${enemy.maxHp} · ATK ${enemy.atk} · DEF ${enemy.def} · Defeated ${stats.count}`, entry);
      panelElement('p', stats.weakKnown?.length ? `Weak to ${stats.weakKnown.join(', ')}` : 'No weaknesses discovered.', entry);
      panelPagination(page, known.length, renderPage);
    };
    panelUsesArrows = false;
    worldPanelTitle.textContent = `Bestiary · ${known.length} / ${Object.keys(DATA.ENEMY_TEMPLATES).length}`;
    renderPage(0);
    INPUT.clearClicks();
    worldPanel.showModal();
  }

  // ── Menu system ──────────────────────────────────────────────
  let menuOpen = false;
  let menuTab  = 0;  // 0=Status, 1=Equipment, 2=Skills, 3=Save, 4=Bestiary
  let menuSaveCallback = null;  // set externally by main.js
  let menuBestiaryCallback = null; // set externally by main.js
  let menuParty   = null;
  let menuEqChar  = 0;
  let menuSkChar  = 0;
  const MENU_TABS = ['Status','Equipment','Skills','Save','Bestiary','Chronicle','Settings'];
  let settingsCallback = null;

  function menuTabRect(i) { return { x: 45 + i * 116, y: 60, w: 111, h: 40 }; }
  function charChipRect(i) { return { x: 56, y: 110 + i * 44, w: 108, h: 38 }; }
  function saveSlotRect(i) { return { x: W/2 - 160, y: 190 + i * 60, w: 320, h: 45 }; }
  function equipSlotRect(i) { return { x: 180, y: 140 + i * 56, w: 661, h: 48 }; }

  function openMenu(party) {
    menuOpen  = true;
    menuTab   = 0;
    menuParty = party;
    menuEqChar = 0;
    menuSkChar = 0;
    chronicleTab = 0;
    chroniclePage = 0;
    chronicleLauncher.hidden = false;
    if (typeof AUDIO !== 'undefined') AUDIO.sfx.menuOpen();
  }

  function closeMenu() {
    menuOpen = false;
    chronicleLauncher.hidden = true;
    if (typeof AUDIO !== 'undefined') AUDIO.sfx.menuClose();
  }
  function isMenuOpen() { return menuOpen; }

  function updateMenu(dt, inventory) {
    if (!menuOpen) return;
    if (INPUT.wasPressed('Escape') || INPUT.wasPressed('Tab') || INPUT.wasPressed('i') || INPUT.wasPressed('I')) {
      closeMenu(); return;
    }
    // Tab switching: Q/E or left/right on top row
    if (INPUT.wasPressed('ArrowLeft')  || INPUT.wasPressed('q') || INPUT.wasPressed('Q'))
      menuTab = Math.max(0, menuTab-1);
    if (INPUT.wasPressed('ArrowRight') || INPUT.wasPressed('e') || INPUT.wasPressed('E'))
      menuTab = Math.min(MENU_TABS.length-1, menuTab+1);

    if (menuTab === 1 || menuTab === 2) {
      if (INPUT.wasPressed('ArrowUp')   || INPUT.wasPressed('w')) {
        if (menuTab===1) menuEqChar = Math.max(0, menuEqChar-1);
        else             menuSkChar = Math.max(0, menuSkChar-1);
      }
      if (INPUT.wasPressed('ArrowDown') || INPUT.wasPressed('s')) {
        if (menuTab===1) menuEqChar = Math.min((menuParty||[]).length-1, menuEqChar+1);
        else             menuSkChar = Math.min((menuParty||[]).length-1, menuSkChar+1);
      }
    }

    if (menuTab === 6 && INPUT.didAdvance()) { settingsCallback?.(); return; }

    if (menuTab === 4 && INPUT.didAdvance()) { openBestiary(); return; }
    if (menuTab === 5 && INPUT.didAdvance()) { openChronicle(); return; }

    chronicleLauncher.hidden = menuTab !== 0 && menuTab !== 5;
    const click = INPUT.consumeClick();
    if (!click) return;
    if (hit(click, W-62, 17, 40, 30)) { closeMenu(); return; }
    const tab = hitIndex(click, MENU_TABS.map((_, i) => menuTabRect(i)));
    if (tab >= 0) {
      menuTab = tab;
      chronicleLauncher.hidden = menuTab !== 0 && menuTab !== 5;
      if (menuTab === 4) openBestiary();
      if (menuTab === 5) openChronicle();
      if (menuTab === 6) settingsCallback?.();
      return;
    }
    if ((menuTab === 1 || menuTab === 2) && menuParty) {
      const char = hitIndex(click, menuParty.map((_, i) => charChipRect(i)));
      if (char >= 0) {
        if (menuTab === 1) menuEqChar = char; else menuSkChar = char;
        return;
      }
      if (menuTab === 1) handleEquipClick(click, menuParty, inventory);
    }
    if (menuTab === 3) {
      const slot = hitIndex(click, [0, 1, 2].map(saveSlotRect));
      if (slot >= 0 && menuSaveCallback) {
        menuSaveCallback(slot);
        AUDIO.sfx.equip();
      }
    }
  }

  function handleEquipClick(click, party, inventory) {
    if (!party || !inventory) return;
    const ch = party[menuEqChar];
    if (!ch) return;
    const slots = ['weapon','armor','accessory'];
    for (let s = 0; s < 3; s++) {
      const { x, y, w, h } = equipSlotRect(s);
      if (hit(click, x, y, w, h)) {
        // Clicked slot — try to cycle equipment available for this slot/char
        const slot = slots[s];
        const available = Object.keys(DATA.EQUIPMENT).filter(k => {
          const e = DATA.EQUIPMENT[k];
          return e.slot === slot && (!e.chars || e.chars.includes(ch.name)) && inventory.includes(k);
        });
        if (available.length === 0) return;
        const current = ch.equipment[slot];
        const idx = current ? available.indexOf(current) : -1;
        const next = available[(idx+1) % (available.length+1)];
        ch.equipment[slot] = (idx === available.length-1) ? null : (next || null);
        DATA.applyEquipment(ch, ch.equipment);
        if (typeof AUDIO !== 'undefined') AUDIO.sfx.equip();
      }
    }
  }

  function drawMenu(party, inventory) {
    if (!menuOpen) return;
    // Backdrop
    ctx.fillStyle = 'rgba(0,0,0,0.88)';
    ctx.fillRect(0, 0, W, H);
    // Panel — Kenney border with dark centre fallback
    if (typeof SPRITES === 'undefined' || !SPRITES.drawPanel(ctx, 'brown', 30, 30, W-60, H-60, 16)) {
      ctx.fillStyle = 'rgba(8,6,18,0.98)';
      roundRect(ctx, 30, 30, W-60, H-60, 8); ctx.fill();
      ctx.strokeStyle = '#554422'; ctx.lineWidth = 2;
      roundRect(ctx, 30, 30, W-60, H-60, 8); ctx.stroke();
      ctx.strokeStyle = '#aa8844'; ctx.lineWidth = 1;
      roundRect(ctx, 34, 34, W-68, H-68, 6); ctx.stroke();
    }

    // Title
    ctx.fillStyle = '#ffdd88';
    ctx.font = 'bold 20px Georgia';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('— MENU —', W/2, 44);

    // Close button
    ctx.fillStyle = '#443322';
    roundRect(ctx, W-62, 17, 40, 30, 4); ctx.fill();
    ctx.fillStyle = '#ff6644'; ctx.font = 'bold 14px Georgia';
    ctx.fillText('✕', W-42, 32);

    // Tab buttons
    for (let i = 0; i < MENU_TABS.length; i++) {
      const { x: tx, y: ty, w, h } = menuTabRect(i);
      const active = i === menuTab;
      ctx.fillStyle = active ? 'rgba(60,40,100,0.95)' : 'rgba(20,16,30,0.8)';
      roundRect(ctx, tx, ty, w, h, 4); ctx.fill();
      ctx.strokeStyle = active ? '#aa88ff' : '#443355'; ctx.lineWidth = 1;
      roundRect(ctx, tx, ty, w, h, 4); ctx.stroke();
      ctx.fillStyle = active ? '#ffffff' : '#888888';
      ctx.font = active ? 'bold 13px Georgia' : '13px Georgia';
      ctx.fillText(MENU_TABS[i], tx + w/2, ty + h/2);
    }

    // Content area
    const cx = 50, cy = 100, cw = W-100, ch2 = H-170;
    ctx.fillStyle = 'rgba(4,2,12,0.6)';
    roundRect(ctx, cx, cy, cw, ch2, 4); ctx.fill();

    ctx.textAlign = 'left'; ctx.textBaseline = 'top';

    if (menuTab === 0) drawMenuStatus(party, cx, cy, cw, ch2);
    else if (menuTab === 1) drawMenuEquipment(party, inventory, cx, cy, cw, ch2);
    else if (menuTab === 2) drawMenuSkills(party, cx, cy, cw, ch2);
    else if (menuTab === 3) drawMenuSave(cx, cy, cw, ch2);
    else {
      ctx.font = 'bold 24px Georgia'; ctx.fillStyle = '#ffe3b0';
      ctx.textAlign = 'center';
      ctx.fillText(menuTab === 6 ? 'Press Enter or tap Settings' : MENU_TABS[menuTab], W/2, 180);
    }
  }

  function drawMenuSave(x, y, w, h) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ccbb88';
    ctx.font = 'bold 18px Georgia';
    ctx.fillText('Save Game', x + w/2, y + 30);
    ctx.font = '14px Georgia';
    ctx.fillStyle = '#887766';
    ctx.fillText('Game auto-saves after each act. Manual save below.', x + w/2, y + 60);

    // 3 save slot buttons
    for (let i = 0; i < 3; i++) {
      const { x: bx, y: by } = saveSlotRect(i);
      const save = typeof SAVE !== 'undefined' ? SAVE.get(i) : null;
      ctx.fillStyle = 'rgba(30,20,50,0.8)';
      roundRect(ctx, bx, by, 320, 45, 6); ctx.fill();
      ctx.strokeStyle = '#554477'; ctx.lineWidth = 1;
      roundRect(ctx, bx, by, 320, 45, 6); ctx.stroke();
      ctx.fillStyle = '#aaddff';
      ctx.font = 'bold 15px Georgia';
      ctx.fillText(`Slot ${i+1}`, bx + 160, by + 15);
      ctx.fillStyle = '#887799';
      ctx.font = '13px Georgia';
      if (save) {
        const d = new Date(save.savedAt);
        ctx.fillText(`Act ${save.actProgress} — ${d.toLocaleDateString()} ${d.toLocaleTimeString()}`, bx + 160, by + 33);
      } else {
        ctx.fillText('Empty', bx + 160, by + 33);
      }
    }

    ctx.font = '13px Georgia';
    ctx.fillStyle = '#665544';
    ctx.textAlign = 'center';
    ctx.fillText('Select a slot to save. Load from the title screen.', x + w/2, y + h - 20);

  }

  function drawPageControl(x, y, label, enabled, width = 120) {
    ctx.fillStyle = enabled ? '#392454' : '#1c1527';
    roundRect(ctx, x, y, width, 46, 4); ctx.fill();
    ctx.fillStyle = enabled ? '#e9d1ff' : '#766785';
    ctx.font = 'bold 18px Georgia'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x + width/2, y + 23);
  }

  function drawMenuStatus(party, x, y, w, h) {
    if (!party || party.length === 0) return;
    const colW = w / Math.max(party.length, 1);
    for (let i = 0; i < party.length; i++) {
      const ch = party[i];
      const cx2 = x + i * colW + colW/2;
      // Portrait
      drawPortrait(ch.portrait, cx2, y+50, 34);
      // Name & class
      ctx.fillStyle = ch.color;
      ctx.font = 'bold 14px Georgia';
      ctx.textAlign = 'center';
      ctx.fillText(ch.name, cx2, y+94);
      ctx.fillStyle = '#888888';
      ctx.font = '11px Georgia';
      ctx.fillText(ch.class, cx2, y+110);
      if (ch.wounded) drawWoundBadge(cx2,y+266,96);
      // Level / EXP
      ctx.fillStyle = '#aaaaaa';
      ctx.fillText(`Lv ${ch.level}   EXP: ${ch.exp} / ${DATA.expForLevel(ch.level)}`, cx2, y+124);
      // Stat bars
      const stats = [
        { label:'HP',  val:ch.hp,    max:ch.maxHp,  fill:'#33cc44', bg:'#220000' },
        { label:'MP',  val:ch.mp,    max:ch.maxMp,  fill:'#2255cc', bg:'#001133' },
      ];
      let sy = y+140;
      for (const st of stats) {
        ctx.fillStyle = '#888'; ctx.font = '11px Georgia'; ctx.textAlign = 'left';
        ctx.fillText(`${st.label}: ${st.val}/${st.max}`, cx2 - colW/2 + 10, sy);
        const bx2 = cx2-colW/2+10, bw2 = colW-20, bh2 = 8;
        ctx.fillStyle = st.bg; ctx.fillRect(bx2, sy+13, bw2, bh2);
        const pct = Math.max(0, st.val/st.max);
        ctx.fillStyle = st.fill; ctx.fillRect(bx2, sy+13, bw2*pct, bh2);
        ctx.strokeStyle = '#444'; ctx.lineWidth = 1; ctx.strokeRect(bx2, sy+13, bw2, bh2);
        sy += 28;
      }
      // Stats grid
      const statList = [
        ['ATK', ch.atk], ['DEF', ch.def], ['MAG', ch.mag],
        ['SPD', ch.spd], ['LCK', ch.luck], ['MOV', ch.move],
      ];
      sy += 4;
      for (let si = 0; si < statList.length; si++) {
        const [sn, sv] = statList[si];
        const col2 = si % 2, row2 = Math.floor(si / 2);
        const sx2 = cx2 - colW/2 + 10 + col2 * (colW/2 - 10);
        const ssy = sy + row2 * 18;
        ctx.fillStyle = '#667788';
        ctx.font = '11px Georgia';
        ctx.textAlign = 'left';
        ctx.fillText(`${sn}:`, sx2, ssy);
        ctx.fillStyle = '#ccddee';
        ctx.fillText(`${sv}`, sx2+30, ssy);
      }
    }
    ctx.textAlign = 'left';
  }

  function drawMenuEquipment(party, inventory, x, y, w, h) {
    if (!party || party.length === 0) return;
    // Character selector (left strip)
    const stripW = 120;
    for (let i = 0; i < party.length; i++) {
      const ch = party[i];
      const by = y+10+i*44;
      const sel = i === menuEqChar;
      ctx.fillStyle = sel ? 'rgba(60,40,100,0.9)' : 'rgba(20,16,30,0.7)';
      roundRect(ctx, x+6, by, stripW-12, 38, 3); ctx.fill();
      if (sel) { ctx.strokeStyle = '#aa88ff'; ctx.lineWidth = 1; roundRect(ctx, x+6, by, stripW-12, 38, 3); ctx.stroke(); }
      drawPortrait(ch.portrait, x+28, by+19, 14);
      ctx.fillStyle = sel ? '#fff' : '#aaa';
      ctx.font = 'bold 12px Georgia'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(ch.name, x+48, by+8);
      ctx.fillStyle = '#666'; ctx.font = '10px Georgia';
      ctx.fillText(`Lv ${ch.level}`, x+48, by+22);
    }

    // Equipment detail (right)
    const ch = party[menuEqChar];
    if (!ch) return;
    const ex = x + stripW + 10, ew = w - stripW - 15;

    ctx.fillStyle = ch.color; ctx.font = 'bold 15px Georgia'; ctx.textAlign = 'left';
    ctx.fillText(`${ch.name} — Equipment`, ex, y+10);

    const slots = ['weapon','armor','accessory'];
    const slotNames = ['Weapon','Armor','Accessory'];
    for (let s = 0; s < 3; s++) {
      const slotY = y+40+s*56;
      const key = ch.equipment[slots[s]];
      const eq  = key ? DATA.EQUIPMENT[key] : null;
      ctx.fillStyle = 'rgba(20,16,40,0.8)';
      roundRect(ctx, ex, slotY, ew-4, 48, 3); ctx.fill();
      ctx.strokeStyle = key ? '#aa8844' : '#333344'; ctx.lineWidth = 1;
      roundRect(ctx, ex, slotY, ew-4, 48, 3); ctx.stroke();
      ctx.fillStyle = '#888'; ctx.font = '11px Georgia';
      ctx.fillText(slotNames[s], ex+8, slotY+6);
      ctx.fillStyle = key ? '#ffffff' : '#555';
      ctx.font = 'bold 13px Georgia';
      ctx.fillText(eq ? eq.name : '(none)', ex+8, slotY+22);
      if (eq) {
        ctx.fillStyle = '#88aa88'; ctx.font = '11px Georgia';
        ctx.fillText(eq.desc, ex+8, slotY+36);
      }
      // Slot type icon (top-right of row)
      if (typeof SPRITES !== 'undefined') SPRITES.drawItemIcon(ctx, slots[s], ex+ew-56, slotY+8, 28);
      // Click instruction
      ctx.fillStyle = '#556677'; ctx.font = '10px Georgia';
      ctx.textAlign = 'right';
      ctx.fillText('click to cycle ▶', ex+ew-8, slotY+38);
      ctx.textAlign = 'left';
    }

    // Available inventory
    ctx.fillStyle = '#778899'; ctx.font = '12px Georgia';
    ctx.fillText('Available Items:', ex, y+220);
    if (!inventory || inventory.length === 0) {
      ctx.fillStyle = '#445566'; ctx.fillText('None yet', ex+4, y+238);
    } else {
      let iy = y+236;
      for (const k of inventory) {
        const eq = DATA.EQUIPMENT[k]; if (!eq) continue;
        const forChar = !eq.chars || eq.chars.includes(ch.name);
        ctx.fillStyle = forChar ? '#aabbcc' : '#445566';
        ctx.font = '11px Georgia';
        ctx.fillText(`• ${eq.name}  (${eq.desc})${forChar ? '' : ' [not usable]'}`, ex+4, iy);
        iy += 16;
        if (iy > y+h-20) break;
      }
    }
  }

  function drawMenuSkills(party, x, y, w, h) {
    if (!party || party.length === 0) return;
    const stripW = 120;
    // Character selector
    for (let i = 0; i < party.length; i++) {
      const ch = party[i];
      const by = y+10+i*44;
      const sel = i === menuSkChar;
      ctx.fillStyle = sel ? 'rgba(60,40,100,0.9)' : 'rgba(20,16,30,0.7)';
      roundRect(ctx, x+6, by, stripW-12, 38, 3); ctx.fill();
      if (sel) { ctx.strokeStyle = '#aa88ff'; ctx.lineWidth = 1; roundRect(ctx, x+6, by, stripW-12, 38, 3); ctx.stroke(); }
      drawPortrait(ch.portrait, x+28, by+19, 14);
      ctx.fillStyle = sel ? '#fff' : '#aaa';
      ctx.font = 'bold 12px Georgia'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.fillText(ch.name, x+48, by+8);
    }
    // Skill list
    const ch = party[menuSkChar];
    if (!ch) return;
    const ex = x + stripW + 10, ew = w - stripW - 15;
    ctx.fillStyle = ch.color; ctx.font = 'bold 15px Georgia'; ctx.textAlign = 'left';
    ctx.fillText(`${ch.name} — Skills`, ex, y+10);
    let sy = y+32;
    for (const sk of ch.skills) {
      const skDef = DATA.SKILLS[sk]; if (!skDef) continue;
      ctx.fillStyle = 'rgba(20,16,40,0.8)';
      roundRect(ctx, ex, sy, ew-4, 42, 3); ctx.fill();
      ctx.strokeStyle = '#334455'; ctx.lineWidth = 1;
      roundRect(ctx, ex, sy, ew-4, 42, 3); ctx.stroke();
      ctx.fillStyle = '#ddeecc'; ctx.font = 'bold 12px Georgia';
      ctx.fillText(skDef.name, ex+8, sy+6);
      ctx.fillStyle = '#8899aa'; ctx.font = '11px Georgia';
      ctx.fillText(`MP: ${skDef.mp}  |  ${skDef.desc || ''}`, ex+8, sy+22);
      const typeColors = {physical:'#ff8866',magic:'#88aaff',heal:'#44ff88',buff:'#88ff44',debuff:'#ff4488',revive:'#ffdd44'};
      ctx.fillStyle = typeColors[skDef.type] || '#888';
      ctx.textAlign = 'right';
      ctx.fillText(skDef.type, ex+ew-8, sy+6);
      ctx.textAlign = 'left';
      sy += 48;
      if (sy > y+h-20) break;
    }
  }

  // ── Act banner ───────────────────────────────────────────────
  function ornateFrame(x,y,w,h) {
    const face = ctx.createLinearGradient(x,y,x+w,y+h);
    face.addColorStop(0,'#2b2034'); face.addColorStop(0.55,'#10101d'); face.addColorStop(1,'#211827');
    ctx.fillStyle = face; ctx.fillRect(x,y,w,h);
    ctx.strokeStyle = '#9a6d48'; ctx.lineWidth = 3; ctx.strokeRect(x+1.5,y+1.5,w-3,h-3);
    ctx.strokeStyle = '#edc48a'; ctx.lineWidth = 1; ctx.strokeRect(x+5.5,y+5.5,w-11,h-11);
    for (const [cx,cy] of [[x+6,y+6],[x+w-6,y+6],[x+6,y+h-6],[x+w-6,y+h-6]]) {
      SPRITES.polygon(ctx,[[cx-5,cy],[cx,cy-5],[cx+5,cy],[cx,cy+5]],'#efd098','#704a4e');
    }
  }

  function drawWoundBadge(x,y,w) {
    ctx.save();
    ctx.fillStyle = '#5e2639';
    ctx.fillRect(x-w/2,y-7,w,14);
    ctx.strokeStyle = '#ff879c'; ctx.lineWidth = 1;
    ctx.strokeRect(x-w/2+0.5,y-6.5,w-1,13);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 12px Arial'; ctx.fillStyle = '#ffe0e2';
    ctx.fillText('WOUNDED',x,y,w-5);
    ctx.restore();
  }

  let actBannerTimer = 0;
  let actBannerText = '';
  let actBannerSubtitle = '';
  const CHAPTER_TIME = 2300;

  function showActBanner(text, sub) {
    actBannerText = text;
    actBannerSubtitle = sub || '';
    actBannerTimer = CHAPTER_TIME;
  }

  function updateActBanner(dt) {
    if (actBannerTimer <= 0) return false;
    if (INPUT.didAdvance() || INPUT.wasPressed('Escape') || INPUT.consumeClick()) {
      INPUT.clearClicks();
      actBannerTimer = 0;
    } else actBannerTimer -= dt;
    return true;
  }

  function drawActBanner() {
    if (actBannerTimer <= 0) return;
    const alpha = Math.min(1,(CHAPTER_TIME-actBannerTimer)/200,actBannerTimer/250);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#0b0818d9'; ctx.fillRect(0,0,W,H);
    SPRITES.halo(ctx,W/2,H/2,390,'#a86a763b');
    ornateFrame(74,185,W-148,238);
    const [chapter,...title] = actBannerText.split(/\s+[—–-]\s+/);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#d9b88c'; ctx.font = 'bold 24px Georgia';
    ctx.fillText(chapter.toUpperCase(),W/2,235,670);
    ctx.fillStyle = '#ffe5af'; ctx.font = 'bold 46px Georgia';
    ctx.fillText(title.join(' — ') || actBannerSubtitle,W/2,290,680);
    ctx.strokeStyle = '#d6ab79'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(180,333); ctx.lineTo(720,333); ctx.stroke();
    SPRITES.polygon(ctx,[[442,333],[450,328],[458,333],[450,338]],'#ffe5ac','#8c644e');
    ctx.fillStyle = '#dac4cd'; ctx.font = 'italic 24px Georgia';
    if (title.length) ctx.fillText(actBannerSubtitle,W/2,366,660);
    ctx.font = 'bold 18px Georgia'; ctx.fillStyle = '#dfbf98';
    ctx.fillText('Tap or press Enter to continue',W/2,457);
    ctx.restore();
  }

  // ── Notification ─────────────────────────────────────────────
  let notifText  = '';
  let notifTimer = 0;
  let notifColor = '#ffffff';

  function showNotif(text, color, duration) {
    notifText  = text;
    notifColor = color || '#ffffff';
    notifTimer = duration || 2200;
  }
  function updateNotif(dt) { if (notifTimer > 0) notifTimer -= dt; }
  function drawNotif() {
    if (notifTimer <= 0) return;
    const alpha = Math.min(1, notifTimer / 350);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(0,0,0,${alpha * 0.6})`;
    const tw = ctx.measureText(notifText).width + 30;
    ctx.fillRect(W/2-tw/2, 72, tw, 28);
    ctx.fillStyle = notifColor.startsWith('#') ? hexAlpha(notifColor, alpha) : notifColor;
    ctx.font = 'bold 16px Georgia';
    ctx.shadowColor = '#000'; ctx.shadowBlur = 8;
    ctx.fillText(notifText, W/2, 86);
    ctx.shadowBlur = 0; ctx.textAlign = 'left';
  }

  // ── Victory screen ───────────────────────────────────────────
  let victoryActive  = false;
  let victoryTimer   = 0;
  let victoryLines   = [];
  let victoryCB      = null;
  let victoryParty   = null;  // party reference for portrait cards
  let victoryStats   = null;  // battle stats reference

  function showVictory(lines, cb, stats, party) {
    victoryActive = true;
    victoryTimer  = 4200;
    victoryLines  = lines || [];
    victoryCB     = cb || null;
    victoryParty  = party || null;
    victoryStats  = stats || null;
    spawnParticles(W/2, H/3, 'victory', 22);
    spawnParticles(W/4, H/2, 'victory', 12);
    spawnParticles(3*W/4, H/2, 'victory', 12);
  }
  function updateVictory(dt) {
    if (!victoryActive) return;
    victoryTimer -= dt;
    if (INPUT.consumeClick() || INPUT.didAdvance()) victoryTimer = Math.min(victoryTimer, 300);
    updateParticles(dt);
    // Spawn trailing victory particles
    if (Math.random() < 0.12) {
      spawnParticles(Math.random() * W, Math.random() * H * 0.6, 'victory', 3);
    }
    if (victoryTimer <= 0) {
      victoryActive = false;
      if (victoryCB) { const c = victoryCB; victoryCB = null; c(); }
    }
  }
  function drawVictory() {
    if (!victoryActive) return;
    const alpha = Math.min(1, victoryTimer > 3800 ? (4200-victoryTimer)/400 : victoryTimer < 400 ? victoryTimer/400 : 1);

    // Radiant background
    ctx.fillStyle = `rgba(255,220,50,${alpha * 0.08})`;
    ctx.fillRect(0, 0, W, H);
    const vGlow = ctx.createRadialGradient(W/2, H/2, 20, W/2, H/2, 380);
    vGlow.addColorStop(0, `rgba(255,200,50,${alpha*0.2})`);
    vGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = vGlow; ctx.fillRect(0, 0, W, H);

    // VICTORY text
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(255,220,50,${alpha})`;
    ctx.font = 'bold 56px Georgia';
    ctx.shadowColor = '#ffee00'; ctx.shadowBlur = 40 * alpha;
    ctx.fillText('VICTORY!', W/2, 90);
    ctx.shadowBlur = 0;

    // Decorative line
    ctx.strokeStyle = `rgba(200,160,60,${alpha * 0.8})`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(100, 120); ctx.lineTo(W-100, 120); ctx.stroke();

    // Reward lines (EXP, level ups, etc.)
    const rewardStep = Math.min(26, 210 / Math.max(1, victoryLines.length));
    const rewardEnd = 150 + victoryLines.length * rewardStep;
    for (let i = 0; i < victoryLines.length; i++) {
      const lineAlpha = alpha;
      ctx.fillStyle = `rgba(180,255,180,${lineAlpha})`;
      ctx.font = i === 0 ? 'bold 20px Georgia' : '16px Georgia';
      ctx.fillText(victoryLines[i], W/2, 148 + i * rewardStep);
    }

    // Battle stats box (if provided)
    if (victoryStats) {
      const statsY = rewardEnd + 12;
      const boxW = 420, boxH = 120;
      const boxX = W/2 - boxW/2;
      ctx.fillStyle = `rgba(8,6,20,${alpha * 0.9})`;
      roundRect(ctx, boxX, statsY, boxW, boxH, 6); ctx.fill();
      ctx.strokeStyle = `rgba(200,160,60,${alpha * 0.6})`;
      ctx.lineWidth = 1;
      roundRect(ctx, boxX, statsY, boxW, boxH, 6); ctx.stroke();

      ctx.fillStyle = `rgba(255,220,100,${alpha})`;
      ctx.font = 'bold 14px Georgia';
      ctx.textAlign = 'center';
      ctx.fillText('BATTLE STATISTICS', W/2, statsY + 18);

      ctx.font = '12px Georgia';
      ctx.fillStyle = `rgba(200,200,200,${alpha})`;
      const statX1 = boxX + 20, statX2 = boxX + 220;
      let sy = statsY + 38;
      ctx.textAlign = 'left';

      // Duration
      const mins = Math.floor(victoryStats.duration / 60);
      const secs = victoryStats.duration % 60;
      ctx.fillText(`Duration: ${mins}:${secs.toString().padStart(2,'0')}`, statX1, sy);
      sy += 20;

      // Turns
      ctx.fillText(`Turns Taken: ${victoryStats.turnsTaken || 0}`, statX1, sy);
      sy += 20;

      // Items used
      ctx.fillText(`Items Used: ${victoryStats.itemsUsed || 0}`, statX1, sy);
      sy += 20;

      // Enemies defeated
      ctx.fillText(`Enemies Defeated: ${Object.values(victoryStats.enemiesKilled || {}).reduce((sum, count) => sum + count, 0)}`, statX1, sy);

      // Damage stats column 2
      sy = statsY + 38;
      let totalDealt = 0, totalTaken = 0;
      for (const k in victoryStats.damageDealt) totalDealt += victoryStats.damageDealt[k];
      for (const k in victoryStats.damageTaken) totalTaken += victoryStats.damageTaken[k];
      ctx.fillText(`Damage Dealt: ${totalDealt}`, statX2, sy);
      sy += 20;
      ctx.fillText(`Damage Taken: ${totalTaken}`, statX2, sy);
      const mvp = (victoryParty || []).map(ch => [ch.name, victoryStats.damageDealt[ch.name] || 0])
        .sort((a, b) => b[1] - a[1])[0];
      if (mvp) ctx.fillText(`MVP: ${mvp[0]} · ${mvp[1]} damage`, statX2, sy + 20);
    }

    // Party portrait row (if provided)
    if (victoryParty && victoryParty.length > 0) {
      const cardW = 140, cardH = 90;
      const totalW = victoryParty.length * (cardW + 12) - 12;
      const startX = W/2 - totalW/2;
      const cardY = rewardEnd + (victoryStats ? 145 : 18);

      for (let i = 0; i < victoryParty.length; i++) {
        const ch = victoryParty[i];
        const cx2 = startX + i * (cardW + 12);
        const slideAlpha = Math.min(1, alpha * 2) * (victoryTimer > 3500 ? (4200-victoryTimer)/700 : 1);

        // Card background
        ctx.fillStyle = `rgba(8,6,20,${slideAlpha * 0.9})`;
        roundRect(ctx, cx2, cardY, cardW, cardH, 4); ctx.fill();
        ctx.strokeStyle = `rgba(${parseInt(ch.color.slice(1,3),16)},${parseInt(ch.color.slice(3,5),16)},${parseInt(ch.color.slice(5,7),16)},${slideAlpha * 0.8})`;
        ctx.lineWidth = 1.5;
        roundRect(ctx, cx2, cardY, cardW, cardH, 4); ctx.stroke();

        // Portrait
        ctx.globalAlpha = slideAlpha;
        drawPortrait(ch.portrait, cx2 + 26, cardY + 30, 22);
        ctx.globalAlpha = 1;

        // Name
        ctx.fillStyle = `rgba(255,255,255,${slideAlpha})`;
        ctx.font = `bold 12px Georgia`; ctx.textAlign = 'left';
        ctx.fillText(ch.name, cx2 + 54, cardY + 10);

        // HP/MP status
        ctx.fillStyle = `rgba(160,200,160,${slideAlpha})`;
        ctx.font = '10px Georgia';
        ctx.fillText(`HP: ${ch.hp}/${ch.maxHp}`, cx2 + 54, cardY + 26);
        ctx.fillStyle = `rgba(120,160,220,${slideAlpha})`;
        ctx.fillText(`MP: ${ch.mp}/${ch.maxMp}`, cx2 + 54, cardY + 40);

        // Mini HP bar
        const bw2 = cardW - 60, bx2 = cx2 + 54, by2 = cardY + 54;
        ctx.fillStyle = '#220000'; ctx.fillRect(bx2, by2, bw2, 6);
        const hpPct = Math.max(0, ch.hp/ch.maxHp);
        ctx.fillStyle = hpPct > 0.5 ? '#33cc44' : hpPct > 0.25 ? '#eecc00' : '#cc2222';
        ctx.fillRect(bx2, by2, Math.floor(bw2*hpPct), 6);
        ctx.strokeStyle='#333'; ctx.lineWidth=1; ctx.strokeRect(bx2, by2, bw2, 6);

        // Level
        ctx.fillStyle = `rgba(220,200,120,${slideAlpha})`;
        ctx.font = '10px Georgia';
        ctx.fillText(`Lv ${ch.level}`, cx2 + 54, cardY + 68);
      }
    }

    drawParticles();
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  }

  // ── Game Over screen ─────────────────────────────────────────
  let gameOverAlpha  = 0;
  let gameOverEmbers = [];
  function _initGameOverEmbers() {
    gameOverEmbers = [];
    for (let i = 0; i < 55; i++) {
      gameOverEmbers.push({
        x: Math.random() * W,
        y: Math.random() * H + H,
        vx: (Math.random() - 0.5) * 0.6,
        vy: -(Math.random() * 0.9 + 0.3),
        r: Math.random() * 2.8 + 0.6,
        alpha: Math.random() * 0.7 + 0.3,
        flicker: Math.random() * Math.PI * 2,
      });
    }
  }
  _initGameOverEmbers();

  function drawGameOver() {
    gameOverAlpha = Math.min(1, gameOverAlpha + 0.008);
    const ga = gameOverAlpha;

    // Deep crimson background vignette
    ctx.fillStyle = `rgba(30,0,0,${ga * 0.92})`;
    ctx.fillRect(0, 0, W, H);

    // Radial dark center glow
    const vg = ctx.createRadialGradient(W/2, H/2, 0, W/2, H/2, H*0.65);
    vg.addColorStop(0, `rgba(100,0,0,${ga * 0.45})`);
    vg.addColorStop(1, `rgba(0,0,0,0)`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    // Ember particles rising
    const t = Date.now() / 1000;
    for (const e of gameOverEmbers) {
      e.x  += e.vx;
      e.y  += e.vy;
      e.flicker += 0.07;
      if (e.y < -10) { e.y = H + 5; e.x = Math.random() * W; }
      const fa = (e.alpha * (0.7 + 0.3 * Math.sin(e.flicker))) * Math.min(1, ga * 3);
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,${Math.floor(80 + 60 * Math.sin(e.flicker))},0,${fa})`;
      ctx.fill();
    }

    if (ga > 0.45) {
      const a = Math.min(1, (ga - 0.45) * 1.82);
      ctx.textAlign   = 'center';
      ctx.textBaseline = 'middle';

      // Cracked-shadow layered text effect
      const pulse = 0.85 + 0.15 * Math.sin(t * 2.1);
      for (let d = 6; d >= 1; d--) {
        ctx.shadowColor = `rgba(255,0,0,${a * 0.18})`;
        ctx.shadowBlur  = d * 9;
        ctx.fillStyle   = `rgba(${Math.floor(140 + d * 12)},0,0,${a * 0.5})`;
        ctx.font        = `bold 74px Georgia`;
        ctx.fillText('GAME OVER', W/2 + d, H/2 - 48 + d);
      }
      ctx.shadowColor = '#ff2200';
      ctx.shadowBlur  = 55 * pulse;
      ctx.fillStyle   = `rgba(230,35,35,${a})`;
      ctx.font        = 'bold 74px Georgia';
      ctx.fillText('GAME OVER', W/2, H/2 - 48);
      ctx.shadowBlur  = 0;

      // Subtitle
      const flavorLines = [
        '"The Crown remains shattered."',
        '"Vareth stirs in the silence."',
        '"Someone must try again."',
      ];
      const fi = Math.floor(t / 6) % flavorLines.length;
      ctx.fillStyle = `rgba(200,140,140,${a * 0.75})`;
      ctx.font      = `italic 17px Georgia`;
      ctx.fillText(flavorLines[fi], W/2, H/2 + 6);

      // Horizontal rule decorative lines
      ctx.strokeStyle = `rgba(180,30,30,${a * 0.6})`;
      ctx.lineWidth   = 1;
      const rw = 190;
      ctx.beginPath(); ctx.moveTo(W/2 - rw, H/2 + 26); ctx.lineTo(W/2 + rw, H/2 + 26); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(W/2 - rw, H/2 - 80); ctx.lineTo(W/2 + rw, H/2 - 80); ctx.stroke();

      // Blinking prompt
      if (Math.floor(t / 0.62) % 2 === 0) {
        ctx.shadowColor = 'rgba(255,80,80,0.6)';
        ctx.shadowBlur  = 12;
        ctx.fillStyle   = `rgba(255,180,180,${a})`;
        ctx.font        = '19px Georgia';
        ctx.fillText(INPUT.isTouch() ? 'Tap or press Enter to retry' : 'Press Enter to Retry', W/2, H/2 + 52);
        ctx.shadowBlur  = 0;
      }

      // Bottom lore fragment fading in late
      if (ga > 0.85) {
        const la = Math.min(1, (ga - 0.85) * 6.7);
        ctx.fillStyle = `rgba(160,100,100,${la * 0.55})`;
        ctx.font      = 'italic 13px Georgia';
        ctx.fillText('Every ending is a beginning held in suspension.', W/2, H - 36);
      }
    }
    ctx.textAlign = 'left';
  }
  function resetGameOver() { gameOverAlpha = 0; _initGameOverEmbers(); }

  // ── Ending / Epilogue ────────────────────────────────────────
  let endingActive   = false;
  let endingScrollY  = H + 80;
  let endingPhase    = 'scroll';   // 'scroll' | 'final'
  let endingFinal    = false;
  let endingFinalDialogue = null;
  let endingDone     = false;

  function startEnding() {
    endingActive   = true;
    endingScrollY  = H + 80;
    endingPhase    = 'scroll';
    endingFinal    = false;
    endingDone     = false;
    endingFinalDialogue = null;
  }

  // Ending screen constellation lines (static seed)
  const _endingConstLines = (() => {
    const pts = [];
    const rng = (s) => ((s * 2654435769) >>> 0) / 0xffffffff;
    for (let i = 0; i < 18; i++) {
      pts.push({ x: rng(i * 3 + 1) * 760, y: rng(i * 3 + 2) * 480 });
    }
    // Connect some neighbors
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const dx = pts[i+1].x - pts[i].x, dy = pts[i+1].y - pts[i].y;
      if (dx*dx + dy*dy < 22000) segs.push([i, i+1]);
    }
    return { pts, segs };
  })();

  function drawEnding(dt) {
    if (!endingActive) return false;
    endingScrollY -= 0.55;

    const t = Date.now() / 1000;

    // Dark sky background
    ctx.fillStyle = '#01010a';
    ctx.fillRect(0, 0, W, H);

    // Nebula wisps in background
    const neb1 = ctx.createRadialGradient(W*0.25, H*0.35, 0, W*0.25, H*0.35, 280);
    neb1.addColorStop(0, 'rgba(40,20,80,0.18)');
    neb1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb1; ctx.fillRect(0, 0, W, H);

    const neb2 = ctx.createRadialGradient(W*0.75, H*0.6, 0, W*0.75, H*0.6, 220);
    neb2.addColorStop(0, 'rgba(20,50,80,0.15)');
    neb2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = neb2; ctx.fillRect(0, 0, W, H);

    // Stars with slow twinkle
    for (const s of stars) {
      const twinkle = 0.5 + 0.5 * Math.sin(t * s.speed * 3.1 + s.x);
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(210,200,185,${0.15 + 0.25 * twinkle})`;
      ctx.fill();
    }

    // Constellation overlay (faint)
    const { pts, segs } = _endingConstLines;
    ctx.strokeStyle = 'rgba(180,170,200,0.07)';
    ctx.lineWidth   = 0.8;
    for (const [a, b] of segs) {
      ctx.beginPath();
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
      ctx.stroke();
    }
    for (const p of pts) {
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(200,190,220,0.18)';
      ctx.fill();
    }

    // Gradient vignette (top/bottom fade bands)
    const topGrad = ctx.createLinearGradient(0, 0, 0, 90);
    topGrad.addColorStop(0, 'rgba(1,1,10,1)');
    topGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topGrad; ctx.fillRect(0, 0, W, 90);
    const botGrad = ctx.createLinearGradient(0, H-90, 0, H);
    botGrad.addColorStop(0, 'rgba(0,0,0,0)');
    botGrad.addColorStop(1, 'rgba(1,1,10,1)');
    ctx.fillStyle = botGrad; ctx.fillRect(0, H-90, W, 90);

    ctx.textAlign = 'center'; ctx.textBaseline = 'top';

    const lines = DATA.STORY.epilogueNarration;
    let y = endingScrollY;

    // Title
    const titlePulse = 0.88 + 0.12 * Math.sin(t * 1.4);
    ctx.shadowColor = 'rgba(255,220,100,0.55)';
    ctx.shadowBlur  = 18 * titlePulse;
    ctx.fillStyle   = `rgba(255,228,120,${Math.min(1, Math.max(0, Math.min(1 - (y-(H-100))/100, y/80)))})`;
    ctx.font        = 'bold 28px Georgia';
    ctx.fillText('~ Epilogue ~', W/2, y - 66);
    ctx.shadowBlur  = 0;
    ctx.font        = '17px Georgia';

    for (const line of lines) {
      if (line === '') { y += 22; continue; }
      const br    = 1 - Math.max(0, Math.min(1, (y - (H-190)) / 200));
      const bt    = Math.max(0, Math.min(1, (y - 110) / 110));
      const alpha = Math.min(br, bt);
      // Italic for quoted lines
      const isQuote = line.startsWith('"') || line.startsWith('\u201c');
      ctx.font      = isQuote ? 'italic 17px Georgia' : '17px Georgia';
      ctx.fillStyle = isQuote
        ? `rgba(220,200,160,${alpha})`
        : `rgba(200,192,175,${alpha})`;
      ctx.fillText(line, W/2, y);
      y += 28;
    }

    y += 55;
    const e2a = 1 - Math.max(0, Math.min(1, (y - (H - 120)) / 80));
    const e2b = Math.max(0, Math.min(1, (y - 100) / 80));
    const e2  = Math.min(e2a, e2b);

    if (e2 > 0) {
      // Decorative rule above finale text
      ctx.strokeStyle = `rgba(255,220,80,${e2 * 0.4})`;
      ctx.lineWidth   = 1;
      ctx.beginPath(); ctx.moveTo(W/2 - 160, y - 14); ctx.lineTo(W/2 + 160, y - 14); ctx.stroke();

      ctx.shadowColor = 'rgba(255,200,80,0.7)';
      ctx.shadowBlur  = 22;
      ctx.fillStyle   = `rgba(255,220,100,${e2})`;
      ctx.font        = 'bold 38px Georgia';
      ctx.fillText('~ The Crown Sleeps ~', W/2, y);
      ctx.shadowBlur  = 0;

      y += 50;
      ctx.fillStyle = `rgba(180,165,145,${e2})`;
      ctx.font      = 'italic 21px Georgia';
      ctx.fillText('"The road goes on."', W/2, y);

      y += 40;
      ctx.strokeStyle = `rgba(255,220,80,${e2 * 0.3})`;
      ctx.beginPath(); ctx.moveTo(W/2 - 100, y); ctx.lineTo(W/2 + 100, y); ctx.stroke();
    }

    if (y + 130 < 0) {
      endingActive = false;
      endingDone   = true;
      ctx.textAlign = 'left';
      return true;
    }

    ctx.textAlign = 'left';
    return false;
  }

  // ── Fade ─────────────────────────────────────────────────────
  let fadeAlpha = 0, fadeDir = 0, fadeDuration = 450, fadeTimer = 0, fadeCB = null;
  function fadeOut(cb, dur) {
    console.log('[FADE] fadeOut called, duration:', dur || 450);
    fadeDir = 1; fadeAlpha = 0; fadeTimer = 0; fadeCB = cb || null;
    fadeDuration = dur || 450;
  }
  function fadeIn(dur) {
    console.log('[FADE] fadeIn called, duration:', dur || 450);
    fadeDir = -1; fadeAlpha = 1; fadeTimer = 0; fadeCB = null;
    fadeDuration = dur || 450;
  }
  function updateFade(dt) {
    if (fadeDir === 0) return;
    fadeTimer += dt;
    const p = Math.min(1, fadeTimer / fadeDuration);
    if (fadeDir === 1) {
      fadeAlpha = p;
      if (p >= 1) {
        console.log('[FADE] fadeOut complete, executing callback');
        fadeDir = 0;
        if (fadeCB) { const c = fadeCB; fadeCB = null; c(); }
      }
    } else {
      fadeAlpha = 1 - p;
      if (p >= 1) { 
        console.log('[FADE] fadeIn complete');
        fadeDir = 0; fadeAlpha = 0; 
      }
    }
  }
  function drawFade() {
    if (fadeAlpha <= 0) return;
    ctx.fillStyle = `rgba(0,0,0,${fadeAlpha})`;
    ctx.fillRect(0, 0, W, H);
  }
  function isFading() { return fadeDir !== 0; }

  // ── Pre-battle intro screen ──────────────────────────────────
  let preBattleActive = false;
  let preBattleDef    = null;
  let preBattleTimer  = 0;

  function showPreBattle(def) {
    preBattleActive = true;
    preBattleDef    = def;
    preBattleTimer  = 2200;
  }

  function drawPreBattle() {
    if (!preBattleActive || !preBattleDef) return;
    const alpha = Math.min(1, preBattleTimer/400);
    ctx.fillStyle = `rgba(0,0,0,${alpha * 0.9})`;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = `rgba(200,160,60,${alpha})`;
    ctx.font = 'bold 26px Georgia';
    ctx.fillText(preBattleDef.label || 'Battle', W/2, H/2-28);
    if (preBattleDef.background) {
      ctx.fillStyle = `rgba(140,120,100,${alpha*0.8})`;
      ctx.font = 'italic 16px Georgia';
      ctx.fillText('Prepare for battle...', W/2, H/2+16);
    }
    preBattleTimer -= 16;
    if (preBattleTimer <= 0) preBattleActive = false;
    ctx.textAlign = 'left';
  }

  // ── Utility helpers ──────────────────────────────────────────
  function drawWrappedText(ctx2, text, x, y, maxWidth, lineHeight, maxLines) {
    const words = text.split(' ');
    let line = '', count = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line + (line ? ' ' : '') + words[i];
      if (ctx2.measureText(test).width > maxWidth && line) {
        ctx2.fillText(line, x, y + count * lineHeight);
        line = words[i]; count++;
        if (maxLines && count >= maxLines) { ctx2.fillText('...', x, y + count * lineHeight); return; }
      } else { line = test; }
    }
    if (line) ctx2.fillText(line, x, y + count * lineHeight);
  }

  function hit(point, x, y, w, h, scale = 1) {
    const slop = INPUT.hitSlop(scale);
    return !!point && point.x >= x - slop && point.x <= x + w + slop &&
      point.y >= y - slop && point.y <= y + h + slop;
  }

  function hitIndex(point, rects) {
    const exact = rects.findIndex(({ x, y, w, h }) => hit(point, x, y, w, h, 0));
    return exact >= 0 ? exact : rects.findIndex(({ x, y, w, h }) => hit(point, x, y, w, h));
  }

  function roundRect(ctx2, x, y, w, h, r) {
    ctx2.beginPath();
    ctx2.moveTo(x+r, y);
    ctx2.lineTo(x+w-r, y);
    ctx2.arcTo(x+w, y, x+w, y+r, r);
    ctx2.lineTo(x+w, y+h-r);
    ctx2.arcTo(x+w, y+h, x+w-r, y+h, r);
    ctx2.lineTo(x+r, y+h);
    ctx2.arcTo(x, y+h, x, y+h-r, r);
    ctx2.lineTo(x, y+r);
    ctx2.arcTo(x, y, x+r, y, r);
    ctx2.closePath();
  }

  function hexAlpha(hex, alpha) {
    const r = parseInt(hex.slice(1,3),16);
    const g = parseInt(hex.slice(3,5),16);
    const b = parseInt(hex.slice(5,7),16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  return {
    // particles
    spawnParticles, updateParticles, drawParticles,
    // projectiles
    spawnProjectile, updateProjectiles, drawProjectiles, clearProjectiles,
    // shop
    openShop, updateShop, drawShop, isShopOpen, closeShop,
    // shake
    screenShake, updateShake, applyShake,
    // portraits
    drawPortrait,
    // dialogue
    startDialogue, updateDialogue, drawDialogue,
    isDialogueActive: () => dialogueActive, onChoice,
    // title
    drawTitle, titleHit,
    // prologue
    startPrologue, updatePrologue, drawPrologue,
    // world HUD
    drawWorldHUD, drawWoundBadge,
    setTextSize: size => { largeText = size === 'large'; },
    setSettingsCallback: callback => { settingsCallback = callback; },
    // menu
    openMenu, closeMenu, isMenuOpen, updateMenu, drawMenu,
    openActionCard, reopenChronicle:openChronicle, isWorldPanelOpen: () => worldPanel.open,
    setChronicleCallback: fn => { chronicleCallback = fn; },
    setSaveCallback: (fn) => { menuSaveCallback = fn; },
    setBestiaryCallback: (fn) => { menuBestiaryCallback = fn; },
    // act banner
    showActBanner, updateActBanner, drawActBanner,
    // notif
    showNotif, updateNotif, drawNotif,
    // victory
    showVictory, updateVictory, drawVictory,
    // game over
    drawGameOver, resetGameOver,
    // ending
    startEnding, drawEnding,
    // fade
    fadeOut, fadeIn, updateFade, drawFade, isFading,
    // pre-battle
    showPreBattle, drawPreBattle,
    // battle quotes (banter)
    showBattleQuote, updateBattleQuote, drawBattleQuote,
    // util
    drawWrappedText, roundRect, hexAlpha, hit,
    // stars
    stars,
    // canvas
    W, H,
  };
})();
