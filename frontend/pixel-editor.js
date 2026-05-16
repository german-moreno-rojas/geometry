// frontend/pixel-editor.js
// Editor de pixel art 16x16 — guarda la skin en RustFS via backend

const API   = '/api';
const TOKEN = localStorage.getItem('token');
if (!TOKEN) window.location.href = 'login.html';

// ─── Estado del editor ─────────────────────────────────────────────────────
const GRID     = 16;          // 16x16 píxeles
const CELL     = 20;          // tamaño de cada celda en pantalla (320/16)
let tool       = 'draw';
let currentColor = '#ff2d75';
let isDrawing  = false;

// Matriz de colores: null = transparente
let pixels = Array.from({ length: GRID }, () => Array(GRID).fill(null));

// ─── Paleta de colores predefinida ────────────────────────────────────────
const PALETTE = [
  '#ff2d75', '#ff6600', '#ffd700', '#39ff14',
  '#00d4ff', '#bf00ff', '#ff00ff', '#ffffff',
  '#aaaaaa', '#555555', '#222222', '#000000',
  '#ff9999', '#99ff99', '#9999ff', '#ffff99',
  '#00ffaa', '#ff0044', '#0044ff', '#44ff00'
];

// ─── Canvas principal ──────────────────────────────────────────────────────
const canvas  = document.getElementById('pixel-canvas');
const ctx     = canvas.getContext('2d');
const preview = document.getElementById('preview-canvas');
const pvCtx   = preview.getContext('2d');

// ─── Inicializar paleta ────────────────────────────────────────────────────
function initPalette() {
  const grid = document.getElementById('palette-grid');
  PALETTE.forEach(function(color) {
    const div = document.createElement('div');
    div.className = 'palette-color' + (color === currentColor ? ' selected' : '');
    div.style.background = color;
    div.title = color;
    div.addEventListener('click', function() {
      currentColor = color;
      document.getElementById('custom-color').value = color;
      document.querySelectorAll('.palette-color').forEach(function(d) {
        d.classList.remove('selected');
      });
      div.classList.add('selected');
      if (tool === 'erase') setTool('draw');
    });
    grid.appendChild(div);
  });
}

// Color custom
document.getElementById('custom-color').addEventListener('input', function(e) {
  currentColor = e.target.value;
  document.querySelectorAll('.palette-color').forEach(function(d) {
    d.classList.remove('selected');
  });
  if (tool === 'erase') setTool('draw');
});

// ─── Herramientas ─────────────────────────────────────────────────────────
function setTool(t) {
  tool = t;
  document.querySelectorAll('.tool-btn').forEach(function(b) {
    b.classList.remove('active');
  });
  document.getElementById('tool-' + t).classList.add('active');
  canvas.style.cursor = t === 'erase' ? 'cell' : t === 'fill' ? 'copy' : 'crosshair';
}

// ─── Dibujar el lienzo ─────────────────────────────────────────────────────
function drawGrid() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      const x = c * CELL;
      const y = r * CELL;

      // Fondo de celda (damero para transparencia)
      if ((r + c) % 2 === 0) {
        ctx.fillStyle = '#1a1a1a';
      } else {
        ctx.fillStyle = '#111111';
      }
      ctx.fillRect(x, y, CELL, CELL);

      // Color del píxel
      if (pixels[r][c]) {
        ctx.fillStyle = pixels[r][c];
        ctx.fillRect(x, y, CELL, CELL);
      }

      // Línea de cuadrícula
      ctx.strokeStyle = '#ffffff08';
      ctx.lineWidth   = 0.5;
      ctx.strokeRect(x, y, CELL, CELL);
    }
  }

  updatePreview();
}

// ─── Preview pequeño ──────────────────────────────────────────────────────
function updatePreview() {
  pvCtx.clearRect(0, 0, 56, 56);

  // Fondo oscuro
  pvCtx.fillStyle = '#111';
  pvCtx.fillRect(0, 0, 56, 56);

  // Escalar 16x16 → 56x56 (3.5px por píxel)
  const scale = 56 / GRID;
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      if (pixels[r][c]) {
        pvCtx.fillStyle = pixels[r][c];
        pvCtx.fillRect(
          Math.floor(c * scale),
          Math.floor(r * scale),
          Math.ceil(scale),
          Math.ceil(scale)
        );
      }
    }
  }
}

// ─── Obtener celda desde coordenadas del mouse ────────────────────────────
function getCellFromEvent(e) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width  / rect.width;
  const scaleY = canvas.height / rect.height;
  const x = (e.clientX - rect.left) * scaleX;
  const y = (e.clientY - rect.top)  * scaleY;
  const col = Math.floor(x / CELL);
  const row = Math.floor(y / CELL);
  if (row < 0 || row >= GRID || col < 0 || col >= GRID) return null;
  return { row, col };
}

// ─── Pintar / borrar un píxel ─────────────────────────────────────────────
function paintCell(row, col) {
  if (tool === 'erase') {
    pixels[row][col] = null;
  } else if (tool === 'draw') {
    pixels[row][col] = currentColor;
  }
  drawGrid();
}

