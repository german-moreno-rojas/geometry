const canvas = document.getElementById("game");
const ctx    = canvas.getContext("2d");

const W     = canvas.width;   // 900
const H     = canvas.height;  // 320
const FLOOR = H - 50;
const TILE  = 28;

const levelLabel   = document.getElementById("lv-label");
const attemptLabel = document.getElementById("att-label");
const progressBar  = document.getElementById("progress-bar");
const percentText  = document.getElementById("percent");
const message      = document.getElementById("message");
const muteBtn      = document.getElementById("mute-btn");

// ======================================================
// API — conexión con el backend
// ======================================================

var API_TOKEN = localStorage.getItem('token') || '';

// Calcula el score basado en porcentaje completado + monedas recogidas
function calcScore(pct, coins) {
  return Math.floor(pct * 100 + coins * 50);
}

// Envía el score al backend (fire & forget — no bloquea el juego)
function saveScore(levelNum, pct, coins) {
  if (!API_TOKEN) return;
  var score = calcScore(pct, coins);
  fetch('/api/scores', {
    method:  'POST',
    headers: {
      'Content-Type':  'application/json',
      'Authorization': 'Bearer ' + API_TOKEN
    },
    body: JSON.stringify({
      level:   levelNum + 1,   // el backend guarda 1-5, no 0-4
      score:   score,
      percent: pct,
      coins:   coins            // monedas recogidas en esta partida
    })
  }).catch(function() { /* silencioso — el juego no se interrumpe */ });
}

// Color e imagen de skin activa del jugador
var activeSkinColor = null;
var activeSkinImage = null;  // HTMLImageElement si es skin custom de pixel art

// Carga el progreso guardado del usuario desde el backend
function loadProgressFromServer() {
  if (!API_TOKEN) return;

  // Cargar monedas totales del usuario
  fetch('/api/user/coins', {
    headers: { 'Authorization': 'Bearer ' + API_TOKEN }
  })
  .then(function(res) { return res.json(); })
  .then(function(data) {
    if (data.coins !== undefined) coinsCollected = data.coins;
  })
  .catch(function() {});

  // Cargar skin activa del usuario
  fetch('/api/shop/active-skin', {
    headers: { 'Authorization': 'Bearer ' + API_TOKEN }
  })
  .then(function(res) { return res.json(); })
  .then(function(skin) {
    if (!skin) return;
    localStorage.setItem('equippedSkin',   skin.name);
    localStorage.setItem('equippedSkinId', skin.id);

    var SKIN_COLORS = {
      'Cubo Neon':   '#ff2d75',
      'Cubo Fuego':  '#ff6600',
      'Cubo Hielo':  '#00d4ff',
      'Nave Oscura': '#bf00ff',
      'Cubo Arco':   '#ffd700'
    };

    if (skin.image_url) {
      // Skin custom de pixel art — cargar la imagen
      activeSkinImage = new Image();
      activeSkinImage.src = skin.image_url;
      activeSkinColor = null;
    } else {
      // Skin predefinida — usar color
      activeSkinColor = SKIN_COLORS[skin.name] || null;
      activeSkinImage = null;
    }
  })
  .catch(function() {});

  // Cargar mejor progreso por nivel
  fetch('/api/progress', {
    headers: { 'Authorization': 'Bearer ' + API_TOKEN }
  })
  .then(function(res) { return res.json(); })
  .then(function(data) {
    if (!Array.isArray(data)) return;
    data.forEach(function(row) {
      var idx = row.level - 1;
      if (idx < 0 || idx > 4) return;
      if (row.best_percent > levelProgress[idx]) {
        levelProgress[idx] = parseInt(row.best_percent) || 0;
      }
      if (row.best_percent >= 100) {
        levelComplete[idx] = true;
      }
      if (row.best_coins > levelCoinsMax[idx]) {
        levelCoinsMax[idx] = parseInt(row.best_coins) || 0;
      }
    });
    if (state === 'menu') showMenu();
  })
  .catch(function() {});
}


// ======================================================
// AUDIO
// ======================================================

var audioCtx = null;
var muted    = false;

