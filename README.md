# Plataforma Web TUPA — UNSAAC

Plataforma para la gestión digital del **Texto Único de Procedimientos Administrativos (TUPA)** de la Universidad Nacional de San Antonio Abad del Cusco (UNSAAC): catálogo público de trámites, registro de solicitudes con adjuntos, rastreo de expedientes, panel administrativo con autenticación y control de roles, y reportes en PDF, Excel y CSV.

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
- [Requisitos](#requisitos)
- [Datos de demostración](#datos-de-demostración)
- [Configuración local (sin Docker)](#configuración-local-sin-docker)
- [Configuración con Docker](#configuración-con-docker)
- [Variables de entorno](#variables-de-entorno)
- [Modelo de datos](#modelo-de-datos)
- [Referencia de la API](#referencia-de-la-api)
- [Autenticación y roles](#autenticación-y-roles)
- [Credenciales de demostración](#credenciales-de-demostración)
- [Despliegue en la nube](#despliegue-en-la-nube)
- [Seguridad y privacidad](#seguridad-y-privacidad)

---

## ¿Qué resuelve?

Actualmente, la gestión de trámites TUPA en la UNSAAC depende de consultas presenciales para conocer requisitos y costos, verificación manual de comprobantes de pago, y ausencia de un canal para que el estudiante sepa en qué estado se encuentra su expediente. Esta plataforma digitaliza ese flujo de punta a punta:

1. El **administrado** (estudiante, egresado o público externo) consulta el catálogo, registra su solicitud con los archivos requeridos, paga la tasa y rastrea el estado de su expediente — todo sin login.
2. La **oficina administrativa** (Decanato, Secretaría General, Registro Académico, Caja, etc.) revisa las solicitudes que le corresponden, valida documentos y cambia el estado del expediente desde un panel autenticado.

## Características principales

**Portal del estudiante (público, sin login):**
- Búsqueda y filtrado dinámico del catálogo de trámites por código, denominación u oficina.
- Ficha de detalle con requisitos, montos vigentes y código de banco de cada trámite.
- Registro de solicitud con carga de archivos (PDF/JPG/PNG) y datos del solicitante.
- Subsanación de observaciones: el solicitante corrige su expediente sin registrar otro.
- Notificaciones por correo al registrar y en cada cambio de estado.
- Registro del voucher y del comprobante sobre un expediente ya creado (no hay pasarela de pago: el cobro se hace por los canales oficiales).
- Rastreo público del expediente con código de trámite **y** DNI, con línea de tiempo de estados y sin mostrar datos personales.

**Panel administrativo (requiere autenticación):**
- Bandeja de solicitudes paginada, filtrable por oficina, estado y búsqueda libre.
- Cambio de estado según un autómata finito (ver [Estados del expediente](#estados-del-expediente)), con observación e historial.
- Mantenimiento (solo administrador): trámites con sus requisitos, oficinas y montos; oficinas; usuarios; notificaciones; e historial de cambios.
- Dashboard con KPIs y distribución de solicitudes por oficina y por estado.
- Reportes con filtros (fechas, oficina y estado) en pantalla, PDF, Excel y CSV: totales, ingresos validados y tiempos promedio calculados con los datos reales.

## Arquitectura

Topología lógica de 3 capas, servidas por un único proceso Node.js (API + estáticos) contra una base de datos MySQL:

```
┌────────────────────────────┐
│   Cliente Web (navegador)  │   Estudiante · Funcionario UNSAAC
└──────────────┬─────────────┘
               │ HTTP / fetch (JSON, multipart)
┌──────────────▼─────────────┐
│  Capa de Presentación       │   public/  — HTML5 · CSS3 · JS vanilla (sin build step)
└──────────────┬─────────────┘
               │ servido como estático por el mismo proceso Express
┌──────────────▼─────────────┐
│  Capa de Lógica de Negocio  │   backend/src/ — Node.js · Express · API REST bajo /api
│  routes → controllers       │
│  → services → repositories  │
└──────────────┬─────────────┘
               │ mysql2 (pool de conexiones)
┌──────────────▼─────────────┐
│  Capa de Datos               │   MySQL 8.x — esquema oficial de la UNSAAC
└────────────────────────────┘
```

El backend está organizado en capas dentro de `backend/src/`:

- **`routes/`** — define los endpoints REST y qué middleware aplica a cada uno (auth, upload).
- **`controllers/`** — traducen petición/respuesta HTTP, sin lógica de negocio.
- **`services/`** — reglas de negocio y validación (p. ej. exigir requisitos antes de crear una solicitud).
- **`repositories/`** — acceso a datos: SQL directo sobre el esquema oficial de la UNSAAC.
- **`dominio/`** — estados del expediente y matriz de permisos.
- **`middleware/`** — autenticación JWT, control de roles (RBAC), carga de archivos (multer), manejo de errores.
- **`config/`** — variables de entorno y pool de conexión a MySQL.
- **`scripts/`** — creación de la base, carga del catálogo, cuentas y datos ficticios.

El registro, el pago y cada cambio de estado se ejecutan en una transacción (`utils/transaccion.js`): solicitud, archivos, historial y aviso se guardan juntos o no se guarda nada.

### Estados del expediente

Definidos en `backend/src/dominio/estados.js`. Toda transición que no figure aquí se rechaza con `409`.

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

Cada aviso se guarda en `tnotificacion` dentro de la misma transacción que el cambio, y un proceso en segundo plano lo envía por SMTP (revisa la cola cada 15 segundos). Si el envío falla, se reintenta a los 2, 4, 8 y 16 minutos; tras 5 intentos queda como `FALLIDA` y el administrador puede reenviarlo desde Mantenimiento.

Para activarlo con Gmail: habilita la verificación en dos pasos, crea una *contraseña de aplicación* y completa en `.env`:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=tu-cuenta@gmail.com
SMTP_PASSWORD=la contraseña de aplicación
SMTP_FROM=TUPA UNSAAC <tu-cuenta@gmail.com>
```

Sin `SMTP_HOST`, los avisos se registran como `OMITIDA` y no se envían. Las pruebas nunca envían correo real.

### Catálogo de trámites

`database/tupa_unsaac_2024.json` se extrajo del TUPA de la UNSAAC (Resolución N° CU-520-2024-UNSAAC): código, denominación, descripción, plazo, monto, oficina que aprueba y requisitos. `pagina` indica la página del PDF.

- **Montos variables:** el sistema admite un monto por trámite. En Matrícula de Alumnos Regulares, Matrícula Especial y Certificado de Estudios se registró el primero de la escala; la escala completa figura en los requisitos o en la descripción.

### Reportes

- **Periodo:** filtra por fecha de registro; ambos días se incluyen.
- **Ingresos:** suma el monto de los expedientes con pago validado, sin los anulados ni la comisión bancaria.
- **Tiempos:** se calculan con las fechas guardadas y siempre indican su muestra. Los expedientes ingresados al sistema después de pagarse se excluyen.
- **Datos personales:** el PDF es un resumen sin ellos; Excel y CSV incluyen el detalle. Cada descarga queda en el historial de cambios.

### Concurrencia

- **Registro y pago:** un bloqueo con nombre de MySQL (`GET_LOCK`) pone en fila las operaciones que calculan un correlativo; así no se repiten números ni hay interbloqueos.
- **Cambio de estado:** la fila se bloquea (`SELECT ... FOR UPDATE`) y se compara con el estado que veía el operador. Si otra persona ya lo cambió, responde `409`.

## Estructura del proyecto

```
public/                       Frontend (HTML/CSS/JS vanilla, sin build step)
  index.html
backend/src/
  app.js                      Configuración de Express (middlewares, rutas, estáticos, SPA fallback)
  server.js                   Punto de entrada (arranca el servidor HTTP)
  config/
    env.js                    Carga y valida variables de entorno
    db.js                     Pool de conexiones MySQL
  middleware/
    auth.js                   Verificación de JWT (requireAuth)
    rbac.js                   Control de acceso por perfil (requirePermiso)
    upload.js                 Configuración de multer para adjuntos
    errorHandler.js           Manejo centralizado de errores y 404
  routes/                     Definición de endpoints REST por dominio
  controllers/                Request/response HTTP
  services/                   Reglas de negocio y validación
  repositories/                Acceso a datos (SQL directo)
  scripts/
    crearBase.js              Crea la base con database/esquema.sql, si está vacía
    cargarCatalogo.js         Carga el catálogo del TUPA de la UNSAAC
    crearDemo.js              Carga expedientes ficticios (demo.generador.js)
    seedDemoUsers.js          Crea las cuentas ficticias del panel
  utils/
    AppError.js                Clase de error de dominio con código HTTP
database/
  esquema.sql                  Estructura (20 tablas) y datos de referencia, sin datos personales
  tupa_unsaac_2024.json        Catálogo oficial del TUPA de la UNSAAC (115 trámites, 439 requisitos)
uploads/                       Archivos adjuntos (voucher, fotos, PDFs) — no versionado
Dockerfile, docker-compose.yml, docker-entrypoint.sh, railway.json, Procfile
                                Infraestructura de contenedores y despliegue
```

## Stack tecnológico

| Capa | Tecnología |
|---|---|
| Frontend | HTML5, CSS3, JavaScript ES6+ (sin framework, sin build step) |
| Backend | Node.js 20+, Express 4 |
| Base de datos | MySQL 8.x |
| Autenticación | JWT (`jsonwebtoken`) + hash de contraseñas con `bcryptjs` |
| Carga de archivos | `multer` |
| Acceso a datos | `mysql2` (pool de conexiones, promesas) |
| Contenedores | Docker, Docker Compose |
| Despliegue sugerido | Railway (Dockerfile + plugin MySQL) o Render + MySQL externo |

## Requisitos

- Node.js 20+
- MySQL 8.0+ accesible localmente o en la nube

## Datos de demostración

El repositorio no contiene datos de personas reales. `npm run db:demo` llena una base sin expedientes con **320 expedientes ficticios** de las últimas ocho semanas:

- Los nombres son combinaciones al azar, los DNI empiezan en 990 y no hay correos ni teléfonos.
- Los recorridos respetan el autómata de estados, los días hábiles y los feriados.
- La página, el PDF y el Excel advierten que los datos son ficticios.

Para trabajar sin ellos, ejecuta `db:crear`, `db:catalogo` y `db:seed` en lugar de `setup`.

## Configuración local (sin Docker)

```bash
npm install
cp .env.example .env      # completa DB_PASSWORD, JWT_SECRET y SEED_*
npm run setup             # base, catálogo, cuentas y datos de demostración
npm start                 # http://localhost:3000
```

`npm run setup` ejecuta en orden:
1. `db:crear` — crea la base `DB_NAME` con `database/esquema.sql`. Si ya tiene tablas, no la modifica.
2. `db:catalogo` — carga el catálogo del TUPA de la UNSAAC. Se puede repetir: no modifica trámites que ya existen.
3. `db:seed` — crea las cuentas del panel con las contraseñas de `.env`.
4. `db:demo` — carga los expedientes ficticios, solo si la base no tiene ninguno.

Scripts adicionales disponibles en `package.json`:
- `npm run dev` — arranca el servidor con recarga automática (`node --watch`).
- `npm run db:crear` / `db:catalogo` / `db:seed` / `db:demo` — pasos individuales de `setup`.

## Configuración con Docker

```bash
docker compose up --build
```

Levanta MySQL y la app en `http://localhost:3000`. Al arrancar, el contenedor crea la base y carga el catálogo si hacen falta. En el primer arranque define `SEED_ON_START=true` para crear las cuentas y, si quieres datos ficticios, `DEMO_ON_START=true`.

## Variables de entorno

Definidas en `.env.example`:

| Variable | Descripción | Valor por defecto |
|---|---|---|
| `PORT` | Puerto HTTP del servidor | `3000` |
| `NODE_ENV` | Entorno (`development` / `production`) | `development` |
| `CORS_ORIGIN` | Origen permitido si el frontend se sirve desde otro dominio | `http://localhost:3000` |
| `DB_HOST` / `DB_PORT` | Host y puerto de MySQL | `127.0.0.1` / `3306` |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | Credenciales y nombre de la base | `root` / — / `tupa_unsaac` |
| `DB_CONNECTION_LIMIT` | Tamaño máximo del pool de conexiones | `10` |
| `JWT_SECRET` | Clave de firma de sesiones administrativas. **Obligatoria y sin valor por defecto — cámbiala en producción.** | — |
| `JWT_EXPIRES_IN` | Vigencia del token de sesión | `8h` |
| `TRUST_PROXY` | Número de proxies delante de la app (`1` en Railway) | `0` |
| `SEED_ADMIN_PASSWORD` / `SEED_DEMO_PASSWORD` | Contraseñas de las cuentas de demostración (8 caracteres o más) | — |
| `SEED_ON_START` | En Docker, crea las cuentas al arrancar | `false` |
| `DEMO_ON_START` | En Docker, carga los datos ficticios si no hay expedientes | `false` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Servidor de correo | — |
| `APP_URL` | Dirección que aparece en los correos | — |
| `UPLOAD_DIR` | Carpeta donde se guardan los adjuntos | `uploads` |
| `MAX_UPLOAD_MB` | Tamaño máximo por archivo adjunto (MB) | `15` |

## Modelo de datos

`database/esquema.sql` define 20 tablas en tercera forma normal. Las principales:

| Tabla | Descripción |
|---|---|
| `tcatalogotramite` | Catálogo oficial de trámites, con códigos y clasificación |
| `trequisitotramite` | Requisitos legales de cada trámite (documentos, fotos, formularios) |
| `tmontotramite` | Vigencia y cuantía de los costos por trámite |
| `tunidadorganizativa` | Dependencias responsables (Decanatos, Secretaría General, etc.) |
| `tunidadtramite` | Relación entre trámites y la dependencia que los resuelve |
| `tsolicitante` | Datos del administrado: código de alumno, DNI, nombres, contacto  |
| `tsolicitudtramite` | Solicitudes registradas, con estado (`SOLICITADO`, `EN PROCESO`, `OBSERVADO`, `PAGADO`, `PAGADO SIN ADJUNTO`, `CERRADO`, `ANULADO`) |
| `tsolicitudtramitedetalle` | Trámite solicitado y monto vigente al registrarse |
| `tsolicitudtramitehistorial` | Historial de cambios de estado — soporta el rastreo/trazabilidad |
| `tsolicitudarchivo` | Archivos adjuntos, una fila por archivo |
| `tnotificacion` | Cola e historial de correos |
| `tauditoria` | Quién cambió qué y cuándo en el mantenimiento |
| `tlogin` | Cuentas del panel administrativo (usuario + hash de contraseña + perfil) |

## Referencia de la API

Prefijo base: `/api`.

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| `GET` | `/catalogo` | No | Catálogo completo de trámites con requisitos y montos vigentes |
| `GET` | `/catalogo/:codigo` | No | Detalle de un trámite por código |
| `GET` | `/unidades` | No | Lista de unidades organizativas |
| `POST` | `/solicitudes` | No | Crea una solicitud (`multipart/form-data`, campo `files`, máx. 5 archivos) |
| `GET` | `/solicitudes/rastreo?codigo=&dni=` | No | Rastreo público; exige ambos datos |
| `POST` | `/solicitudes/:id/pago` | No | Registra el voucher de un expediente (exige el DNI; campo `files`, máx. 2 archivos) |
| `POST` | `/auth/login` | No | Login administrativo (devuelve JWT) |
| `GET` | `/auth/me` | JWT | Datos de la sesión administrativa activa |
| `POST` | `/solicitudes/:id/subsanacion` | No | Responde a una observación (exige el DNI; `comentario`, `voucher`, `files`) |
| `GET` | `/solicitudes/:id/historial` | JWT | Historial interno, con el usuario de cada cambio |
| `GET` | `/solicitudes` | JWT | Bandeja (`?estado=&officeId=&search=&pagina=&porPagina=`) |
| `GET` | `/solicitudes/:id/archivos/:archivo` | JWT | Descarga un adjunto |
| `PATCH` | `/solicitudes/:id/estado` | JWT | Cambia el estado (`estado`, `observacion`, `estadoEsperado`) |
| `GET` | `/dashboard/stats` | JWT | KPIs y distribución de solicitudes por oficina/estado |
| `GET` | `/reportes` | JWT | Reporte resumido (`?desde=&hasta=&officeId=&estado=`) |
| `GET` | `/reportes/exportar/:formato` | JWT | Descarga el reporte en `pdf`, `xlsx` o `csv`, con los mismos filtros |

### Mantenimiento

Prefijo `/api/mantenimiento`. Requiere el perfil ADMINISTRADOR.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` `POST` | `/tramites` | Lista o crea trámites (con requisitos, oficinas y monto inicial) |
| `PUT` `DELETE` | `/tramites/:codigo` | Edita o elimina (no se elimina si tiene expedientes) |
| `POST` | `/tramites/:codigo/montos` | Registra un monto nuevo y cierra el vigente |
| `GET` `POST` | `/oficinas` | Lista o crea oficinas |
| `PUT` `DELETE` | `/oficinas/:id` | Edita o elimina (no se elimina si tiene trámites) |
| `GET` `POST` | `/usuarios` | Lista o crea cuentas |
| `PUT` | `/usuarios/:usuario` | Edita datos, perfil y vigencia |
| `POST` | `/usuarios/:usuario/desactivar` | Desactiva la cuenta |
| `PUT` | `/usuarios/:usuario/clave` | Cambia la contraseña y cierra sus sesiones |
| `GET` | `/auditoria?pagina=` | Historial de cambios |
| `GET` | `/notificaciones?pagina=` | Correos enviados y pendientes |
| `POST` | `/notificaciones/:id/reenviar` | Reintenta un envío |

Los montos no se editan ni se borran: cada expediente conserva el que tenía al registrarse.

Los adjuntos no tienen enlace público: solo se descargan con sesión y permiso.

## Autenticación y roles

- El login (`POST /api/auth/login`) valida contra `tlogin` con `bcryptjs` y devuelve un JWT firmado con `JWT_SECRET`.
- El middleware `requireAuth` (`backend/src/middleware/auth.js`) protege las rutas administrativas verificando ese token.
- El middleware `requirePermiso` (`backend/src/middleware/rbac.js`) aplica la matriz de `backend/src/dominio/permisos.js`:

| Perfil | Bandeja | Archivos | Estados que asigna | Estadísticas | Exportar | Mantenimiento |
|---|---|---|---|---|---|---|
| ADMINISTRADOR | Sí | Sí | Todos | Sí | Sí | Sí |
| OPERADOR UTD | Sí | Sí | `EN PROCESO`, `OBSERVADO`, `CERRADO`, `ANULADO` | Sí | No | No |
| COORDINADOR DE TESORERÍA | Sí | Sí | `PAGADO` | Sí | Sí | No |
| USUARIO DE RECAUDACIÓN | Sí | Sí | `PAGADO` | No | No | No |
| OPERADOR DE OTI | Sí | No | Ninguno | No | No | No |

## Credenciales de demostración

`npm run db:seed` asigna las contraseñas definidas en `.env`. **No escribas contraseñas en este archivo.**

| Usuario | Variable | Perfil |
|---|---|---|
| `ADMIN` | `SEED_ADMIN_PASSWORD` | ADMINISTRADOR |
| `UTD_DEMO` | `SEED_DEMO_PASSWORD` | OPERADOR UTD |
| `CAJA_DEMO` | `SEED_DEMO_PASSWORD` | USUARIO DE RECAUDACIÓN |
| `TESOR_DEMO` | `SEED_DEMO_PASSWORD` | COORDINADOR DE TESORERÍA |
| `OTI_DEMO` | `SEED_DEMO_PASSWORD` | OPERADOR DE OTI |

## Pruebas

```bash
npm test                 # todas (requiere MySQL preparado con npm run setup y Google Chrome)
npm run test:coverage    # con cobertura
```

Las pruebas crean expedientes ficticios en la base configurada en `.env`: úsalas solo en desarrollo. Si Chrome no está en la ruta habitual, define `CHROME_PATH`.

El portal de estudiantes (catálogo, registro de solicitud, pagos, rastreo) es público y no requiere login, igual que en el sistema real de la UNSAAC.

## Despliegue en la nube

MySQL no está disponible como base de datos gestionada en Render, así que la ruta recomendada es **Railway** (soporta Dockerfile + plugin de MySQL en el mismo proyecto):

1. Crea un proyecto en Railway y añade un servicio **MySQL** (plugin nativo).
2. Añade un segundo servicio desde este repositorio (Railway detecta `railway.json` / el `Dockerfile` automáticamente).
3. Copia las variables `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD`, `MYSQLDATABASE` que Railway genera para el servicio MySQL a las variables `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` del servicio de la app.
4. Define `JWT_SECRET` (propio, aleatorio, de 32 caracteres o más; si no, la app no arranca en producción) y `TRUST_PROXY=1`.
5. Define `SEED_ON_START=true`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_PASSWORD` y `DEMO_ON_START=true` solo para el primer arranque. La base, el catálogo, las cuentas y los datos ficticios se crean solos. Después pon ambas opciones `*_ON_START` en `false`.
6. Despliega. Railway expone automáticamente una URL pública HTTPS.

**Alternativa con Render:** crea un "Web Service" desde este repo (detecta el Dockerfile), y provee la base de datos MySQL en un proveedor externo (Railway, Aiven, PlanetScale, o tu propio VPS), configurando `DB_HOST`/`DB_PORT`/etc. como variables de entorno del servicio.

`Procfile` está disponible como alternativa para plataformas basadas en buildpacks en vez de Docker.

## Seguridad y privacidad

- El repositorio y la base de demostración no contienen datos de personas reales (ver [Datos de demostración](#datos-de-demostración)).
- Los adjuntos se validan por su contenido, no solo por la extensión, y requieren sesión para descargarse.
- El rastreo exige código y DNI, no muestra datos personales y se bloquea 15 minutos tras 30 consultas fallidas. El inicio de sesión, tras 10.
- Todo dato se escapa (`escapeHtml`) antes de mostrarse, para que un texto ingresado no se ejecute como código.
- En cada petición se comprueba la cuenta: desactivarla, o cambiar su perfil o contraseña, tiene efecto inmediato.
- Las contraseñas se almacenan con hash `bcrypt`; los tokens de sesión administrativa usan JWT firmado con `JWT_SECRET`, que debe definirse con un valor propio y aleatorio en cada entorno (nunca reutilizar el valor de ejemplo).
