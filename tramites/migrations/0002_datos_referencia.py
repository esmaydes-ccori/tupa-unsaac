"""Datos de referencia: ningún dato personal."""
from datetime import date, datetime, timezone
from decimal import Decimal

from django.db import migrations

FERIADOS = [
    ('01-01', 'Año Nuevo'), ('05-01', 'Día del Trabajo'), ('06-07', 'Batalla de Arica y Día de la Bandera'),
    ('06-29', 'San Pedro y San Pablo'), ('07-23', 'Día de la Fuerza Aérea del Perú'), ('07-28', 'Fiestas Patrias'),
    ('07-29', 'Fiestas Patrias'), ('08-06', 'Batalla de Junín'), ('08-30', 'Santa Rosa de Lima'), ('10-08', 'Combate de Angamos'),
    ('11-01', 'Día de Todos los Santos'), ('12-08', 'Inmaculada Concepción'), ('12-09', 'Batalla de Ayacucho'), ('12-25', 'Navidad'),
]
SEMANA_SANTA = {2026: ('04-02', '04-03'), 2027: ('03-25', '03-26')}


def cargar(apps, schema_editor):
    Configuracion = apps.get_model('tramites', 'Configuracion')
    Detalle = apps.get_model('tramites', 'DetalleConfiguracion')
    Perfil = apps.get_model('tramites', 'Perfil')
    Comision = apps.get_model('tramites', 'ComisionBanco')
    Feriado = apps.get_model('tramites', 'Feriado')

    tipo = Configuracion.objects.create(id=1, descripcion='TIPO DE USUARIO')
    # Los id 1 a 3 son los tipos de solicitante que admite la API.
    for i, nombre in enumerate(('ESTUDIANTE', 'GENERAL', 'ADMINISTRATIVO'), 1):
        Detalle.objects.create(id=i, configuracion=tipo, descripcion=nombre)
    # Los permisos de cada perfil están en tramites/dominio/permisos.py.
    for nombre in ('ADMINISTRADOR', 'OPERADOR UTD', 'COORDINADOR DE TESORERIA', 'USUARIO DE RECAUDACION', 'OPERADOR DE OTI'):
        Perfil.objects.create(descripcion=nombre)
    Comision.objects.create(fecha_inicio=datetime(2026, 1, 1, 5, tzinfo=timezone.utc), monto=Decimal('1.50'))
    # Feriados nacionales. Los sábados y domingos los calcula el sistema.
    for anio in (2026, 2027):
        jueves, viernes = SEMANA_SANTA[anio]
        lista = FERIADOS + [(jueves, 'Jueves Santo'), (viernes, 'Viernes Santo')]
        for dia, nombre in lista:
            mes, d = map(int, dia.split('-'))
            Feriado.objects.create(fecha=date(anio, mes, d), descripcion=nombre)

    # Las tablas usan id explícitos: se ajustan sus secuencias.
    with schema_editor.connection.cursor() as cursor:
        for tabla, columna in (('tconfiguracion', 'nidtconfiguracion'), ('tdetalleconfiguracion', 'nidtdetalleconfiguracion')):
            cursor.execute(f"SELECT setval(pg_get_serial_sequence('{tabla}', '{columna}'), (SELECT MAX({columna}) FROM {tabla}))")


class Migration(migrations.Migration):
    dependencies = [('tramites', '0001_esquema')]
    operations = [migrations.RunPython(cargar, migrations.RunPython.noop)]
