"""Carga el catálogo oficial del TUPA de la UNSAAC (database/tupa_unsaac_2024.json).

Se puede repetir: los trámites que ya existen no se tocan, así que no se
pierde lo que haya editado el administrador."""
import json
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction

from tramites.models import CatalogoTramite, RequisitoTramite, UnidadOrganizativa, UnidadTramite
from tramites.servicios import auditoria
from tramites.servicios.mantenimiento import CONCEPTO, cambiar_monto_vigente
from tramites.utils.bloqueo import bloquear

FUENTE = settings.BASE_DIR / 'database' / 'tupa_unsaac_2024.json'


def cargar(datos):
    with transaction.atomic():
        bloquear('tupa_catalogo')
        oficinas = {o.nombre.upper(): o.id for o in UnidadOrganizativa.objects.all()}
        nuevos = 0
        for t in datos['tramites']:
            if CatalogoTramite.objects.filter(codigo=t['codigo']).exists():
                continue
            CatalogoTramite.objects.create(codigo=t['codigo'], denominacion=t['denominacion'], descripcion=t.get('descripcion') or '',
                                           tiene_monto_fijo=True, activo=True)
            RequisitoTramite.objects.bulk_create([RequisitoTramite(tramite_id=t['codigo'], descripcion=r) for r in t['requisitos']])
            nombre = t['oficina'].upper()
            if nombre not in oficinas:
                oficinas[nombre] = UnidadOrganizativa.objects.create(nombre=nombre).id
            UnidadTramite.objects.create(tramite_id=t['codigo'], unidad_id=oficinas[nombre])
            cambiar_monto_vigente(t['codigo'], Decimal(str(t['monto'])), CONCEPTO)
            nuevos += 1
        if nuevos:
            auditoria.registrar('SISTEMA', 'CARGAR', 'CATALOGO', f'{nuevos} trámites', f"Fuente: {datos['fuente']}.")
    return nuevos


class Command(BaseCommand):
    help = 'Carga el catálogo oficial del TUPA de la UNSAAC.'

    def handle(self, *args, **opciones):
        nuevos = cargar(json.loads(FUENTE.read_text(encoding='utf-8')))
        self.stdout.write(f'Catálogo de la UNSAAC: {nuevos} trámites cargados.' if nuevos
                          else 'El catálogo de la UNSAAC ya estaba cargado; no se hicieron cambios.')
