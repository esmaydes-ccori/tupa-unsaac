/*
 * Cuenta del solicitante (entregable 1: RF-01 a RF-05, HU-01, HU-02 y HU-20).
 * Registro con correo @unsaac.edu.pe, inicio de sesión, recuperación de la
 * contraseña y "Mis trámites". La sesión vive en sessionStorage, como la del
 * personal, y vence tras 30 minutos sin uso: cada respuesta trae un token renovado.
 */
(function () {
  'use strict';

  const CLAVE_TOKEN = 'unsaac_cuenta_token';
  const CLAVE_PERFIL = 'unsaac_cuenta_perfil';
  const ESTADOS_CON_PAGO = ['SOLICITADO', 'EN PROCESO', 'OBSERVADO'];

  let token = sessionStorage.getItem(CLAVE_TOKEN) || null;
  let perfil = leerPerfil();
  let requiereCuenta = true;
  let tokenRestablecer = '';
  let cambiandoVista = false;

  const $ = (id) => document.getElementById(id);
  const esc = (v) => window.TupaUtils.escapeHtml(v);

  function leerPerfil() {
    try {
      return JSON.parse(sessionStorage.getItem(CLAVE_PERFIL) || 'null');
    } catch (e) {
      return null;
    }
  }

  function guardarSesion(nuevoToken, nuevoPerfil) {
    if (nuevoToken) {
      token = nuevoToken;
      sessionStorage.setItem(CLAVE_TOKEN, token);
    }
    if (nuevoPerfil) {
      perfil = nuevoPerfil;
      sessionStorage.setItem(CLAVE_PERFIL, JSON.stringify(perfil));
    }
    actualizarInterfaz();
  }

  function cerrarSesionLocal() {
    token = null;
    perfil = null;
    sessionStorage.removeItem(CLAVE_TOKEN);
    sessionStorage.removeItem(CLAVE_PERFIL);
    actualizarInterfaz();
  }

  /** fetch con la sesión del solicitante. Si la sesión venció, la cierra. */
  async function fetchConSesion(url, opciones = {}) {
    const headers = { ...(opciones.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(url, { ...opciones, headers });
    const renovado = res.headers.get('X-Token-Renovado');
    if (renovado && token) {
      token = renovado;
      sessionStorage.setItem(CLAVE_TOKEN, token);
    }
    if (res.status === 401 && token) {
      cerrarSesionLocal();
      mostrar('ingresar');
      $('cuenta-login-error').textContent = 'Tu sesión expiró por inactividad. Vuelve a iniciar sesión.';
    }
    return res;
  }

  async function enviarJson(url, metodo, datos) {
    const res = await fetchConSesion(url, {
      method: metodo,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datos),
    });
    const cuerpo = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(cuerpo.error || 'No se pudo completar la operación.');
    return cuerpo;
  }

  /** Bloquea el botón mientras se envía y muestra el error en el formulario. */
  async function conFormulario(evento, idError, accion) {
    evento.preventDefault();
    const form = evento.target;
    const boton = form.querySelector('button[type="submit"]');
    if (boton.disabled) return;
    boton.disabled = true;
    if (idError) $(idError).textContent = '';
    try {
      await accion();
    } catch (error) {
      if (idError) $(idError).textContent = error.message;
      else alert(error.message);
    } finally {
      boton.disabled = false;
    }
  }

  // ------------------------------------------------------------- vistas

  function mostrar(vista) {
    if (window.switchPortal && document.body.classList.contains('portal-admin')) window.switchPortal('student');
    if (!$('student-account').classList.contains('active')) {
      cambiandoVista = true;
      try { window.switchTab('student-account'); } finally { cambiandoVista = false; }
    }
    if (token && ['ingresar', 'registro', 'recuperar'].includes(vista)) vista = 'panel';
    $('cuenta-acceso').hidden = !['ingresar', 'registro'].includes(vista);
    $('cuenta-recuperar').hidden = vista !== 'recuperar';
    $('cuenta-restablecer').hidden = vista !== 'restablecer';
    $('cuenta-panel').hidden = vista !== 'panel';
    $('cuenta-form-ingresar').hidden = vista !== 'ingresar';
    $('cuenta-form-registro').hidden = vista !== 'registro';
    $('cuenta-tab-ingresar').classList.toggle('activa', vista === 'ingresar');
    $('cuenta-tab-registro').classList.toggle('activa', vista === 'registro');
    if (vista === 'panel') cargarPanel();
    const primerCampo = {
      ingresar: 'cuenta-login-correo', registro: 'cuenta-reg-correo',
      recuperar: 'cuenta-rec-correo', restablecer: 'cuenta-res-clave',
    }[vista];
    if (primerCampo && window.matchMedia('(min-width: 769px)').matches) setTimeout(() => $(primerCampo)?.focus(), 50);
  }

  function alCambiarPestana(tabId) {
    if (tabId === 'student-account' && !cambiandoVista) {
      const visible = ['cuenta-acceso', 'cuenta-recuperar', 'cuenta-restablecer', 'cuenta-panel'].some(id => !$(id).hidden);
      if (token) mostrar('panel');
      else if (!visible || !$('cuenta-panel').hidden) mostrar('ingresar');
    }
    if (tabId === 'student-submit') llenarFormulario();
  }

  function nombreCompleto(p) {
    return [p.nombres, p.apellidoPaterno, p.apellidoMaterno].filter(Boolean).join(' ');
  }

  function actualizarInterfaz() {
    const conSesion = Boolean(token && perfil);
    $('cuenta-chip-texto').textContent = conSesion ? perfil.nombres.split(' ')[0] : 'Ingresar';
    $('cuenta-chip').querySelector('i').className = conSesion ? 'fa-solid fa-circle-user' : 'fa-solid fa-right-to-bracket';
    $('cuenta-chip').classList.toggle('con-sesion', conSesion);
    $('nav-cuenta-largo').textContent = conSesion ? 'Mi cuenta' : 'Ingresar / Mi cuenta';
    $('nav-cuenta-corto').textContent = conSesion ? 'Mi cuenta' : 'Ingresar';
    llenarFormulario();
  }

  // ------------------------------------------------------------- formulario de trámite

  const CAMPOS_FIJOS = {
    'student-dni': 'dni', 'student-names': 'nombres',
    'student-apellido-paterno': 'apellidoPaterno', 'student-apellido-materno': 'apellidoMaterno',
  };
  const CAMPOS_EDITABLES = { 'student-code': 'codigoAlumno', 'student-email': 'correo', 'student-phone': 'telefono' };

  /** Con sesión, los datos personales salen de la cuenta y no se editan aquí. */
  function llenarFormulario() {
    const form = $('submit-tramite-form');
    if (!form) return;
    const conSesion = Boolean(token && perfil);
    const bloqueado = requiereCuenta && !conSesion;
    $('submit-requiere-cuenta').hidden = !bloqueado;
    form.hidden = bloqueado;
    const nota = $('submit-con-cuenta');
    nota.hidden = !conSesion;
    if (conSesion) {
      nota.querySelector('span').textContent =
        `Registrarás el trámite como ${nombreCompleto(perfil)} (DNI ${perfil.dni}). Para corregir estos datos, ve a «Mi cuenta».`;
    }
    Object.entries(CAMPOS_FIJOS).forEach(([id, campo]) => {
      const input = $(id);
      input.readOnly = conSesion;
      input.classList.toggle('campo-de-cuenta', conSesion);
      if (conSesion) input.value = perfil[campo] || '';
    });
    Object.entries(CAMPOS_EDITABLES).forEach(([id, campo]) => {
      if (conSesion && !$(id).value) $(id).value = perfil[campo] || '';
    });
  }

  function tramiteRegistrado() {
    if (token) cargarPanel();
  }

  // ------------------------------------------------------------- acciones

  function ingresar(evento) {
    return conFormulario(evento, 'cuenta-login-error', async () => {
      const datos = await enviarJson('/api/cuenta/login', 'POST', {
        correo: $('cuenta-login-correo').value.trim(), password: $('cuenta-login-clave').value,
      });
      evento.target.reset();
      guardarSesion(datos.token, datos.cuenta);
      mostrar('panel');
    });
  }

  function registrar(evento) {
    return conFormulario(evento, 'cuenta-reg-error', async () => {
      if ($('cuenta-reg-clave').value !== $('cuenta-reg-clave2').value) throw new Error('Las contraseñas no coinciden.');
      const datos = await enviarJson('/api/cuenta/registro', 'POST', {
        correo: $('cuenta-reg-correo').value.trim(),
        password: $('cuenta-reg-clave').value,
        dni: $('cuenta-reg-dni').value.trim(),
        codigoAlumno: $('cuenta-reg-codigo').value.trim(),
        nombres: $('cuenta-reg-nombres').value.trim(),
        apellidoPaterno: $('cuenta-reg-paterno').value.trim(),
        apellidoMaterno: $('cuenta-reg-materno').value.trim(),
        telefono: $('cuenta-reg-telefono').value.trim(),
      });
      evento.target.reset();
      guardarSesion(datos.token, datos.cuenta);
      mostrar('panel');
    });
  }

  function recuperar(evento) {
    $('cuenta-rec-ok').textContent = '';
    return conFormulario(evento, 'cuenta-rec-error', async () => {
      const datos = await enviarJson('/api/cuenta/recuperar', 'POST', { correo: $('cuenta-rec-correo').value.trim() });
      $('cuenta-rec-ok').textContent = datos.mensaje;
    });
  }

  function restablecer(evento) {
    return conFormulario(evento, 'cuenta-res-error', async () => {
      if ($('cuenta-res-clave').value !== $('cuenta-res-clave2').value) throw new Error('Las contraseñas no coinciden.');
      const datos = await enviarJson('/api/cuenta/restablecer', 'POST', {
        token: tokenRestablecer, password: $('cuenta-res-clave').value,
      });
      evento.target.reset();
      tokenRestablecer = '';
      mostrar('ingresar');
      $('cuenta-login-error').textContent = '';
      alert(datos.mensaje);
    });
  }

  function guardarPerfil(evento) {
    $('cuenta-per-ok').textContent = '';
    return conFormulario(evento, 'cuenta-per-error', async () => {
      const datos = await enviarJson('/api/cuenta/yo', 'PUT', {
        dni: $('cuenta-per-dni').value.trim(),
        codigoAlumno: $('cuenta-per-codigo').value.trim(),
        nombres: $('cuenta-per-nombres').value.trim(),
        apellidoPaterno: $('cuenta-per-paterno').value.trim(),
        apellidoMaterno: $('cuenta-per-materno').value.trim(),
        telefono: $('cuenta-per-telefono').value.trim(),
      });
      guardarSesion(null, datos);
      pintarSaludo();
      $('cuenta-per-ok').textContent = 'Datos guardados. Se usarán en tus próximas solicitudes.';
    });
  }

  function cambiarClave(evento) {
    $('cuenta-cla-ok').textContent = '';
    return conFormulario(evento, 'cuenta-cla-error', async () => {
      if ($('cuenta-cla-nueva').value !== $('cuenta-cla-nueva2').value) throw new Error('Las contraseñas nuevas no coinciden.');
      const datos = await enviarJson('/api/cuenta/clave', 'POST', {
        actual: $('cuenta-cla-actual').value, nueva: $('cuenta-cla-nueva').value,
      });
      evento.target.reset();
      guardarSesion(datos.token, null);
      $('cuenta-cla-ok').textContent = 'Contraseña actualizada.';
    });
  }

  function salir() {
    cerrarSesionLocal();
    window.resetSubmitForm?.();
    mostrar('ingresar');
  }

  // ------------------------------------------------------------- panel

  function pintarSaludo() {
    if (!perfil) return;
    $('cuenta-avatar').textContent = (perfil.nombres[0] || 'U').toUpperCase();
    $('cuenta-saludo-nombre').textContent = `Hola, ${perfil.nombres.split(' ')[0]}`;
    $('cuenta-saludo-correo').textContent = `${perfil.correo} · DNI ${perfil.dni}`;
    $('cuenta-per-correo').value = perfil.correo;
    $('cuenta-per-dni').value = perfil.dni;
    $('cuenta-per-codigo').value = perfil.codigoAlumno || '';
    $('cuenta-per-nombres').value = perfil.nombres;
    $('cuenta-per-paterno').value = perfil.apellidoPaterno;
    $('cuenta-per-materno').value = perfil.apellidoMaterno || '';
    $('cuenta-per-telefono').value = perfil.telefono || '';
  }

  async function cargarPanel() {
    pintarSaludo();
    const caja = $('cuenta-tramites');
    caja.innerHTML = '<p class="cuenta-vacio"><i class="fa-solid fa-spinner fa-spin"></i> Cargando tus trámites…</p>';
    try {
      const res = await fetchConSesion('/api/cuenta/tramites');
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'No se pudieron cargar tus trámites.');
      pintarTramites((await res.json()).tramites);
    } catch (error) {
      if (token) caja.innerHTML = `<p class="cuenta-vacio">${esc(error.message)}</p>`;
    }
  }

  function pintarTramites(tramites) {
    const caja = $('cuenta-tramites');
    if (!tramites.length) {
      caja.innerHTML = `<div class="cuenta-vacio"><i class="fa-regular fa-folder-open"></i>
        <p>Aún no registraste trámites con esta cuenta.</p>
        <button type="button" class="btn btn-primary" onclick="switchTab('student-submit')">Iniciar mi primer trámite</button></div>`;
      return;
    }
    caja.innerHTML = tramites.map((t) => {
      const meta = window.TupaUtils.getStatusMeta(t.status);
      const clase = String(t.status).toLowerCase().replace(/ /g, '_');
      const puedePagar = Number(t.monto) > 0 && !t.pagoRegistrado && ESTADOS_CON_PAGO.includes(t.status);
      const pago = Number(t.monto) === 0 ? 'Gratuito' : t.pagoRegistrado ? 'Voucher registrado' : 'Pago pendiente';
      return `<article class="cuenta-tramite">
        <div class="cuenta-tramite-cabeza">
          <span class="procedure-code">${esc(t.id)}</span>
          <span class="status-badge ${esc(clase)}"><i class="fa-solid ${esc(meta.icon)}"></i> ${esc(meta.label)}</span>
        </div>
        <h3>${esc(t.procedureName || 'Trámite TUPA')}</h3>
        <p class="cuenta-tramite-datos">
          <span><i class="fa-regular fa-calendar"></i> ${esc(t.fechaRegistro)}</span>
          <span><i class="fa-solid fa-coins"></i> ${Number(t.monto) > 0 ? 'S/ ' + Number(t.monto).toFixed(2) : 'S/ 0.00'} · ${esc(pago)}</span>
          <span><i class="fa-solid fa-building-columns"></i> ${esc(t.office || 'Por asignar')}</span>
        </p>
        <div class="cuenta-tramite-botones">
          <button type="button" class="btn btn-secondary" data-ver="${esc(t.id)}"><i class="fa-solid fa-route"></i> Ver seguimiento</button>
          ${puedePagar ? `<button type="button" class="btn btn-primary" data-pagar="${esc(t.id)}"><i class="fa-solid fa-money-bill-transfer"></i> Registrar pago</button>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  function alHacerClic(evento) {
    const ver = evento.target.closest('[data-ver]');
    const pagar = evento.target.closest('[data-pagar]');
    if (ver) window.mostrarRastreo(ver.dataset.ver, perfil.dni);
    if (pagar) {
      $('payment-request-id').value = pagar.dataset.pagar;
      $('payment-student-dni').value = perfil.dni;
      window.openPaymentModal();
    }
  }

  // ------------------------------------------------------------- arranque

  async function iniciar() {
    $('cuenta-tramites').addEventListener('click', alHacerClic);
    try {
      const conf = await (await fetch('/api/cuenta/configuracion')).json();
      requiereCuenta = Boolean(conf.requiereCuenta);
    } catch (e) {
      requiereCuenta = true;
    }
    actualizarInterfaz();
    // El enlace del correo de recuperación llega como /#restablecer=<token>.
    const hash = window.location.hash;
    if (hash.startsWith('#restablecer=')) {
      tokenRestablecer = decodeURIComponent(hash.slice('#restablecer='.length));
      history.replaceState(null, '', window.location.pathname + window.location.search);
      cerrarSesionLocal();
      mostrar('restablecer');
    } else if (token) {
      // Comprueba que la sesión guardada siga vigente.
      const res = await fetchConSesion('/api/cuenta/yo');
      if (res.ok) guardarSesion(null, await res.json());
    }
  }

  window.Cuenta = {
    fetch: fetchConSesion, mostrar, alCambiarPestana, llenarFormulario, tramiteRegistrado,
    ingresar, registrar, recuperar, restablecer, guardarPerfil, cambiarClave, salir,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