function getAudio() {
  if (!audioCtx)
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function tone(freq, type, duration, volume) {
  volume = volume || 0.2;
  if (muted) return;
  var ac   = getAudio();
  var osc  = ac.createOscillator();
  var gain = ac.createGain();
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.type            = type;
  osc.frequency.value = freq;
  gain.gain.value     = volume;
  gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
  osc.start();
  osc.stop(ac.currentTime + duration);
}

function jumpSound()  { tone(300,"square",0.08,0.15); setTimeout(function(){ tone(500,"square",0.06,0.08); },40); }
function deathSound() { tone(200,"sawtooth",0.2,0.3); setTimeout(function(){ tone(120,"sawtooth",0.2,0.25); },100); }
function coinSound()  { tone(880,"sine",0.06,0.2);    setTimeout(function(){ tone(1100,"sine",0.06,0.15); },60); }
function winSound()   { [523,659,784,1047].forEach(function(n,i){ setTimeout(function(){ tone(n,"square",0.12,0.18); },i*120); }); }
function bonusSound() { [400,600,800,1000,1200].forEach(function(n,i){ setTimeout(function(){ tone(n,"sine",0.1,0.15); },i*80); }); }
function flipSound()  { tone(300,"triangle",0.12,0.25); setTimeout(function(){ tone(500,"triangle",0.1,0.2); },80); }


// ======================================================
// MÚSICA
// ======================================================

var musicInterval = null;

var melodies = [
  [220,220,330,220,440,330,440,220],
  [260,260,390,260,520,390,520,260],
  [190,190,285,190,380,285,380,190],
  [240,240,360,240,480,360,480,240],
  [300,300,450,300,600,450,600,300]
];

var bonusMelodies = [
  [440,550,660,550,440,330,440,550],
  [520,650,780,650,520,390,520,650],
  [480,600,720,600,480,360,480,600]
];

function startMusic(isBonusMode) {
  stopMusic();
  if (muted) return;
  var melody = isBonusMode
    ? bonusMelodies[Math.min(level - 2, bonusMelodies.length - 1)]
    : melodies[level];
  var note = 0;
  var interval = isBonusMode ? 120 : 180;
  musicInterval = setInterval(function() {
    tone(melody[note % melody.length], "square", 0.15, 0.04);
    note++;
  }, interval);
}

function stopMusic() {
  if (musicInterval) { clearInterval(musicInterval); musicInterval = null; }
}

muteBtn.addEventListener("click", function() {
  muted = !muted;
  muteBtn.textContent = muted ? "🔇 AUDIO" : "🔊 AUDIO";
  if (muted) stopMusic();
  else if (state === "playing") startMusic(bonusMode);
});


// ======================================================
// TEMAS
// ======================================================

var THEMES = [
  { bg:"#120022", ground:"#220044", player:"#ff2d75", obstacle:"#ff2d75", glow:"#ff2d75", coin:"#ffd700" },
  { bg:"#001b2e", ground:"#003049", player:"#00d4ff", obstacle:"#00d4ff", glow:"#00d4ff", coin:"#ffd700" },
  { bg:"#001d0d", ground:"#003b1f", player:"#39ff14", obstacle:"#ff6600", glow:"#39ff14", coin:"#ffd700" },
  { bg:"#2b0000", ground:"#450000", player:"#ff9900", obstacle:"#ff2200", glow:"#ff9900", coin:"#ffd700" },
  { bg:"#090012", ground:"#150024", player:"#bf00ff", obstacle:"#ff00ff", glow:"#bf00ff", coin:"#ffd700" }
];

var BONUS_THEMES = [
  { bg:"#000a00", ground:"#001a00", player:"#00ff88", obstacle:"#ff4400", glow:"#00ff88", coin:"#ffdd00" },
  { bg:"#0a0000", ground:"#1a0000", player:"#ff4400", obstacle:"#ffaa00", glow:"#ff4400", coin:"#ffdd00" },
  { bg:"#03000f", ground:"#07001e", player:"#aa00ff", obstacle:"#ff00aa", glow:"#aa00ff", coin:"#ffdd00" }
];


// ======================================================
// MAPAS NORMALES
// ======================================================

var MAPS = [
  {
    speed:4, length:9000,
    obstacles:[600,900,1200,1600,1900,2400,2700,3000,3500,3800,4300,4600,4900,5400,5700,6200,6500,6800,7300,7600,8100,8400,8700],
    platforms:[{x:1050,y:FLOOR-90,w:160},{x:2550,y:FLOOR-100,w:150},{x:4000,y:FLOOR-85,w:180},{x:5550,y:FLOOR-110,w:160},{x:7100,y:FLOOR-90,w:150}],
    coins:[{x:800,y:FLOOR-60},{x:3200,y:FLOOR-60},{x:5100,y:FLOOR-140},{x:6900,y:FLOOR-60},{x:8500,y:FLOOR-60}]
  },
  {
    speed:5, length:11000,
    obstacles:[500,750,1000,1350,1600,1850,2300,2550,2800,3200,3450,3900,4150,4400,4800,5050,5300,5700,5950,6400,6650,6900,7300,7550,7800,8200,8450,8900,9150,9400,9800,10050,10300],
    platforms:[{x:850,y:FLOOR-100,w:150},{x:1700,y:FLOOR-120,w:160},{x:3000,y:FLOOR-90,w:140},{x:4600,y:FLOOR-130,w:170},{x:6200,y:FLOOR-100,w:150},{x:8000,y:FLOOR-140,w:160},{x:9600,y:FLOOR-110,w:150}],
    coins:[{x:700,y:FLOOR-60},{x:2100,y:FLOOR-60},{x:4000,y:FLOOR-150},{x:6000,y:FLOOR-60},{x:8200,y:FLOOR-170},{x:10100,y:FLOOR-60}]
  },
  {
    speed:6, length:12500,
    obstacles:[450,650,850,1150,1350,1550,1900,2100,2300,2650,2850,3200,3400,3600,4000,4200,4400,4750,4950,5300,5500,5700,6050,6250,6450,6800,7000,7350,7550,7750,8100,8300,8500,8850,9050,9400,9600,9800,10150,10350,10550,10900,11100,11300,11650,11850,12100],
    platforms:[{x:1000,y:FLOOR-100,w:140},{x:2400,y:FLOOR-130,w:150},{x:3800,y:FLOOR-90,w:130},{x:5100,y:FLOOR-160,w:160},{x:6600,y:FLOOR-110,w:140},{x:8000,y:FLOOR-140,w:150},{x:9200,y:FLOOR-100,w:130},{x:10700,y:FLOOR-170,w:160},{x:12000,y:FLOOR-90,w:140}],
    coins:[{x:600,y:FLOOR-60},{x:2000,y:FLOOR-60},{x:3600,y:FLOOR-60},{x:5300,y:FLOOR-190},{x:7200,y:FLOOR-60},{x:9000,y:FLOOR-60},{x:11000,y:FLOOR-200}]
  },
  {
    speed:7, length:14000,
    obstacles:[400,580,760,1000,1180,1360,1600,1780,1960,2200,2380,2650,2830,3010,3250,3430,3610,3900,4080,4350,4530,4710,5000,5180,5360,5650,5830,6100,6280,6460,6750,6930,7110,7400,7580,7850,8030,8210,8500,8680,8860,9150,9330,9600,9780,9960,10250,10430,10610,10900,11080,11350,11530,11710,12000,12180,12360,12650,12830,13010,13300,13480,13700],
    platforms:[{x:850,y:FLOOR-90,w:140},{x:1800,y:FLOOR-120,w:130},{x:2900,y:FLOOR-150,w:140},{x:4200,y:FLOOR-100,w:130},{x:5500,y:FLOOR-170,w:150},{x:6600,y:FLOOR-120,w:130},{x:7650,y:FLOOR-150,w:140},{x:9000,y:FLOOR-100,w:130},{x:10500,y:FLOOR-180,w:150},{x:11600,y:FLOOR-130,w:140},{x:13100,y:FLOOR-100,w:130}],
    tunnels:[{x:3700,w:300,h:75},{x:7200,w:300,h:75},{x:11200,w:320,h:75}],
    coins:[{x:700,y:FLOOR-60},{x:2000,y:FLOOR-60},{x:4000,y:FLOOR-130},{x:6000,y:FLOOR-60},{x:8500,y:FLOOR-130},{x:10300,y:FLOOR-210},{x:12500,y:FLOOR-60}]
  },
  {
    speed:8, length:16000,
    obstacles:[350,510,670,880,1040,1200,1410,1570,1730,1940,2100,2350,2510,2670,2880,3040,3200,3450,3610,3870,4030,4190,4450,4610,4770,5030,5190,5450,5610,5770,6030,6190,6350,6610,6770,7030,7190,7350,7610,7770,7930,8190,8350,8610,8770,8930,9190,9350,9510,9770,9930,10190,10350,10510,10770,10930,11090,11350,11510,11770,11930,12090,12350,12510,12670,12930,13090,13350,13510,13670,13930,14090,14250,14510,14670,14930,15090,15250,15510,15700,15850],
    platforms:[{x:800,y:FLOOR-100,w:130},{x:1650,y:FLOOR-140,w:140},{x:2700,y:FLOOR-100,w:130},{x:3800,y:FLOOR-170,w:140},{x:4900,y:FLOOR-120,w:130},{x:6000,y:FLOOR-190,w:150},{x:7200,y:FLOOR-130,w:130},{x:8400,y:FLOOR-160,w:140},{x:9600,y:FLOOR-110,w:130},{x:10800,y:FLOOR-200,w:150},{x:12000,y:FLOOR-140,w:130},{x:13200,y:FLOOR-170,w:140},{x:14400,y:FLOOR-120,w:130},{x:15600,y:FLOOR-150,w:140}],
    tunnels:[{x:3600,w:320,h:80},{x:7500,w:320,h:80},{x:11500,w:340,h:80},{x:15000,w:340,h:80}],
    coins:[{x:600,y:FLOOR-60},{x:2200,y:FLOOR-60},{x:4200,y:FLOOR-150},{x:6200,y:FLOOR-220},{x:8000,y:FLOOR-60},{x:10000,y:FLOOR-230},{x:12200,y:FLOOR-60},{x:14200,y:FLOOR-150},{x:15700,y:FLOOR-60}]
  }
];


// ======================================================
// MAPAS BONUS
// ======================================================

var CEIL = 10;

function makeBonusMap(lvIdx) {
  var speed     = [7, 9, 11][lvIdx];
  var length    = [10000, 12000, 14000][lvIdx];
  var gap       = [280, 220, 170][lvIdx];
  var coinEvery = [900, 800, 700][lvIdx];

  var obs = [], platSpikes = [], cns = [];

  for (var x = 600; x < length - 400; x += gap + Math.floor(Math.random()*80)) {
    obs.push(x);
  }

  var platStart = Math.floor(length * 0.45);
  for (var px = platStart; px < length - 300; px += 450) {
    platSpikes.push({ x: px, w: 120 });
  }

  for (var cx = 700; cx < length - 300; cx += coinEvery) {
    cns.push({ x: cx, y: CEIL + 40 + Math.floor(Math.random() * (FLOOR - CEIL - 100)) });
  }
  while (cns.length < 10) {
    cns.push({ x: 400 + cns.length * 900, y: CEIL + 50 + Math.floor(Math.random() * 120) });
  }

  return { speed: speed, length: length, obstacles: obs, platSpikes: platSpikes, coins: cns };
}

var BONUS_MAPS = [
  makeBonusMap(0),
  makeBonusMap(1),
  makeBonusMap(2)
];

var lv5FlipPoints = [0.25, 0.5, 0.75];


// ======================================================
// PROGRESO GUARDADO POR NIVEL
// ======================================================

var levelProgress = [0, 0, 0, 0, 0];
var levelComplete  = [false,false,false,false,false];
var levelCoinsMax  = [0,0,0,0,0];


// ======================================================
// ESTADO GLOBAL
// ======================================================

var state      = "menu";
var level      = 0;
var attempts   = 0;
var cameraX    = 0;
var autoPlay   = false;
var bonusMode  = false;

var coinsCollected = 0;
var levelCoins     = 0;

var flipDir   = 1;
var flipIndex = 0;
var flipAnim  = 0;

var player = { x:120, y:CEIL + TILE, vy:0, grounded:false, rotation:0 };

var obstacles  = [];
var platforms  = [];
var platSpikes = [];
var coins      = [];
var particles  = [];


// ======================================================
// PARTÍCULAS
// ======================================================

function spawnThrust(x, y, col) {
  for (var i = 0; i < 3; i++) {
    particles.push({
      x: x, y: y,
      vx: (Math.random() - 0.5) * 1.5 - 2 * flipDir,
      vy: (Math.random() - 0.5) * 1.5,
      life: 1,
      decay: 0.06 + Math.random() * 0.04,
      size: Math.random() * 4 + 2,
      color: col
    });
  }
}

function spawnExplosion(x, y, col) {
  for (var i = 0; i < 40; i++) {
    var ang = Math.random() * Math.PI * 2;
    var spd = Math.random() * 6 + 1;
    particles.push({
      x: x, y: y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      life: 1,
      decay: 0.03 + Math.random() * 0.03,
      size: Math.random() * 6 + 2,
      color: col
    });
  }
}

function tickParticles() {
  for (var i = particles.length - 1; i >= 0; i--) {
    var p = particles[i];
    p.x += p.vx; p.y += p.vy;
    p.vy += 0.1;
    p.life -= p.decay;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function drawParticles() {
  for (var i = 0; i < particles.length; i++) {
    var p = particles[i];
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle   = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}


// ======================================================
// CARGAR NIVEL NORMAL
// ======================================================

function loadLevel() {
  bonusMode  = false;
  flipDir    = 1;
  flipIndex  = 0;
  particles  = [];

  var map   = MAPS[level];
  obstacles  = map.obstacles.slice();
  platforms  = (map.platforms || []).slice();
  platSpikes = [];
  coins = (map.coins || []).map(function(c) { return { x:c.x, y:c.y, collected:false }; });
  levelCoins = 0;

  cameraX = 0;

  player.x        = 120;
  player.y        = FLOOR - TILE;
  player.vy       = 0;
  player.grounded = true;
  player.rotation = 0;

  state = "playing";
  attempts++;

  levelLabel.textContent   = level + 1;
  attemptLabel.textContent = attempts;
  progressBar.style.width  = "0%";
  percentText.textContent  = "0%";
  progressBar.style.background = THEMES[level].glow;

  message.innerHTML = "";
  startMusic(false);
}


// ======================================================
// CARGAR NIVEL BONUS
// ======================================================

function loadBonusLevel() {
  bonusMode  = true;
  flipDir    = 1;
  flipIndex  = 0;
  flipAnim   = 0;
  particles  = [];

  var bIdx  = level - 2;
  var bmap  = BONUS_MAPS[bIdx];

  obstacles  = bmap.obstacles.slice();
  platSpikes = bmap.platSpikes.slice();
  platforms  = [];
  coins = bmap.coins.map(function(c) { return { x:c.x, y:c.y, collected:false }; });
  levelCoins = 0;

  cameraX = 0;

  player.x        = 120;
  player.y        = CEIL + TILE;
  player.vy       = 0;
  player.grounded = false;
  player.rotation = 0;

  state = "playing";
  attempts++;

  levelLabel.textContent   = "BONUS " + (level - 1);
  attemptLabel.textContent = attempts;
  progressBar.style.width  = "0%";
  percentText.textContent  = "0%";
  progressBar.style.background = BONUS_THEMES[bIdx].glow;

  message.innerHTML = "";
  startMusic(true);
}


// ======================================================
// INPUT
// ======================================================

function tryJump() {
  if (state === "menu")       { return; }
  if (state === "dead")       { bonusMode ? loadBonusLevel() : loadLevel(); return; }
  if (state === "win")        { showMenu(); return; }
  if (state === "bonusoffer") { return; }

  if (state === "levelclear" || state === "bonusclear") {
    level++;
    loadLevel();
    return;
  }

  if (state === "playing") {
    if (bonusMode) {
      if (player.vy > -8) { player.vy -= 5; jumpSound(); }
    } else {
      if (player.grounded) { player.vy = -14; player.grounded = false; jumpSound(); }
    }
  }
}

document.addEventListener("keydown", function(e) {
  if (e.code === "Space" || e.code === "ArrowUp") { e.preventDefault(); tryJump(); }
  if (e.code === "Escape" && state === "playing")  { e.preventDefault(); showMenu(); }
  if (e.key.toLowerCase() === "h") {
    autoPlay = !autoPlay;
    message.innerHTML = autoPlay ? "🤖 AUTO PLAY ACTIVADO" : "🎮 AUTO PLAY DESACTIVADO";
  }
});

canvas.addEventListener("click", function() { if (state !== "menu") tryJump(); });
canvas.addEventListener("touchstart", function(e) { e.preventDefault(); if (state !== "menu") tryJump(); }, { passive:false });


// ======================================================
// PANTALLA BONUS OFFER
// ======================================================

function showBonusOffer() {
  state = "bonusoffer";
  stopMusic();

  var old = document.getElementById("bonus-btns");
  if (old) old.remove();

  var bIdx  = level - 2;
  var names = ["NEON SHIP","LAVA CRUISER","VOID RUNNER"];
  var name  = names[Math.min(bIdx, names.length - 1)] || "BONUS SHIP";

  var extra = level === 4
    ? " · ⚠️ MODO ESPEJO: la dirección cambia cada 25%"
    : "";

  message.innerHTML =
    "🚀 ¡NIVEL " + (level + 1) + " COMPLETADO! ¿Quieres jugar el modo BONUS [" + name + "]?" + extra;

  var wrap = document.createElement("div");
  wrap.id = "bonus-btns";
  wrap.style.cssText = "text-align:center;margin-top:8px;display:flex;gap:16px;justify-content:center;";

  var btnYes = document.createElement("button");
  btnYes.textContent = "⚡ SÍ, JUGAR BONUS";
  btnYes.style.cssText = "padding:8px 22px;background:#111;color:#fff;border:2px solid " + BONUS_THEMES[bIdx].glow + ";border-radius:6px;cursor:pointer;font-family:inherit;font-size:13px;letter-spacing:1px;";
  btnYes.addEventListener("click", function() {
    wrap.remove();
    bonusSound();
    loadBonusLevel();
  });

  var btnNo = document.createElement("button");
  btnNo.textContent = "▶ CONTINUAR NORMAL";
  btnNo.style.cssText = "padding:8px 22px;background:#111;color:#aaa;border:2px solid #444;border-radius:6px;cursor:pointer;font-family:inherit;font-size:13px;letter-spacing:1px;";
  btnNo.addEventListener("click", function() {
    wrap.remove();
    message.innerHTML = "";
    level++;
    loadLevel();
  });

  var btnMenu = document.createElement("button");
  btnMenu.textContent = "↩ MENÚ";
  btnMenu.style.cssText = "padding:8px 22px;background:#111;color:#888;border:2px solid #333;border-radius:6px;cursor:pointer;font-family:inherit;font-size:13px;letter-spacing:1px;";
  btnMenu.addEventListener("click", function() {
    wrap.remove();
    level++;
    showMenu();
  });

  wrap.appendChild(btnYes);
  wrap.appendChild(btnNo);
  wrap.appendChild(btnMenu);
  document.getElementById("wrapper").appendChild(wrap);
}


// ======================================================
// AUTO PLAY
// ======================================================

function autoPlayAI() {
  if (!autoPlay) return;

  if (bonusMode) {
    for (var i = 0; i < obstacles.length; i++) {
      var rawX = obstacles[i];
      var sx   = (flipDir === 1) ? rawX - cameraX : (BONUS_MAPS[level-2].length - rawX) - cameraX;
      if (sx < 0) continue;
      if (sx < 200 && player.y < CEIL + 80) {
        player.vy = Math.min(player.vy + 2, 4);
      } else if (sx < 200 && player.y > FLOOR - 80) {
        player.vy -= 3;
      }
    }
    var midY = (CEIL + FLOOR) / 2;
    if (player.y < midY - 20) player.vy += 1.5;
    if (player.y > midY + 20) player.vy -= 1.5;
    return;
  }

  if (!player.grounded) return;
  var lookAhead = 180;
  for (var j = 0; j < obstacles.length; j++) {
    var osx = obstacles[j] - cameraX;
    if (osx < player.x - TILE) continue;
    if (osx > player.x && osx - player.x < lookAhead) {
      player.vy = -14; player.grounded = false; jumpSound(); break;
    }
  }
}


// ======================================================
// COLISIÓN NORMAL
// ======================================================

function obstacleCollision() {
  for (var i = 0; i < obstacles.length; i++) {
    var sx = obstacles[i] - cameraX;
    if (player.x + TILE - 4 > sx + 4 && player.x + 4 < sx + TILE - 4 && player.y + TILE > FLOOR - TILE + 6)
      return true;
  }
  return false;
}

function platformCollision() {
  for (var i = 0; i < platforms.length; i++) {
    var p  = platforms[i];
    var px = p.x - cameraX;
    var overlapX = player.x + TILE > px && player.x < px + p.w;
    if (!overlapX) continue;
    var playerBottom = player.y + TILE;
    var platTop      = p.y;
    var platBottom   = p.y + 20;
    if (player.vy >= 0 && playerBottom >= platTop && playerBottom <= platBottom + 12 && player.y < platTop) {
      player.y = platTop - TILE; player.vy = 0; player.grounded = true;
    }
    if (player.vy < 0 && player.y <= platBottom && player.y >= platTop - TILE && overlapX) {
      player.vy = 0;
    }
  }
}


// ======================================================
// COLISIÓN BONUS
// ======================================================

function bonusObstacleHit() {
  var bmap  = BONUS_MAPS[level - 2];
  var bLen  = bmap.length;

  for (var i = 0; i < obstacles.length; i++) {
    var rawX = obstacles[i];
    var sx   = getScreenX(rawX, bLen);
    if (sx < -TILE || sx > W + TILE) continue;
    if (
      player.x + TILE - 4 > sx + 4  &&
      player.x + 4        < sx + TILE - 4 &&
      player.y            < CEIL + TILE + 4
    ) return true;
  }

  for (var j = 0; j < platSpikes.length; j++) {
    var ps  = platSpikes[j];
    var psx = getScreenX(ps.x, bLen);
    if (psx < -140 || psx > W + 20) continue;

    var platY = (CEIL + FLOOR) / 2 - 8;
    var platH = 16;

    if (
      player.x + TILE > psx   && player.x < psx + ps.w &&
      player.y + TILE > platY && player.y < platY + platH
    ) return true;

    if (
      player.x + TILE - 4 > psx + 4 && player.x + 4 < psx + ps.w - 4 &&
      player.y + TILE > platY - TILE && player.y < platY
    ) return true;

    if (
      player.x + TILE - 4 > psx + 4 && player.x + 4 < psx + ps.w - 4 &&
      player.y < platY + platH + TILE && player.y + TILE > platY + platH
    ) return true;
  }

  if (player.y <= CEIL)         return true;
  if (player.y + TILE >= FLOOR) return true;

  return false;
}


// ======================================================
// SCROLL / FLIP
// ======================================================

function getScreenX(mapX, mapLen) {
  if (flipDir === 1) {
    return mapX - cameraX;
  } else {
    return (mapLen - mapX) - cameraX;
  }
}

function updateCamera(bmap) {
  if (flipDir === 1) {
    cameraX = player.x - 120;
  } else {
    cameraX = (bmap.length - player.x) - 120;
  }
}

function checkFlip(progress) {
  if (level !== 4) return;
  var triggers = [0.25, 0.5, 0.75];
  if (flipIndex < triggers.length && progress >= triggers[flipIndex]) {
    flipDir    = -flipDir;
    flipIndex++;
    flipAnim   = 30;
    flipSound();
    message.innerHTML = flipDir === 1
      ? "⬅️➡️ ¡DIRECCIÓN NORMAL!"
      : "➡️⬅️ ¡DIRECCIÓN INVERTIDA!";
    setTimeout(function(){ if (state === "playing") message.innerHTML = ""; }, 1200);
  }
}


// ======================================================
// MONEDAS
// ======================================================

var COIN_R   = 10;
var coinAnim = 0;

function collectCoins(bLen) {
  for (var i = 0; i < coins.length; i++) {
    var c = coins[i];
    if (c.collected) continue;
    var sx = bonusMode ? getScreenX(c.x, bLen) : c.x - cameraX;
    var cy = c.y;
    if (
      player.x        < sx + COIN_R * 2 &&
      player.x + TILE > sx              &&
      player.y        < cy + COIN_R * 2 &&
      player.y + TILE > cy
    ) {
      c.collected = true; levelCoins++; coinsCollected++; coinSound();
    }
  }
}


// ======================================================
// UPDATE NORMAL
// ======================================================

function updateNormal() {
  var map = MAPS[level];
  cameraX += map.speed;

  autoPlayAI();

  player.vy      += 0.72;
  player.y       += player.vy;
  player.grounded = false;

  if (!player.grounded) player.rotation += 0.1;

  if (player.y >= FLOOR - TILE) {
    player.y = FLOOR - TILE; player.vy = 0; player.grounded = true;
  }

  platformCollision();
  collectCoins(0);

  if (obstacleCollision()) {
    stopMusic(); deathSound();
    spawnExplosion(player.x + TILE/2, player.y + TILE/2, THEMES[level].player);

    var curPct = Math.min(100, Math.floor((cameraX / map.length) * 100));

    // Siempre guardar monedas recogidas en esta partida
    // Solo actualizar el porcentaje si es mejor que el anterior
    if (curPct > levelProgress[level]) {
      levelProgress[level] = curPct;
    }
    // Guardar siempre — el backend acumula monedas y solo sube el % si es mejor
    saveScore(level, curPct, levelCoins);
    if (levelCoins > levelCoinsMax[level]) levelCoinsMax[level] = levelCoins;

    state = "dead";
    message.innerHTML = "💀 MORISTE &nbsp;—&nbsp; CLICK O ESPACIO PARA REINTENTAR";
    return;
  }

  var pct = Math.min(100, Math.floor((cameraX / map.length) * 100));
  if (pct > levelProgress[level]) levelProgress[level] = pct;
  progressBar.style.width = pct + "%";
  percentText.textContent = pct + "%";

  if (cameraX >= map.length) {
    stopMusic(); progressBar.style.width = "100%"; percentText.textContent = "100%";
    levelProgress[level] = 100;
    levelComplete[level] = true;
    if (levelCoins > levelCoinsMax[level]) levelCoinsMax[level] = levelCoins;

    // ── GUARDAR SCORE AL COMPLETAR NIVEL ──
    saveScore(level, 100, levelCoins);

    if (level >= MAPS.length - 1) {
      state = "win"; winSound();
      message.innerHTML = "🏆 ¡COMPLETASTE TODOS LOS NIVELES! &nbsp;★ " + coinsCollected + " monedas &nbsp;— ESC o CLICK";
    } else if (level >= 2) {
      showBonusOffer();
    } else {
      state = "levelclear"; winSound();
      message.innerHTML = "✅ NIVEL " + (level + 1) + " COMPLETADO &nbsp;★ " + levelCoins + " monedas &nbsp;—&nbsp; CLICK PARA CONTINUAR";
    }
  }
}


// ======================================================
// UPDATE BONUS
// ======================================================

function updateBonus() {
  var bIdx = level - 2;
  var bmap = BONUS_MAPS[bIdx];
  var bspd = bmap.speed;

  player.x += bspd * flipDir;

  player.vy += 0.35;
  player.y  += player.vy;
  player.vy *= 0.96;

  if (state === "playing") {
    var th = BONUS_THEMES[bIdx];
    spawnThrust(player.x - 14 * flipDir, player.y + TILE / 2, th.glow);
  }

  autoPlayAI();

  if (player.y < CEIL + 4)         { player.y = CEIL + 4;         player.vy = Math.abs(player.vy) * 0.3; }
  if (player.y + TILE > FLOOR - 4) { player.y = FLOOR - TILE - 4; player.vy = -Math.abs(player.vy) * 0.3; }

  cameraX = (flipDir === 1)
    ? player.x - 120
    : (bmap.length - player.x) - 120;

  var realProgress = player.x / bmap.length;

  checkFlip(realProgress);

  var pct = Math.min(100, Math.floor(realProgress * 100));
  progressBar.style.width = pct + "%";
  percentText.textContent = pct + "%";

  collectCoins(bmap.length);

  if (flipAnim > 0) flipAnim--;

  if (bonusObstacleHit()) {
    stopMusic(); deathSound();
    spawnExplosion(player.x + TILE/2, player.y + TILE/2, BONUS_THEMES[bIdx].glow);

    if (pct > levelProgress[level]) {
      levelProgress[level] = pct;
    }
    // Guardar siempre — el backend acumula monedas y solo sube el % si es mejor
    saveScore(level, pct, levelCoins);
    if (levelCoins > levelCoinsMax[level]) levelCoinsMax[level] = levelCoins;

    state = "dead";
    message.innerHTML = "💥 NAVE DESTRUIDA &nbsp;—&nbsp; CLICK PARA REINTENTAR";
    return;
  }

  if (player.x >= bmap.length - 50) {
    stopMusic(); progressBar.style.width = "100%"; percentText.textContent = "100%";
    levelComplete[level] = true;
    levelProgress[level] = 100;
    if (levelCoins > levelCoinsMax[level]) levelCoinsMax[level] = levelCoins;

    // ── GUARDAR SCORE AL COMPLETAR BONUS ──
    saveScore(level, 100, levelCoins);

    winSound();
    if (level >= MAPS.length - 1) {
      state = "win";
      message.innerHTML = "🏆 ¡TODO COMPLETADO! &nbsp;★ " + coinsCollected + " monedas &nbsp;— CLICK PARA MENÚ";
    } else {
      state = "bonusclear";
      message.innerHTML = "🚀 BONUS COMPLETADO &nbsp;★ " + levelCoins + " monedas &nbsp;—&nbsp; CLICK PARA CONTINUAR";
    }
  }
}


// ======================================================
// UPDATE PRINCIPAL
// ======================================================

function update() {
  if (state !== "playing") { tickParticles(); return; }
  if (bonusMode) updateBonus();
  else           updateNormal();
  tickParticles();
}


// ======================================================
// RENDER NORMAL
// ======================================================

function drawBackground(theme) {
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = theme.glow + "22"; ctx.lineWidth = 1;
  for (var x = -(cameraX % 60); x < W; x += 60) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,FLOOR); ctx.stroke(); }
  for (var y = 0; y < FLOOR; y += 60)            { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(W,y);     ctx.stroke(); }
}

function drawGround(theme) {
  ctx.fillStyle = theme.ground; ctx.fillRect(0,FLOOR,W,H-FLOOR);
  ctx.fillStyle = theme.glow; ctx.shadowColor = theme.glow; ctx.shadowBlur = 8;
  ctx.fillRect(0,FLOOR,W,3); ctx.shadowBlur = 0;
}

function drawPlatforms(theme) {
  ctx.shadowColor = theme.glow; ctx.shadowBlur = 14;
  for (var i = 0; i < platforms.length; i++) {
    var p = platforms[i]; var sx = p.x - cameraX;
    ctx.fillStyle = theme.glow; ctx.fillRect(sx,p.y,p.w,16);
    ctx.fillStyle = "#ffffff55"; ctx.fillRect(sx+4,p.y+2,p.w-8,4);
  }
  ctx.shadowBlur = 0;
}

function drawTunnels(theme) {
  var map = MAPS[level]; if (!map.tunnels) return;
  for (var i = 0; i < map.tunnels.length; i++) {
    var t = map.tunnels[i]; var sx = t.x - cameraX;
    ctx.fillStyle = "#0a0a0a"; ctx.strokeStyle = theme.glow+"88"; ctx.lineWidth = 2;
    ctx.fillRect(sx,FLOOR-t.h,t.w,t.h); ctx.strokeRect(sx,FLOOR-t.h,t.w,t.h);
  }
}

function drawObstaclesNormal(theme) {
  ctx.fillStyle = theme.obstacle; ctx.shadowColor = theme.glow; ctx.shadowBlur = 14;
  for (var i = 0; i < obstacles.length; i++) {
    var sx = obstacles[i] - cameraX;
    if (sx > W+TILE || sx < -TILE) continue;
    ctx.beginPath(); ctx.moveTo(sx,FLOOR); ctx.lineTo(sx+TILE/2,FLOOR-TILE); ctx.lineTo(sx+TILE,FLOOR); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#ffffff44"; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.shadowBlur = 0;
}

function drawPlayerNormal(theme) {
  var playerColor = activeSkinColor || theme.player;
  ctx.save();
  ctx.translate(player.x + TILE/2, player.y + TILE/2);
  ctx.rotate(player.rotation);
  ctx.shadowColor = playerColor;
  ctx.shadowBlur  = 20;

  if (activeSkinImage && activeSkinImage.complete && activeSkinImage.naturalWidth > 0) {
    // Dibujar la imagen pixel art del cubo custom (16x16 escalada a TILE x TILE)
    ctx.imageSmoothingEnabled = false;  // mantener estilo pixelado
    ctx.drawImage(activeSkinImage, -TILE/2, -TILE/2, TILE, TILE);
  } else {
    // Dibujar cubo con color
    ctx.fillStyle = playerColor; ctx.fillRect(-TILE/2,-TILE/2,TILE,TILE);
    ctx.fillStyle = "#ffffff22"; ctx.fillRect(-TILE/2+4,-TILE/2+4,TILE-8,TILE-8);
    ctx.fillStyle = playerColor; ctx.fillRect(-TILE/2+8,-TILE/2+8,TILE-16,TILE-16);
  }

  ctx.strokeStyle = "#ffffffaa";
  ctx.lineWidth   = 1.5;
  ctx.strokeRect(-TILE/2, -TILE/2, TILE, TILE);
  ctx.restore();
}


// ======================================================
// RENDER BONUS
// ======================================================

function drawBonusBackground(th) {
  ctx.fillStyle = th.bg; ctx.fillRect(0,0,W,H);
  ctx.fillStyle = "#ffffff";
  for (var i = 0; i < 60; i++) {
    var sx = ((i * 137 + cameraX * 0.3) % W + W) % W;
    var sy = ((i * 73) % FLOOR);
    var br = (i % 3 === 0) ? 2 : 1;
    ctx.globalAlpha = 0.3 + (i % 5) * 0.1;
    ctx.fillRect(sx, sy, br, br);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = th.glow + "18"; ctx.lineWidth = 1;
  for (var x = -(cameraX*0.5 % 80); x < W; x += 80) {
    ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,H); ctx.stroke();
  }
}

function drawBonusCeiling(th) {
  ctx.fillStyle = th.ground; ctx.fillRect(0,0,W,CEIL);
  ctx.fillStyle = th.glow; ctx.shadowColor = th.glow; ctx.shadowBlur = 8;
  ctx.fillRect(0,CEIL,W,3); ctx.shadowBlur = 0;
  ctx.fillStyle = th.ground; ctx.fillRect(0,FLOOR,W,H-FLOOR);
  ctx.fillStyle = th.glow; ctx.shadowColor = th.glow; ctx.shadowBlur = 8;
  ctx.fillRect(0,FLOOR,W,3); ctx.shadowBlur = 0;
}

function drawBonusObstacles(th, bLen) {
  ctx.fillStyle = th.obstacle; ctx.shadowColor = th.glow; ctx.shadowBlur = 12;
  for (var i = 0; i < obstacles.length; i++) {
    var sx = getScreenX(obstacles[i], bLen);
    if (sx < -TILE || sx > W+TILE) continue;
    ctx.beginPath();
    ctx.moveTo(sx,        CEIL);
    ctx.lineTo(sx+TILE/2, CEIL+TILE);
    ctx.lineTo(sx+TILE,   CEIL);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#ffffff44"; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.shadowBlur = 0;

  var midY = (CEIL + FLOOR) / 2 - 8;
  for (var j = 0; j < platSpikes.length; j++) {
    var ps  = platSpikes[j];
    var psx = getScreenX(ps.x, bLen);
    if (psx < -140 || psx > W + 20) continue;

    ctx.fillStyle = th.glow;
    ctx.fillRect(psx, midY, ps.w, 16);

    ctx.fillStyle = th.obstacle; ctx.shadowColor = th.glow; ctx.shadowBlur = 10;
    for (var sx2 = psx; sx2 < psx + ps.w - TILE; sx2 += TILE) {
      ctx.beginPath();
      ctx.moveTo(sx2,        midY);
      ctx.lineTo(sx2+TILE/2, midY-TILE);
      ctx.lineTo(sx2+TILE,   midY);
      ctx.closePath(); ctx.fill();
    }
    for (var sx3 = psx; sx3 < psx + ps.w - TILE; sx3 += TILE) {
      ctx.beginPath();
      ctx.moveTo(sx3,        midY+16);
      ctx.lineTo(sx3+TILE/2, midY+16+TILE);
      ctx.lineTo(sx3+TILE,   midY+16);
      ctx.closePath(); ctx.fill();
    }
    ctx.shadowBlur = 0;
  }
}

function drawShip(th) {
  var screenX = 120 + TILE/2;
  var py = player.y + TILE/2;

  ctx.save();
  ctx.translate(screenX, py);
  if (flipDir === -1) ctx.scale(-1, 1);

  ctx.shadowColor = th.glow;
  ctx.shadowBlur  = 22;

  ctx.fillStyle = th.player;
  ctx.beginPath();
  ctx.moveTo(18, 0);
  ctx.lineTo(-14, -11);
  ctx.lineTo(-8, 0);
  ctx.lineTo(-14, 11);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#aaffff";
  ctx.beginPath();
  ctx.arc(6, 0, 5, 0, Math.PI*2);
  ctx.fill();

  ctx.fillStyle = th.player + "aa";
  ctx.beginPath();
  ctx.moveTo(-4, -4);
  ctx.lineTo(-18,-18);
  ctx.lineTo(-14,-4);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-4, 4);
  ctx.lineTo(-18, 18);
  ctx.lineTo(-14, 4);
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.restore();
}

function drawFlipEffect() {
  if (flipAnim <= 0) return;
  ctx.fillStyle = "#ffffff";
  ctx.globalAlpha = (flipAnim / 30) * 0.18;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = 1;

  ctx.globalAlpha = Math.min(1, flipAnim / 15);
  ctx.fillStyle   = "#ffffff";
  ctx.font        = "bold 22px Orbitron, sans-serif";
  ctx.textAlign   = "center";
  ctx.fillText(flipDir === 1 ? "➡️ ADELANTE" : "⬅️ RETROCESO", W/2, H/2);
  ctx.textAlign   = "left";
  ctx.globalAlpha = 1;
}


// ======================================================
// MONEDAS (render)
// ======================================================

function drawCoins(theme, bLen) {
  coinAnim += 0.08;
  for (var i = 0; i < coins.length; i++) {
    var c  = coins[i]; if (c.collected) continue;
    var sx = bonusMode ? getScreenX(c.x, bLen) : c.x - cameraX;
    if (sx > W+30 || sx < -30) continue;
    var cy = c.y + COIN_R + Math.sin(coinAnim + i) * 4;
    var r  = COIN_R;
    ctx.shadowColor = theme.coin; ctx.shadowBlur = 12;
    ctx.fillStyle   = theme.coin;
    ctx.beginPath(); ctx.arc(sx+r, cy, r, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle   = "#fff8a0";
    ctx.beginPath();
    var cx2 = sx + r;
    for (var s = 0; s < 5; s++) {
      var outerA = (s * 4 * Math.PI / 5) - Math.PI / 2;
      var innerA = outerA + (Math.PI / 5);
      if (s === 0) ctx.moveTo(cx2+Math.cos(outerA)*r*0.55, cy+Math.sin(outerA)*r*0.55);
      else         ctx.lineTo(cx2+Math.cos(outerA)*r*0.55, cy+Math.sin(outerA)*r*0.55);
      ctx.lineTo(cx2+Math.cos(innerA)*r*0.25, cy+Math.sin(innerA)*r*0.25);
    }
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
  }
}

function drawHUD(theme) {
  ctx.globalAlpha = 0.07;
  ctx.fillStyle   = theme.glow;
  ctx.font        = "bold 60px Orbitron, sans-serif";
  var names = bonusMode
    ? ["NEON SHIP","LAVA CRUISER","VOID RUNNER"]
    : ["NEON CITY","DEEP OCEAN","DARK FOREST","VOLCANO","VOID"];
  ctx.fillText(names[bonusMode ? level-2 : level] || "", 12, FLOOR-12);
  ctx.globalAlpha = 1;

  ctx.fillStyle = "#ffd700";
  ctx.font      = "bold 13px Orbitron, sans-serif";
  ctx.fillText("★ " + coinsCollected, W - 120, 22);

  ctx.fillStyle   = "#ffffff33";
  ctx.font        = "9px Orbitron, sans-serif";
  ctx.fillText("ESC = MENÚ", W - 120, 36);
}


// ======================================================
// RENDER PRINCIPAL
// ======================================================

function render() {
  var bIdx  = bonusMode ? level - 2 : 0;
  var bLen  = bonusMode ? BONUS_MAPS[bIdx].length : 0;
  var theme = bonusMode ? BONUS_THEMES[bIdx] : THEMES[level] || THEMES[0];

  if (bonusMode) {
    drawBonusBackground(theme);
    drawBonusCeiling(theme);
    drawBonusObstacles(theme, bLen);
    drawCoins(theme, bLen);
    drawShip(theme);
    drawFlipEffect();
  } else {
    drawBackground(theme);
    drawGround(theme);
    drawPlatforms(theme);
    drawTunnels(theme);
    drawObstaclesNormal(theme);
    drawCoins(theme, 0);
    drawPlayerNormal(theme);
  }

  drawParticles();
  drawHUD(theme);
}


// ======================================================
// MENÚ DE SELECCIÓN DE NIVELES
// ======================================================

var LEVEL_NAMES  = ["NEON CITY","DEEP OCEAN","DARK FOREST","VOLCANO","VOID"];
var LEVEL_DIFF   = ["★☆☆☆☆","★★☆☆☆","★★★☆☆","★★★★☆","★★★★★"];
var LEVEL_COLORS = ["#ff2d75","#00d4ff","#39ff14","#ff9900","#bf00ff"];
var LEVEL_BG     = ["#120022","#001b2e","#001d0d","#2b0000","#090012"];

function showMenu() {
  state = "menu";
  stopMusic();

  ["bonus-btns","level-menu"].forEach(function(id) {
    var el = document.getElementById(id); if (el) el.remove();
  });
  message.innerHTML = "";
  progressBar.style.width = "0%";
  percentText.textContent  = "0%";
  levelLabel.textContent   = "—";
  attemptLabel.textContent = attempts;

  var overlay = document.createElement("div");
  overlay.id = "level-menu";
  overlay.style.cssText = [
    "position:absolute","top:0","left:0","width:100%","height:100%",
    "display:flex","flex-direction:column","align-items:center","justify-content:center",
    "background:rgba(0,0,0,0.92)","z-index:100","padding:20px","box-sizing:border-box"
  ].join(";");

  var titleWrap = document.createElement("div");
  titleWrap.style.cssText = "text-align:center;margin-bottom:6px;";

  var titleEl = document.createElement("div");
  titleEl.textContent = "GEOMETRY DASH";
  titleEl.style.cssText = "font-family:'Orbitron',sans-serif;font-size:28px;font-weight:900;letter-spacing:6px;color:#fff;text-shadow:0 0 20px #ff2d75,0 0 40px #ff2d75;";

  var subtitle = document.createElement("div");
  subtitle.textContent = "SELECCIONA UN NIVEL";
  subtitle.style.cssText = "font-family:'Orbitron',sans-serif;font-size:11px;letter-spacing:4px;color:#ffffff55;margin-top:4px;";

  var coinsEl = document.createElement("div");
  coinsEl.style.cssText = "font-family:'Orbitron',sans-serif;font-size:14px;color:#ffd700;margin-top:8px;letter-spacing:2px;text-shadow:0 0 10px #ffd700;";
  coinsEl.textContent = "★  " + coinsCollected + " monedas totales";

  titleWrap.appendChild(titleEl);
  titleWrap.appendChild(subtitle);
  titleWrap.appendChild(coinsEl);
  overlay.appendChild(titleWrap);

  var grid = document.createElement("div");
  grid.style.cssText = "display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:18px;width:100%;max-width:860px;";

  for (var i = 0; i < MAPS.length; i++) {
    (function(idx) {
      var col    = LEVEL_COLORS[idx];
      var bg     = LEVEL_BG[idx];
      var pct    = levelProgress[idx];
      var done   = levelComplete[idx];
      var cMax   = levelCoinsMax[idx];
      var totalC = MAPS[idx].coins.length;

      var card = document.createElement("div");
      card.style.cssText = [
        "width:152px","min-height:160px","background:" + bg,
        "border:2px solid " + (done ? col : col + "66"),
        "border-radius:10px","cursor:pointer",
        "display:flex","flex-direction:column","align-items:center","justify-content:space-between",
        "padding:14px 10px 12px","transition:transform 0.12s,box-shadow 0.12s",
        "box-shadow:0 0 " + (done ? "18px " + col + "88" : "6px " + col + "33"),
        "position:relative"
      ].join(";");

      card.addEventListener("mouseenter", function() {
        card.style.transform = "translateY(-4px) scale(1.03)";
        card.style.boxShadow = "0 0 28px " + col + "cc";
      });
      card.addEventListener("mouseleave", function() {
        card.style.transform = "";
        card.style.boxShadow = "0 0 " + (done ? "18px " + col + "88" : "6px " + col + "33");
      });

      if (done) {
        var badge = document.createElement("div");
        badge.textContent = "✓ COMPLETADO";
        badge.style.cssText = "position:absolute;top:-10px;left:50%;transform:translateX(-50%);background:" + col + ";color:#000;font-size:8px;font-weight:900;letter-spacing:1px;padding:2px 8px;border-radius:20px;font-family:'Orbitron',sans-serif;white-space:nowrap;";
        card.appendChild(badge);
      }

      var num = document.createElement("div");
      num.textContent = (idx + 1);
      num.style.cssText = "font-family:'Orbitron',sans-serif;font-size:30px;font-weight:900;color:" + col + ";text-shadow:0 0 14px " + col + ";line-height:1;";
      card.appendChild(num);

      var nm = document.createElement("div");
      nm.textContent = LEVEL_NAMES[idx];
      nm.style.cssText = "font-family:'Orbitron',sans-serif;font-size:9px;letter-spacing:2px;color:#ffffffcc;text-align:center;margin-top:4px;";
      card.appendChild(nm);

      var diff = document.createElement("div");
      diff.textContent = LEVEL_DIFF[idx];
      diff.style.cssText = "font-size:12px;color:" + col + ";margin-top:4px;letter-spacing:1px;";
      card.appendChild(diff);

      var coinsRow = document.createElement("div");
      coinsRow.textContent = "★ " + cMax + " / " + totalC;
      coinsRow.style.cssText = "font-family:'Orbitron',sans-serif;font-size:9px;color:#ffd700;margin-top:6px;letter-spacing:1px;";
      card.appendChild(coinsRow);

      var progWrap = document.createElement("div");
      progWrap.style.cssText = "width:100%;margin-top:10px;";

      var progLabel = document.createElement("div");
      progLabel.style.cssText = "display:flex;justify-content:space-between;font-family:'Orbitron',sans-serif;font-size:8px;color:#ffffff88;margin-bottom:3px;";
      var progLabelLeft  = document.createElement("span"); progLabelLeft.textContent  = "PROGRESO";
      var progLabelRight = document.createElement("span"); progLabelRight.textContent = pct + "%";
      progLabelRight.style.color = col;
      progLabel.appendChild(progLabelLeft);
      progLabel.appendChild(progLabelRight);

      var track = document.createElement("div");
      track.style.cssText = "width:100%;height:6px;background:#ffffff18;border-radius:3px;overflow:hidden;";

      var fill = document.createElement("div");
      fill.style.cssText = "height:100%;width:" + pct + "%;background:" + col + ";border-radius:3px;box-shadow:0 0 6px " + col + ";";

      track.appendChild(fill);
      progWrap.appendChild(progLabel);
      progWrap.appendChild(track);
      card.appendChild(progWrap);

      card.addEventListener("click", function() {
        overlay.remove();
        level = idx;
        loadLevel();
      });

      grid.appendChild(card);
    })(i);
  }

  overlay.appendChild(grid);

  var hint = document.createElement("div");
  hint.textContent = "ESC durante el juego → volver al menú";
  hint.style.cssText = "font-family:'Orbitron',sans-serif;font-size:9px;letter-spacing:2px;color:#ffffff33;margin-top:16px;";
  overlay.appendChild(hint);

  var wrapper = document.getElementById("wrapper");
  wrapper.style.position = "relative";
  wrapper.appendChild(overlay);
}


// ======================================================
// LOOP
// ======================================================

function gameLoop() {
  if (state === "menu") {
    ctx.fillStyle = "#0d0221";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#ff2d7533"; ctx.lineWidth = 1;
    var t = Date.now() * 0.0005;
    for (var xi = 0; xi < W; xi += 60) {
      ctx.beginPath(); ctx.moveTo(xi + Math.sin(t + xi) * 8, 0);
      ctx.lineTo(xi + Math.sin(t + xi) * 8, FLOOR); ctx.stroke();
    }
    for (var ci = 0; ci < 5; ci++) {
      var cx2 = ((ci * 180 + Date.now() * 0.04 * (ci % 2 === 0 ? 1 : -1)) % (W + 60) + W + 60) % (W + 60);
      var cy2 = 50 + Math.sin(t * 2 + ci) * 30 + ci * 40;
      ctx.save();
      ctx.translate(cx2, cy2);
      ctx.rotate(t + ci);
      ctx.globalAlpha = 0.15;
      ctx.fillStyle   = LEVEL_COLORS[ci];
      ctx.fillRect(-14, -14, 28, 28);
      ctx.globalAlpha = 1;
      ctx.restore();
    }
  } else {
    update();
    render();
  }
  requestAnimationFrame(gameLoop);
}

// ── Arrancar: cargar progreso del servidor y luego mostrar menú ──
loadProgressFromServer();
showMenu();
gameLoop();