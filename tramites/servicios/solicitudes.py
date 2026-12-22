"""Expedientes: registro público, pago, subsanación, seguimiento y bandeja."""
import re
from collections import Counter
from decimal import Decimal

from django.conf import settings
from django.db import transaction
from django.db.models import Count, Max, OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce, Concat
from django.utils import timezone

from ..dominio.estados import ESTADO_INICIAL, ESTADOS, ESTADOS_SOLICITABLES, estado_tras_subsanar, transiciones_desde
from ..dominio.permisos import puede_asignar_estado
from ..models import (Archivo, ComisionBanco, ComisionBancoAplicacion, DetalleConfiguracion, Feriado, Historial, Solicitante,
                      SolicitudTramite, SolicitudTramiteDetalle, UnidadOrganizativa, UnidadTramite)
from ..utils import archivos as adjuntos
from ..utils.bloqueo import bloquear
from ..utils.errores import ErrorApp
from ..utils.fechas import texto as fecha_texto
from ..utils.validacion import es_correo, texto
from ..utils.vigencia import calcular_vigencia
from . import catalogo, notificaciones, panel

TIPOS_SOLICITANTE_VALIDOS = (1, 2, 3)
BLOQUEO_REGISTRO = 'tupa_registro'
BLOQUEO_PAGO = 'tupa_pago'
MENSAJE_NO_ENCONTRADO = 'No encontramos un expediente con ese código y DNI.'

DESCRIPCIONES = {
    ESTADOS.EN_PROCESO: 'Expediente recibido. Requisitos en revisión por la dependencia responsable.',
    ESTADOS.PAGADO: 'Pago validado por Tesorería/Caja UNSAAC.',
    ESTADOS.PAGADO_SIN_ADJUNTO: 'Pago validado por Tesorería/Caja UNSAAC. El expediente no tiene documentos adjuntos.',
    ESTADOS.CERRADO: 'Procedimiento concluido.',
}

# ------------------------------------------------------------- validación


def validar_nombre(valor, etiqueta, obligatorio=True):
    limpio = texto(valor)
    if not limpio:
        if obligatorio:
            raise ErrorApp(400, f'{etiqueta}: dato obligatorio.')
        return ''
    if len(limpio) > 30:
        raise ErrorApp(400, f'{etiqueta}: máximo 30 caracteres.')
    if not re.fullmatch(r"[^\W\d_](?:[^\W\d_]|[ .'’-])*", limpio):
        raise ErrorApp(400, f'{etiqueta}: solo se permiten letras, espacios, guiones y apóstrofos.')
    return limpio


def validar_dni(valor):
    dni = texto(valor)
    if not re.fullmatch(r'\d{8}', dni):
        raise ErrorApp(400, 'El DNI debe tener 8 dígitos.')
    return dni


def validar_voucher(valor):
    voucher = texto(valor).upper()
    if voucher and not re.fullmatch(r'[A-Z0-9-]{4,10}', voucher):
        raise ErrorApp(400, 'El número de voucher debe tener de 4 a 10 letras o números.')
    return voucher


def validar_contacto(datos):
    codigo, correo, telefono = texto(datos.get('codigoAlumno')), texto(datos.get('correo')), texto(datos.get('telefono'))
    if codigo and not re.fullmatch(r'[A-Za-z0-9-]{1,15}', codigo):
        raise ErrorApp(400, 'El código de estudiante no es válido.')
    if correo and (len(correo) > 100 or not es_correo(correo)):
        raise ErrorApp(400, 'El correo electrónico no es válido.')
    if telefono and not re.fullmatch(r'\+?[\d ]{6,15}', telefono):
        raise ErrorApp(400, 'El teléfono no es válido.')
    return codigo, correo, telefono

# ------------------------------------------------------------- consultas


# Las listas no cargan el contenido de los archivos, solo sus datos.
ARCHIVOS_SIN_CONTENIDO = Prefetch('archivos', queryset=Archivo.objects.defer('contenido'))


