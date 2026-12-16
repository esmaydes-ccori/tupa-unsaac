/**
 * Módulos de mantenimiento del panel: trámites (con requisitos, oficinas y
 * montos), oficinas, usuarios, notificaciones e historial de cambios. Usa adminFetch(),
 * escapeHtml() y adminUser, definidos en index.html.
 */
const Mantenimiento = (() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const soles = monto => (monto === null ? 'Sin monto' : `S/ ${Number(monto).toFixed(2)}`);
  const normalizar = t => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const insignia = (activo, si, no) => `<span class="status-badge ${activo ? 'cerrado' : 'anulado'}">${activo ? si : no}</span>`;
  const boton = (accion, texto) => `<button type="button" class="btn btn-secondary" data-accion="${accion}">${texto}</button>`;

  let seccion = 'tramites';
  let filas = [];
  let oficinas = [];
  let perfiles = [];
  let pagina = 1;
  let carga = 0;
  let alGuardar = null;

  async function api(ruta, metodo = 'GET', cuerpo) {
    const res = await adminFetch(`/api/mantenimiento/${ruta}`, {
      method: metodo,
      ...(cuerpo ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {})
    });
    if (res.status === 204) return null;
    const datos = await res.json();
    if (!res.ok) throw new Error(datos.error || 'No se pudo completar la operación.');
    return datos;
  }

  // ---------------------------------------------------------------- ventana
  function abrirVentana({ titulo, campos, textoBoton = 'Guardar', guardar, preparar }) {
    $('maintenance-modal-title').textContent = titulo;
    $('maintenance-fields').innerHTML = campos;
    $('maintenance-error').textContent = '';
    $('maintenance-save').textContent = textoBoton;
    alGuardar = guardar;
    preparar?.();
    $('maintenance-modal').classList.add('open');
    $('maintenance-fields').querySelector('input:not([disabled]), textarea, select')?.focus();
  }

  function cerrarVentana() {
    $('maintenance-modal').classList.remove('open');
    $('maintenance-fields').innerHTML = ''; // no deja contraseñas en la página
    alGuardar = null;
  }

  async function enviar(evento) {
    evento.preventDefault();
    if (!alGuardar) return;
    const guardar = $('maintenance-save');
    guardar.disabled = true;
    $('maintenance-error').textContent = '';
    try {
      const mensaje = await alGuardar();
      cerrarVentana();
      await cargar();
      $('maintenance-info').textContent = `${mensaje} ${$('maintenance-info').textContent}`;
      // El catálogo público y los filtros del panel usan estos mismos datos.
      await Promise.all([loadCatalog(), loadAdminOffices()]);
    } catch (error) {
      $('maintenance-error').textContent = error.message;
    } finally {
      guardar.disabled = false;
    }
  }

  const campo = (id, etiqueta, valor = '', atributos = '', ancho = '') => `
    <div class="form-group ${ancho}">
      <label for="${id}">${etiqueta}</label>
      <input class="input-control" id="${id}" value="${escapeHtml(valor)}" ${atributos}>
    </div>`;
  const valor = id => $(id).value.trim();
  const opcional = '<span style="font-weight:400;">(opcional)</span>';

  function confirmar(titulo, texto, textoBoton, accion) {
    abrirVentana({ titulo, textoBoton, campos: `<p style="margin-bottom:1rem; line-height:1.6;">${texto}</p>`, guardar: accion });
  }

  // --------------------------------------------------------------- trámites
  function filaRequisito(texto = '') {
    const fila = document.createElement('div');
    fila.className = 'requisite-row';
    fila.innerHTML = `
      <textarea class="input-control" rows="2" maxlength="1000" aria-label="Requisito">${escapeHtml(texto)}</textarea>
      <button type="button" class="btn btn-secondary" data-mover="-1" aria-label="Subir requisito">↑</button>
      <button type="button" class="btn btn-secondary" data-mover="1" aria-label="Bajar requisito">↓</button>
      <button type="button" class="btn btn-secondary" data-quitar aria-label="Quitar requisito">✕</button>`;
    return fila;
  }

  function editarTramite(t) {
    const asignadas = new Set((t?.unidades || []).map(u => u.id));
    abrirVentana({
      titulo: t ? `Editar trámite ${t.codigo}` : 'Nuevo trámite',
      campos: `
        <div class="form-grid">
          ${t ? '' : campo('m-codigo', 'Código', '', 'maxlength="20" placeholder="Ej. PA88401X001"')}
          ${t ? '' : campo('m-monto', 'Monto (S/)', '', 'inputmode="decimal" placeholder="0.00 si es gratuito"')}
          ${campo('m-denominacion', 'Denominación', t?.denominacion, 'maxlength="200"', 'full-width')}
          <div class="form-group full-width">
            <label for="m-descripcion">Descripción ${opcional}</label>
            <textarea class="input-control" id="m-descripcion" rows="3" maxlength="2000">${escapeHtml(t?.descripcion)}</textarea>
          </div>
          ${campo('m-banco', `Código de banco ${opcional}`, t?.codigoBanco, 'maxlength="10"')}
        </div>
        <div class="detail-section-title">Requisitos</div>
        <div id="m-requisitos"></div>
        <button type="button" class="btn btn-tertiary" id="m-agregar" style="margin-bottom:1.5rem;">Agregar requisito</button>
        <div class="detail-section-title">Oficinas responsables</div>
        <div id="m-unidades" style="margin-bottom:1.5rem;">
          ${oficinas.map(o => `<label class="check-option"><input type="checkbox" value="${Number(o.id)}" ${asignadas.has(o.id) ? 'checked' : ''}> ${escapeHtml(o.nombre)}</label>`).join('') || '<p>Aún no hay oficinas registradas.</p>'}
        </div>
        <label class="check-option" style="margin-bottom:1.5rem;"><input type="checkbox" id="m-activo" ${!t || t.activo ? 'checked' : ''}> Visible en el catálogo</label>`,
      preparar() {
        const lista = $('m-requisitos');
        (t?.requisitos || []).forEach(r => lista.append(filaRequisito(r)));
        $('m-agregar').onclick = () => {
          const fila = filaRequisito();
          lista.append(fila);
          fila.querySelector('textarea').focus();
        };
        lista.onclick = e => {
          const fila = e.target.closest('.requisite-row');
          const pulsado = e.target.closest('button');
          if (!pulsado) return;
          if ('quitar' in pulsado.dataset) fila.remove();
          else if (pulsado.dataset.mover === '-1') fila.previousElementSibling?.before(fila);
          else fila.nextElementSibling?.after(fila);
        };
      },
      async guardar() {
        const datos = {
          denominacion: valor('m-denominacion'),
          descripcion: valor('m-descripcion'),
          codigoBanco: valor('m-banco'),
          activo: $('m-activo').checked,
          requisitos: [...$('m-requisitos').querySelectorAll('textarea')].map(x => x.value.trim()).filter(Boolean),
          unidades: [...$('m-unidades').querySelectorAll('input:checked')].map(x => Number(x.value))
        };
        if (t) {
          await api(`tramites/${encodeURIComponent(t.codigo)}`, 'PUT', datos);
          return 'Trámite actualizado.';
        }
        await api('tramites', 'POST', { ...datos, codigo: valor('m-codigo'), monto: valor('m-monto').replace(',', '.') });
        return 'Trámite creado.';
      }
    });
  }

  function editarMonto(t) {
    abrirVentana({
      titulo: `Monto de ${t.codigo}`,
      textoBoton: 'Guardar nuevo monto',
      campos: `
        <p style="margin-bottom:1rem;">${escapeHtml(t.denominacion)}</p>
        <div class="form-grid">
          ${campo('m-monto', 'Nuevo monto (S/)', '', `inputmode="decimal" placeholder="Vigente: ${soles(t.monto)}"`)}
          ${campo('m-concepto', `Concepto ${opcional}`, '', 'maxlength="300" placeholder="Pago por derecho de trámite"')}
        </div>
        <p style="color:var(--text-muted); font-size:0.85rem; margin-bottom:1rem;">El cambio rige desde ahora. Los expedientes ya registrados conservan su monto.</p>
        <div class="detail-section-title">Montos registrados</div>
        <ul class="requisite-list">
          ${t.montos.map(m => `<li>${soles(m.monto)} · ${escapeHtml(m.concepto || 'Sin concepto')}<br><small>Desde ${escapeHtml(m.desde?.slice(0, 10) || '—')} ${m.hasta ? `hasta ${escapeHtml(m.hasta.slice(0, 10))}` : '· vigente'}</small></li>`).join('') || '<li>Ninguno</li>'}
        </ul>`,
      async guardar() {
        await api(`tramites/${encodeURIComponent(t.codigo)}/montos`, 'POST', { monto: valor('m-monto').replace(',', '.'), concepto: valor('m-concepto') });
        return 'Monto actualizado.';
      }
    });
  }

  // --------------------------------------------------------------- oficinas
  function editarOficina(o) {
    abrirVentana({
      titulo: o ? 'Editar oficina' : 'Nueva oficina',
      campos: `<div class="form-grid">${campo('m-nombre', 'Nombre', o?.nombre, 'maxlength="250"', 'full-width')}</div>`,
      async guardar() {
        await api(o ? `oficinas/${o.id}` : 'oficinas', o ? 'PUT' : 'POST', { nombre: valor('m-nombre') });
        return o ? 'Oficina actualizada.' : 'Oficina creada.';
      }
    });
  }

  // --------------------------------------------------------------- usuarios
  const AYUDA_CLAVE = '<p style="color:var(--text-muted); font-size:0.85rem; margin-bottom:1rem;">Contraseña: 8 caracteres o más, con al menos una letra y un número.</p>';

  function editarUsuario(u) {
    abrirVentana({
      titulo: u ? `Editar usuario ${u.usuario}` : 'Nuevo usuario',
      campos: `
        <div class="form-grid">
          ${u ? '' : campo('m-usuario', 'Usuario', '', 'maxlength="10" autocomplete="off" placeholder="De 4 a 10 caracteres"')}
          ${u ? '' : campo('m-clave', 'Contraseña', '', 'type="password" maxlength="72" autocomplete="new-password"')}
          ${campo('m-nombres', 'Nombres', u?.nombres, 'maxlength="45"')}
          ${campo('m-paterno', 'Apellido paterno', u?.apellidoPaterno, 'maxlength="45"')}
          ${campo('m-materno', `Apellido materno ${opcional}`, u?.apellidoMaterno, 'maxlength="45"')}
          ${campo('m-dni', `DNI ${opcional}`, u?.dni, 'maxlength="8" inputmode="numeric"')}
          ${campo('m-correo', `Correo ${opcional}`, u?.correo, 'type="email" maxlength="45"')}
          ${campo('m-vigencia', 'Vigente hasta <span style="font-weight:400;">(vacío: sin vencimiento)</span>', u?.vigenteHasta?.slice(0, 10), 'type="date"')}
          <div class="form-group full-width">
            <label for="m-perfil">Perfil</label>
            <select class="input-control" id="m-perfil">
              <option value="">Selecciona un perfil</option>
              ${perfiles.map(p => `<option value="${Number(p.id)}" ${p.id === u?.perfilId ? 'selected' : ''}>${escapeHtml(p.nombre)}</option>`).join('')}
            </select>
          </div>
        </div>${u ? '' : AYUDA_CLAVE}`,
      async guardar() {
        const datos = {
          nombres: valor('m-nombres'), apellidoPaterno: valor('m-paterno'), apellidoMaterno: valor('m-materno'),
          dni: valor('m-dni'), correo: valor('m-correo'), vigenteHasta: valor('m-vigencia'), perfilId: Number(valor('m-perfil'))
        };
        if (u) {
          await api(`usuarios/${encodeURIComponent(u.usuario)}`, 'PUT', datos);
          return 'Usuario actualizado.';
        }
        await api('usuarios', 'POST', { ...datos, usuario: valor('m-usuario'), clave: $('m-clave').value });
        return 'Usuario creado.';
      }
    });
  }

  function cambiarClave(u) {
    const propia = u.usuario === adminUser.clogin;
    abrirVentana({
      titulo: `Cambiar contraseña de ${u.usuario}`,
      campos: `
        <div class="form-grid">
          ${campo('m-clave', 'Nueva contraseña', '', 'type="password" maxlength="72" autocomplete="new-password"')}
          ${campo('m-clave2', 'Repite la contraseña', '', 'type="password" maxlength="72" autocomplete="new-password"')}
        </div>${AYUDA_CLAVE}
        <p style="font-size:0.85rem; margin-bottom:1rem;">${propia ? 'Tendrás que volver a iniciar sesión.' : 'Sus sesiones abiertas se cerrarán.'}</p>`,
      async guardar() {
        if ($('m-clave').value !== $('m-clave2').value) throw new Error('Las contraseñas no coinciden.');
        await api(`usuarios/${encodeURIComponent(u.usuario)}/clave`, 'PUT', { clave: $('m-clave').value });
        return 'Contraseña cambiada.';
      }
    });
  }

  // --------------------------------------------------------------- secciones
  function mostrarPaginas({ total, pagina: actual, paginas }, unidad) {
    $('maintenance-prev').disabled = actual <= 1;
    $('maintenance-next').disabled = actual >= paginas;
    $('maintenance-info').textContent = `${total} ${unidad} · Página ${actual} de ${paginas}`;
  }

  const SECCIONES = {
    tramites: {
      nuevo: 'Nuevo trámite', crear: () => editarTramite(), buscar: 'Buscar por código o denominación...',
      columnas: ['Código', 'Trámite', 'Oficina', 'Monto', 'Requisitos', 'Estado', 'Acciones'],
      async traer() {
        const [a, b] = await Promise.all([api('tramites'), api('oficinas')]);
        oficinas = b.oficinas;
        return a.tramites;
      },
      texto: t => `${t.codigo} ${t.denominacion}`,
      filtro: t => ({
        'sin-requisitos': !t.requisitos.length && !t.usoInterno,
        'sin-oficina': !t.unidades.length && !t.usoInterno,
        ocultos: !t.activo
      })[$('maintenance-filter').value] ?? true,
      celdas: t => [
        `<strong>${escapeHtml(t.codigo)}</strong>`,
        escapeHtml(t.denominacion),
        escapeHtml(t.unidades.map(u => u.nombre).join(', ') || 'Sin asignar'),
        soles(t.monto),
        t.requisitos.length || 'Ninguno',
        t.usoInterno ? '<span class="status-badge solicitado">Uso interno</span>' : insignia(t.activo, 'Visible', 'Oculto'),
        t.usoInterno ? '' : boton('editar', 'Editar') + boton('monto', 'Monto') + boton('eliminar', 'Eliminar')
      ],
      acciones: {
        editar: editarTramite,
        monto: editarMonto,
        eliminar: t => confirmar('Eliminar trámite', `¿Eliminar <strong>${escapeHtml(t.denominacion)}</strong> (${escapeHtml(t.codigo)})? Se borrarán también sus requisitos y montos. Si ya tiene expedientes, el sistema no lo permitirá.`, 'Eliminar', async () => {
          await api(`tramites/${encodeURIComponent(t.codigo)}`, 'DELETE');
          return 'Trámite eliminado.';
        })
      }
    },
    oficinas: {
      nuevo: 'Nueva oficina', crear: () => editarOficina(), buscar: 'Buscar por nombre...',
      columnas: ['Oficina', 'Trámites asignados', 'Acciones'],
      traer: async () => (await api('oficinas')).oficinas,
      texto: o => o.nombre,
      celdas: o => [escapeHtml(o.nombre), Number(o.tramites), boton('editar', 'Editar') + boton('eliminar', 'Eliminar')],
      acciones: {
        editar: editarOficina,
        eliminar: o => confirmar('Eliminar oficina', `¿Eliminar <strong>${escapeHtml(o.nombre)}</strong>?`, 'Eliminar', async () => {
          await api(`oficinas/${o.id}`, 'DELETE');
          return 'Oficina eliminada.';
        })
      }
    },
    usuarios: {
      nuevo: 'Nuevo usuario', crear: () => editarUsuario(), buscar: 'Buscar por usuario, nombre o perfil...',
      columnas: ['Usuario', 'Nombre', 'Perfil', 'Vigente hasta', 'Estado', 'Acciones'],
      async traer() {
        const datos = await api('usuarios');
        perfiles = datos.perfiles;
        return datos.usuarios;
      },
      texto: u => `${u.usuario} ${u.nombres} ${u.apellidoPaterno} ${u.apellidoMaterno} ${u.perfil}`,
      celdas: u => [
        `<strong>${escapeHtml(u.usuario)}</strong>`,
        escapeHtml(`${u.nombres || ''} ${u.apellidoPaterno || ''} ${u.apellidoMaterno}`),
        escapeHtml(u.perfil),
        escapeHtml(u.vigenteHasta?.slice(0, 10) || 'Sin vencimiento'),
        insignia(u.activo, 'Activo', 'Inactivo'),
        boton('editar', 'Editar') + boton('clave', 'Contraseña') + (u.activo && u.usuario !== adminUser.clogin ? boton('desactivar', 'Desactivar') : '')
      ],
      acciones: {
        editar: editarUsuario,
        clave: cambiarClave,
        desactivar: u => confirmar('Desactivar usuario', `¿Desactivar la cuenta <strong>${escapeHtml(u.usuario)}</strong>? No podrá ingresar y sus sesiones se cerrarán. Para reactivarla, edítala y cambia la fecha de vigencia.`, 'Desactivar', async () => {
          await api(`usuarios/${encodeURIComponent(u.usuario)}/desactivar`, 'POST');
          return 'Usuario desactivado.';
        })
      }
    },
    notificaciones: {
      columnas: ['Fecha', 'Expediente', 'Destinatario', 'Aviso', 'Envío', 'Acciones'],
      async traer() {
        const datos = await api(`notificaciones?pagina=${pagina}`);
        mostrarPaginas(datos, 'notificación(es)');
        if (!datos.configurado) $('maintenance-info').textContent += ' · El servidor de correo no está configurado: los avisos se registran, pero no se envían.';
        return datos.registros;
      },
      celdas: n => [
        escapeHtml(n.fecha), `<strong>${escapeHtml(n.expediente)}</strong>`, escapeHtml(n.correo), escapeHtml(n.estadoTramite),
        `${insignia(n.estado === 'ENVIADA', 'ENVIADA', escapeHtml(n.estado))}${n.error ? `<br><small>${escapeHtml(n.error)}</small>` : ''}`,
        ['FALLIDA', 'OMITIDA', 'PENDIENTE'].includes(n.estado) ? boton('reenviar', 'Enviar ahora') : ''
      ],
      acciones: {
        reenviar: n => confirmar('Enviar notificación', `¿Enviar el aviso <strong>${escapeHtml(n.estadoTramite)}</strong> del expediente ${escapeHtml(n.expediente)} a ${escapeHtml(n.correo)}?`, 'Enviar', async () => {
          const r = await api(`notificaciones/${Number(n.id)}/reenviar`, 'POST');
          if (r.estado !== 'ENVIADA') throw new Error(`No se pudo enviar: ${r.error || 'se reintentará en unos minutos.'}`);
          return 'Notificación enviada.';
        })
      }
    },
    auditoria: {
      columnas: ['Fecha', 'Usuario', 'Acción', 'Registro', 'Detalle'],
      async traer() {
        const datos = await api(`auditoria?pagina=${pagina}`);
        mostrarPaginas(datos, 'cambio(s)');
        return datos.registros;
      },
      celdas: a => [
        escapeHtml(a.fecha), escapeHtml(a.usuario), escapeHtml(a.accion), escapeHtml(`${a.entidad} ${a.identificador}`),
        `<span style="white-space:pre-line; overflow-wrap:anywhere;">${escapeHtml(a.detalle || '—')}</span>`
      ]
    }
  };

  function dibujar() {
    const s = SECCIONES[seccion];
    const buscado = normalizar(valor('maintenance-search'));
    const visibles = s.texto
      ? filas.filter(f => normalizar(s.texto(f)).includes(buscado) && (!s.filtro || s.filtro(f)))
      : filas;
    if (s.texto) $('maintenance-info').textContent = `${visibles.length} de ${filas.length} registro(s).`;

    const cuerpo = $('maintenance-body');
    cuerpo.innerHTML = visibles.length ? '' : `<tr><td colspan="${s.columnas.length}" style="text-align:center; padding:2rem;">No hay registros.</td></tr>`;
    visibles.forEach(fila => {
      const tr = document.createElement('tr');
      tr.innerHTML = s.celdas(fila).map((c, i, todas) => (
        `<td>${s.acciones && i === todas.length - 1 ? `<div class="row-actions">${c}</div>` : c}</td>`
      )).join('');
      tr.querySelectorAll('[data-accion]').forEach(b => {
        b.onclick = () => s.acciones[b.dataset.accion](fila);
      });
      cuerpo.append(tr);
    });
  }

  async function cargar() {
    const esta = ++carga;
    const s = SECCIONES[seccion];
    try {
      const datos = await s.traer();
      if (esta !== carga) return; // se cambió de sección mientras cargaba
      filas = datos;
      dibujar();
    } catch (error) {
      if (esta !== carga) return;
      $('maintenance-body').innerHTML = `<tr><td colspan="${s.columnas.length}" style="color:var(--color-danger); padding:2rem;">${escapeHtml(error.message)}</td></tr>`;
    }
  }

  function abrir(nueva = seccion) {
    seccion = nueva;
    pagina = 1;
    const s = SECCIONES[seccion];
    document.querySelectorAll('[data-seccion]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.seccion === seccion)));
    $('maintenance-toolbar').style.display = s.crear ? '' : 'none';
    $('maintenance-pager').style.display = s.crear ? 'none' : 'flex';
    $('maintenance-filter').style.display = s.filtro ? '' : 'none';
    $('maintenance-search').value = '';
    $('maintenance-search').placeholder = s.buscar || '';
    $('maintenance-filter').value = '';
    $('maintenance-new').querySelector('span').textContent = s.nuevo || '';
    $('maintenance-info').textContent = '';
    $('maintenance-head').innerHTML = `<tr>${s.columnas.map(c => `<th>${c}</th>`).join('')}</tr>`;
    $('maintenance-body').innerHTML = `<tr><td colspan="${s.columnas.length}" style="text-align:center; padding:2rem;">Cargando...</td></tr>`;
    return cargar();
  }

  document.querySelectorAll('[data-seccion]').forEach(b => { b.onclick = () => abrir(b.dataset.seccion); });
  $('maintenance-search').oninput = dibujar;
  $('maintenance-filter').onchange = dibujar;
  $('maintenance-new').onclick = () => SECCIONES[seccion].crear();
  $('maintenance-prev').onclick = () => { pagina -= 1; cargar(); };
  $('maintenance-next').onclick = () => { pagina += 1; cargar(); };
  $('maintenance-form').onsubmit = enviar;
  $('maintenance-cancel').onclick = cerrarVentana;
  $('maintenance-modal-close').onclick = cerrarVentana;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('maintenance-modal').classList.contains('open')) cerrarVentana();
  });

  return { abrir, cerrarVentana };
})();
