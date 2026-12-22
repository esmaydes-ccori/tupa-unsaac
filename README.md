# Plataforma Web TUPA — UNSAAC

Plataforma para la gestión digital del **Texto Único de Procedimientos Administrativos (TUPA)** de la Universidad Nacional de San Antonio Abad del Cusco (UNSAAC): catálogo público de trámites, registro de solicitudes con adjuntos, seguimiento de expedientes, panel administrativo con autenticación y control de roles, y reportes en PDF, Excel y CSV.

Proyecto académico de la asignatura **Desarrollo de Software I** (Programa Académico de Ingeniería Informática y de Sistemas, UNSAAC). Semestre 2026-II.

**Autores:**

- Miguel Angel Moreano Villena (211859)
- Yeni Ruth Porroa Sivana (120893)
- Esmaydes Ccori Taco (221444)
- Yhasmin Graciela Ccansaya Corrales (230249)

**Código base:** proyecto de la asignatura del semestre 2026-I, reutilizado y ampliado con autorización del docente.

---

## Tabla de contenidos

- [¿Qué resuelve?](#qué-resuelve)
- [Características principales](#características-principales)
- [Arquitectura](#arquitectura)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Stack tecnológico](#stack-tecnológico)
- [Instalación local](#instalación-local)
- [Instalación con Docker](#instalación-con-docker)
- [Datos de demostración](#datos-de-demostración)
- [Variables de entorno](#variables-de-entorno)
- [Modelo de datos](#modelo-de-datos)
- [Referencia de la API](#referencia-de-la-api)
- [Autenticación y roles](#autenticación-y-roles)
- [Credenciales de demostración](#credenciales-de-demostración)
- [Pruebas](#pruebas)
- [Trabajo en equipo con GitHub](#trabajo-en-equipo-con-github)
- [Despliegue en la nube](#despliegue-en-la-nube)
- [Seguridad y privacidad](#seguridad-y-privacidad)

---

## ¿Qué resuelve?

Hoy, la gestión de trámites del TUPA en la UNSAAC depende de consultas presenciales para conocer requisitos y costos, de la verificación manual de comprobantes de pago y de que el solicitante pregunte en ventanilla en qué estado está su expediente. Esta plataforma digitaliza ese flujo de punta a punta:

1. El **solicitante** (estudiante, egresado o público externo) consulta el catálogo, registra su solicitud con los archivos requeridos, registra su pago y sigue su expediente. Para iniciar un trámite crea una cuenta con su correo `@unsaac.edu.pe`; el catálogo y el seguimiento no la necesitan.
2. La **oficina administrativa** (UTD, Caja, Tesorería, etc.) revisa las solicitudes, valida documentos y pagos y cambia el estado del expediente desde un panel con sesión.

## Características principales

**Cuenta del solicitante (RF-01 a RF-05 del primer entregable):**
- Registro con correo institucional `@unsaac.edu.pe` (no se verifica con un enlace) y contraseña de al menos 8 caracteres con letras y números.
- Inicio de sesión; la sesión se cierra tras 30 minutos sin uso, como la del personal.
- «Mi cuenta»: mis trámites con su estado, editar mis datos y cambiar la contraseña.
- Recuperación de la contraseña por correo con un enlace de un solo uso que vence en 30 minutos.
- Iniciar un trámite exige la sesión (`SOLICITUD_REQUIERE_CUENTA=1`): los datos personales salen de la cuenta y no se pueden cambiar en el formulario.

**Portal público (sin iniciar sesión):**
- Búsqueda y filtrado del catálogo por código, denominación u oficina.
- Ficha de cada trámite con requisitos, monto vigente y oficina.
- Registro de solicitud con archivos (PDF, JPG o PNG) y datos del solicitante.
- Registro del voucher sobre un expediente ya creado (no hay pasarela de pago: el cobro se hace por los canales oficiales).
- Seguimiento con código de trámite **y** DNI, con línea de tiempo de estados y sin mostrar datos personales.
- Subsanación de observaciones: el solicitante corrige su expediente sin registrar otro.
- Avisos por correo al registrar y en cada cambio de estado.

**Panel administrativo (con sesión):**
- Bandeja paginada, filtrable por oficina, estado y búsqueda libre.
- Cambio de estado según un autómata finito (ver [Estados del expediente](#estados-del-expediente)), con observación e historial.
- Mantenimiento (solo administrador): trámites con requisitos, oficinas y montos; oficinas; usuarios; correos; historial de cambios.
- Panel de indicadores por estado y por oficina.
- Reportes con filtros (fechas, oficina y estado) en pantalla, PDF, Excel y CSV: totales, ingresos validados y tiempos promedio.

## Arquitectura

Arquitectura cliente-servidor en tres capas. Un solo proceso Django sirve la API y la página:

```
┌────────────────────────────┐
│   Navegador                 │   Solicitante · Personal de la UNSAAC
└──────────────┬─────────────┘
               │ HTTPS / fetch (JSON, multipart)
┌──────────────▼─────────────┐
│  Presentación               │   public/ — HTML5 · CSS3 · JavaScript sin framework
└──────────────┬─────────────┘
               │ servida por el mismo proceso (WhiteNoise)
┌──────────────▼─────────────┐
│  Lógica de negocio          │   tramites/ — Python · Django · API REST bajo /api
│  urls → views → servicios   │
│  → modelos (ORM)            │
└──────────────┬─────────────┘
               │ psycopg
┌──────────────▼─────────────┐
│  Datos                      │   PostgreSQL — tablas del esquema oficial de trámites
└────────────────────────────┘
```

La aplicación `tramites/` se organiza así:

- **`urls.py`** — rutas de la API.
- **`views.py`** — reciben la petición, exigen sesión y permiso, y responden JSON; no contienen reglas de negocio.
- **`servicios/`** — reglas de negocio y validación: expedientes, catálogo, mantenimiento, correos, reportes y auditoría.
- **`models.py`** — modelo de datos con el ORM de Django; las migraciones crean las tablas.
- **`dominio/`** — autómata de estados del expediente y matriz de permisos.
- **`api.py`** y **`seguridad.py`** — sesión con JWT, límites de intentos, errores en JSON y cabeceras de seguridad.
- **`reportes/`** — generación del PDF (ReportLab), del Excel (openpyxl) y del CSV.
- **`management/commands/`** — preparación de la base, carga del catálogo, cuentas y datos ficticios.

El registro, el pago y cada cambio de estado se ejecutan en una transacción (`transaction.atomic`): solicitud, archivos, historial y aviso se guardan juntos o no se guarda nada.

### Estados del expediente

Definidos en `tramites/dominio/estados.py`. Toda transición que no figure aquí se rechaza con `409`.

| Desde | Puede pasar a |
|---|---|
| `SOLICITADO` | `EN PROCESO`, `PAGADO` (si tiene costo), `ANULADO` |
| `EN PROCESO` | `PAGADO` (si tiene costo), `OBSERVADO`, `CERRADO` (solo si es gratuito), `ANULADO` |
| `PAGADO` / `PAGADO SIN ADJUNTO` | `OBSERVADO`, `CERRADO`, `ANULADO` |
| `OBSERVADO` | `EN PROCESO`, o su estado de pago si ya estaba validado; `ANULADO` |
| `CERRADO`, `ANULADO` | — (estados finales) |

- Para pasar a `PAGADO` debe existir un voucher. Si el expediente no tiene archivos, el sistema lo deja en `PAGADO SIN ADJUNTO`.
- Para pasar a `OBSERVADO` o `ANULADO` se exige un motivo.
- De `OBSERVADO` se sale cuando el solicitante subsana (archivos, explicación o voucher corregido) o cuando la oficina levanta la observación.

### Notificaciones por correo

Cada aviso se guarda en `tnotificacion` dentro de la misma transacción que el cambio y se envía en cuanto esa transacción termina, por la API de Brevo (HTTPS) o por SMTP. Si el envío falla, se reintenta a los 2, 4, 8 y 16 minutos; tras 5 intentos queda como `FALLIDA` y el administrador puede reenviarlo desde Mantenimiento. `python manage.py enviar_correos` procesa la cola a mano o como tarea programada.

Sin `BREVO_API_KEY` ni `SMTP_HOST`, los avisos se registran como `OMITIDA` y no se envían. Las pruebas nunca envían correo real.

El correo para crear una nueva contraseña usa la misma cola (sin expediente). Sin correo configurado no llega: en la computadora de desarrollo el enlace se muestra en la consola del servidor. En Render, define `BREVO_API_KEY` y `MAIL_FROM` para que la recuperación funcione; el enlace usa `APP_URL` o, si falta, la dirección que Render asigna (`RENDER_EXTERNAL_URL`).

### Catálogo de trámites

`database/tupa_unsaac_2024.json` se extrajo del TUPA de la UNSAAC (Resolución N.° CU-520-2024-UNSAAC): 115 trámites con código, denominación, descripción, monto, oficina y requisitos.

- **Montos variables:** el sistema admite un monto por trámite. En Matrícula de Alumnos Regulares, Matrícula Especial y Certificado de Estudios se registró el primero de la escala; la escala completa figura en los requisitos o en la descripción.

### Reportes

- **Periodo:** filtra por fecha de registro; ambos días se incluyen.
- **Ingresos:** suma el monto de los expedientes con pago validado, sin los anulados ni la comisión bancaria.
- **Tiempos:** siempre indican su muestra. Los expedientes ingresados al sistema después de pagarse se excluyen.
- **Datos personales:** el PDF es un resumen sin ellos; Excel y CSV incluyen el detalle. Cada descarga queda en el historial de cambios.

### Concurrencia

- **Registro y pago:** un bloqueo con nombre de PostgreSQL (`pg_advisory_xact_lock`) pone en fila las operaciones que calculan un correlativo; así no se repiten números de expediente ni de recibo.
- **Cambio de estado:** la fila se bloquea (`select_for_update`) y se compara con el estado que veía el operador. Si otra persona ya lo cambió, responde `409`.
- **Correos:** la cola se toma con `SKIP LOCKED`, para que dos procesos no envíen el mismo aviso.

## Estructura del proyecto

```
├── manage.py
├── requirements.txt          dependencias de la aplicación
├── requirements-dev.txt      dependencias para las pruebas
├── tupa/                     configuración de Django (settings, urls, wsgi)
├── tramites/                 aplicación: modelos, servicios, vistas, reportes y pruebas
│   ├── dominio/              estados del expediente y permisos
│   ├── servicios/            reglas de negocio
│   ├── reportes/             PDF, Excel y CSV
│   ├── management/commands/  cargar_catalogo, crear_cuentas, crear_demo, preparar, ...
│   ├── migrations/           creación de tablas y datos de referencia
│   └── tests/                pruebas unitarias, de integración y en navegador
├── public/                   página web (HTML, CSS y JavaScript)
├── database/                 catálogo oficial del TUPA en JSON
├── Dockerfile, docker-compose.yml, docker-entrypoint.sh, render.yaml, railway.json
└── DESPLIEGUE.md, DESPLIEGUE_ALWAYSDATA.md, DESPLIEGUE_RAILWAY.md, PRUEBA_USUARIOS.md
```

## Stack tecnológico

| Componente | Tecnología |
|---|---|
| Interfaz | HTML5, CSS3 y JavaScript sin framework; íconos de Font Awesome |
| Aplicación | Python 3.12+ con Django 6 |
| Base de datos | PostgreSQL 16 o superior |
| Seguridad | JWT (PyJWT), bcrypt, cabeceras de seguridad, límites de intentos |
| Reportes | ReportLab (PDF) y openpyxl (Excel) |
| Correo | API de Brevo (HTTPS) o SMTP |
| Servidor | Gunicorn o uWSGI; WhiteNoise para la página |
| Pruebas | Pruebas de Django y Playwright (navegador) |
| Contenedores | Docker y Docker Compose |

## Instalación local

Requisitos: Python 3.12 o superior y PostgreSQL 16 o superior.

```bash
python -m venv .venv
.venv\Scripts\activate          # Windows  (en Linux o macOS: source .venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env          # Windows  (en Linux o macOS: cp .env.example .env)
```

Crea en PostgreSQL una base vacía (por ejemplo `tupa_unsaac`), completa en `.env` los datos de conexión y las contraseñas `SEED_ADMIN_PASSWORD` y `SEED_DEMO_PASSWORD`, y ejecuta:

```bash
python manage.py preparar --cuentas --demo
python manage.py runserver
```

Abre <http://localhost:8000>.

## Instalación con Docker

Completa en `.env` los valores `DB_PASSWORD`, `SEED_ADMIN_PASSWORD` y `SEED_DEMO_PASSWORD`, y pon `SEED_ON_START=true` y `DEMO_ON_START=true` para el primer arranque. Luego ejecuta:

```bash
docker compose up --build
```

Abre <http://localhost:8000>. Después del primer arranque, vuelve a poner esas dos variables en `false`.

## Datos de demostración

El repositorio no contiene datos de personas reales. `python manage.py crear_demo` llena una base sin expedientes con **320 expedientes ficticios** de las últimas ocho semanas:

- Los nombres son combinaciones al azar, los DNI empiezan en 990 y no hay correos ni teléfonos.
- Los recorridos respetan el autómata de estados, los días hábiles y los feriados.
- La página, el PDF y el Excel advierten que los datos son ficticios.

Para trabajar sin ellos, usa `python manage.py preparar --cuentas`.

## Variables de entorno

Se leen de `.env` (ver `.env.example`).

| Variable | Descripción | Por defecto |
|---|---|---|
| `ENTORNO` | `produccion` en el servidor | `desarrollo` |
| `SECRET_KEY` | Clave para firmar las sesiones; obligatoria en producción (32 caracteres o más) | — |
| `ALLOWED_HOSTS` | Direcciones permitidas, separadas por comas | todas |
| `TRUST_PROXY` | Proxies delante de la aplicación (1 en la nube) | `0` |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión a PostgreSQL | `127.0.0.1`, `5432`, `tupa_unsaac` |
| `SEED_ADMIN_PASSWORD`, `SEED_DEMO_PASSWORD` | Contraseñas de las cuentas de demostración | — |
| `BREVO_API_KEY`, `MAIL_FROM` | Envío de correo por HTTPS con Brevo | — |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | Envío de correo por SMTP | `587` |
| `APP_URL` | Dirección del sitio que aparece en los correos | — |
| `DATABASE_URL` | Conexión en una sola dirección (Neon, Render); reemplaza a las `DB_*` | — |
| `UPLOAD_DIR` | Carpeta de adjuntos antiguos guardados en disco | `uploads` |
| `MAX_UPLOAD_MB` | Tamaño máximo por archivo adjunto (MB) | `15` |
| `LIMITE_REGISTROS` | Trámites que se pueden registrar desde una misma red cada 15 minutos | `60` |
| `SESION_INACTIVIDAD_MIN` | Minutos sin uso tras los que se cierra la sesión del panel | `30` |
| `JWT_HORAS` | Duración máxima de la sesión del panel, aunque se use sin pausa | `8` |
| `SOLICITUD_REQUIERE_CUENTA` | `1`: iniciar un trámite exige iniciar sesión; `0`: la cuenta es opcional | `1` |
| `DOMINIO_CORREO_SOLICITANTE` | Dominio obligatorio del correo de las cuentas | `unsaac.edu.pe` |
| `RECUPERACION_MINUTOS` | Vigencia del enlace para crear una nueva contraseña | `30` |

## Modelo de datos

Las migraciones (`tramites/migrations/`) crean 21 tablas en tercera forma normal y cargan los datos de referencia (perfiles, tipos de solicitante, comisión bancaria y feriados). Las principales:

| Tabla | Descripción |
|---|---|
| `tcatalogotramite` | Catálogo oficial de trámites |
| `trequisitotramite` | Requisitos de cada trámite |
| `tmontotramite` | Historial de montos de cada trámite; el vigente no tiene fecha de fin |
| `tunidadorganizativa` | Oficinas responsables |
| `tunidadtramite` | Relación entre trámites y oficinas |
| `tsolicitante` | Datos del solicitante |
| `tcuentasolicitante` | Cuentas de los solicitantes: correo, hash de la contraseña, datos personales y huella del enlace de recuperación |
| `tsolicitudtramite` | Expedientes, con su estado y fechas de registro, pago y vigencia |
| `tsolicitudtramitedetalle` | Trámite solicitado y monto vigente al registrarse |
| `tsolicitudtramitehistorial` | Historial de cambios de estado, base del seguimiento |
| `tsolicitudarchivo` | Archivos adjuntos, una fila por archivo, con su contenido |
| `tnotificacion` | Cola e historial de correos (incluye los de recuperación de contraseña) |
| `tauditoria` | Quién cambió qué y cuándo en el mantenimiento |
| `tlogin`, `tusuario`, `tperfil` | Cuentas del panel, con su perfil y el hash de la contraseña |

## Referencia de la API

Prefijo base: `/api`.

| Método | Ruta | Sesión | Descripción |
|---|---|---|---|
| `GET` | `/salud` | No | Indica si la aplicación y la base responden |
| `GET` | `/catalogo` | No | Catálogo de trámites con requisitos y montos vigentes |
| `GET` | `/catalogo/<codigo>` | No | Detalle de un trámite |
| `GET` | `/unidades` | No | Oficinas |
| `POST` | `/solicitudes` | Solicitante* | Registra una solicitud (`multipart/form-data`, campo `files`, máx. 5 archivos) |
| `GET` | `/solicitudes/rastreo?codigo=&dni=` | No | Seguimiento público; exige ambos datos |
| `POST` | `/solicitudes/<codigo>/pago` | No | Registra el voucher (exige el DNI; máx. 2 archivos) |
| `POST` | `/solicitudes/<codigo>/subsanacion` | No | Responde a una observación (exige el DNI; `comentario`, `voucher`, `files`) |
| `GET` | `/cuenta/configuracion` | No | Indica si iniciar un trámite exige cuenta |
| `POST` | `/cuenta/registro` | No | Crea la cuenta del solicitante y devuelve su sesión |
| `POST` | `/cuenta/login` | No | Inicio de sesión del solicitante |
| `GET` `PUT` | `/cuenta/yo` | Solicitante | Ver o actualizar mis datos (el correo no cambia) |
| `POST` | `/cuenta/clave` | Solicitante | Cambiar la contraseña (`actual`, `nueva`) |
| `POST` | `/cuenta/recuperar` | No | Envía el enlace para crear una nueva contraseña; responde igual exista o no la cuenta |
| `POST` | `/cuenta/restablecer` | No | Guarda la nueva contraseña (`token`, `password`) |
| `GET` | `/cuenta/tramites` | Solicitante | Mis trámites con su historial |
| `POST` | `/auth/login` | No | Inicio de sesión del panel (devuelve un JWT) |
| `GET` | `/auth/me` | Sí | Datos de la sesión |
| `GET` | `/solicitudes` | Sí | Bandeja (`?estado=&officeId=&search=&pagina=&porPagina=`) |
| `GET` | `/solicitudes/<codigo>/historial` | Sí | Historial interno, con el usuario de cada cambio |
| `GET` | `/solicitudes/<codigo>/archivos/<archivo>` | Sí | Descarga un adjunto |
| `PATCH` | `/solicitudes/<codigo>/estado` | Sí | Cambia el estado (`estado`, `observacion`, `estadoEsperado`) |
| `GET` | `/dashboard/stats` | Sí | Indicadores por estado y por oficina |
| `GET` | `/reportes` | Sí | Reporte (`?desde=&hasta=&officeId=&estado=`) |
| `GET` | `/reportes/exportar/<formato>` | Sí | Descarga el reporte en `pdf`, `xlsx` o `csv` |

### Mantenimiento

Prefijo `/api/mantenimiento`. Requiere el perfil ADMINISTRADOR.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` `POST` | `/tramites` | Lista o crea trámites (con requisitos, oficinas y monto inicial) |
| `PUT` `DELETE` | `/tramites/<codigo>` | Edita o elimina (no se elimina si tiene expedientes) |
| `POST` | `/tramites/<codigo>/montos` | Registra un monto nuevo y cierra el vigente |
| `GET` `POST` | `/oficinas` | Lista o crea oficinas |
| `PUT` `DELETE` | `/oficinas/<id>` | Edita o elimina (no se elimina si tiene trámites) |
| `GET` `POST` | `/usuarios` | Lista o crea cuentas |
| `PUT` | `/usuarios/<usuario>` | Edita datos, perfil y vigencia |
| `POST` | `/usuarios/<usuario>/desactivar` | Desactiva la cuenta |
| `PUT` | `/usuarios/<usuario>/clave` | Cambia la contraseña y cierra sus sesiones |
| `GET` | `/auditoria?pagina=` | Historial de cambios |
| `GET` | `/notificaciones?pagina=` | Correos enviados y pendientes |
| `POST` | `/notificaciones/<id>/reenviar` | Reintenta un envío |

\* Con `SOLICITUD_REQUIERE_CUENTA=1` exige la sesión del solicitante; con `0`, la sesión es opcional.

Los montos no se editan ni se borran: cada expediente conserva el que tenía al registrarse. Los adjuntos no tienen enlace público: solo se descargan con sesión y permiso.

## Autenticación y roles

- El inicio de sesión valida la contraseña contra el hash `bcrypt` de `tlogin` y devuelve un JWT firmado con `SECRET_KEY`.
- En cada petición se verifica el token y se consulta la cuenta (`tramites/api.py`).
- Los solicitantes tienen su propio token (`tipo: solicitante`, `tramites/servicios/cuentas.py`): no abre el panel, y el del personal no abre «Mi cuenta».
- Los permisos se aplican con la matriz de `tramites/dominio/permisos.py`:

| Perfil | Bandeja | Archivos | Estados que asigna | Estadísticas | Exportar | Mantenimiento |
|---|---|---|---|---|---|---|
| ADMINISTRADOR | Sí | Sí | Todos | Sí | Sí | Sí |
| OPERADOR UTD | Sí | Sí | `EN PROCESO`, `OBSERVADO`, `CERRADO`, `ANULADO` | Sí | No | No |
| COORDINADOR DE TESORERÍA | Sí | Sí | `PAGADO` | Sí | Sí | No |
| USUARIO DE RECAUDACIÓN | Sí | Sí | `PAGADO` | No | No | No |
| OPERADOR DE OTI | Sí | No | Ninguno | No | No | No |

## Credenciales de demostración

`python manage.py crear_cuentas` asigna las contraseñas definidas en `.env`. **No escribas contraseñas en este archivo.**

| Usuario | Variable | Perfil |
|---|---|---|
| `ADMIN` | `SEED_ADMIN_PASSWORD` | ADMINISTRADOR |
| `UTD_DEMO` | `SEED_DEMO_PASSWORD` | OPERADOR UTD |
| `CAJA_DEMO` | `SEED_DEMO_PASSWORD` | USUARIO DE RECAUDACIÓN |
| `TESOR_DEMO` | `SEED_DEMO_PASSWORD` | COORDINADOR DE TESORERÍA |
| `OTI_DEMO` | `SEED_DEMO_PASSWORD` | OPERADOR DE OTI |

## Pruebas

```bash
pip install -r requirements-dev.txt
python manage.py test tramites
```

Django crea una base de pruebas aparte (el usuario de PostgreSQL necesita permiso para crear bases) y la borra al terminar; los adjuntos de prueba van a una carpeta temporal. Las pruebas de navegador (`test_navegador.py`) usan Google Chrome o Chromium; si no están instalados, se omiten. Para indicar otro navegador, define `CHROME_PATH`.

Hay 126 pruebas y cubren el 91 % del código (el plan exige 60 %, RNF-07). Para medirlo:

```bash
pip install coverage
python -m coverage run --source=tramites,tupa --omit='*/tests/*,*/migrations/*' manage.py test tramites
python -m coverage report
```

En GitHub, el flujo **Pruebas** (`.github/workflows/pruebas.yml`) las ejecuta en cada pull request.

## Trabajo en equipo con GitHub

Ramas, pull requests, revisión y reparto de módulos: ver [`GUIA_GITHUB.md`](GUIA_GITHUB.md).

## Despliegue en la nube

**Sitio publicado:** https://tupa-unsaac.onrender.com (plan gratuito: si nadie lo usa durante 15 minutos se suspende y la primera visita tarda cerca de un minuto).

Los pasos para publicarlo gratis y sin tarjeta en Render (aplicación) y Neon (PostgreSQL) están en [DESPLIEGUE.md](DESPLIEGUE.md). Hay guías alternativas para Alwaysdata y Railway. La guía para probarlo con usuarios está en [PRUEBA_USUARIOS.md](PRUEBA_USUARIOS.md). `GET /api/salud` indica si la aplicación y la base responden.

## Seguridad y privacidad

- El repositorio y la base de demostración no contienen datos de personas reales (ver [Datos de demostración](#datos-de-demostración)).
- Los adjuntos se validan por su contenido, no solo por la extensión, se guardan en la base de datos y requieren sesión para descargarse.
- El seguimiento exige código y DNI, no muestra datos personales y se bloquea 15 minutos tras 30 consultas fallidas; el inicio de sesión, tras 10.
- La página escapa todo dato (`escapeHtml`) antes de mostrarlo, para que un texto ingresado no se ejecute como código.
- En cada petición se comprueba la cuenta: desactivarla, o cambiar su perfil o contraseña, tiene efecto inmediato.
- El inicio de sesión y la recuperación de los solicitantes responden lo mismo exista o no el correo; el enlace de recuperación se guarda solo como huella (SHA-256), sirve una vez y se limita a 3 por hora.
- Las contraseñas se guardan con hash `bcrypt`. `SECRET_KEY` debe ser propia y aleatoria en cada entorno.