def _primer_detalle():
    return SolicitudTramiteDetalle.objects.filter(solicitud=OuterRef('pk')).order_by('id')


def con_datos():
    """Agrega a cada expediente su monto, su trámite y su oficina.

    Un trámite puede atenderse en más de una sede; para mostrar y contar se usa
    siempre la misma (la de menor id del primer detalle)."""
    monto = (SolicitudTramiteDetalle.objects.filter(solicitud=OuterRef('pk')).values('solicitud')
             .annotate(total=Sum('monto')).values('total'))
    unidad = (UnidadTramite.objects.filter(tramite__detalles__solicitud=OuterRef('pk'))
              .order_by('tramite__detalles__id', 'unidad_id').values('unidad_id')[:1])
    return (SolicitudTramite.objects.select_related('solicitante')
            .annotate(monto_total=Coalesce(Subquery(monto), Value(Decimal('0'))),
                      unidad_id=Subquery(unidad),
                      codigo_tramite=Subquery(_primer_detalle().values('tramite_id')[:1])))


def _nombres_oficinas():
    return dict(UnidadOrganizativa.objects.values_list('id', 'nombre'))


def mapear(s, oficinas=None):
    oficinas = oficinas if oficinas is not None else _nombres_oficinas()
    detalles = sorted(s.detalles.all(), key=lambda d: d.id)
    archivos = sorted(s.archivos.all(), key=lambda a: a.id)
    sol = s.solicitante
    return {
        'internalId': s.id,
        'id': s.codigo,
        'numeroTramite': s.numero,
        'status': s.estado,
        'fechaPeticion': fecha_texto(s.fecha_peticion),
        'fechaRegistro': fecha_texto(s.fecha_registro),
        'voucher': s.voucher or '',
        'files': [{'nombreOriginal': a.nombre_original, 'archivo': a.archivo, 'mime': a.mime,
                   'fecha': fecha_texto(a.fecha), 'disponible': True} for a in archivos],
        'fechaPago': fecha_texto(s.fecha_pago),
        'numeroRecibo': s.recibo_caja,
        'dni': sol.numero_documento,
        'codigoAlumno': s.codigo_alumno_contacto or sol.codigo_alumno or '',
        'nombres': sol.nombres,
        'apellidoPaterno': sol.apellido_paterno,
        'apellidoMaterno': sol.apellido_materno,
        'email': s.correo_contacto or sol.correo or '',
        'phone': s.telefono_contacto or sol.telefono or '',
        'procedureCode': s.codigo_tramite,
        'procedureName': '; '.join(d.descripcion or '' for d in detalles) or None,
        'monto': float(s.monto_total or 0),
        'office': oficinas.get(s.unidad_id) or 'OFICINA POR ASIGNAR',
    }


def obtener(**filtro):
    s = con_datos().prefetch_related('detalles', ARCHIVOS_SIN_CONTENIDO).filter(**filtro).first()
    return mapear(s) if s else None


def vista_publica(solicitud):
    """Lo único que se muestra sin iniciar sesión. Nunca incluye DNI, correo,
    teléfono, voucher ni archivos."""
    claves = ('id', 'numeroTramite', 'status', 'fechaRegistro', 'procedureCode', 'procedureName', 'monto', 'office')
    vista = {c: solicitud[c] for c in claves}
    vista['pagoRegistrado'] = bool(solicitud['voucher'])
    return vista


def vista_panel(solicitud, usuario):
    return {**solicitud, 'transiciones': [e for e in transiciones_desde(solicitud['status'], solicitud['monto'])
                                          if puede_asignar_estado(usuario['perfil'], e)]}


def por_codigo_y_dni(codigo, dni):
    return obtener(codigo=codigo, solicitante__numero_documento=dni)


def id_por_codigo(codigo):
    return SolicitudTramite.objects.filter(codigo=codigo).values_list('id', flat=True).first()


