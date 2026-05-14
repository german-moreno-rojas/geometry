// frontend/ranking.js
// Carga el top 10 desde Redis via /api/ranking y lo renderiza

const API      = '/api';
const USERNAME = localStorage.getItem('username') || '';

// Medals para los 3 primeros
const MEDALS = { 1: '🥇', 2: '🥈', 3: '🥉' };

// ─── Cargar ranking al entrar ──────────────────────────────────────────────
async function loadRanking() {
  const tbody = document.getElementById('ranking-body');

  try {
    const res  = await fetch(API + '/ranking');
    const data = await res.json();

    if (!res.ok || !Array.isArray(data) || data.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" class="ranking-empty">
            AÚN NO HAY PUNTUACIONES<br>
            <span style="font-size:9px;color:#333;margin-top:6px;display:block;">
              ¡Juega y completa un nivel para aparecer aquí!
            </span>
          </td>
        </tr>`;
      return;
    }

    // Renderizar filas
    tbody.innerHTML = data.map(entry => {
      const isMe   = entry.username === USERNAME;
      const posClass = entry.position <= 3
        ? 'pos-' + entry.position
        : 'pos-other';
      const medal  = MEDALS[entry.position] || '';
      const rowCls = isMe ? 'ranking-row my-row' : 'ranking-row';
      const nameCls = isMe ? 'uname uname-me' : 'uname';

      return `
        <tr class="${rowCls}">
          <td class="pos ${posClass}">${entry.position}</td>
          <td class="medal">${medal}</td>
          <td class="${nameCls}">
            ${entry.username}
            ${isMe ? ' <span style="font-size:9px;color:#00d4ff88;">(TÚ)</span>' : ''}
          </td>
          <td class="score-cell">${entry.score.toLocaleString()}</td>
        </tr>`;
    }).join('');

    // Si el usuario logueado no está en el top 10, mostrar su posición
    const inTop = data.some(e => e.username === USERNAME);
    if (!inTop && USERNAME) {
      await loadMyPosition();
    }

  } catch (err) {
    tbody.innerHTML = `
      <tr>
        <td colspan="4" class="ranking-empty" style="color:#ff2d7566;">
          ERROR AL CARGAR EL RANKING
        </td>
      </tr>`;
  }
}

// ─── Cargar posición propia si no está en top 10 ───────────────────────────
async function loadMyPosition() {
  try {
    const token = localStorage.getItem('token');
    if (!token) return;

    const res  = await fetch(API + '/ranking/my-position', {
      headers: { 'Authorization': 'Bearer ' + token }
    });
    if (!res.ok) return;

    const data = await res.json();
    if (data.position) {
      const bar = document.getElementById('my-position-bar');
      bar.style.display = 'flex';
      document.getElementById('my-position-text').textContent =
        '#' + data.position + '  —  ' + (data.score || 0).toLocaleString() + ' pts';
    }
  } catch { /* silencioso */ }
}

// ─── Auto-refresh cada 30 segundos ────────────────────────────────────────
loadRanking();
setInterval(loadRanking, 30000);