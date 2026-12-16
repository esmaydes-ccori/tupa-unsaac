/** Pantalla de reportes. Usa adminFetch() y escapeHtml(), definidos en index.html. */
const Reportes = (() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const ESTADOS = ['SOLICITADO', 'EN PROCESO', 'OBSERVADO', 'PAGADO', 'PAGADO SIN ADJUNTO', 'CERRADO', 'ANULADO'];
  const entero = n => Number(n).toLocaleString('en-US');
  const soles = n => `S/ ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const dias = t => (t.dias === null ? 'Sin datos' : `${t.dias.toFixed(2)} días`);

  let consulta = 0;

  const filtros = () => new URLSearchParams({
    desde: $('report-from').value, hasta: $('report-to').value, officeId: $('report-office').value, estado: $('report-status').value
  });

  function avisar(texto, error = false) {
    $('report-message').textContent = texto;
    $('report-message').style.color = error ? 'var(--color-danger)' : 'var(--text-muted)';
  }

  async function pedir(ruta) {
    const res = await adminFetch(`/api/reportes${ruta}?${filtros()}`);
    if (!res.ok) throw new Error((await res.json()).error || 'No se pudo generar el reporte.');
    return res;
  }

  /** Las columnas marcadas con # son numéricas y se alinean a la derecha. */
  function tabla(titulo, columnas, filas) {
    const clase = i => (columnas[i].startsWith('#') ? ' class="numero"' : '');
    return `
      <h3>${titulo}</h3>
      <div class="table-container"><table class="premium-table">
        <thead><tr>${columnas.map((c, i) => `<th${clase(i)}>${c.replace('#', '')}</th>`).join('')}</tr></thead>
        <tbody>${filas.map(f => `<tr>${f.map((c, i) => `<td${clase(i)}>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>`;
  }

  function dibujar(r) {
    const { totales: t, tiempos } = r;
    if (!t.total) {
      $('report-result').innerHTML = '';
      avisar('No hay expedientes con estos filtros.');
      return;
    }
    const notaPago = tiempos.pago.excluidos ? `Se excluyen ${entero(tiempos.pago.excluidos)} ingresados al sistema después de pagarse.` : '';
    const notaCierre = tiempos.cierre.sinFecha ? `${entero(tiempos.cierre.sinFecha)} cerrados no tienen fecha de cierre registrada.` : '';
    $('report-result').innerHTML = `
      <div class="report-figures">
        <div>Expedientes<strong>${entero(t.total)}</strong></div>
        <div>Cerrados<strong>${entero(t.cerrados)}</strong></div>
        <div>Pagos validados<strong>${entero(t.pagos)}</strong></div>
        <div>Ingresos validados<strong>${soles(t.ingresos)}</strong></div>
      </div>
      ${tabla('Tiempos promedio', ['Tramo', '#Promedio', '#Muestra', 'Nota'], [
        ['Del registro a la validación del pago', dias(tiempos.pago), entero(tiempos.pago.muestra), notaPago],
        ['Del registro al cierre', dias(tiempos.cierre), entero(tiempos.cierre.muestra), notaCierre],
        ['De la observación a su subsanación', dias(tiempos.subsanacion), entero(tiempos.subsanacion.muestra), '']
      ])}
      ${tabla('Por estado', ['Estado', '#Expedientes', '#Porcentaje'],
        r.porEstado.map(e => [e.estado, entero(e.total), `${((e.total / t.total) * 100).toFixed(1)} %`]))}
      ${tabla('Por oficina', ['Oficina', '#Expedientes', '#Cerrados', '#Pagos', '#Ingresos'],
        r.porOficina.map(o => [o.oficina, entero(o.total), entero(o.cerrados), entero(o.pagos), soles(o.ingresos)]))}
      ${tabla('Por trámite', ['Trámite', '#Expedientes', '#Cerrados', '#Ingresos', '#Hasta el pago', '#Hasta el cierre'],
        r.porTramite.map(p => [p.tramite, entero(p.total), entero(p.cerrados), soles(p.ingresos), dias(p.pago), dias(p.cierre)]))}`;
    avisar('');
  }

  async function ver() {
    const esta = ++consulta;
    avisar('Generando reporte...');
    try {
      const datos = await (await pedir('')).json();
      if (esta === consulta) dibujar(datos);
    } catch (error) {
      if (esta !== consulta) return;
      $('report-result').innerHTML = '';
      avisar(error.message, true);
    }
  }

  async function descargar(boton) {
    boton.disabled = true;
    avisar('Preparando archivo...');
    try {
      const res = await pedir(`/exportar/${boton.dataset.formato}`);
      const nombre = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition'))?.[1] || `Reporte_TUPA.${boton.dataset.formato}`;
      const url = URL.createObjectURL(await res.blob());
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = nombre;
      enlace.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      avisar(`Se descargó ${nombre}.`);
    } catch (error) {
      avisar(error.message, true);
    } finally {
      boton.disabled = false;
    }
  }

  function abrir() {
    // Las oficinas ya se cargaron para la bandeja; se conserva la elección actual.
    const elegida = $('report-office').value;
    $('report-office').innerHTML = $('admin-office-filter').innerHTML;
    $('report-office').value = elegida;
    return ver();
  }

  $('report-status').innerHTML = `<option value="">Todos los estados</option>${ESTADOS.map(e => `<option>${e}</option>`).join('')}`;
  $('report-form').onsubmit = e => { e.preventDefault(); ver(); };
  document.querySelectorAll('[data-formato]').forEach(b => { b.onclick = () => descargar(b); });

  return { abrir };
})();
