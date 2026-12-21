"""Carga el catálogo oficial del TUPA de la UNSAAC (database/tupa_unsaac_2024.json).

Se puede repetir: los trámites que ya existen no se tocan, así que no se
pierde lo que haya editado el administrador."""
import json
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from tramites.models import CatalogoTramite, MontoTramite, RequisitoTramite, UnidadOrganizativa, UnidadTramite
from tramites.servicios import auditoria
from tramites.servicios.mantenimiento import CONCEPTO
from tramites.utils.bloqueo import bloquear

FUENTE = settings.BASE_DIR / 'database' / 'tupa_unsaac_2024.json'


def cargar(datos):
    """Inserta en bloque los trámites que faltan: pocas consultas, aunque la base esté lejos."""
    with transaction.atomic():
        bloquear('tupa_catalogo')
        existentes = set(CatalogoTramite.objects.values_list('codigo', flat=True))
        nuevos = [t for t in datos['tramites'] if t['codigo'] not in existentes]
        if not nuevos:
            return 0
        oficinas = {o.nombre.upper(): o.id for o in UnidadOrganizativa.objects.all()}
        for nombre in sorted({t['oficina'].upper() for t in nuevos} - set(oficinas)):
            oficinas[nombre] = UnidadOrganizativa.objects.create(nombre=nombre).id
        ahora = timezone.now()
        CatalogoTramite.objects.bulk_create([CatalogoTramite(codigo=t['codigo'], denominacion=t['denominacion'],
                                                             descripcion=t.get('descripcion') or '', tiene_monto_fijo=True, activo=True)
                                             for t in nuevos])
        RequisitoTramite.objects.bulk_create([RequisitoTramite(tramite_id=t['codigo'], descripcion=r) for t in nuevos for r in t['requisitos']])
        UnidadTramite.objects.bulk_create([UnidadTramite(tramite_id=t['codigo'], unidad_id=oficinas[t['oficina'].upper()]) for t in nuevos])
        MontoTramite.objects.bulk_create([MontoTramite(tramite_id=t['codigo'], monto=Decimal(str(t['monto'])), concepto=CONCEPTO,
                                                       fecha_inicio=ahora) for t in nuevos])
        auditoria.registrar('SISTEMA', 'CARGAR', 'CATALOGO', f'{len(nuevos)} trámites', f"Fuente: {datos['fuente']}.")
    return len(nuevos)


class Command(BaseCommand):
    help = 'Carga el catálogo oficial del TUPA de la UNSAAC.'

    def handle(self, *args, **opciones):
        nuevos = cargar(json.loads(FUENTE.read_text(encoding='utf-8')))
        self.stdout.write(f'Catálogo de la UNSAAC: {nuevos} trámites cargados.' if nuevos
                          else 'El catálogo de la UNSAAC ya estaba cargado; no se hicieron cambios.')
