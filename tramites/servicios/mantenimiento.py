"""Mantenimiento del administrador: trámites del TUPA, oficinas y usuarios.
Cada cambio queda en la auditoría dentro de la misma transacción."""
import json
import re
from collections import defaultdict
from datetime import datetime
from datetime import timezone as zona

import bcrypt
from django.db import IntegrityError, transaction
from django.db.models import Count, ProtectedError
from django.utils import timezone

from ..dominio.permisos import PERFILES, normalizar_perfil
from ..models import (Auditoria, CatalogoTramite, Login, MontoTramite, Perfil, RequisitoTramite, UnidadOrganizativa, UnidadTramite,
                      Usuario)
from ..utils.bloqueo import bloquear
from ..utils.errores import ErrorApp
from ..utils.fechas import texto as fecha_texto
from ..utils.validacion import es_correo, texto, validar_booleano, validar_fecha, validar_monto, validar_texto
from . import auditoria

CONCEPTO = 'PAGO POR DERECHO DE TRAMITE'
MAX_REQUISITOS = 30


def soles(monto):
    return f'S/ {monto:.2f}'

# ================================================================ trámites


def _completar(tramites):
    codigos = [t.codigo for t in tramites]
    requisitos, unidades, montos = defaultdict(list), defaultdict(list), defaultdict(list)
    for r in RequisitoTramite.objects.filter(tramite_id__in=codigos).order_by('id'):
        requisitos[r.tramite_id].append(r.descripcion or '')
    for u in UnidadTramite.objects.filter(tramite_id__in=codigos).select_related('unidad').order_by('unidad_id'):
        unidades[u.tramite_id].append({'id': u.unidad.id, 'nombre': u.unidad.nombre})
    for m in MontoTramite.objects.filter(tramite_id__in=codigos).order_by('fecha_inicio', 'id'):
        montos[m.tramite_id].append(m)
    resultado = []
    for t in tramites:
        # Primero el vigente; luego, del más reciente al más antiguo.
        historial = sorted(montos[t.codigo], key=lambda m: (m.fecha_fin is None, m.fecha_inicio or datetime.min.replace(tzinfo=zona.utc), m.id),
                           reverse=True)
        vigente = next((m for m in historial if m.fecha_fin is None), None)
        resultado.append({
            'codigo': t.codigo, 'denominacion': t.denominacion, 'descripcion': t.descripcion or '', 'codigoBanco': t.codigo_banco or '',
            'activo': bool(t.activo), 'usoInterno': not t.tiene_monto_fijo, 'requisitos': requisitos[t.codigo],
            'unidades': unidades[t.codigo], 'monto': float(vigente.monto) if vigente else None,
            'montos': [{'monto': float(m.monto), 'concepto': m.concepto, 'desde': fecha_texto(m.fecha_inicio), 'hasta': fecha_texto(m.fecha_fin)}
                       for m in historial],
        })
    return resultado


def listar_tramites():
    return _completar(list(CatalogoTramite.objects.order_by('denominacion')))


def obtener_tramite(codigo, bloquear_fila=False):
    consulta = CatalogoTramite.objects.select_for_update() if bloquear_fila else CatalogoTramite.objects
    tramite = consulta.filter(codigo=codigo).first()
    return _completar([tramite])[0] if tramite else None


def _validar_tramite(datos):
    requisitos, unidades = datos.get('requisitos'), datos.get('unidades')
    if not isinstance(requisitos, list) or len(requisitos) > MAX_REQUISITOS:
        raise ErrorApp(400, f'Requisitos: envía una lista de {MAX_REQUISITOS} como máximo.')
    if not isinstance(unidades, list) or not all(isinstance(u, int) and not isinstance(u, bool) and u > 0 for u in unidades):
        raise ErrorApp(400, 'Oficinas: la selección no es válida.')
    return {
        'denominacion': validar_texto(datos.get('denominacion'), 'Denominación', 200),
        'descripcion': validar_texto(datos.get('descripcion'), 'Descripción', 2000, obligatorio=False),
        'codigoBanco': validar_texto(datos.get('codigoBanco'), 'Código de banco', 10, obligatorio=False),
        'activo': validar_booleano(datos.get('activo'), 'Visible en el catálogo'),
        'requisitos': [validar_texto(r, f'Requisito {i + 1}', 1000) for i, r in enumerate(requisitos)],
        'unidades': sorted(set(unidades)),
    }


