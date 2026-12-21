"""Genera expedientes ficticios. Con la misma semilla y fecha produce siempre
lo mismo. Nadie de esta lista existe:
 - los nombres combinan al azar nombres y apellidos comunes;
 - los DNI empiezan en 990, un número muy por encima de los que se emiten hoy;
 - no se inventan correos ni teléfonos, para no escribir a nadie por error.
"""
import random
from datetime import timedelta

from .dominio.estados import ESTADOS, estado_tras_subsanar
from .utils.vigencia import calcular_vigencia, es_habil

NOMBRES = ['Ana', 'Luis', 'María', 'José', 'Rosa', 'Carlos', 'Lucía', 'Jorge', 'Elena', 'Miguel', 'Sofía', 'Pedro', 'Carmen', 'Raúl',
           'Julia', 'Diego', 'Nélida', 'Iván', 'Gloria', 'Óscar', 'Paola', 'Hugo', 'Milagros', 'Edwin', 'Yesenia', 'Fredy', 'Karina', 'Wilber']
APELLIDOS = ['Quispe', 'Mamani', 'Huamán', 'Condori', 'Ccoyo', 'Flores', 'Rojas', 'Vargas', 'Choque', 'Huallpa', 'Cusi', 'Salas', 'Torres',
             'Apaza', 'Ramos', 'Díaz', 'Castro', 'Yupanqui', 'Inca', 'Paredes', 'Luna', 'Ortiz', 'Nina', 'Soto', 'Medina', 'Peña', 'Aguilar',
             'Zúñiga']

# Los trámites más comunes pesan más; el resto del catálogo aparece de vez en cuando.
FRECUENTES = [
    ('SE51008F61', 16), ('SE51004D55', 14), ('SE510018CA', 12), ('SE5100E4E4', 11), ('PA51003F07', 9), ('SE5100DCFE', 8), ('SE5100B580', 7),
    ('SE510057CA', 5), ('PA5100AFC2', 5), ('SE5100CBB9', 4), ('PA51003723', 4), ('PA51008A2B', 4), ('SE510073ED', 4), ('PA51007C22', 3),
    ('PA5100E965', 3), ('PA51001D0B', 2), ('SE5100D179', 3), ('PA5100A9C5', 3),
]
PESO_RESTO = 12

OBSERVACIONES = ['La copia del DNI no se lee con claridad.', 'Falta la firma del solicitante en la solicitud.',
                 'La fotografía no cumple las medidas indicadas en el TUPA.', 'Falta adjuntar la ficha de seguimiento académico.',
                 'El documento adjunto no corresponde al trámite solicitado.']
ANULACIONES = ['El solicitante desistió del trámite.', 'Solicitud duplicada.', 'El solicitante eligió un trámite que no correspondía.']


