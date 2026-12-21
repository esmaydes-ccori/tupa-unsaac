# Publicar el sistema gratis en Alwaysdata

> **Nota (21/12/2026):** Alwaysdata ahora exige validar una tarjeta bancaria al registrarse, aunque no cobra nada. La opción sin tarjeta está en [DESPLIEGUE.md](DESPLIEGUE.md).

Alwaysdata tiene un plan gratuito que no vence, con Python, PostgreSQL y 1 GB de disco. El sitio quedará en `https://CUENTA.alwaysdata.net`.

En esta guía, reemplaza **CUENTA** por el nombre de tu cuenta de Alwaysdata y **USUARIO** por tu usuario de GitHub.

## Todo es gratuito

| Servicio | Plan | Costo |
|---|---|---|
| GitHub | Free, repositorio público | 0 |
| Alwaysdata | Free (1 GB de disco; pide validar una tarjeta, sin cobro) | 0 |
| Brevo (correos, opcional) | Gratuito, hasta 300 correos al día | 0 |
| Cloudflare Tunnel (plan B, opcional) | Sin cuenta | 0 |

Condiciones revisadas en diciembre de 2026. El plan gratuito de Alwaysdata no admite uso con fines de lucro.

## 1. Subir el código a GitHub

1. En GitHub crea un repositorio **vacío** (sin README ni .gitignore), por ejemplo `tupa-unsaac`. Usa uno **público**: es lo más simple para clonarlo en el servidor, y el plan gratuito de GitHub solo permite exigir revisión de pull requests en repositorios públicos. El código no contiene contraseñas.
2. En la carpeta del proyecto (necesitas Git instalado):

```bash
git status
git remote add origin https://github.com/USUARIO/tupa-unsaac.git
git push -u origin main
```

`git status` no debe mostrar `.env`. Ese archivo nunca se sube.

## 2. Crear la cuenta y la base de datos

1. Regístrate en <https://www.alwaysdata.com> y elige el plan **Free**. El nombre de cuenta define la dirección del sitio.
2. En el panel (<https://admin.alwaysdata.com>), ve a **Databases → PostgreSQL**:
   - En **Users**, crea un usuario (por ejemplo `CUENTA_tupa`) con una contraseña nueva.
   - Crea una base llamada `CUENTA_tupa` y dale todos los permisos a ese usuario.

## 3. Instalar el sistema

1. Entra a la consola: `https://ssh-CUENTA.alwaysdata.net` desde el navegador, o `ssh CUENTA@ssh-CUENTA.alwaysdata.net`. Si no te deja entrar con contraseña, actívala en **Remote access → SSH**.
2. Comprueba la versión de Python con `python --version`. Debe ser 3.12 o superior; si no, elige una versión más reciente en **Environment → Python** y vuelve a entrar a la consola.
3. Ejecuta:

```bash
git clone https://github.com/USUARIO/tupa-unsaac.git tupa
cd tupa
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
python -c "import secrets; print(secrets.token_hex(48))"
```

Copia la clave larga que imprime el último comando.

4. Crea la configuración con `nano .env`, pega esto con tus datos y guarda (Ctrl+O, Enter, Ctrl+X):

```
ENTORNO=produccion
SECRET_KEY=LA_CLAVE_LARGA
ALLOWED_HOSTS=CUENTA.alwaysdata.net
TRUST_PROXY=1
DB_HOST=postgresql-CUENTA.alwaysdata.net
DB_PORT=5432
DB_NAME=CUENTA_tupa
DB_USER=TU_USUARIO_DE_BASE
DB_PASSWORD=TU_CONTRASEÑA_DE_BASE
MAX_UPLOAD_MB=2
APP_URL=https://CUENTA.alwaysdata.net
SEED_ADMIN_PASSWORD=CLAVE_NUEVA_DE_ADMIN
SEED_DEMO_PASSWORD=CLAVE_NUEVA_DE_DEMO
```

5. Prepara la base:

```bash
python manage.py preparar --cuentas --demo
```

Debe terminar con `Demostración lista: 320 expedientes ficticios`.

6. **Obligatorio:** vuelve a `nano .env` y borra las dos líneas `SEED_...`.

## 4. Crear el sitio

En **Web → Sites → Add a site**:

| Campo | Valor |
|---|---|
| Address | `CUENTA.alwaysdata.net` |
| Type | Python WSGI |
| Application path | `/home/CUENTA/tupa/tupa/wsgi.py` |
| Working directory | `/home/CUENTA/tupa` |
| Virtualenv directory | `/home/CUENTA/tupa/.venv` |
| Python version | La misma de `python --version` |

Abre `https://CUENTA.alwaysdata.net/api/salud`. Debe responder `{"estado": "ok"}`.

Si la primera visita tarda unos segundos, es normal: el sitio estaba detenido y está arrancando.

## 5. Actualizar después de un cambio

```bash
cd ~/tupa
git pull
. .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
```

Luego reinicia el sitio desde **Web → Sites**.

## Correos (opcional)

1. Crea una cuenta gratuita en Brevo y verifica un remitente con el código que llega a ese correo.
2. Genera una clave de API (no una clave SMTP).
3. Agrega a `.env` y reinicia el sitio:

```
BREVO_API_KEY=tu-clave
MAIL_FROM=TUPA UNSAAC <el-correo-verificado>
```

Sin estas líneas el sistema funciona igual; los avisos quedan registrados como `OMITIDA`. Si un aviso queda como `FALLIDA`, el motivo aparece en **Mantenimiento → Notificaciones**.

## Plan B: publicar desde tu laptop

Si Alwaysdata falla el día de la exposición:

1. Con PostgreSQL encendido y la base preparada, añade `TRUST_PROXY=1` a tu `.env` local y ejecuta `python manage.py runserver`.
2. En otra terminal: `cloudflared tunnel --url http://localhost:8000` (en Windows se instala con `winget install Cloudflare.cloudflared`).
3. Comparte la dirección `https://...trycloudflare.com` que aparece. Funciona mientras la laptop y ese programa sigan abiertos, y cambia cada vez.

## Si algo falla

Los errores del sitio están en `/home/CUENTA/admin/logs/uwsgi/` (el archivo lleva el número del sitio).

| Mensaje | Solución |
|---|---|
| `Connection to upstream refused` | La versión de Python del sitio no coincide con la de `.venv`, o la ruta de la aplicación es incorrecta |
| `No module named 'django'` | Falta el paso `pip install` o el campo *Virtualenv directory* |
| `password authentication failed` | Revisa `DB_USER`, `DB_PASSWORD` y los permisos de la base |
| `could not translate host name` | `DB_HOST` debe ser `postgresql-CUENTA.alwaysdata.net` |
| `SECRET_KEY debe ser propia` | Genera la clave del paso 3 |
| `Bad Request (400)` | `ALLOWED_HOSTS` no coincide con la dirección del sitio |
| `Se registraron demasiados trámites desde esta red` | Espera 15 minutos o añade `LIMITE_REGISTROS=120` al `.env` y reinicia el sitio |

El espacio usado se ve en el panel. Con `MAX_UPLOAD_MB=2`, el disco alcanza de sobra para una prueba en clase.

Para la opción gratuita sin tarjeta, sigue [DESPLIEGUE.md](DESPLIEGUE.md).