def _exigir_oficinas(ids):
    if UnidadOrganizativa.objects.filter(id__in=ids).count() != len(ids):
        raise ErrorApp(400, 'Oficinas: una de las seleccionadas ya no existe.')


def _guardar_detalle(codigo, datos):
    RequisitoTramite.objects.filter(tramite_id=codigo).delete()
    RequisitoTramite.objects.bulk_create([RequisitoTramite(tramite_id=codigo, descripcion=r) for r in datos['requisitos']])
    UnidadTramite.objects.filter(tramite_id=codigo).delete()
    UnidadTramite.objects.bulk_create([UnidadTramite(tramite_id=codigo, unidad_id=u) for u in datos['unidades']])


def cambiar_monto_vigente(codigo, monto, concepto):
    """Cierra el monto vigente y abre otro. No se edita: los expedientes lo referencian."""
    ahora = timezone.now()
    MontoTramite.objects.filter(tramite_id=codigo, fecha_fin__isnull=True).update(fecha_fin=ahora)
    MontoTramite.objects.create(tramite_id=codigo, monto=monto, concepto=concepto, fecha_inicio=ahora)


def crear_tramite(datos, usuario):
    codigo = texto(datos.get('codigo')).upper()
    if not re.fullmatch(r'[A-Z0-9][A-Z0-9.-]{2,19}', codigo):
        raise ErrorApp(400, 'Código: usa de 3 a 20 letras, números, puntos o guiones.')
    nuevo = _validar_tramite(datos)
    monto = validar_monto(datos.get('monto'))
    with transaction.atomic():
        bloquear('tupa_catalogo')
        if CatalogoTramite.objects.filter(codigo=codigo).exists():
            raise ErrorApp(409, f'Ya existe un trámite con el código {codigo}.')
        _exigir_oficinas(nuevo['unidades'])
        CatalogoTramite.objects.create(codigo=codigo, denominacion=nuevo['denominacion'], descripcion=nuevo['descripcion'],
                                       codigo_banco=nuevo['codigoBanco'] or None, tiene_monto_fijo=True, activo=nuevo['activo'])
        _guardar_detalle(codigo, nuevo)
        cambiar_monto_vigente(codigo, monto, CONCEPTO)
        auditoria.registrar(usuario['clogin'], 'CREAR', 'TRAMITE', codigo, f"{nuevo['denominacion']}. Monto: {soles(monto)}")
    return obtener_tramite(codigo)


def _exigir_tramite(codigo):
    actual = obtener_tramite(texto(codigo), bloquear_fila=True)
    if not actual:
        raise ErrorApp(404, 'No se encontró el trámite.')
    return actual


def _describir_cambios(antes, despues):
    """Describe qué campos cambiaron, para la auditoría."""
    previo = {**antes, 'unidades': [u['id'] for u in antes['unidades']]}
    js = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))  # noqa: E731
    return '\n'.join(f'{c}: {js(previo[c])} → {js(despues[c])}' for c in despues if js(previo[c]) != js(despues[c]))


def actualizar_tramite(codigo, datos, usuario):
    nuevos = _validar_tramite(datos)
    with transaction.atomic():
        actual = _exigir_tramite(codigo)
        _exigir_oficinas(nuevos['unidades'])
        detalle = _describir_cambios(actual, nuevos)
        if detalle:
            CatalogoTramite.objects.filter(codigo=actual['codigo']).update(
                denominacion=nuevos['denominacion'], descripcion=nuevos['descripcion'], codigo_banco=nuevos['codigoBanco'] or None,
                activo=nuevos['activo'])
            _guardar_detalle(actual['codigo'], nuevos)
            auditoria.registrar(usuario['clogin'], 'EDITAR', 'TRAMITE', actual['codigo'], detalle)
    return obtener_tramite(texto(codigo))