def filtrar(consulta, estado='', office_id='', search='', desde=None, hasta=None):
    """Condiciones compartidas por la bandeja y los reportes. `office_id = '0'`
    filtra los expedientes sin oficina; `desde` y `hasta` son fechas de registro, incluidas."""
    if estado:
        consulta = consulta.filter(estado=estado)
    if office_id == '0':
        consulta = consulta.filter(unidad_id__isnull=True)
    elif office_id:
        consulta = consulta.filter(unidad_id=int(office_id) if office_id.isdigit() else -1)
    if search:
        consulta = consulta.annotate(nombre_completo=Concat('solicitante__nombres', Value(' '), 'solicitante__apellido_paterno',
                                                            Value(' '), Coalesce('solicitante__apellido_materno', Value(''))))
        consulta = consulta.filter(Q(codigo__icontains=search) | Q(solicitante__numero_documento__icontains=search)
                                   | Q(nombre_completo__icontains=search) | Q(detalles__descripcion__icontains=search)).distinct()
    if desde:
        consulta = consulta.filter(fecha_registro__date__gte=desde)
    if hasta:
        consulta = consulta.filter(fecha_registro__date__lte=hasta)
    return consulta


def listar(pagina=1, por_pagina=20, **filtros):
    """`por_pagina = None` los trae todos."""
    consulta = filtrar(con_datos(), **filtros)
    total = consulta.count()
    consulta = consulta.order_by('-fecha_registro', '-id').prefetch_related('detalles', ARCHIVOS_SIN_CONTENIDO)
    if por_pagina:
        inicio = (pagina - 1) * por_pagina
        consulta = consulta[inicio:inicio + por_pagina]
    oficinas = _nombres_oficinas()
    return [mapear(s, oficinas) for s in consulta], total


def bloquear_solicitud(id_interno):
    """Bloquea la fila hasta terminar la transacción: los demás operadores esperan."""
    s = SolicitudTramite.objects.select_for_update().get(id=id_interno)
    monto = SolicitudTramiteDetalle.objects.filter(solicitud_id=id_interno).aggregate(t=Sum('monto'))['t'] or Decimal('0')
    tiene = Archivo.objects.filter(solicitud_id=id_interno).defer('contenido').exists() or bool(s.comprobante_anterior)
    return s, {'estado': s.estado, 'voucher': s.voucher or '', 'pagado': bool(s.fecha_pago), 'monto': monto, 'tiene_archivos': tiene}


def voucher_en_uso(voucher, excepto=0):
    """Un voucher de un expediente anulado puede volver a usarse."""
    return (SolicitudTramite.objects.filter(voucher=voucher).exclude(estado=ESTADOS.ANULADO).exclude(id=excepto or 0).exists())


def exigir_voucher_libre(voucher, excepto=0):
    if voucher and voucher_en_uso(voucher, excepto):
        raise ErrorApp(409, 'Ese número de voucher ya está registrado en otro expediente.')


def guardar_archivos(id_interno, registros):
    if not registros:
        return
    ahora = timezone.now()
    Archivo.objects.bulk_create([Archivo(solicitud_id=id_interno, nombre_original=r['nombre_original'], archivo=r['archivo'],
                                         mime=r['mime'], tamanio=r['tamanio'], contenido=r['contenido'], fecha=ahora) for r in registros])
    SolicitudTramite.objects.filter(id=id_interno).update(fecha_subido_archivo=ahora)


def agregar_historial(id_interno, estado, descripcion, usuario=None):
    Historial.objects.create(solicitud_id=id_interno, estado=estado, descripcion=(descripcion or '')[:500] or None,
                             usuario=usuario, fecha=timezone.now())


def codigo_publico(id_interno):
    """Código de 6 caracteres que no revela cuántos expedientes hay."""
    numero, digitos = id_interno * 1667, '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    resultado = ''
    while numero:
        numero, resto = divmod(numero, 36)
        resultado = digitos[resto] + resultado
    return resultado.rjust(6, '0')


def _siguiente_numero(anio):
    base = anio * 1000000
    mayor = (SolicitudTramite.objects.filter(numero__gte=base, numero__lte=base + 999999)
             .aggregate(m=Max('numero'))['m'])
    return (mayor or base) + 1