def generar(tramites, feriados, ahora, cantidad=320, dias=56, personas=150, semilla=2026):
    """`tramites`: [{'codigo', 'denominacion', 'monto'}]. `ahora`: fecha y hora de Perú sin zona."""
    azar = random.Random(semilla)
    entre = lambda a, b: a + azar.random() * (b - a)  # noqa: E731
    ocurre = lambda p: azar.random() < p  # noqa: E731

    gente = [{'dni': f'990{10000 + i * 7:05d}', 'codigo_alumno': str(990000 + i),
              'nombres': f'{azar.choice(NOMBRES)} {azar.choice(NOMBRES)}' if ocurre(0.4) else azar.choice(NOMBRES),
              'paterno': azar.choice(APELLIDOS), 'materno': azar.choice(APELLIDOS)} for i in range(personas)]

    por_codigo = {t['codigo']: t for t in tramites}
    frecuentes = [(c, p) for c, p in FRECUENTES if c in por_codigo]
    peso_total = sum(p for _, p in frecuentes) + PESO_RESTO

    def elegir_tramite():
        r = azar.random() * peso_total
        for codigo, peso in frecuentes:
            r -= peso
            if r < 0:
                return por_codigo[codigo]
        return azar.choice(tramites)

    def en_oficina(momento):
        """El personal trabaja de 8:00 a 15:00 en días hábiles."""
        f = momento
        if f.hour >= 15:
            f += timedelta(days=1)
        if f.hour >= 15 or f.hour < 8:
            f = f.replace(hour=8 + azar.randrange(6), minute=azar.randrange(60), second=azar.randrange(60))
        while not es_habil(f.date(), feriados):
            f += timedelta(days=1)
        return f

    def despues(desde, minimo, maximo):
        return desde + timedelta(hours=entre(minimo, maximo))

    vouchers = iter(range(1, 100000))

    def crear():
        registro = ahora - timedelta(hours=entre(0, dias * 24))
        registro = registro.replace(hour=7 + azar.randrange(14), minute=azar.randrange(60), second=azar.randrange(60), microsecond=0)
        if registro >= ahora:
            registro = (ahora - timedelta(hours=entre(0.1, 3))).replace(microsecond=0)
        tramite = elegir_tramite()
        e = {'persona': azar.choice(gente), 'tramite': tramite, 'registro': registro, 'vigencia': calcular_vigencia(registro, feriados),
             'estado': ESTADOS.SOLICITADO, 'voucher': None, 'fecha_voucher': None, 'fecha_pago': None, 'archivos': [], 'historial': []}
        reloj = [registro]

        def adjuntar(n, fecha):
            for _ in range(n):
                e['archivos'].append({'nombre': f"demo_requisito_{len(e['archivos']) + 1}.pdf", 'fecha': fecha})

        def paso(fecha, estado, descripcion, usuario=None, efecto=None):
            """Cada paso ocurre solo si su fecha ya pasó: así quedan expedientes abiertos."""
            if fecha > ahora:
                return False
            reloj[0] = fecha
            if efecto:
                efecto()
            e['estado'] = estado() if callable(estado) else estado
            e['historial'].append({'estado': e['estado'], 'descripcion': descripcion, 'usuario': usuario, 'fecha': fecha})
            return True

        iniciales = 1 + azar.randrange(3) if ocurre(0.9) else 0
        pago_al_inicio = tramite['monto'] > 0 and ocurre(0.7)

        def inicio():
            adjuntar(iniciales, registro)
            if pago_al_inicio:
                e['voucher'], e['fecha_voucher'] = f'D{next(vouchers):07d}', registro
        paso(registro, ESTADOS.SOLICITADO, f"Trámite ingresado mediante portal web. {iniciales} documento(s) adjunto(s). "
                                           f"Monto: S/ {tramite['monto']:.2f}.", efecto=inicio)

        if not paso(en_oficina(despues(reloj[0], 2, 30)), ESTADOS.EN_PROCESO,
                    'Expediente recibido. Requisitos en revisión por la dependencia responsable.', 'UTD_DEMO'):
            return e
        if ocurre(0.05):
            paso(en_oficina(despues(reloj[0], 1, 24)), ESTADOS.ANULADO, azar.choice(ANULACIONES), 'UTD_DEMO')
            return e
        if ocurre(0.22):
            if not paso(en_oficina(despues(reloj[0], 2, 28)), ESTADOS.OBSERVADO, azar.choice(OBSERVACIONES), 'UTD_DEMO'):
                return e
            if ocurre(0.15):
                paso(en_oficina(despues(reloj[0], 10 * 24, 14 * 24)), ESTADOS.ANULADO, 'No se subsanó la observación.', 'UTD_DEMO')
                return e
            corregido = despues(reloj[0], 4, 72)
            if not paso(corregido, lambda: estado_tras_subsanar(False), 'Observación subsanada por el solicitante. 1 archivo(s) nuevo(s).',
                        efecto=lambda: adjuntar(1, corregido)):
                return e
        if tramite['monto'] > 0:
            if not e['voucher']:
                registrado = despues(reloj[0], 2, 60)

                def voucher():
                    e['voucher'], e['fecha_voucher'] = f'D{next(vouchers):07d}', registrado
                if not paso(registrado, ESTADOS.EN_PROCESO, 'El solicitante registró su comprobante de pago. Pendiente de validación.',
                            efecto=voucher):
                    return e
            validado = en_oficina(despues(reloj[0], 2, 40))
            sin_archivos = not e['archivos']

            def pagar():
                e['fecha_pago'] = validado
            if not paso(validado, ESTADOS.PAGADO_SIN_ADJUNTO if sin_archivos else ESTADOS.PAGADO, 'Pago validado por Tesorería/Caja UNSAAC.',
                        'CAJA_DEMO', pagar):
                return e
        paso(en_oficina(despues(reloj[0], 12, 130)), ESTADOS.CERRADO, 'Procedimiento concluido.', 'UTD_DEMO')
        return e

    return sorted((crear() for _ in range(cantidad)), key=lambda e: e['registro'])

