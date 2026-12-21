/**
 * Panel General de las oficinas: tarjetas animadas, gráfico de área,
 * medidor, barras, mapa de actividad y barras de progreso, dibujados con SVG
 * a partir de /api/dashboard/stats. También define la transición circular
 * entre pestañas que usa switchTab().
 *
 * Sin librerías externas: animaciones con Web Animations API y respeta la
 * preferencia del sistema «reducir movimiento».
 */
(function () {
  'use strict';

  const { escapeHtml } = TupaUtils;
  const NS = 'http://www.w3.org/2000/svg';
  const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
  const ESTADOS = [
    ['Solicitado', 'solicitado', '#F0657F'],
    ['En proceso', 'enProceso', '#F59E0B'],
    ['Observado', 'observado', '#FB923C'],
    ['Pagado', 'pagado', '#C084FC'],
    ['Cerrado', 'cerrado', '#4ADE80'],
    ['Anulado', 'anulado', '#94A3B8'],
  ];

  let ultimo = null;
  let tip = null;

  let quieto = false;  // al redibujar por cambio de tamaño no se repiten las animaciones
  const reducir = () => quieto || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = id => document.getElementById(id);
  const entero = n => Math.round(Number(n) || 0).toLocaleString('es-PE');
  const soles = n => (Number(n) || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fecha = iso => { const [a, m, d] = iso.split('-').map(Number); return `${d} ${MESES[m - 1]}`; };

  function el(nombre, atributos = {}, padre) {
    const nodo = document.createElementNS(NS, nombre);
    Object.entries(atributos).forEach(([k, v]) => nodo.setAttribute(k, v));
    if (padre) padre.appendChild(nodo);
    return nodo;
  }

  function animar(nodo, fotogramas, opciones) {
    if (reducir() || !nodo.animate) return null;
    return nodo.animate(fotogramas, { fill: 'backwards', ...opciones });
  }

  function contar(nodo, valor, formato = entero, ms = 1400) {
    if (!nodo) return;
    if (reducir()) { nodo.textContent = formato(valor); return; }
    const inicio = performance.now();
    const paso = t => {
      const p = Math.min(1, (t - inicio) / ms);
      const e = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);  // salida exponencial
      nodo.textContent = formato(valor * e);
      if (p < 1) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  }

  function variacion(nodo, valor, sufijo = '') {
    if (!nodo) return;
    if (valor === null || valor === undefined) { nodo.className = 'variacion neutra'; nodo.textContent = 'sin comparación'; return; }
    nodo.className = 'variacion' + (valor < 0 ? ' baja' : valor === 0 ? ' neutra' : '');
    nodo.textContent = `${valor > 0 ? '▲' : valor < 0 ? '▼' : '•'} ${Math.abs(valor).toLocaleString('es-PE')} %${sufijo}`;
  }

  // ------------------------------------------------------------ tooltip
  function mostrarTip(evento, texto) {
    if (!tip) { tip = document.createElement('div'); tip.className = 'nova-tip'; document.body.appendChild(tip); }
    tip.textContent = texto;
    tip.style.left = `${evento.clientX}px`;
    tip.style.top = `${evento.clientY}px`;
    tip.classList.add('visible');
  }
  function ocultarTip() { tip?.classList.remove('visible'); }
  function conTip(nodo, texto) {
    nodo.addEventListener('pointermove', e => mostrarTip(e, texto));
    nodo.addEventListener('pointerleave', ocultarTip);
    nodo.style.cursor = 'default';
  }

  // ------------------------------------------------------------ curvas
  function curva(puntos) {
    // Catmull-Rom a Bézier: una línea suave que pasa por cada punto.
    if (puntos.length < 2) return '';
    let d = `M${puntos[0][0]},${puntos[0][1]}`;
    for (let i = 0; i < puntos.length - 1; i++) {
      const p0 = puntos[i - 1] || puntos[i], p1 = puntos[i], p2 = puntos[i + 1], p3 = puntos[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
    }
    return d;
  }

  function lienzo(cont, alto) {
    cont.innerHTML = '';
    const ancho = Math.max(cont.clientWidth, 120);
    const h = alto || cont.clientHeight || 160;
    const svg = el('svg', { viewBox: `0 0 ${ancho} ${h}`, class: 'nova-svg', width: ancho, height: h }, cont);
    return { svg, ancho, alto: h };
  }

  function degradado(svg, id, paradas, vertical = true) {
    const defs = svg.querySelector('defs') || el('defs', {}, svg);
    const g = el('linearGradient', vertical ? { id, x1: 0, y1: 0, x2: 0, y2: 1 } : { id, x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
    paradas.forEach(([o, c, a = 1]) => el('stop', { offset: o, 'stop-color': c, 'stop-opacity': a }, g));
    return `url(#${id})`;
  }

  function area(cont, valores, etiquetas, { formato = soles, prefijo = 'S/ ', ejes = true, id = 'a' } = {}) {
    const { svg, ancho, alto } = lienzo(cont);
    const abajo = ejes ? 22 : 4, arriba = 14, lado = 6;
    const max = Math.max(...valores, 1);
    const pasoX = (ancho - lado * 2) / Math.max(valores.length - 1, 1);
    const pts = valores.map((v, i) => [lado + i * pasoX, arriba + (alto - arriba - abajo) * (1 - v / max)]);
    const relleno = degradado(svg, `${id}-r`, [[0, '#F0657F', 0.45], [1, '#F0657F', 0]]);
    const trazo = degradado(svg, `${id}-t`, [[0, '#A52035'], [0.6, '#F0657F'], [1, '#F2C14E']], false);
    for (let k = 1; k <= 3; k++) {
      const y = arriba + (alto - arriba - abajo) * (k / 4);
      el('line', { x1: 0, x2: ancho, y1: y, y2: y, stroke: 'rgba(255,255,255,0.05)', 'stroke-dasharray': '3 5' }, svg);
    }
    const linea = curva(pts);
    const zona = el('path', { d: `${linea} L${pts.at(-1)[0]},${alto - abajo} L${pts[0][0]},${alto - abajo} Z`, fill: relleno }, svg);
    const camino = el('path', { d: linea, fill: 'none', stroke: trazo, 'stroke-width': 3, 'stroke-linecap': 'round' }, svg);
    if (ejes) {
      etiquetas.forEach((t, i) => {
        if (valores.length > 8 && i % 2 && i !== valores.length - 1) return;
        el('text', { x: pts[i][0], y: alto - 4, 'text-anchor': i === 0 ? 'start' : i === valores.length - 1 ? 'end' : 'middle', class: 'eje-x' }, svg).textContent = t;
      });
    }
    const [ux, uy] = pts.at(-1);
    el('circle', { cx: ux, cy: uy, r: 6, fill: '#F2C14E', class: 'pulso' }, svg);
    el('circle', { cx: ux, cy: uy, r: 5.5, fill: '#fff', class: 'punto-vivo' }, svg);
    pts.forEach(([x], i) => {
      const zonaTip = el('rect', { x: x - pasoX / 2, y: 0, width: pasoX, height: alto, fill: 'transparent' }, svg);
      conTip(zonaTip, `${etiquetas[i]}: ${prefijo}${formato(valores[i])}`);
    });
    const largo = camino.getTotalLength();
    animar(camino, [{ strokeDasharray: largo, strokeDashoffset: largo }, { strokeDasharray: largo, strokeDashoffset: 0 }],
      { duration: 1600, easing: 'cubic-bezier(.65,0,.35,1)' });
    animar(zona, [{ opacity: 0 }, { opacity: 1 }], { duration: 900, delay: 700, easing: 'ease-out' });
  }

  function barras(cont, valores, etiquetas, { mini = false, id = 'b', texto = v => entero(v) } = {}) {
    const { svg, ancho, alto } = lienzo(cont);
    const abajo = mini ? 0 : 22;
    const max = Math.max(...valores, 1);
    const hueco = mini ? 3 : Math.max(6, ancho / valores.length * 0.28);
    const w = (ancho - hueco * (valores.length - 1)) / valores.length;
    const normal = degradado(svg, `${id}-n`, [[0, '#C9A3AE', 0.95], [1, '#7B1828', 0.35]]);
    const destacada = degradado(svg, `${id}-d`, [[0, '#F7D98B'], [1, '#B8862B', 0.6]]);
    valores.forEach((v, i) => {
      const h = Math.max(2, (alto - abajo - 6) * v / max);
      const x = i * (w + hueco);
      const r = el('rect', { x, y: alto - abajo - h, width: w, height: h, rx: Math.min(6, w / 2), fill: i === valores.length - 1 ? destacada : normal, class: 'barra' }, svg);
      if (!mini) {
        conTip(r, `${etiquetas[i]}: ${texto(v)}`);
        if (valores.length <= 8 || i % 2 === 0 || i === valores.length - 1) {
          el('text', { x: x + w / 2, y: alto - 4, 'text-anchor': 'middle', class: 'eje-x' }, svg).textContent = etiquetas[i];
        }
      }
      animar(r, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], { duration: 800, delay: 200 + i * 45, easing: 'cubic-bezier(.34,1.56,.64,1)' });
    });
  }

  function anillo(cont, porcentaje, id = 'an') {
    const { svg, ancho, alto } = lienzo(cont);
    const r = Math.min(ancho, alto) / 2 - 6, cx = ancho / 2, cy = alto / 2;
    const largo = 2 * Math.PI * r;
    el('circle', { cx, cy, r, fill: 'none', stroke: 'rgba(255,255,255,0.08)', 'stroke-width': 7 }, svg);
    const trazo = degradado(svg, `${id}-g`, [[0, '#F0657F'], [1, '#F2C14E']]);
    const arco = el('circle', { cx, cy, r, fill: 'none', stroke: trazo, 'stroke-width': 7, 'stroke-linecap': 'round',
      'stroke-dasharray': `${largo * porcentaje / 100} ${largo}`, transform: `rotate(-90 ${cx} ${cy})` }, svg);
    animar(arco, [{ strokeDasharray: `0 ${largo}` }, { strokeDasharray: `${largo * porcentaje / 100} ${largo}` }], { duration: 1400, delay: 200, easing: 'cubic-bezier(.65,0,.35,1)' });
  }

  function medidor(cont, porcentaje) {
    cont.innerHTML = '';
    const svg = el('svg', { viewBox: '0 0 220 220' }, cont);
    const total = 56, inicio = 135, recorrido = 270, cx = 110, cy = 110;
    const activos = Math.round(total * porcentaje / 100);
    for (let i = 0; i < total; i++) {
      const ang = (inicio + recorrido * i / (total - 1)) * Math.PI / 180;
      const largo = i % 7 === 0 ? 16 : 11;
      const r1 = 96, r2 = r1 - largo;
      const tic = el('line', { x1: cx + r1 * Math.cos(ang), y1: cy + r1 * Math.sin(ang), x2: cx + r2 * Math.cos(ang), y2: cy + r2 * Math.sin(ang), class: 'tic' }, svg);
      if (i < activos) {
        const t = i / Math.max(total - 1, 1);
        const color = `rgb(${Math.round(240 + (242 - 240) * t)}, ${Math.round(101 + (193 - 101) * t)}, ${Math.round(127 + (78 - 127) * t)})`;
        if (reducir()) tic.style.stroke = color;
        else setTimeout(() => { tic.style.stroke = color; }, 250 + i * 18);
      }
    }
    const centro = document.createElement('div');
    centro.className = 'medidor-centro';
    centro.innerHTML = '<strong><span id="nova-medidor-num">0</span>%</strong><span>expedientes resueltos</span>';
    cont.appendChild(centro);
    contar(centro.querySelector('#nova-medidor-num'), porcentaje, v => (Math.round(v * 10) / 10).toLocaleString('es-PE'));
  }

  function calor(cont, actividad) {
    cont.innerHTML = '';
    if (!actividad.length) return;
    const primero = new Date(`${actividad[0].fecha}T12:00:00`);
    const semanas = Math.ceil((actividad.length) / 7);
    cont.style.setProperty('--cols', semanas);
    const max = Math.max(...actividad.map(a => a.total), 1);
    const nivel = v => v === 0 ? '' : v >= max * 0.8 ? 'n4' : v >= max * 0.55 ? 'n3' : v >= max * 0.3 ? 'n2' : 'n1';
    for (let fila = 0; fila < 7; fila++) {
      const etiqueta = document.createElement('span');
      etiqueta.className = 'dia';
      etiqueta.textContent = fila % 2 === 0 ? DIAS[fila] : '';
      cont.appendChild(etiqueta);
      for (let col = 0; col < semanas; col++) {
        const i = col * 7 + fila;
        const celda = document.createElement('div');
        const dato = actividad[i];
        if (!dato) { celda.className = 'celda futuro'; cont.appendChild(celda); continue; }
        celda.className = `celda ${nivel(dato.total)}`;
        const d = new Date(primero); d.setDate(d.getDate() + i);
        conTip(celda, `${DIAS[fila]} ${d.getDate()} ${MESES[d.getMonth()]}: ${dato.total} expediente${dato.total === 1 ? '' : 's'}`);
        cont.appendChild(celda);
        animar(celda, [{ opacity: 0, transform: 'scale(0.3)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 450, delay: 150 + (col + fila) * 22, easing: 'cubic-bezier(.34,1.56,.64,1)' });
      }
    }
  }

  function progresos(cont, filas, total, oro = false) {
    cont.innerHTML = filas.map(f => `
      <div>
        <div class="progreso-fila"><span title="${escapeHtml(f.nombre)}">${escapeHtml(f.nombre)}</span><span>${entero(f.total)} · ${total ? Math.round(f.total / total * 100) : 0} %</span></div>
        <div class="pista"><div class="relleno${oro ? ' oro' : ''}" style="width:${total ? Math.max(2, f.total / total * 100) : 0}%"></div></div>
      </div>`).join('') || '<p style="color:var(--n-tenue)">Aún no hay datos.</p>';
    cont.querySelectorAll('.relleno').forEach((r, i) =>
      animar(r, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 1000, delay: 300 + i * 80, easing: 'cubic-bezier(.65,0,.35,1)' }));
  }

  function estados(stats) {
    const seg = $('nova-segmentos');
    seg.innerHTML = ESTADOS.filter(([, k]) => stats[k] > 0).map(([n, k, c]) =>
      `<div class="segmento" style="flex:${stats[k]}; background:${c}" title="${n}: ${stats[k]}"></div>`).join('');
    seg.querySelectorAll('.segmento').forEach((s, i) =>
      animar(s, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 700, delay: 250 + i * 90, easing: 'cubic-bezier(.65,0,.35,1)' }));
    $('nova-leyenda').innerHTML = ESTADOS.map(([n, k, c]) =>
      `<div><i style="background:${c}"></i><span>${n}</span><strong>${entero(stats[k])}</strong></div>`).join('');
  }

  // ------------------------------------------------------------ render
  function recortarSemanas(semanas) {
    // Se omiten las primeras semanas sin ningún dato, pero se muestran al menos 6.
    let i = 0;
    while (i < semanas.length - 6 && !semanas[i].ingresados && !semanas[i].recaudado && !semanas[i].cerrados) i++;
    return semanas.slice(i);
  }

  function render(stats, usuario, { entrada = true } = {}) {
    if (!$('nova')) return;
    ultimo = { stats, usuario };
    const semanas = recortarSemanas(stats.semanas || []);
    const etiquetas = semanas.map(s => s.etiqueta);
    const tend = stats.tendencias || { ingresados: [], pagos: [], cerrados: [], dias: [] };
    const diasTend = (tend.dias || []).map(fecha);

    const nombre = (usuario?.nombres || usuario?.clogin || 'OF').trim();
    $('nova-avatar').textContent = nombre.split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();
    $('nova-avatar').title = nombre;

    contar($('nova-recaudo'), stats.recaudado?.ultimos30 || 0, soles);
    variacion($('nova-recaudo-var'), stats.recaudado?.variacion, ' vs. 30 días previos');
    $('nova-recaudo-total').textContent = `S/ ${soles(stats.recaudado?.total || 0)} en total`;
    area($('nova-area'), semanas.map(s => s.recaudado), etiquetas, { id: 'area' });

    const validos = (stats.total || 0) - (stats.anulado || 0);
    medidor($('nova-medidor'), stats.tasaResolucion || 0);
    $('nova-medidor-pie').textContent = `${entero(stats.cerrado)} de ${entero(validos)} expedientes vigentes ya están cerrados`;

    const porAtender = (stats.solicitado || 0) + (stats.enProceso || 0) + (stats.observado || 0);
    contar($('nova-k1'), stats.total);
    variacion($('nova-k1-var'), stats.ingresados7?.variacion, ' semanal');
    area($('nova-k1-g'), tend.ingresados, diasTend, { ejes: false, formato: entero, prefijo: '', id: 'k1' });

    contar($('nova-k2'), porAtender);
    $('nova-k2-det').textContent = `${entero(stats.observado)} observados`;
    barras($('nova-k2-g'), tend.ingresados, diasTend, { mini: true, id: 'k2' });

    contar($('nova-k3'), stats.pagado);
    const pctPagado = validos ? (stats.pagado / validos * 100) : 0;
    $('nova-k3-det').textContent = `${(Math.round(pctPagado * 10) / 10).toLocaleString('es-PE')} % por cerrar`;
    anillo($('nova-k3-g'), pctPagado, 'k3');

    const dias = stats.diasPromedioCierre;
    if (dias === null || dias === undefined) $('nova-k4').textContent = '—';
    else contar($('nova-k4'), dias, v => (Math.round(v * 10) / 10).toLocaleString('es-PE'));
    area($('nova-k4-g'), tend.cerrados, diasTend, { ejes: false, formato: entero, prefijo: '', id: 'k4' });

    const totalSemanas = semanas.reduce((a, s) => a + s.ingresados, 0);
    contar($('nova-semanas-total'), totalSemanas);
    barras($('nova-barras'), semanas.map(s => s.ingresados), etiquetas, { id: 'sem', texto: v => `${entero(v)} expedientes` });

    calor($('nova-calor'), stats.actividad || []);
    progresos($('nova-oficinas'), (stats.porOficina || []).slice(0, 5).map(o => ({ nombre: o.office, total: o.total })), stats.total);
    progresos($('nova-top'), stats.topTramites || [], stats.total, true);
    estados(stats);

    if (entrada) entrar();
  }

  function entrar() {
    document.querySelectorAll('#nova .carta').forEach((c, i) =>
      animar(c, [{ opacity: 0, transform: 'translateY(50px) rotateX(-22deg)' }, { opacity: 1, transform: 'none' }],
        { duration: 750, delay: i * 60, easing: 'cubic-bezier(.34,1.56,.64,1)' }));
  }

  // Redibuja los gráficos al cambiar el tamaño de la ventana, sin animar.
  let espera = null;
  let anchoPrevio = window.innerWidth;
  window.addEventListener('resize', () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      // En celulares la barra del navegador cambia el alto al desplazarse: solo cuenta el ancho.
      if (window.innerWidth === anchoPrevio) return;
      anchoPrevio = window.innerWidth;
      if (ultimo && $('admin-dashboard')?.classList.contains('active')) {
        quieto = true;
        try { render(ultimo.stats, ultimo.usuario, { entrada: false }); } finally { quieto = false; }
      }
    }, 250);
  });

  // ------------------------------------------------------------ transición entre pestañas
  let origen = null;
  document.addEventListener('pointerdown', e => {
    const item = e.target.closest('.nav-item, .categoria-inicio, .hero-secundario, .happy-accion, .frecuente');
    if (!item) return;
    const r = item.getBoundingClientRect();
    origen = { x: r.left + r.width / 2, y: r.top + r.height / 2, t: performance.now() };
  }, true);

  function revelar(pestana) {
    if (!pestana || reducir() || !pestana.animate) return;
    const r = pestana.getBoundingClientRect();
    const reciente = origen && performance.now() - origen.t < 1500;
    const x = reciente ? origen.x - r.left : r.width / 2;
    const y = reciente ? Math.max(0, origen.y - r.top) : 0;
    const radio = Math.hypot(Math.max(x, r.width - x), Math.max(y, Math.max(r.height, window.innerHeight) - y));
    pestana.classList.add('revelando');
    const a = pestana.animate([
      { clipPath: `circle(0px at ${x}px ${y}px)`, filter: 'blur(6px)' },
      { clipPath: `circle(${radio}px at ${x}px ${y}px)`, filter: 'blur(0px)' },
    ], { duration: 750, easing: 'cubic-bezier(.87,0,.13,1)' });
    a.onfinish = a.oncancel = () => pestana.classList.remove('revelando');
    const piezas = [...pestana.querySelectorAll(':scope > .glass-panel, .hero, .cifra-inicio, .catalog-card, .categoria-inicio, .paso-inicio')].slice(0, 16);
    piezas.forEach((p, i) => animar(p, [{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }],
      { duration: 600, delay: 120 + i * 40, easing: 'cubic-bezier(.34,1.56,.64,1)' }));
    origen = null;
  }

  function reanimar() {
    if (ultimo) render(ultimo.stats, ultimo.usuario);
  }

  window.TupaPanel = { render, entrar, revelar, reanimar };
})();