def _en_lima(fecha_sin_zona):
    return timezone.make_aware(fecha_sin_zona, timezone.get_current_timezone())

# ------------------------------------------------------------- operaciones públicas


def crear(datos, request):
    """Con SOLICITUD_REQUIERE_CUENTA, solo registra quien inició sesión; los datos
    personales salen de su cuenta y el expediente queda en "Mis trámites"."""
    from . import cuentas  # noqa: PLC0415 - evita importación circular
    cuenta = cuentas.cuenta_de(request, obligatoria=settings.SOLICITUD_REQUIERE_CUENTA)
    if cuenta:
        datos = {**{k: datos.get(k) for k in datos}, 'dni': cuenta.dni, 'nombres': cuenta.nombres,
                 'apellidoPaterno': cuenta.apellido_paterno, 'apellidoMaterno': cuenta.apellido_materno or '',
                 'codigoAlumno': datos.get('codigoAlumno') or cuenta.codigo_alumno or '',
                 'correo': datos.get('correo') or cuenta.correo, 'telefono': datos.get('telefono') or cuenta.telefono or ''}
    dni = validar_dni(datos.get('dni'))
    nombres = validar_nombre(datos.get('nombres'), 'Nombres')
    paterno = validar_nombre(datos.get('apellidoPaterno'), 'Apellido paterno')
    materno = validar_nombre(datos.get('apellidoMaterno'), 'Apellido materno', False)
    codigo_alumno, correo, telefono = validar_contacto(datos)
    voucher = validar_voucher(datos.get('voucher'))
    codigo_tramite = texto(datos.get('procedureCode'))
    if not codigo_tramite:
        raise ErrorApp(400, 'Debes seleccionar un trámite del catálogo.')
    try:
        tipo = int(datos.get('tipoSolicitante') or 1)
    except (TypeError, ValueError):
        tipo = 0
    if tipo not in TIPOS_SOLICITANTE_VALIDOS:
        raise ErrorApp(400, 'Tipo de solicitante inválido.')

    tramite = catalogo.obtener(codigo_tramite)
    if not tramite:
        raise ErrorApp(404, 'El trámite seleccionado no existe en el catálogo.')
    monto = catalogo.monto_vigente(codigo_tramite)
    if not monto:
        raise ErrorApp(409, 'El trámite seleccionado no tiene un monto vigente configurado.')

    registros = adjuntos.recibir(request, 5)
    # Solicitante, solicitud, archivos e historial se guardan juntos o no se guardan.
    with transaction.atomic():
        bloquear(BLOQUEO_REGISTRO)
        exigir_voucher_libre(voucher)
        Solicitante.objects.get_or_create(codigo=dni, defaults={
            'numero_documento': dni, 'codigo_alumno': codigo_alumno or None, 'nombres': nombres, 'apellido_paterno': paterno,
            'apellido_materno': materno or None, 'correo': correo or None, 'telefono': telefono or None})
        ahora = timezone.now()
        local = timezone.localtime(ahora)
        feriados = set(Feriado.objects.filter(fecha__gte=local.date()).values_list('fecha', flat=True))
        inicio, fin = calcular_vigencia(local.replace(tzinfo=None), feriados)
        # El contacto se guarda en la solicitud: quien registre otra con el mismo
        # DNI no puede cambiar los datos de las anteriores.
        s = SolicitudTramite.objects.create(
            solicitante_id=dni, tipo_solicitante=DetalleConfiguracion.objects.get(id=tipo), fecha_peticion=ahora,
            fecha_registro=ahora, estado=ESTADO_INICIAL, inicio_vigencia=_en_lima(inicio), fin_vigencia=_en_lima(fin),
            voucher=voucher or None, fecha_transaccion=ahora if voucher else None, codigo_alumno_contacto=codigo_alumno or None,
            correo_contacto=correo or None, telefono_contacto=telefono or None, cuenta=cuenta)
        s.codigo = codigo_publico(s.id)
        s.numero = _siguiente_numero(local.year)
        s.save(update_fields=['codigo', 'numero'])

        comision = ComisionBanco.objects.filter(fecha_fin__isnull=True).order_by('-id').first()
        if comision:
            ComisionBancoAplicacion.objects.create(solicitud=s, comision=comision, descripcion='COMISIÓN POR OPERACIÓN BANCARIA',
                                                   monto=comision.monto, codigo_especifica=comision.codigo_especifica)
        SolicitudTramiteDetalle.objects.create(solicitud=s, tramite_id=codigo_tramite, monto_tramite=monto, cantidad=1,
                                               descripcion=tramite['denominacion'], monto=monto.monto)
        guardar_archivos(s.id, registros)
        agregar_historial(s.id, ESTADO_INICIAL, f'Trámite ingresado mediante portal web. {len(registros)} documento(s) '
                                                f'adjunto(s). Monto: S/ {monto.monto:.2f}.')
        notificaciones.encolar(s.id, ESTADO_INICIAL)
    return vista_publica(obtener(id=s.id))


