const { TITULO, AVISO, AVISO_DEMO, soles, entero, dias, describirFiltros, describirTiempos } = require('./formato');

const VINO = '#7B1828';
const GRIS = '#5B5B5B';
const MARGEN = 45;

async function crearPdf(reporte) {
  // Se carga al usarla: con require() fallaría en versiones de Node anteriores a 20.19.
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ size: 'A4', margin: MARGEN, bufferPages: true, info: { Title: TITULO } });
  const partes = [];
  const terminado = new Promise((resolver, rechazar) => {
    doc.on('data', p => partes.push(p));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);
  });

  const ancho = doc.page.width - MARGEN * 2;
  const limite = doc.page.height - MARGEN - 25; // deja sitio al pie de página

  const reservar = alto => {
    if (doc.y + alto > limite) {
      doc.addPage();
      return true;
    }
    return false;
  };

  function seccion(texto, altoMinimo = 80) {
    doc.moveDown(1);
    reservar(altoMinimo);
    doc.font('Helvetica-Bold').fontSize(12).fillColor(VINO).text(texto, MARGEN, doc.y);
    doc.moveDown(0.4);
  }

  /** columnas: [{ titulo, ancho (fracción), derecha }]. Repite la cabecera en cada página. */
  function tabla(columnas, filas) {
    const anchos = columnas.map(c => c.ancho * ancho);
    const opciones = i => ({ width: anchos[i] - 10, align: columnas[i].derecha ? 'right' : 'left' });

    const dibujar = (celdas, esCabecera, sombreada) => {
      doc.font(esCabecera ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      const alto = Math.max(...celdas.map((c, i) => doc.heightOfString(c, opciones(i)))) + 8;
      if (reservar(alto) && !esCabecera) {
        dibujar(columnas.map(c => c.titulo), true);
        doc.font('Helvetica').fontSize(8.5);
      }
      const y = doc.y;
      if (esCabecera || sombreada) doc.rect(MARGEN, y, ancho, alto).fill(esCabecera ? VINO : '#F7F1F2');
      doc.fillColor(esCabecera ? '#FFFFFF' : '#222222');
      let x = MARGEN;
      celdas.forEach((celda, i) => {
        doc.text(celda, x + 5, y + 4, opciones(i));
        x += anchos[i];
      });
      doc.y = y + alto;
    };

    dibujar(columnas.map(c => c.titulo), true);
    filas.forEach((fila, i) => dibujar(fila.map(String), false, i % 2 === 1));
    doc.x = MARGEN;
  }

  // Encabezado
  doc.font('Helvetica-Bold').fontSize(18).fillColor(VINO).text(TITULO);
  doc.font('Helvetica').fontSize(9).fillColor(GRIS).text(`Generado el ${new Date().toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' })}`);
  if (reporte.demostracion) doc.moveDown(0.3).font('Helvetica-Bold').fontSize(9).fillColor('#B45309').text(AVISO_DEMO);
  doc.moveDown(0.6);
  describirFiltros(reporte.filtros).forEach(([nombre, valor]) => {
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#222222').text(`${nombre}: `, { continued: true }).font('Helvetica').text(valor);
  });

  // Cifras principales
  doc.moveDown(0.8);
  const { total, cerrados, pagos, ingresos } = reporte.totales;
  const cifras = [['Expedientes', entero(total)], ['Cerrados', entero(cerrados)], ['Pagos validados', entero(pagos)], ['Ingresos validados', soles(ingresos)]];
  const arriba = doc.y;
  const caja = (ancho - 30) / 4;
  cifras.forEach(([nombre, valor], i) => {
    const x = MARGEN + i * (caja + 10);
    doc.roundedRect(x, arriba, caja, 48, 6).fill('#F7F1F2');
    doc.font('Helvetica').fontSize(8.5).fillColor(GRIS).text(nombre, x + 8, arriba + 8, { width: caja - 16 });
    doc.font('Helvetica-Bold').fontSize(13).fillColor(VINO).text(valor, x + 8, arriba + 23, { width: caja - 16 });
  });
  doc.x = MARGEN;
  doc.y = arriba + 52;
  doc.font('Helvetica').fontSize(8).fillColor(GRIS)
    .text('Ingresos: monto de los expedientes con pago validado, sin los anulados ni la comisión bancaria.', MARGEN, doc.y + 2, { width: ancho });

  if (!total) {
    doc.moveDown(1);
    doc.font('Helvetica').fontSize(11).fillColor('#222222').text('No hay expedientes con estos filtros.', MARGEN, doc.y);
  } else {
    seccion('Expedientes por estado');
    const mayor = Math.max(...reporte.porEstado.map(e => e.total));
    reporte.porEstado.forEach(({ estado, total: cantidad }) => {
      reservar(17);
      const y = doc.y;
      doc.font('Helvetica').fontSize(9).fillColor('#222222').text(estado, MARGEN, y + 2, { width: 125 });
      doc.rect(MARGEN + 130, y + 1, Math.max(2, (cantidad / mayor) * (ancho - 230)), 10).fill(VINO);
      doc.fillColor('#222222').text(`${entero(cantidad)} (${((cantidad / total) * 100).toFixed(1)} %)`, MARGEN + ancho - 95, y + 2, { width: 95, align: 'right' });
      doc.y = y + 17;
    });

    seccion('Tiempos promedio');
    tabla(
      [{ titulo: 'Tramo', ancho: 0.34 }, { titulo: 'Promedio', ancho: 0.15, derecha: true }, { titulo: 'Muestra', ancho: 0.13, derecha: true }, { titulo: 'Nota', ancho: 0.38 }],
      describirTiempos(reporte.tiempos).map(t => [t.nombre, t.valor, entero(t.muestra), t.nota])
    );

    seccion('Por oficina');
    tabla(
      [{ titulo: 'Oficina', ancho: 0.4 }, { titulo: 'Expedientes', ancho: 0.15, derecha: true }, { titulo: 'Cerrados', ancho: 0.13, derecha: true }, { titulo: 'Pagos', ancho: 0.12, derecha: true }, { titulo: 'Ingresos', ancho: 0.2, derecha: true }],
      reporte.porOficina.map(o => [o.oficina, entero(o.total), entero(o.cerrados), entero(o.pagos), soles(o.ingresos)])
    );

    seccion('Por trámite', 110);
    tabla(
      [{ titulo: 'Trámite', ancho: 0.41 }, { titulo: 'Exped.', ancho: 0.1, derecha: true }, { titulo: 'Cerrados', ancho: 0.11, derecha: true }, { titulo: 'Ingresos', ancho: 0.16, derecha: true }, { titulo: 'Hasta el pago', ancho: 0.11, derecha: true }, { titulo: 'Hasta el cierre', ancho: 0.11, derecha: true }],
      reporte.porTramite.map(t => [t.tramite, entero(t.total), entero(t.cerrados), soles(t.ingresos), dias(t.pago), dias(t.cierre)])
    );
  }

  // Pie de página
  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i += 1) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // sin esto, escribir en el margen crea otra página
    doc.font('Helvetica').fontSize(8).fillColor(GRIS)
      .text(AVISO, MARGEN, doc.page.height - 35, { width: ancho - 80, lineBreak: false })
      .text(`Página ${i + 1} de ${count}`, MARGEN + ancho - 80, doc.page.height - 35, { width: 80, align: 'right', lineBreak: false });
  }
  doc.end();
  return terminado;
}

module.exports = { crearPdf };
