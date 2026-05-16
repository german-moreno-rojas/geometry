// frontend/shop.js

const API      = '/api';
const TOKEN    = localStorage.getItem('token');
const USERNAME = localStorage.getItem('username') || '';

if (!TOKEN) window.location.href = 'login.html';

let equippedSkin   = localStorage.getItem('equippedSkin')   || 'Cubo Neon';
let equippedSkinId = localStorage.getItem('equippedSkinId') || '1';

// Emojis y colores para skins predefinidas
const SKIN_ICONS = {
  'Cubo Neon':   '🟪',
  'Cubo Fuego':  '🟥',
  'Cubo Hielo':  '🟦',
  'Nave Oscura': '🚀',
  'Cubo Arco':   '🌈'
};

const SKIN_COLORS = {
  'Cubo Neon':   '#ff2d75',
  'Cubo Fuego':  '#ff6600',
  'Cubo Hielo':  '#00d4ff',
  'Nave Oscura': '#bf00ff',
  'Cubo Arco':   '#ffd700'
};

// ─── Toast ─────────────────────────────────────────────────────────────────
function showToast(msg, type) {
  const toast       = document.getElementById('shop-toast');
  toast.textContent = msg;
  toast.className   = type;
  setTimeout(function() { toast.className = ''; }, 2500);
}

// ─── Cargar tienda ─────────────────────────────────────────────────────────
async function loadShop() {
  try {
    // /api/shop/skins ya devuelve el campo "owned" y filtra las skins custom
    // de otros usuarios — solo muestra predefinidas + las propias del usuario
    const skinsRes = await fetch(API + '/shop/skins', {
      headers: { 'Authorization': 'Bearer ' + TOKEN }
    });

    const allSkins = await skinsRes.json();
    // El campo owned viene directo del backend
    const ownedIds = new Set(
      allSkins.filter(function(s) { return s.owned; }).map(function(s) { return s.id; })
    );

    loadCoins();
    renderGrid(allSkins, ownedIds);

  } catch (err) {
    document.getElementById('skins-grid').innerHTML =
      '<div class="shop-loading" style="color:#ff2d7566;">ERROR AL CARGAR LA TIENDA</div>';
  }
}

// ─── Cargar monedas ────────────────────────────────────────────────────────
async function loadCoins() {
  try {
    const res  = await fetch(API + '/user/coins', {
      headers: { 'Authorization': 'Bearer ' + TOKEN }
    });
    if (!res.ok) return;
    const data = await res.json();
    document.getElementById('user-coins').textContent = data.coins || 0;
  } catch { /* silencioso */ }
}

// ─── Renderizar tarjetas ───────────────────────────────────────────────────
function renderGrid(skins, ownedIds) {
  const grid = document.getElementById('skins-grid');

  grid.innerHTML = skins.map(function(skin) {
    const owned    = ownedIds.has(skin.id) || skin.is_default;
    const equipped = String(skin.id) === String(equippedSkinId);
    const isCustom = !!skin.image_url;  // tiene imagen → es skin custom de pixel art
    const color    = SKIN_COLORS[skin.name] || '#bf00ff';
    const icon     = SKIN_ICONS[skin.name]  || '🎨';

    // Preview: si tiene imagen PNG la muestra, si no usa emoji
    const previewContent = skin.image_url
      ? '<img src="' + skin.image_url + '" alt="' + skin.name + '" onerror="this.style.display=\'none\';this.parentNode.textContent=\'🎨\'">'
      : icon;

    const previewBg = isCustom
      ? 'background:#1a001a; border:1px solid #bf00ff44;'
      : 'background:' + color + '22; border:1px solid ' + color + '44;';

    const cardClass   = 'skin-card' + (owned ? ' owned' : '') + (isCustom ? ' custom-skin' : '');
    const priceLabel  = skin.price === 0
      ? '<span class="skin-price free">GRATIS</span>'
      : '<span class="skin-price' + (isCustom ? ' custom-price' : '') + '">★ ' + skin.price + '</span>';

    const actionBtn = owned
      ? '<button class="btn-equip ' + (equipped ? 'equipped' : '') + '" id="equip-' + skin.id + '" onclick="equipSkin(' + skin.id + ', \'' + skin.name + '\')">' +
        (equipped ? '✓ EQUIPADA' : 'EQUIPAR') + '</button>'
      : '<button class="btn-buy" id="buy-' + skin.id + '" onclick="buySkin(' + skin.id + ', ' + skin.price + ', \'' + skin.name + '\')">COMPRAR</button>';

    return '<div class="' + cardClass + '">' +
      (owned   ? '<div class="badge-owned">✓ TUYA</div>'   : '') +
      (isCustom ? '<div class="badge-custom">PIXEL ART</div>' : '') +
      '<div class="skin-preview" style="' + previewBg + '">' + previewContent + '</div>' +
      '<div class="skin-name" style="color:' + (isCustom ? '#bf00ff' : color) + '">' + skin.name + '</div>' +
      '<div class="skin-desc">' + (skin.description || '') + '</div>' +
      priceLabel +
      actionBtn +
      '</div>';
  }).join('');
}

// ─── Comprar skin ──────────────────────────────────────────────────────────
async function buySkin(skinId, price, skinName) {
  const btn = document.getElementById('buy-' + skinId);
  btn.disabled    = true;
  btn.textContent = '...';

  try {
    const res  = await fetch(API + '/shop/purchase', {
      method:  'POST',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': 'Bearer ' + TOKEN
      },
      body: JSON.stringify({ skinId })
    });
    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || 'Error al comprar', 'error');
      btn.disabled    = false;
      btn.textContent = 'COMPRAR';
      return;
    }

    showToast('¡' + skinName + ' comprada!', 'success');
    setTimeout(loadShop, 800);

  } catch {
    showToast('Error de conexión', 'error');
    btn.disabled    = false;
    btn.textContent = 'COMPRAR';
  }
}

// ─── Equipar skin ──────────────────────────────────────────────────────────
async function equipSkin(skinId, skinName) {
  // Desmarcar anterior
  const prevBtn = document.querySelector('.btn-equip.equipped');
  if (prevBtn) {
    prevBtn.classList.remove('equipped');
    prevBtn.textContent = 'EQUIPAR';
  }

  // Marcar nueva
  const newBtn = document.getElementById('equip-' + skinId);
  if (newBtn) {
    newBtn.classList.add('equipped');
    newBtn.textContent = '✓ EQUIPADA';
  }

  equippedSkin   = skinName;
  equippedSkinId = String(skinId);
  localStorage.setItem('equippedSkin',   skinName);
  localStorage.setItem('equippedSkinId', skinId);

  // Guardar en backend
  try {
    await fetch(API + '/shop/equip-skin', {
      method:  'PUT',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': 'Bearer ' + TOKEN
      },
      body: JSON.stringify({ skinId })
    });
  } catch { /* silencioso */ }

  showToast(skinName + ' equipada', 'success');
}

// ─── Arrancar ──────────────────────────────────────────────────────────────
loadShop();