// ─── Relleno por inundación (flood fill) ─────────────────────────────────
function floodFill(row, col, targetColor, fillColor) {
  if (row < 0 || row >= GRID || col < 0 || col >= GRID) return;
  if (pixels[row][col] !== targetColor) return;
  if (targetColor === fillColor) return;

  pixels[row][col] = fillColor;
  floodFill(row + 1, col, targetColor, fillColor);
  floodFill(row - 1, col, targetColor, fillColor);
  floodFill(row, col + 1, targetColor, fillColor);
  floodFill(row, col - 1, targetColor, fillColor);
}

// ─── Eventos del mouse ────────────────────────────────────────────────────
canvas.addEventListener('mousedown', function(e) {
  const cell = getCellFromEvent(e);
  if (!cell) return;
  isDrawing = true;

  if (tool === 'fill') {
    const target = pixels[cell.row][cell.col];
    floodFill(cell.row, cell.col, target, currentColor);
    drawGrid();
  } else {
    paintCell(cell.row, cell.col);
  }
});

canvas.addEventListener('mousemove', function(e) {
  if (!isDrawing || tool === 'fill') return;
  const cell = getCellFromEvent(e);
  if (cell) paintCell(cell.row, cell.col);
});

canvas.addEventListener('mouseup',    function() { isDrawing = false; });
canvas.addEventListener('mouseleave', function() { isDrawing = false; });

// Touch para móvil
canvas.addEventListener('touchstart', function(e) {
  e.preventDefault();
  const cell = getCellFromEvent(e.touches[0]);
  if (!cell) return;
  isDrawing = true;
  paintCell(cell.row, cell.col);
}, { passive: false });

canvas.addEventListener('touchmove', function(e) {
  e.preventDefault();
  if (!isDrawing) return;
  const cell = getCellFromEvent(e.touches[0]);
  if (cell) paintCell(cell.row, cell.col);
}, { passive: false });

canvas.addEventListener('touchend', function() { isDrawing = false; });

// ─── Limpiar lienzo ───────────────────────────────────────────────────────
function clearCanvas() {
  pixels = Array.from({ length: GRID }, function() { return Array(GRID).fill(null); });
  drawGrid();
}

// ─── Toast ────────────────────────────────────────────────────────────────
function showToast(msg, type) {
  const t = document.getElementById('editor-toast');
  t.textContent = msg;
  t.className   = type;
  setTimeout(function() { t.className = ''; }, 3000);
}

// ─── Exportar píxeles a PNG (base64) ─────────────────────────────────────
function exportToPNG() {
  const offscreen = document.createElement('canvas');
  offscreen.width  = GRID;
  offscreen.height = GRID;
  const offCtx = offscreen.getContext('2d');

  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      if (pixels[r][c]) {
        offCtx.fillStyle = pixels[r][c];
        offCtx.fillRect(c, r, 1, 1);
      }
    }
  }

  // Devuelve solo el base64 sin el prefijo "data:image/png;base64,"
  return offscreen.toDataURL('image/png').split(',')[1];
}

// ─── Verificar que la skin tiene contenido ────────────────────────────────
function hasContent() {
  return pixels.some(function(row) {
    return row.some(function(cell) { return cell !== null; });
  });
}

// ─── Guardar skin ─────────────────────────────────────────────────────────
async function saveSkin() {
  const skinName = document.getElementById('skin-name').value.trim();

  if (!skinName) {
    showToast('Ponle un nombre a tu skin', 'error');
    return;
  }

  if (!hasContent()) {
    showToast('Dibuja algo primero', 'error');
    return;
  }

  const btn = document.getElementById('btn-save');
  btn.disabled    = true;
  btn.textContent = 'GUARDANDO...';

  try {
    const imageData = exportToPNG();

    const res  = await fetch(API + '/shop/create-skin', {
      method:  'POST',
      headers: {
        'Content-Type':  'application/json',
        'Authorization': 'Bearer ' + TOKEN
      },
      body: JSON.stringify({
        name:      skinName,
        imageData: imageData   // PNG en base64
      })
    });

    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || 'Error al guardar', 'error');
      return;
    }

    showToast('¡Skin "' + skinName + '" creada! Redirigiendo...', 'success');
    setTimeout(function() {
      window.location.href = 'shop.html';
    }, 1500);

  } catch (err) {
    showToast('Error de conexión', 'error');
  } finally {
    btn.disabled    = false;
    btn.textContent = '💾 GUARDAR (1000★)';
  }
}

// ─── Cargar monedas del usuario ───────────────────────────────────────────
async function loadCoins() {
  try {
    const res  = await fetch(API + '/user/coins', {
      headers: { 'Authorization': 'Bearer ' + TOKEN }
    });
    const data = await res.json();
    const coins = data.coins || 0;
    document.getElementById('user-coins-display').textContent = coins;

    // Deshabilitar botón si no tiene monedas suficientes
    if (coins < 1000) {
      const btn = document.getElementById('btn-save');
      btn.disabled    = true;
      btn.textContent = '⚠️ NECESITAS 1000★';
      btn.style.borderColor = '#ff2d75';
      btn.style.color       = '#ff2d75';
      showToast('Necesitas 1000 monedas para crear una skin', 'error');
    }
  } catch { /* silencioso */ }
}

// ─── Arrancar ─────────────────────────────────────────────────────────────
initPalette();
drawGrid();
loadCoins();