def registrar_pago(codigo, datos, request):
    dni = validar_dni(datos.get('dni'))
    voucher = validar_voucher(datos.get('voucher'))
    if not voucher:
        raise ErrorApp(400, 'Ingresa el número de voucher.')
    solicitud = por_codigo_y_dni(texto(codigo), dni)
    if not solicitud:
        raise ErrorApp(404, MENSAJE_NO_ENCONTRADO)
    if solicitud['monto'] == 0:
        raise ErrorApp(409, 'Este trámite es gratuito; no requiere pago.')

    registros = adjuntos.recibir(request, 2)
    # Mismo bloqueo que el registro: así dos personas no usan el mismo voucher a la vez.
    with transaction.atomic():
        bloquear(BLOQUEO_REGISTRO)
        s, actual = bloquear_solicitud(solicitud['internalId'])
        if actual['estado'] not in (ESTADOS.SOLICITADO, ESTADOS.EN_PROCESO, ESTADOS.OBSERVADO):
            raise ErrorApp(409, f"El expediente está en estado {actual['estado']} y ya no admite registrar un pago.")
        if actual['voucher']:
            raise ErrorApp(409, 'Este expediente ya tiene un voucher registrado. Para corregirlo, acude a la oficina.')
        exigir_voucher_libre(voucher)
        s.voucher, s.fecha_transaccion = voucher, timezone.now()
        s.save(update_fields=['voucher', 'fecha_transaccion'])
        guardar_archivos(s.id, registros)
        agregar_historial(s.id, actual['estado'], 'El solicitante registró su comprobante de pago. Pendiente de validación.')
    return vista_publica(obtener(id=solicitud['internalId']))


def subsanar(codigo, datos, request):
    """El solicitante responde a una observación con archivos, una explicación
    o, si el pago aún no está validado, un voucher corregido."""
    dni = validar_dni(datos.get('dni'))
    voucher = validar_voucher(datos.get('voucher'))
    comentario = texto(datos.get('comentario'))
    if len(comentario) > 400:
        raise ErrorApp(400, 'La explicación admite 400 caracteres como máximo.')
    if not comentario and not voucher and not request.FILES.getlist('files'):
        raise ErrorApp(400, 'Adjunta un archivo, corrige el voucher o escribe una explicación.')
    solicitud = por_codigo_y_dni(texto(codigo), dni)
    if not solicitud:
        raise ErrorApp(404, MENSAJE_NO_ENCONTRADO)

    registros = adjuntos.recibir(request, 5)
    with transaction.atomic():
        bloquear(BLOQUEO_REGISTRO)
        s, actual = bloquear_solicitud(solicitud['internalId'])
        if actual['estado'] != ESTADOS.OBSERVADO:
            raise ErrorApp(409, f"El expediente está en estado {actual['estado']}; no tiene observaciones por subsanar.")
        if voucher:
            if actual['pagado']:
                raise ErrorApp(409, 'El pago ya fue validado; no se puede cambiar el voucher.')
            if actual['monto'] == 0:
                raise ErrorApp(409, 'Este trámite es gratuito; no requiere voucher.')
            exigir_voucher_libre(voucher, s.id)
            s.voucher, s.fecha_transaccion = voucher, timezone.now()
            s.save(update_fields=['voucher', 'fecha_transaccion'])
        guardar_archivos(s.id, registros)
        estado = estado_tras_subsanar(actual['pagado'], actual['tiene_archivos'] or bool(registros))
        SolicitudTramite.objects.filter(id=s.id).update(estado=estado)
        resumen = (f"Observación subsanada por el solicitante. {len(registros)} archivo(s) nuevo(s)"
                   f"{'; voucher corregido' if voucher else ''}.")
        agregar_historial(s.id, estado, f'{resumen} {comentario}' if comentario else resumen)
        notificaciones.encolar(s.id, estado, 'Recibimos tu subsanación; la oficina la revisará.')
    return vista_publica(obtener(id=solicitud['internalId']))


