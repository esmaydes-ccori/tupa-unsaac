"""Modelo de datos. Las tablas conservan los nombres del esquema oficial del
sistema de trámites (tcatalogotramite, tsolicitudtramite, ...), de modo que el
diagrama de la base sigue siendo el mismo.
"""
from django.db import models

from .dominio.estados import ESTADOS

ESTADOS_EXPEDIENTE = [(e, e) for e in ESTADOS.todos()]
ESTADOS_AVISO = [(e, e) for e in ('PENDIENTE', 'ENVIANDO', 'ENVIADA', 'FALLIDA', 'OMITIDA')]


class Configuracion(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtconfiguracion')
    descripcion = models.CharField(max_length=100, null=True, db_column='cdescripcion')

    class Meta:
        db_table = 'tconfiguracion'


class DetalleConfiguracion(models.Model):
    """Tipos de solicitante: 1 estudiante, 2 general, 3 administrativo."""
    id = models.AutoField(primary_key=True, db_column='nidtdetalleconfiguracion')
    configuracion = models.ForeignKey(Configuracion, models.PROTECT, null=True, db_column='nidtconfiguracion')
    descripcion = models.CharField(max_length=200, null=True, db_column='cdescripciondetalleconfiguracion')

    class Meta:
        db_table = 'tdetalleconfiguracion'


class Perfil(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtperfil')
    descripcion = models.CharField(max_length=100, db_column='cdescripcionperfil')

    class Meta:
        db_table = 'tperfil'


class Usuario(models.Model):
    id = models.CharField(max_length=10, primary_key=True, db_column='cidtusuario')
    tipo = models.ForeignKey(DetalleConfiguracion, models.PROTECT, null=True, db_column='nidttipousuario')
    dni = models.CharField(max_length=10, null=True, db_column='cdni')
    codigo = models.CharField(max_length=20, null=True, db_column='ccodigo')
    nombres = models.CharField(max_length=45, null=True, db_column='cnombres')
    paterno = models.CharField(max_length=45, null=True, db_column='cpaterno')
    materno = models.CharField(max_length=45, null=True, db_column='cmaterno')
    correo = models.CharField(max_length=45, null=True, db_column='ccorreo')
    fecha_nacimiento = models.DateTimeField(null=True, db_column='dfechanacimiento')
    telefono = models.CharField(max_length=20, null=True, db_column='ctelefono')

    class Meta:
        db_table = 'tusuario'


class Login(models.Model):
    """Cuenta del panel. La vigencia la marcan fecha_inicio y fecha_fin."""
    login = models.CharField(max_length=20, primary_key=True, db_column='clogin')
    usuario = models.ForeignKey(Usuario, models.PROTECT, db_column='cidtusuario')
    perfil = models.ForeignKey(Perfil, models.PROTECT, db_column='nidtperfil')
    fecha_inicio = models.DateTimeField(null=True, db_column='dfechainicio')
    fecha_fin = models.DateTimeField(null=True, db_column='dfechafin')
    contrasenia = models.CharField(max_length=200, null=True, db_column='ccontrasenia')

    class Meta:
        db_table = 'tlogin'


class Feriado(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtferidado')
    fecha = models.DateField(unique=True, db_column='dfecha')
    descripcion = models.CharField(max_length=100, null=True, db_column='cdescripcion')
    recurrente = models.BooleanField(default=False, db_column='brecurrente')

    class Meta:
        db_table = 'tferiado'


class UnidadOrganizativa(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtunidadorganizativa')
    nombre = models.CharField(max_length=250, db_column='cnombreunidadorganizativa')

    class Meta:
        db_table = 'tunidadorganizativa'


class CatalogoTramite(models.Model):
    codigo = models.CharField(max_length=20, primary_key=True, db_column='ccodigo')
    denominacion = models.CharField(max_length=200, db_column='cdenominaciontramite')
    descripcion = models.CharField(max_length=2000, null=True, db_column='cdescripcion')
    codigo_banco = models.CharField(max_length=10, null=True, db_column='ccodigobanco')
    tiene_monto_fijo = models.BooleanField(default=True, db_column='btienemontofijo')
    activo = models.BooleanField(default=True, db_column='bactivo')

    class Meta:
        db_table = 'tcatalogotramite'


class MontoTramite(models.Model):
    """Historial de montos: el vigente es el que no tiene fecha_fin."""
    id = models.AutoField(primary_key=True, db_column='nidtmontotramite')
    tramite = models.ForeignKey(CatalogoTramite, models.PROTECT, related_name='montos', db_column='ccodigo')
    monto = models.DecimalField(max_digits=10, decimal_places=2, db_column='nmonto')
    concepto = models.CharField(max_length=300, null=True, db_column='cdescripcionpago')
    fecha_inicio = models.DateTimeField(null=True, db_column='dfechainicio')
    fecha_fin = models.DateTimeField(null=True, db_column='dfechafin')

    class Meta:
        db_table = 'tmontotramite'


class RequisitoTramite(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtrequisitotramite')
    tramite = models.ForeignKey(CatalogoTramite, models.CASCADE, related_name='requisitos', db_column='ccodigo')
    descripcion = models.CharField(max_length=1000, db_column='cdescripcionrequisito')

    class Meta:
        db_table = 'trequisitotramite'


class UnidadTramite(models.Model):
    """Oficinas que atienden cada trámite."""
    tramite = models.ForeignKey(CatalogoTramite, models.CASCADE, related_name='unidades', db_column='ccodigo')
    unidad = models.ForeignKey(UnidadOrganizativa, models.PROTECT, related_name='tramites', db_column='nidtunidadorganizativa')

    class Meta:
        db_table = 'tunidadtramite'
        constraints = [models.UniqueConstraint(fields=['tramite', 'unidad'], name='uk_tunidadtramite')]


class ComisionBanco(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtcomisionbanco')
    fecha_inicio = models.DateTimeField(null=True, db_column='dfechainicio')
    fecha_fin = models.DateTimeField(null=True, db_column='dfechafin')
    monto = models.DecimalField(max_digits=10, decimal_places=2, db_column='nmonto')
    codigo_especifica = models.CharField(max_length=20, null=True, db_column='ccodigoespecifica')

    class Meta:
        db_table = 'tcomisionbanco'


class Solicitante(models.Model):
    codigo = models.CharField(max_length=11, primary_key=True, db_column='ccodigosolicitante')
    numero_documento = models.CharField(max_length=11, db_column='cnumerodocumento')
    codigo_alumno = models.CharField(max_length=15, null=True, db_column='ccodigoalumno')
    nombres = models.CharField(max_length=30, db_column='cnombres')
    apellido_paterno = models.CharField(max_length=30, db_column='capellidopaterno')
    apellido_materno = models.CharField(max_length=30, null=True, db_column='capellidomaterno')
    correo = models.CharField(max_length=100, null=True, db_column='ccorreo')
    telefono = models.CharField(max_length=20, null=True, db_column='ctelefono')

    class Meta:
        db_table = 'tsolicitante'


class CuentaSolicitante(models.Model):
    """Cuenta del estudiante o del administrado, con correo institucional.
    El DNI no es único: la cuenta solo ve los trámites que registró ella misma."""
    id = models.AutoField(primary_key=True, db_column='nidtcuentasolicitante')
    correo = models.CharField(max_length=100, unique=True, db_column='ccorreo')
    contrasenia = models.CharField(max_length=100, db_column='ccontrasenia')
    dni = models.CharField(max_length=8, db_column='cdni')
    nombres = models.CharField(max_length=30, db_column='cnombres')
    apellido_paterno = models.CharField(max_length=30, db_column='capellidopaterno')
    apellido_materno = models.CharField(max_length=30, null=True, db_column='capellidomaterno')
    codigo_alumno = models.CharField(max_length=15, null=True, db_column='ccodigoalumno')
    telefono = models.CharField(max_length=20, null=True, db_column='ctelefono')
    activo = models.BooleanField(default=True, db_column='bactivo')
    fecha_registro = models.DateTimeField(db_column='dfecharegistro')
    ultimo_acceso = models.DateTimeField(null=True, db_column='dultimoacceso')
    token_recuperacion = models.CharField(max_length=64, null=True, db_column='ctokenrecuperacion')
    token_vence = models.DateTimeField(null=True, db_column='dtokenvence')

    class Meta:
        db_table = 'tcuentasolicitante'


class SolicitudTramite(models.Model):
    """Expediente. `codigo` es el código público que se entrega al solicitante."""
    id = models.BigAutoField(primary_key=True, db_column='nidtsolicitudtramite')
    solicitante = models.ForeignKey(Solicitante, models.PROTECT, related_name='solicitudes', db_column='ccodigosolicitante')
    tipo_solicitante = models.ForeignKey(DetalleConfiguracion, models.PROTECT, db_column='nidttiposolicitante')
    fecha_peticion = models.DateTimeField(db_column='dfechapeticion')
    fecha_registro = models.DateTimeField(db_column='dfecharegistro')
    comprobante_anterior = models.CharField(max_length=255, null=True, db_column='ccomprobantepath')
    voucher = models.CharField(max_length=10, null=True, db_column='cnumerotransaccion')
    fecha_transaccion = models.DateTimeField(null=True, db_column='dfechatransaccion')
    hora_transaccion = models.DateTimeField(null=True, db_column='dhoratransaccion')
    estado = models.CharField(max_length=30, choices=ESTADOS_EXPEDIENTE, default=ESTADOS.SOLICITADO, db_column='cestado')
    codigo = models.CharField(max_length=10, null=True, db_column='cidtsolicitudtramite')
    numero = models.IntegerField(null=True, db_column='nnumerotramite')
    inicio_vigencia = models.DateTimeField(null=True, db_column='dfechainiciovigencia')
    fin_vigencia = models.DateTimeField(null=True, db_column='dfechafinvigencia')
    fecha_subido_archivo = models.DateTimeField(null=True, db_column='dfechasubidoarchivo')
    fecha_pago = models.DateTimeField(null=True, db_column='dfechapago')
    recibo_caja = models.CharField(max_length=20, null=True, db_column='cnumerorecibocaja')
    codigo_alumno_contacto = models.CharField(max_length=15, null=True, db_column='ccodigoalumnocontacto')
    correo_contacto = models.CharField(max_length=100, null=True, db_column='ccorreocontacto')
    telefono_contacto = models.CharField(max_length=20, null=True, db_column='ctelefonocontacto')
    cuenta = models.ForeignKey(CuentaSolicitante, models.SET_NULL, null=True, related_name='solicitudes',
                               db_column='nidtcuentasolicitante')

    class Meta:
        db_table = 'tsolicitudtramite'
        indexes = [
            models.Index(fields=['codigo'], name='idx_tsolicitudtramite_codigo'),
            models.Index(fields=['voucher'], name='idx_tsolicitudtramite_voucher'),
        ]


class SolicitudTramiteDetalle(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtsolicitudtramitedetalle')
    solicitud = models.ForeignKey(SolicitudTramite, models.CASCADE, related_name='detalles', db_column='nidtsolicitudtramite')
    tramite = models.ForeignKey(CatalogoTramite, models.PROTECT, null=True, related_name='detalles', db_column='ccodigo')
    monto_tramite = models.ForeignKey(MontoTramite, models.PROTECT, null=True, db_column='nidtmontotramite')
    cantidad = models.IntegerField(default=1, db_column='ncantidad')
    descripcion = models.TextField(null=True, db_column='cdescripcion')
    monto = models.DecimalField(max_digits=10, decimal_places=2, db_column='nmontotramite')

    class Meta:
        db_table = 'tsolicitudtramitedetalle'


class ComisionBancoAplicacion(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtcomisionbancoaplicacion')
    solicitud = models.ForeignKey(SolicitudTramite, models.CASCADE, null=True, db_column='nidtsolicitudtramite')
    comision = models.ForeignKey(ComisionBanco, models.PROTECT, null=True, db_column='nidtcomisionbanco')
    descripcion = models.TextField(null=True, db_column='cdescripcion')
    monto = models.DecimalField(max_digits=10, decimal_places=2, null=True, db_column='nmontocomision')
    codigo_especifica = models.CharField(max_length=20, null=True, db_column='ccodigoespecifica')

    class Meta:
        db_table = 'tcomisionbancoaplicacion'


class Historial(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidthistorial')
    solicitud = models.ForeignKey(SolicitudTramite, models.CASCADE, related_name='historial', db_column='nidtsolicitudtramite')
    estado = models.CharField(max_length=30, db_column='cestado')
    descripcion = models.CharField(max_length=500, null=True, db_column='cdescripcion')
    usuario = models.CharField(max_length=10, null=True, db_column='cidtusuario')
    fecha = models.DateTimeField(db_column='dfecha')

    class Meta:
        db_table = 'tsolicitudtramitehistorial'


class Archivo(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtsolicitudarchivo')
    solicitud = models.ForeignKey(SolicitudTramite, models.CASCADE, related_name='archivos', db_column='nidtsolicitudtramite')
    nombre_original = models.CharField(max_length=255, db_column='cnombreoriginal')
    archivo = models.CharField(max_length=100, unique=True, db_column='carchivo')
    mime = models.CharField(max_length=50, db_column='cmime')
    tamanio = models.IntegerField(db_column='ntamanio')
    fecha = models.DateTimeField(db_column='dfecha')
    # El contenido se guarda en la base: así no depende del disco del servidor,
    # que en los planes gratuitos se borra al reiniciar.
    contenido = models.BinaryField(null=True, db_column='bcontenido')

    class Meta:
        db_table = 'tsolicitudarchivo'


class Notificacion(models.Model):
    """Cola de correos: se encola en la misma transacción del cambio."""
    id = models.AutoField(primary_key=True, db_column='nidtnotificacion')
    # Sin expediente cuando el correo es de la cuenta (por ejemplo, recuperar la contraseña).
    solicitud = models.ForeignKey(SolicitudTramite, models.CASCADE, null=True, db_column='nidtsolicitudtramite')
    destinatario = models.CharField(max_length=100, db_column='cdestinatario')
    estado_tramite = models.CharField(max_length=30, db_column='cestadotramite')
    asunto = models.CharField(max_length=200, db_column='casunto')
    mensaje = models.TextField(db_column='cmensaje')
    estado = models.CharField(max_length=10, choices=ESTADOS_AVISO, default='PENDIENTE', db_column='cestado')
    intentos = models.IntegerField(default=0, db_column='nintentos')
    error = models.CharField(max_length=300, null=True, db_column='cerror')
    fecha = models.DateTimeField(db_column='dfecha')
    proximo_intento = models.DateTimeField(db_column='dproximointento')
    fecha_envio = models.DateTimeField(null=True, db_column='dfechaenvio')

    class Meta:
        db_table = 'tnotificacion'
        indexes = [
            models.Index(fields=['estado', 'proximo_intento'], name='idx_tnotificacion_cola'),
            models.Index(fields=['destinatario', 'fecha'], name='idx_tnotificacion_destinatario'),
        ]


class Auditoria(models.Model):
    id = models.AutoField(primary_key=True, db_column='nidtauditoria')
    login = models.CharField(max_length=20, db_column='clogin')
    accion = models.CharField(max_length=20, db_column='caccion')
    entidad = models.CharField(max_length=20, db_column='centidad')
    identificador = models.CharField(max_length=50, db_column='cidentificador')
    detalle = models.TextField(null=True, db_column='cdetalle')
    fecha = models.DateTimeField(db_column='dfecha')

    class Meta:
        db_table = 'tauditoria'
        indexes = [models.Index(fields=['fecha'], name='idx_tauditoria_fecha')]
