/**
 * Happy, el asistente del TUPA.
 *
 * Responde preguntas frecuentes con los datos del catálogo que ya cargó la
 * página (costos, plazos, requisitos y oficinas) y consulta el estado de un
 * trámite con el código y el DNI. Funciona por reglas, en el navegador: no
 * envía las preguntas a ningún servicio externo.
 *
 * Usa del script principal: catalog, openModal, switchTab, openPaymentModal,
 * abrirCatalogo, initiateFromModal, searchTrackingData y TupaUtils.
 */
(function () {
  'use strict';

  const { escapeHtml } = TupaUtils;

  const VACIAS = new Set(('de del la el los las un una unos unas para por en y o a al que cual cuales cuanto cuanta cuantos ' +
    'cuesta cuestan costo costos precio precios tasa vale sale pagar pago dias dia demora demoran tarda tardan plazo plazos ' +
    'tiempo requisito requisitos piden pide pido necesito necesita documentos documento como mi mis tramite tramites se es ' +
    'son con sobre quiero quisiera hacer sacar obtener solicitar pedir informacion me puedo donde oficina oficinas atiende ' +
    'hola buenas buenos tengo hay esta este esa ese su sus lo le les qui quien unsaac tupa porfa favor por favor ' +
    'cuál cómo dónde qué').split(' '));

  const SUGERENCIAS_INICIALES = [
    '¿Cómo registro un trámite?',
    '¿Cuánto cuesta una constancia de estudios?',
    '¿Qué requisitos pide el certificado de estudios?',
    '¿Cómo va mi trámite?',
  ];

  let tramiteActual = null;   // para preguntas de seguimiento («¿y cuánto demora?»)
  let esperandoCodigo = false;
  let iniciado = false;

  const normalizar = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const palabras = t => normalizar(t).split(/[^a-z0-9ñ]+/).filter(Boolean);
  const raiz = p => p.length > 5 ? p.slice(0, p.length - (p.endsWith('es') ? 2 : p.endsWith('s') ? 1 : 0)) : p;
  const contiene = (t, lista) => lista.some(x => t.includes(x));
  const monto = m => Number(m) > 0 ? `S/ ${Number(m).toFixed(2)}` : 'gratuito';
  const plazo = d => !d ? 'sin plazo indicado' : d === 1 ? '1 día hábil' : `${d} días hábiles`;

  // ------------------------------------------------------------ búsqueda
  function buscarTramites(texto) {
    const lista = (typeof catalog !== 'undefined' && catalog) || [];
    const codigo = String(texto).toUpperCase().match(/\b(?:PA|SE)[0-9A-F]{8}\b/);
    if (codigo) {
      const t = lista.find(x => x.codigo === codigo[0]);
      if (t) return [t];
    }
    const claves = palabras(texto).filter(p => p.length >= 3 && !VACIAS.has(p)).map(raiz);
    if (!claves.length) return [];
    const puntuados = lista.map(t => {
      const nombre = palabras(t.denominacion).map(raiz);
      const aciertos = claves.filter(c => nombre.some(n => n === c || (c.length >= 4 && n.startsWith(c)))).length;
      return { t, aciertos, sobrantes: nombre.length };
    }).filter(x => x.aciertos > 0);
    if (!puntuados.length) return [];
    const mejor = Math.max(...puntuados.map(x => x.aciertos));
    // Exige casi todas las palabras clave cuando el usuario escribió varias.
    if (claves.length >= 2 && mejor < Math.ceil(claves.length * 0.6)) return [];
    return puntuados.filter(x => x.aciertos === mejor).sort((a, b) => a.sobrantes - b.sobrantes).map(x => x.t);
  }

  // ------------------------------------------------------------ respuestas
  function respuestaTramite(t, campos, otros) {
    tramiteActual = t;
    const nombre = `«${escapeHtml(t.denominacion)}»`;
    const partes = [];
    const datos = [];
    if (campos.costo) datos.push(Number(t.monto) > 0 ? `cuesta <strong>${monto(t.monto)}</strong>` : 'es <strong>gratuito</strong>');
    if (campos.plazo) datos.push(`se atiende en <strong>${plazo(t.plazoDias)}</strong>`);
    if (campos.oficina) datos.push(`lo atiende <strong>${escapeHtml(t.office)}</strong>`);
    if (datos.length) {
      const ultimo = datos.pop();
      partes.push(`${nombre} ${datos.length ? datos.join(', ') + ' y ' : ''}${ultimo}.`);
    }
    if (campos.requisitos) {
      partes.push(`Requisitos de ${nombre}:<ul>${t.requisites.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`);
    }
    if (!partes.length) {
      partes.push(`${nombre}: ${Number(t.monto) > 0 ? monto(t.monto) : 'gratuito'}, ${plazo(t.plazoDias)}. ` +
        `Lo atiende ${escapeHtml(t.office)} y pide ${t.requisites.length} requisito${t.requisites.length === 1 ? '' : 's'}.`);
    }
    if (otros && otros.length) {
      partes.push(`También hay: ${otros.slice(0, 2).map(o => `«${escapeHtml(o.denominacion)}»`).join(' y ')}.`);
    }
    const acciones = [['Ver ficha', () => openModal(t.codigo)], ['Iniciar este trámite', () => iniciar(t)]];
    (otros || []).slice(0, 2).forEach(o => acciones.push([`Ver «${recortar(o.denominacion)}»`, () => openModal(o.codigo)]));
    return { html: partes.join(' '), acciones, sugerencias: ['¿Qué requisitos pide?', '¿Cuánto demora?', '¿Qué oficina lo atiende?', '¿Cómo registro un trámite?'] };
  }

  function recortar(texto) {
    return texto.length > 32 ? texto.slice(0, 30) + '…' : texto;
  }

  function iniciar(t) {
    currentSelectedProcedure = t;
    initiateFromModal();
  }

  async function consultarEstado(codigo, dni) {
    esperandoCodigo = false;
    try {
      const res = await fetch(`/api/solicitudes/rastreo?${new URLSearchParams({ codigo, dni })}`);
      const data = await res.json();
      if (!res.ok) {
        return { html: escapeHtml(data.error || 'No encontré ese trámite. Revisa el código y el DNI.'), sugerencias: ['¿Cómo va mi trámite?'] };
      }
      const meta = TupaUtils.getStatusMeta(data.status);
      const pago = Number(data.monto) === 0 ? 'Es un trámite gratuito.' : data.pagoRegistrado ? 'Tu voucher ya está registrado.' : 'Aún no registras el voucher de pago.';
      const acciones = [['Ver el historial completo', () => verSeguimiento(codigo, dni)]];
      if (!data.pagoRegistrado && Number(data.monto) > 0) acciones.push(['Registrar el pago', () => openPaymentModal()]);
      let extra = '';
      if (data.status === 'OBSERVADO') extra = ' Tu trámite tiene una observación: abre el historial para ver el motivo y responderla.';
      return {
        html: `Tu trámite <strong>${escapeHtml(data.id)}</strong> (${escapeHtml(data.procedureName)}) está en estado <strong>${escapeHtml(meta.label)}</strong>, ` +
          `en ${escapeHtml(data.office)}. ${pago}${extra}`,
        acciones,
      };
    } catch (err) {
      return { html: 'No pude consultar el trámite en este momento. Intenta de nuevo en unos segundos.' };
    }
  }

  function verSeguimiento(codigo, dni) {
    document.getElementById('tracking-input-id').value = codigo;
    document.getElementById('tracking-input-dni').value = dni;
    switchTab('student-track');
    searchTrackingData();
  }

  async function responder(texto) {
    const t = normalizar(texto);
    const codigo = String(texto).toUpperCase().match(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6}\b/);
    const dni = String(texto).match(/\b\d{8}\b/);

    if (codigo && dni) return consultarEstado(codigo[0], dni[0]);
    if (esperandoCodigo && (codigo || dni)) {
      return { html: `Necesito los dos datos juntos: tu código de trámite (6 caracteres) y tu DNI (8 dígitos). Por ejemplo: <em>00BJGP 98765429</em>.` };
    }
    if (/^(hola|buenas|buenos|hey|que tal)\b/.test(t) && t.length < 25) {
      return { html: '¡Hola! Pregúntame por el costo, el plazo o los requisitos de un trámite, o por el estado de tu trámite.', sugerencias: SUGERENCIAS_INICIALES };
    }
    if (contiene(t, ['gracias', 'muy amable'])) return { html: '¡Con gusto! Si tienes otra duda, aquí estoy.' };

    if (contiene(t, ['como va', 'estado', 'seguimiento', 'rastre', 'avance', 'en que va', 'mi expediente'])) {
      esperandoCodigo = true;
      return {
        html: 'Te ayudo a revisarlo. Escríbeme tu <strong>código de trámite</strong> y tu <strong>DNI</strong> en un solo mensaje, por ejemplo: <em>00BJGP 98765429</em>.',
        acciones: [['Ir a Trazabilidad', () => switchTab('student-track')]],
      };
    }
    if (contiene(t, ['observad', 'observacion', 'subsan', 'corregir'])) {
      return {
        html: 'Si tu trámite está <strong>Observado</strong>, búscalo en «Trazabilidad / Rastro» con tu código y tu DNI. Verás el motivo y un formulario para adjuntar lo que falta, corregir el voucher o escribir una explicación. Al enviarlo, vuelve a revisión.',
        acciones: [['Ir a Trazabilidad', () => switchTab('student-track')]],
      };
    }
    if (contiene(t, ['archivo', 'adjunt', 'formato', 'pdf', 'jpg', 'png', 'megas', ' mb'])) {
      const mb = document.querySelector('.limite-mb')?.textContent || '15';
      return { html: `Puedes adjuntar archivos <strong>PDF, JPG o PNG</strong> de hasta <strong>${escapeHtml(mb)} MB</strong> cada uno: hasta 5 en la solicitud y 2 en el registro del pago.` };
    }
    if (contiene(t, ['gratis', 'gratuito', 'sin costo', 'no cuesta'])) {
      const libres = catalog.filter(x => !(Number(x.monto) > 0));
      return {
        html: libres.length ? `Estos trámites son gratuitos:<ul>${libres.slice(0, 8).map(x => `<li>${escapeHtml(x.denominacion)}</li>`).join('')}</ul>` : 'No hay trámites gratuitos en el catálogo.',
        acciones: [['Ver en el catálogo', () => { document.getElementById('catalog-cost-filter').value = 'gratis'; abrirCatalogo(); }]],
      };
    }

    const campos = {
      costo: contiene(t, ['cuesta', 'costo', 'precio', 'cuanto es', 'cuanto sale', 'tasa', 'cuanto pago', 'cuanto vale']),
      plazo: contiene(t, ['demora', 'plazo', 'dias', 'tarda', 'cuanto tiempo', 'cuando estara', 'cuando sale']),
      requisitos: contiene(t, ['requisito', 'necesito', 'documentos', 'piden', 'pide', 'que llevo', 'que presento']),
      oficina: contiene(t, ['oficina', 'donde', 'quien atiende', 'que area', 'dependencia']),
    };
    const encontrados = buscarTramites(texto);
    if (encontrados.length) return respuestaTramite(encontrados[0], campos, encontrados.slice(1));

    if (contiene(t, ['pagar', 'pago', 'voucher', 'banco', 'comprobante', 'recibo'])) {
      return {
        html: 'Paga la tasa en el <strong>Banco de la Nación</strong> o en la <strong>caja de la UNSAAC</strong> con el código bancario del trámite (está en su ficha). Luego, en «Registrar Pago», escribe tu código de trámite, tu DNI y el número de voucher, y sube la foto o el PDF del comprobante. Tesorería lo validará.',
        acciones: [['Registrar un pago', () => openPaymentModal()]],
      };
    }
    if (contiene(t, ['registr', 'inicio', 'iniciar', 'empezar', 'como hago', 'como solicito', 'cuenta', 'inscrib'])) {
      return {
        html: 'Para registrar un trámite no necesitas crear una cuenta:<ul><li>Busca el trámite en el catálogo y revisa sus requisitos.</li>' +
          '<li>Pulsa «Iniciar Trámite Digital», llena tus datos y adjunta tus documentos.</li>' +
          '<li>Envíalo y <strong>guarda el código</strong> de 6 caracteres que aparece.</li>' +
          '<li>Paga y registra tu voucher en «Registrar Pago».</li>' +
          '<li>Sigue el trámite con tu código y tu DNI.</li></ul>',
        acciones: [['Iniciar un trámite', () => switchTab('student-submit')], ['Ver el catálogo', () => abrirCatalogo()]],
      };
    }
    const preguntaDeDato = campos.costo || campos.plazo || campos.requisitos || campos.oficina;
    if (preguntaDeDato && tramiteActual && palabras(texto).filter(p => !VACIAS.has(p) && p.length >= 3).length <= 1) {
      return respuestaTramite(tramiteActual, campos);
    }

    if (preguntaDeDato) {
      return { html: '¿De qué trámite? Escribe su nombre, por ejemplo: «¿Cuánto cuesta el carné universitario?».', sugerencias: SUGERENCIAS_INICIALES };
    }
    return {
      html: 'No encontré una respuesta para eso. Puedo ayudarte con el costo, el plazo, los requisitos y la oficina de un trámite, con el registro y el pago, y con el estado de tu trámite.',
      acciones: [['Buscar en el catálogo', () => abrirCatalogo(texto)]],
      sugerencias: SUGERENCIAS_INICIALES,
    };
  }

  // ------------------------------------------------------------ interfaz
  const $ = id => document.getElementById(id);

  function agregar(clase, html, acciones) {
    const div = document.createElement('div');
    div.className = `happy-msg ${clase}`;
    div.innerHTML = html;
    if (acciones && acciones.length) {
      const fila = document.createElement('div');
      fila.className = 'happy-acciones';
      acciones.forEach(([texto, accion]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'happy-accion';
        b.textContent = texto;
        b.addEventListener('click', () => {
          if (window.matchMedia('(max-width: 768px)').matches) cerrar();
          accion();
        });
        fila.appendChild(b);
      });
      div.appendChild(fila);
    }
    $('happy-mensajes').appendChild(div);
    $('happy-mensajes').scrollTop = $('happy-mensajes').scrollHeight;
    return div;
  }

  function sugerir(lista) {
    const cont = $('happy-sugerencias');
    cont.innerHTML = '';
    (lista || []).forEach(texto => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = texto;
      b.addEventListener('click', () => enviar(texto));
      cont.appendChild(b);
    });
  }

  async function enviar(texto) {
    texto = String(texto || '').trim().slice(0, 300);
    if (!texto) return;
    agregar('yo', escapeHtml(texto));
    const espera = agregar('bot happy-escribiendo', 'Happy está escribiendo…');
    const r = await responder(texto);
    espera.remove();
    agregar('bot', r.html, r.acciones);
    sugerir(r.sugerencias || (tramiteActual ? ['¿Qué requisitos pide?', '¿Cuánto demora?', '¿Cómo registro un trámite?'] : SUGERENCIAS_INICIALES));
  }

  function abrir() {
    $('happy-panel').classList.add('abierto');
    $('happy-boton').setAttribute('aria-expanded', 'true');
    if (!iniciado) {
      iniciado = true;
      agregar('bot', '¡Hola! Soy <strong>Happy</strong>, el asistente del TUPA. Te ayudo con costos, plazos, requisitos y el estado de tu trámite.');
      sugerir(SUGERENCIAS_INICIALES);
    }
    if (!window.matchMedia('(max-width: 768px)').matches) $('happy-texto').focus();
  }

  function cerrar() {
    $('happy-panel').classList.remove('abierto');
    $('happy-boton').setAttribute('aria-expanded', 'false');
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('happy-boton').addEventListener('click', () => ($('happy-panel').classList.contains('abierto') ? cerrar() : abrir()));
    $('happy-cerrar').addEventListener('click', cerrar);
    $('happy-form').addEventListener('submit', e => {
      e.preventDefault();
      const campo = $('happy-texto');
      const texto = campo.value;
      campo.value = '';
      enviar(texto);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrar(); });
  });

  // Solo para las pruebas automáticas.
  window.Happy = { responder, buscarTramites, abrir, cerrar };
})();
