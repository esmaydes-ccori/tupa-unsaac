import csv
import io

from .formato import nombre_completo

CABECERA = ['ID Tramite', 'DNI', 'Codigo Alumno', 'Solicitante', 'Tramite', 'Oficina', 'Monto', 'Voucher', 'Estado', 'Fecha Registro']


def seguro(valor):
    """Evita que Excel interprete un dato como fórmula."""
    texto = '' if valor is None else str(valor)
    return f"'{texto}" if texto[:1] in ('=', '+', '-', '@', '\t', '\r') else texto


def crear(expedientes):
    salida = io.StringIO()
    escritor = csv.writer(salida, quoting=csv.QUOTE_ALL, lineterminator='\n')
    escritor.writerow(CABECERA)
    for r in expedientes:
        escritor.writerow([seguro(v) for v in (r['id'], r['dni'], r['codigoAlumno'], nombre_completo(r), r['procedureName'], r['office'],
                                               f"{r['monto']:.2f}", r['voucher'], r['status'], r['fechaRegistro'])])
    # La marca inicial (BOM) hace que Excel reconozca las tildes.
    return ('\ufeff' + salida.getvalue()).encode('utf-8')