def historial_publico(id_interno):
    return [{'status': h.estado, 'descripcion': h.descripcion, 'fecha': fecha_texto(h.fecha)}
            for h in Historial.objects.filter(solicitud_id=id_interno).order_by('-fecha', '-id')]


def rastrear(codigo, dni):
    """Exige código y DNI juntos: el DNI solo no basta para ver un expediente."""
    codigo = texto(codigo)
    if not codigo:
        raise ErrorApp(400, 'Ingresa el código de trámite.')
    solicitud = por_codigo_y_dni(codigo, validar_dni(dni))
    if not solicitud:
        raise ErrorApp(404, MENSAJE_NO_ENCONTRADO)
    return {**vista_publica(solicitud), 'history': historial_publico(solicitud['internalId'])}

# ------------------------------------------------------------- panel


def entero(valor, defecto):
    try:
        return int(float(valor))
    except (TypeError, ValueError):
        return defecto


def listar_bandeja(filtros, usuario):
    pagina = max(1, entero(filtros.get('pagina'), 1))
    por_pagina = min(100, max(1, entero(filtros.get('porPagina'), 20) or 20))
    filas, total = listar(pagina, por_pagina, estado=texto(filtros.get('estado')), office_id=texto(filtros.get('officeId')),
                          search=texto(filtros.get('search')))
    return {'resultados': [vista_panel(f, usuario) for f in filas], 'total': total, 'pagina': pagina, 'porPagina': por_pagina,
            'paginas': max(1, -(-total // por_pagina))}


def _siguiente_recibo(anio):
    numeros = SolicitudTramite.objects.filter(recibo_caja__startswith=f'{anio}-').values_list('recibo_caja', flat=True)
    mayor = max((int(n[5:]) for n in numeros if n[5:].isdigit()), default=0)
    return f'{anio}-{mayor + 1:07d}'


def cambiar_estado(codigo, datos, usuario):
    """Aplica una transición del autómata. `estadoEsperado` es el estado que la
    persona veía en pantalla: si otro operador ya lo cambió, se rechaza."""
    estado, esperado = datos.get('estado'), datos.get('estadoEsperado')
    if estado not in ESTADOS_SOLICITABLES:
        raise ErrorApp(400, f"Estado inválido. Debe ser uno de: {', '.join(ESTADOS_SOLICITABLES)}.")
    if not puede_asignar_estado(usuario['perfil'], estado):
        raise ErrorApp(403, f"Tu perfil ({usuario['perfil']}) no puede marcar un expediente como {estado}.")
    motivo = texto(datos.get('observacion'))
    if len(motivo) > 500:
        raise ErrorApp(400, 'La observación admite 500 caracteres como máximo.')
    if estado in (ESTADOS.ANULADO, ESTADOS.OBSERVADO) and not motivo:
        raise ErrorApp(400, f"Escribe el motivo para {'anular' if estado == ESTADOS.ANULADO else 'observar'} el expediente.")
    id_interno = id_por_codigo(texto(codigo))
    if not id_interno:
        raise ErrorApp(404, 'No se encontró el expediente.')

    with transaction.atomic():
        if estado == ESTADOS.PAGADO:
            bloquear(BLOQUEO_PAGO)
        s, actual = bloquear_solicitud(id_interno)
        if esperado and esperado != actual['estado']:
            raise ErrorApp(409, f"Otra persona ya cambió este expediente a {actual['estado']}. Actualiza la bandeja.")
        if estado not in transiciones_desde(actual['estado'], actual['monto']):
            raise ErrorApp(409, f"No se puede pasar de {actual['estado']} a {estado}.")

        levantada = actual['estado'] == ESTADOS.OBSERVADO and estado == ESTADOS.EN_PROCESO
        final = estado
        if estado == ESTADOS.PAGADO:
            if not actual['voucher']:
                raise ErrorApp(409, 'El expediente no tiene voucher registrado; no se puede validar el pago.')
            if not actual['tiene_archivos']:
                final = ESTADOS.PAGADO_SIN_ADJUNTO
            s.estado, s.fecha_pago = final, timezone.now()
            s.recibo_caja = s.recibo_caja or _siguiente_recibo(timezone.localtime().year)
            s.save(update_fields=['estado', 'fecha_pago', 'recibo_caja'])
        else:
            if levantada:
                final = estado_tras_subsanar(actual['pagado'], actual['tiene_archivos'])
            SolicitudTramite.objects.filter(id=id_interno).update(estado=final)

        # El historial guarda el estado que realmente quedó en la base.
        descripcion = motivo or ('La oficina levantó la observación.' if levantada else DESCRIPCIONES.get(final))
        agregar_historial(id_interno, final, descripcion, usuario['cidtusuario'])
        notificaciones.encolar(id_interno, final, motivo)
    return vista_panel(obtener(id=id_interno), usuario)


def historial_interno(codigo):
    """Con el nombre de quien hizo cada cambio; solo para el panel."""
    id_interno = id_por_codigo(texto(codigo))
    if not id_interno:
        raise ErrorApp(404, 'No se encontró el expediente.')
    return [{'status': h.estado, 'descripcion': h.descripcion, 'fecha': fecha_texto(h.fecha), 'usuario': h.usuario or 'Solicitante'}
            for h in Historial.objects.filter(solicitud_id=id_interno).order_by('-fecha', '-id')]


def obtener_archivo(codigo, nombre):
    archivo = Archivo.objects.filter(solicitud__codigo=texto(codigo), archivo=texto(nombre)).first()
    if not archivo:
        raise ErrorApp(404, 'No se encontró el archivo.')
    return archivo


def estadisticas():
    conteo = Counter(SolicitudTramite.objects.values_list('estado', flat=True))
    unidades = Counter(con_datos().values_list('unidad_id', flat=True))
    oficinas = _nombres_oficinas()
    # Cada expediente se cuenta una sola vez: la suma coincide con el total.
    por_oficina = sorted(({'office': oficinas.get(u, 'SIN ASIGNAR') if u else 'SIN ASIGNAR', 'total': n}
                          for u, n in unidades.items()), key=lambda f: -f['total'])
    return {
        'total': sum(conteo.values()),
        'solicitado': conteo[ESTADOS.SOLICITADO],
        'enProceso': conteo[ESTADOS.EN_PROCESO],
        'pagado': conteo[ESTADOS.PAGADO] + conteo[ESTADOS.PAGADO_SIN_ADJUNTO],
        'cerrado': conteo[ESTADOS.CERRADO],
        'anulado': conteo[ESTADOS.ANULADO],
        'observado': conteo[ESTADOS.OBSERVADO],
        'porOficina': por_oficina,
        'topTramites': _top_tramites(),
        **panel.resumen(),
    }


def _top_tramites(limite=5):
    filas = (SolicitudTramiteDetalle.objects.values('descripcion').annotate(total=Count('solicitud', distinct=True))
             .order_by('-total', 'descripcion')[:limite])
    return [{'nombre': f['descripcion'] or 'Sin nombre', 'total': f['total']} for f in filas]

