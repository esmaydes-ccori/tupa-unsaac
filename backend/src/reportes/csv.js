const CABECERA = ['ID Tramite', 'DNI', 'Codigo Alumno', 'Solicitante', 'Tramite', 'Oficina', 'Monto', 'Voucher', 'Estado', 'Fecha Registro'];

function escapar(valor) {
  const texto = String(valor ?? '');
  // Evita que Excel interprete un dato como fórmula.
  const seguro = /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
  return `"${seguro.replace(/"/g, '""')}"`;
}

function crearCsv(expedientes) {
  const lineas = expedientes.map(r => [
    r.id, r.dni, r.codigoAlumno, `${r.nombres} ${r.apellidoPaterno} ${r.apellidoMaterno || ''}`.trim(),
    r.procedureName, r.office, r.monto.toFixed(2), r.voucher, r.status, r.fechaRegistro
  ].map(escapar).join(','));
  // La marca inicial (BOM) hace que Excel reconozca las tildes.
  return Buffer.from(`﻿${[CABECERA.join(','), ...lineas].join('\n')}`, 'utf8');
}

module.exports = { crearCsv };
