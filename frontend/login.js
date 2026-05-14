// frontend/login.js
// Maneja login y registro — llama al backend y guarda el JWT en localStorage

const API = '/api';  // Nginx hace el proxy a http://geodash_backend_dev:3000

// ─── Si ya hay sesión activa, ir directo al juego ──────────────────────────
if (localStorage.getItem('token')) {
  window.location.href = 'index.html';
}

// ─── Cambiar entre pestañas LOGIN / REGISTER ──────────────────────────────
function switchTab(tab) {
  document.getElementById('section-login').classList.toggle('active',    tab === 'login');
  document.getElementById('section-register').classList.toggle('active', tab === 'register');
  document.getElementById('tab-login').classList.toggle('active',        tab === 'login');
  document.getElementById('tab-register').classList.toggle('active',     tab === 'register');
  // Limpiar mensajes al cambiar de pestaña
  document.getElementById('login-msg').className    = 'auth-msg';
  document.getElementById('register-msg').className = 'auth-msg';
}

// ─── Mostrar mensaje de error o éxito ─────────────────────────────────────
function showMsg(id, text, type) {
  const el = document.getElementById(id);
  el.textContent  = text;
  el.className    = 'auth-msg ' + type;
}

// ─── LOGIN ─────────────────────────────────────────────────────────────────
async function doLogin() {
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;

  if (!username || !password) {
    showMsg('login-msg', 'Completa todos los campos', 'error');
    return;
  }

  const btn = document.getElementById('btn-login');
  btn.disabled     = true;
  btn.textContent  = 'ENTRANDO...';

  try {
    const res  = await fetch(API + '/auth/login', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ username, password })
    });
    const data = await res.json();

    if (!res.ok) {
      showMsg('login-msg', data.error || 'Error al iniciar sesión', 'error');
      return;
    }

    // Guardar token y username en localStorage
    localStorage.setItem('token',    data.token);
    localStorage.setItem('username', data.username);

    showMsg('login-msg', '¡Bienvenido ' + data.username + '!', 'success');

    // Redirigir al juego después de 800ms
    setTimeout(() => { window.location.href = 'index.html'; }, 800);

  } catch (err) {
    showMsg('login-msg', 'No se pudo conectar con el servidor', 'error');
  } finally {
    btn.disabled    = false;
    btn.textContent = 'ENTRAR';
  }
}

// ─── REGISTER ──────────────────────────────────────────────────────────────
async function doRegister() {
  const username = document.getElementById('reg-username').value.trim();
  const password = document.getElementById('reg-password').value;
  const confirm  = document.getElementById('reg-confirm').value;

  if (!username || !password || !confirm) {
    showMsg('register-msg', 'Completa todos los campos', 'error');
    return;
  }

  if (username.length < 3) {
    showMsg('register-msg', 'El usuario debe tener al menos 3 caracteres', 'error');
    return;
  }

  if (password.length < 6) {
    showMsg('register-msg', 'La contraseña debe tener al menos 6 caracteres', 'error');
    return;
  }

  if (password !== confirm) {
    showMsg('register-msg', 'Las contraseñas no coinciden', 'error');
    return;
  }

  const btn = document.getElementById('btn-register');
  btn.disabled    = true;
  btn.textContent = 'CREANDO CUENTA...';

  try {
    const res  = await fetch(API + '/auth/register', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ username, password })
    });
    const data = await res.json();

    if (!res.ok) {
      showMsg('register-msg', data.error || 'Error al registrarse', 'error');
      return;
    }

    // Guardar token y username en localStorage
    localStorage.setItem('token',    data.token);
    localStorage.setItem('username', data.username);

    showMsg('register-msg', '¡Cuenta creada! Entrando al juego...', 'success');

    // Redirigir al juego después de 1 segundo
    setTimeout(() => { window.location.href = 'index.html'; }, 1000);

  } catch (err) {
    showMsg('register-msg', 'No se pudo conectar con el servidor', 'error');
  } finally {
    btn.disabled    = false;
    btn.textContent = 'CREAR CUENTA';
  }
}

// ─── Permitir Enter para enviar el formulario ──────────────────────────────
document.addEventListener('keydown', function(e) {
  if (e.key !== 'Enter') return;
  const loginActive = document.getElementById('section-login').classList.contains('active');
  if (loginActive) doLogin();
  else             doRegister();
});