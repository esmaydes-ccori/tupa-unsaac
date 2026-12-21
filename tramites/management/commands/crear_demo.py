"""Llena una base recién creada con expedientes ficticios (ver tramites/demo.py)
y la marca como demostración: la página y los reportes lo advierten."""
import io
import secrets

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone
from reportlab.lib.pagesizes import A5
from reportlab.pdfgen import canvas

from tramites.demo import generar
from tramites.models import (Archivo, ComisionBanco, ComisionBancoAplicacion, Feriado, Historial, MontoTramite, Solicitante,
                             SolicitudTramite, SolicitudTramiteDetalle)
from tramites.servicios import auditoria
from tramites.servicios.mantenimiento import listar_tramites
from tramites.servicios.solicitudes import codigo_publico
from tramites.utils.archivos import carpeta
from tramites.utils.bloqueo import bloquear


def pdf_demo():
    salida = io.BytesIO()
    hoja = canvas.Canvas(salida, pagesize=A5)
    hoja.setFont('Helvetica-Bold', 16)
    hoja.drawCentredString(A5[0] / 2, A5[1] - 70, 'DOCUMENTO DE DEMOSTRACIÓN')
    hoja.setFont('Helvetica', 10)
    hoja.drawString(40, A5[1] - 100, 'Archivo ficticio para probar la plataforma.')
    hoja.drawString(40, A5[1] - 115, 'No corresponde a ninguna persona ni trámite real.')
    hoja.save()
    return salida.getvalue()


def lima(fecha):
    return timezone.make_aware(fecha, timezone.get_current_timezone())


def guardar(expedientes, pdf):
    montos = dict(MontoTramite.objects.filter(fecha_fin__isnull=True).values_list('tramite_id', 'id'))
    comision = ComisionBanco.objects.filter(fecha_fin__isnull=True).first()
    correlativo = {}

    def siguiente(tipo, anio):
        correlativo[(tipo, anio)] = correlativo.get((tipo, anio), 0) + 1
        return correlativo[(tipo, anio)]

    # Los recibos se numeran en el orden en que se validaron los pagos.
    for e in sorted((e for e in expedientes if e['fecha_pago']), key=lambda e: e['fecha_pago']):
        e['recibo'] = f"{e['fecha_pago'].year}-{siguiente('recibo', e['fecha_pago'].year):07d}"

    personas = {e['persona']['dni']: e['persona'] for e in expedientes}
    Solicitante.objects.bulk_create([Solicitante(codigo=p['dni'], numero_documento=p['dni'], codigo_alumno=p['codigo_alumno'],
                                                 nombres=p['nombres'], apellido_paterno=p['paterno'], apellido_materno=p['materno'])
                                     for p in personas.values()])
    archivos = []
    for e in expedientes:
        ultimo = e['archivos'][-1]['fecha'] if e['archivos'] else None
        s = SolicitudTramite.objects.create(
            solicitante_id=e['persona']['dni'], tipo_solicitante_id=1, fecha_peticion=lima(e['registro']), fecha_registro=lima(e['registro']),
            estado=e['estado'], numero=e['registro'].year * 1000000 + siguiente('tramite', e['registro'].year),
            inicio_vigencia=lima(e['vigencia'][0]), fin_vigencia=lima(e['vigencia'][1]), voucher=e['voucher'],
            fecha_transaccion=lima(e['fecha_voucher']) if e['fecha_voucher'] else None, fecha_subido_archivo=lima(ultimo) if ultimo else None,
            fecha_pago=lima(e['fecha_pago']) if e['fecha_pago'] else None, recibo_caja=e.get('recibo'))
        s.codigo = codigo_publico(s.id)
        s.save(update_fields=['codigo'])
        t = e['tramite']
        SolicitudTramiteDetalle.objects.create(solicitud=s, tramite_id=t['codigo'], monto_tramite_id=montos.get(t['codigo']), cantidad=1,
                                               descripcion=t['denominacion'], monto=t['monto'])
        if comision:
            ComisionBancoAplicacion.objects.create(solicitud=s, comision=comision, descripcion='COMISIÓN POR OPERACIÓN BANCARIA',
                                                   monto=comision.monto)
        Historial.objects.bulk_create([Historial(solicitud=s, estado=h['estado'], descripcion=h['descripcion'], usuario=h['usuario'],
                                                 fecha=lima(h['fecha'])) for h in e['historial']])
        for a in e['archivos']:
            archivos.append(Archivo(solicitud=s, nombre_original=a['nombre'], archivo=f'demo-{secrets.token_hex(16)}.pdf',
                                    mime='application/pdf', tamanio=len(pdf), fecha=lima(a['fecha'])))
    Archivo.objects.bulk_create(archivos)
    destino = carpeta()
    for a in archivos:
        (destino / a.archivo).write_bytes(pdf)
    return len(archivos)


class Command(BaseCommand):
    help = 'Carga 320 expedientes ficticios en una base sin expedientes.'

    def handle(self, *args, **opciones):
        tramites = [{'codigo': t['codigo'], 'denominacion': t['denominacion'], 'monto': t['monto']}
                    for t in listar_tramites() if t['activo'] and t['monto'] is not None]
        if not tramites:
            self.stderr.write('Primero carga el catálogo con "python manage.py cargar_catalogo".')
            return
        feriados = set(Feriado.objects.values_list('fecha', flat=True))
        expedientes = generar(tramites, feriados, timezone.localtime().replace(tzinfo=None, microsecond=0))
        with transaction.atomic():
            bloquear('tupa_registro')
            existentes = SolicitudTramite.objects.count()
            if existentes:
                self.stdout.write(f'La base ya tiene {existentes} expedientes; la demostración solo se carga en una base sin expedientes.')
                return
            n_archivos = guardar(expedientes, pdf_demo())
            auditoria.registrar('SISTEMA', 'CARGAR', 'DEMO', f'{len(expedientes)} expedientes',
                                'Datos ficticios de demostración. No corresponden a personas ni trámites reales.')
        self.stdout.write(f'Demostración lista: {len(expedientes)} expedientes ficticios y {n_archivos} archivos.')