def cambiar_monto(codigo, datos, usuario):
    monto = validar_monto(datos.get('monto'))
    concepto = validar_texto(datos.get('concepto'), 'Concepto', 300, obligatorio=False) or CONCEPTO
    with transaction.atomic():
        actual = _exigir_tramite(codigo)
        if actual['monto'] is not None and actual['monto'] == float(monto):
            raise ErrorApp(409, 'Ese ya es el monto vigente.')
        cambiar_monto_vigente(actual['codigo'], monto, concepto)
        previo = 'sin monto' if actual['monto'] is None else soles(actual['monto'])
        auditoria.registrar(usuario['clogin'], 'CAMBIAR MONTO', 'TRAMITE', actual['codigo'], f'{previo} → {soles(monto)}')
    return obtener_tramite(texto(codigo))


def eliminar_tramite(codigo, usuario):
    try:
        with transaction.atomic():
            actual = _exigir_tramite(codigo)
            for modelo in (RequisitoTramite, UnidadTramite, MontoTramite):
                modelo.objects.filter(tramite_id=actual['codigo']).delete()
            CatalogoTramite.objects.filter(codigo=actual['codigo']).delete()
            auditoria.registrar(usuario['clogin'], 'ELIMINAR', 'TRAMITE', actual['codigo'], actual['denominacion'])
    except (ProtectedError, IntegrityError) as exc:
        raise ErrorApp(409, 'El trámite tiene expedientes o registros asociados y no se puede eliminar. '
                            'Puedes ocultarlo del catálogo.') from exc

# ================================================================ oficinas


def listar_oficinas():
    return [{'id': o.id, 'nombre': o.nombre, 'tramites': o.n}
            for o in UnidadOrganizativa.objects.annotate(n=Count('tramites')).order_by('nombre')]


def _nombre_oficina(datos):
    return validar_texto(datos.get('nombre'), 'Nombre', 250).upper()


def _exigir_nombre_libre(nombre, excepto=0):
    if UnidadOrganizativa.objects.filter(nombre=nombre).exclude(id=excepto).exists():
        raise ErrorApp(409, 'Ya existe una oficina con ese nombre.')


def _exigir_oficina(id_oficina):
    try:
        numero = int(id_oficina)
    except (TypeError, ValueError):
        numero = 0
    oficina = UnidadOrganizativa.objects.select_for_update().filter(id=numero).first()
    if not oficina:
        raise ErrorApp(404, 'No se encontró la oficina.')
    return oficina


def crear_oficina(datos, usuario):
    nombre = _nombre_oficina(datos)
    with transaction.atomic():
        bloquear('tupa_oficinas')
        _exigir_nombre_libre(nombre)
        oficina = UnidadOrganizativa.objects.create(nombre=nombre)
        auditoria.registrar(usuario['clogin'], 'CREAR', 'OFICINA', oficina.id, nombre)
    return {'id': oficina.id, 'nombre': nombre, 'tramites': 0}


def actualizar_oficina(id_oficina, datos, usuario):
    nombre = _nombre_oficina(datos)
    with transaction.atomic():
        bloquear('tupa_oficinas')
        oficina = _exigir_oficina(id_oficina)
        _exigir_nombre_libre(nombre, oficina.id)
        if oficina.nombre != nombre:
            auditoria.registrar(usuario['clogin'], 'EDITAR', 'OFICINA', oficina.id, f'{oficina.nombre} → {nombre}')
            oficina.nombre = nombre
            oficina.save(update_fields=['nombre'])
    return {'id': oficina.id, 'nombre': nombre}


def eliminar_oficina(id_oficina, usuario):
    try:
        with transaction.atomic():
            bloquear('tupa_oficinas')
            oficina = _exigir_oficina(id_oficina)
            auditoria.registrar(usuario['clogin'], 'ELIMINAR', 'OFICINA', oficina.id, oficina.nombre)
            oficina.delete()
    except (ProtectedError, IntegrityError) as exc:
        raise ErrorApp(409, 'La oficina tiene trámites o registros asociados y no se puede eliminar.') from exc

# ================================================================ usuarios


