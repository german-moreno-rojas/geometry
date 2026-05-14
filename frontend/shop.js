// frontend/shop.js
// Carga las skins desde /api/shop/skins, permite comprar y equipar

const API      = '/api';
const TOKEN    = localStorage.getItem('token');
const USERNAME = localStorage.getItem('username') || '';

// Si no hay sesión, redirigir a login
if (!TOKEN) window.location.href = 'login.html';

// Skin actualmente equipada (guardada en localStorage)
let equippedSkin = localStorage.getItem('equippedSkin') || 'Cubo Neon';

// Emojis de preview por nombre de skin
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

// ─── Mostrar toast ─────────────────────────────────────────────────────────
function showToast(msg, type) {
  const toast = document.getElementById('shop-toast');
  toast.textContent = msg;
  toast.className   = type;
  setTimeout(() => { toast.className = ''; }, 2500);
}

// ─── Cargar tienda ─────────────────────────────────────────────────────────
async function loadShop() {
  try {
    // Cargar skins disponibles y skins del usuario en paralelo
    const [skinsRes, mySkinsRes] = await Promise.all([
      fetch(API + '/shop/skins'),
      fetch(API + '/shop/my-skins', {
        headers: { 'Authorization': 'Bearer ' + TOKEN }
      })
    ]);

    const allSkins = await skinsRes.json();
    const mySkins  = mySkinsRes.ok ? await mySkinsRes.json() : [];

    // IDs de skins que ya posee el usuario
    const ownedIds = new Set(mySkins.map(s => s.id));

    // Cargar monedas del usuario
    loadCoins();

    // Renderizar grid
    renderGrid(allSkins, ownedIds);

  } catch (err) {
    document.getElementById('skins-grid').innerHTML =
      '<div class="shop-loading" style="color:#ff2d7566;">ERROR AL CARGAR LA TIENDA</div>';
  }
}

// ─── Cargar monedas del usuario ────────────────────────────────────────────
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

// ─── Renderizar tarjetas de skins ──────────────────────────────────────────
function renderGrid(skins, ownedIds) {
  const grid = document.getElementById('skins-grid');

  grid.innerHTML = skins.map(skin => {
    const owned    = ownedIds.has(skin.id) || skin.is_default;
    const equipped = equippedSkin === skin.name;
    const color    = SKIN_COLORS[skin.name] || '#ffffff';
    const icon     = SKIN_ICONS[skin.name]  || '⬜';

    return `
      <div class="skin-card ${owned ? 'owned' : ''} ${skin.is_default ? 'default-skin' : ''}"
           id="card-${skin.id}">

        ${owned ? '<div class="badge-owned">✓ TUYA</div>' : ''}

        <div class="skin-preview" style="background:${color}22; border: 1px solid ${color}44;">
          ${icon}
        </div>

        <div class="skin-name" style="color:${color}">${skin.name}</div>
        <div class="skin-desc">${skin.description || ''}</div>

        <div class="skin-price ${skin.price === 0 ? 'free' : ''}">
          ${skin.price === 0 ? 'GRATIS' : '★ ' + skin.price}
        </div>

        ${owned
          ? `<button
               class="btn-equip ${equipped ? 'equipped' : ''}"
               id="equip-${skin.id}"
               onclick="equipSkin(${skin.id}, '${skin.name}')">
               ${equipped ? '✓ EQUIPADA' : 'EQUIPAR'}
             </button>`
          : `<button
               class="btn-buy"
               id="buy-${skin.id}"
               onclick="buySkin(${skin.id}, ${skin.price}, '${skin.name}')">
               COMPRAR
             </button>`
        }
      </div>`;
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
    // Recargar la tienda para reflejar el cambio
    setTimeout(loadShop, 800);

  } catch {
    showToast('Error de conexión', 'error');
    btn.disabled    = false;
    btn.textContent = 'COMPRAR';
  }
}

// ─── Equipar skin ──────────────────────────────────────────────────────────
async function equipSkin(skinId, skinName) {
  // Desmarcar la anterior
  const prevBtn = document.querySelector('.btn-equip.equipped');
  if (prevBtn) {
    prevBtn.classList.remove('equipped');
    prevBtn.textContent = 'EQUIPAR';
  }

  // Marcar la nueva visualmente
  const newBtn = document.getElementById('equip-' + skinId);
  if (newBtn) {
    newBtn.classList.add('equipped');
    newBtn.textContent = '✓ EQUIPADA';
  }

  equippedSkin = skinName;
  localStorage.setItem('equippedSkin', skinName);
  localStorage.setItem('equippedSkinId', skinId);

  // Guardar en el backend (tabla user_active_skin)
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
