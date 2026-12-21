"""Textos comunes a la exportación en PDF y Excel."""
TITULO = 'Reporte de trámites TUPA'
AVISO = 'Proyecto académico. No es un documento oficial de la UNSAAC.'
AVISO_DEMO = 'DATOS FICTICIOS DE DEMOSTRACIÓN: no corresponden a personas ni trámites reales.'


def soles(monto):
    return f'S/ {float(monto):,.2f}'


def entero(n):
    return f'{int(n):,}'


def dias(tramo):
    return 'Sin datos' if tramo['dias'] is None else f"{tramo['dias']:.2f} días"


def fecha(iso):
    return '/'.join(reversed(iso[:10].split('-'))) if iso else ''


def describir_filtros(f):
    periodo = 'Todos los registros'
    if f['desde'] and f['hasta']:
        periodo = f"Del {fecha(f['desde'])} al {fecha(f['hasta'])}"
    elif f['desde']:
        periodo = f"Desde el {fecha(f['desde'])}"
    elif f['hasta']:
        periodo = f"Hasta el {fecha(f['hasta'])}"
    return [('Periodo de registro', periodo), ('Oficina', f['oficina']), ('Estado', f['estado'] or 'Todos')]


def describir_tiempos(t):
    """Cada promedio va con su muestra: sin ella, el número puede engañar."""
    pago, cierre, subsanacion = t['pago'], t['cierre'], t['subsanacion']
    return [
        {'nombre': 'Del registro a la validación del pago', 'valor': dias(pago), 'dias': pago['dias'], 'muestra': pago['muestra'],
         'nota': f"Se excluyen {entero(pago['excluidos'])} ingresados al sistema después de pagarse." if pago['excluidos'] else ''},
        {'nombre': 'Del registro al cierre', 'valor': dias(cierre), 'dias': cierre['dias'], 'muestra': cierre['muestra'],
         'nota': f"{entero(cierre['sinFecha'])} cerrados no tienen fecha de cierre registrada." if cierre['sinFecha'] else ''},
        {'nombre': 'De la observación a su subsanación', 'valor': dias(subsanacion), 'dias': subsanacion['dias'],
         'muestra': subsanacion['muestra'], 'nota': ''},
    ]


def nombre_completo(r):
    return f"{r['nombres']} {r['apellidoPaterno']} {r['apellidoMaterno'] or ''}".strip()