def _vista_usuario(cuenta):
    u = cuenta.usuario
    return {
        'usuario': cuenta.login, 'nombres': u.nombres, 'apellidoPaterno': u.paterno, 'apellidoMaterno': u.materno or '',
        'dni': u.dni or '', 'correo': u.correo or '', 'perfilId': cuenta.perfil_id, 'perfil': cuenta.perfil.descripcion,
        'vigenteHasta': fecha_texto(cuenta.fecha_fin), 'activo': cuenta.fecha_fin is None or cuenta.fecha_fin > timezone.now(),
    }


def listar_usuarios():
    return [_vista_usuario(c) for c in Login.objects.select_related('usuario', 'perfil').order_by('login')]


def listar_perfiles():
    return [{'id': p.id, 'nombre': p.descripcion} for p in Perfil.objects.order_by('descripcion')]


def _obtener_cuenta(usuario, bloquear_fila=False):
    consulta = Login.objects.select_related('usuario', 'perfil')
    if bloquear_fila:
        consulta = consulta.select_for_update(of=('self',))
    return consulta.filter(login=usuario).first()


def validar_clave(clave):
    if (not isinstance(clave, str) or len(clave) < 8 or len(clave.encode()) > 72
            or not any(c.isalpha() for c in clave) or not any(c.isdigit() for c in clave)):
        raise ErrorApp(400, 'Contraseña: usa de 8 a 72 caracteres, con al menos una letra y un número.')
    return clave


def cifrar(clave):
    return bcrypt.hashpw(clave.encode(), bcrypt.gensalt(10)).decode()


def _validar_usuario(datos):
    dni = texto(datos.get('dni'))
    if dni and not re.fullmatch(r'\d{8}', dni):
        raise ErrorApp(400, 'El DNI debe tener 8 dígitos.')
    correo = validar_texto(datos.get('correo'), 'Correo', 45, obligatorio=False)
    if correo and not es_correo(correo):
        raise ErrorApp(400, 'El correo electrónico no es válido.')
    fecha = validar_fecha(datos.get('vigenteHasta'), 'Vigente hasta')
    try:
        perfil = int(datos.get('perfilId'))
    except (TypeError, ValueError):
        perfil = 0
    return {
        'nombres': validar_texto(datos.get('nombres'), 'Nombres', 45),
        'apellidoPaterno': validar_texto(datos.get('apellidoPaterno'), 'Apellido paterno', 45),
        'apellidoMaterno': validar_texto(datos.get('apellidoMaterno'), 'Apellido materno', 45, obligatorio=False),
        'dni': dni, 'correo': correo, 'perfilId': perfil,
        'vigenteHasta': f'{fecha} 23:59:59' if fecha else None,
    }


def _exigir_perfil(id_perfil):
    perfil = Perfil.objects.filter(id=id_perfil).first()
    if not perfil:
        raise ErrorApp(400, 'Selecciona un perfil válido.')
    return perfil


def _fecha_lima(texto_fecha):
    if not texto_fecha:
        return None
    return timezone.make_aware(datetime.strptime(texto_fecha, '%Y-%m-%d %H:%M:%S'), timezone.get_current_timezone())


def crear_usuario(datos, autor):
    usuario = texto(datos.get('usuario')).upper()
    if not re.fullmatch(r'[A-Z0-9_]{4,10}', usuario):
        raise ErrorApp(400, 'Usuario: usa de 4 a 10 letras, números o guion bajo.')
    nuevo = _validar_usuario(datos)
    hash_clave = cifrar(validar_clave(datos.get('clave')))
    with transaction.atomic():
        bloquear('tupa_usuarios')
        perfil = _exigir_perfil(nuevo['perfilId'])
        if Login.objects.filter(login=usuario).exists() or Usuario.objects.filter(id=usuario).exists():
            raise ErrorApp(409, f'El usuario {usuario} ya existe.')
        Usuario.objects.create(id=usuario, dni=nuevo['dni'] or None, nombres=nuevo['nombres'], paterno=nuevo['apellidoPaterno'],
                               materno=nuevo['apellidoMaterno'] or None, correo=nuevo['correo'] or None)
        Login.objects.create(login=usuario, usuario_id=usuario, perfil=perfil, fecha_inicio=timezone.now(),
                             fecha_fin=_fecha_lima(nuevo['vigenteHasta']), contrasenia=hash_clave)
        auditoria.registrar(autor['clogin'], 'CREAR', 'USUARIO', usuario, f'Perfil: {perfil.descripcion}')
    return _vista_usuario(_obtener_cuenta(usuario))


def _exigir_usuario(usuario):
    cuenta = _obtener_cuenta(texto(usuario), bloquear_fila=True)
    if not cuenta:
        raise ErrorApp(404, 'No se encontró el usuario.')
    return cuenta


def actualizar_usuario(usuario, datos, autor):
    nuevos = _validar_usuario(datos)
    with transaction.atomic():
        bloquear('tupa_usuarios')
        cuenta = _exigir_usuario(usuario)
        actual = _vista_usuario(cuenta)
        perfil = _exigir_perfil(nuevos['perfilId'])
        # Si no se tocó la fecha se conserva con su hora: así, editar una cuenta
        # desactivada hoy no la reactiva hasta la medianoche.
        if nuevos['vigenteHasta'] and (actual['vigenteHasta'] or '')[:10] == nuevos['vigenteHasta'][:10]:
            nuevos['vigenteHasta'] = actual['vigenteHasta']
        # Así siempre queda al menos un administrador: quien hace el cambio.
        if cuenta.login == autor['clogin']:
            if normalizar_perfil(perfil.descripcion) != PERFILES.ADMINISTRADOR:
                raise ErrorApp(409, 'No puedes quitarte tu propio perfil de administrador.')
            if nuevos['vigenteHasta'] and _fecha_lima(nuevos['vigenteHasta']) <= timezone.now():
                raise ErrorApp(409, 'No puedes desactivar tu propia cuenta.')
        u = cuenta.usuario
        u.dni, u.nombres, u.paterno = nuevos['dni'] or None, nuevos['nombres'], nuevos['apellidoPaterno']
        u.materno, u.correo = nuevos['apellidoMaterno'] or None, nuevos['correo'] or None
        u.save()
        cuenta.perfil, cuenta.fecha_fin = perfil, _fecha_lima(nuevos['vigenteHasta'])
        cuenta.save(update_fields=['perfil', 'fecha_fin'])
        # Solo los nombres de los campos: la auditoría no guarda datos personales.
        campos = [c for c in nuevos if (nuevos[c] or '') != (actual[c] or '')]
        if campos:
            cambio = f". Perfil: {actual['perfil']} → {perfil.descripcion}" if 'perfilId' in campos else ''
            auditoria.registrar(autor['clogin'], 'EDITAR', 'USUARIO', cuenta.login, f"Campos: {', '.join(campos)}{cambio}")
    return _vista_usuario(_obtener_cuenta(cuenta.login))


def desactivar_usuario(usuario, autor):
    with transaction.atomic():
        bloquear('tupa_usuarios')
        cuenta = _exigir_usuario(usuario)
        if cuenta.login == autor['clogin']:
            raise ErrorApp(409, 'No puedes desactivar tu propia cuenta.')
        if not _vista_usuario(cuenta)['activo']:
            raise ErrorApp(409, 'La cuenta ya está inactiva.')
        cuenta.fecha_fin = timezone.now()
        cuenta.save(update_fields=['fecha_fin'])
        auditoria.registrar(autor['clogin'], 'DESACTIVAR', 'USUARIO', cuenta.login)
    return _vista_usuario(_obtener_cuenta(cuenta.login))


def cambiar_clave(usuario, datos, autor):
    hash_clave = cifrar(validar_clave(datos.get('clave')))
    with transaction.atomic():
        bloquear('tupa_usuarios')
        cuenta = _exigir_usuario(usuario)
        cuenta.contrasenia = hash_clave
        cuenta.save(update_fields=['contrasenia'])
        auditoria.registrar(autor['clogin'], 'CAMBIAR CLAVE', 'USUARIO', cuenta.login)

# ================================================================ auditoría


def listar_auditoria(pagina, por_pagina):
    total = Auditoria.objects.count()
    inicio = (pagina - 1) * por_pagina
    filas = Auditoria.objects.order_by('-id')[inicio:inicio + por_pagina]
    return [{'usuario': a.login, 'accion': a.accion, 'entidad': a.entidad, 'identificador': a.identificador, 'detalle': a.detalle,
             'fecha': fecha_texto(a.fecha)} for a in filas], total
