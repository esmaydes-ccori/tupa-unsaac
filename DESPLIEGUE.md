# Publicar el sistema gratis en Alwaysdata

Alwaysdata tiene un plan gratuito que no vence, con Node.js, base de datos MariaDB (compatible con MySQL) y 1 GB de disco. El sitio quedará en `https://CUENTA.alwaysdata.net`.

En esta guía, reemplaza **CUENTA** por el nombre de tu cuenta de Alwaysdata y **USUARIO** por tu usuario de GitHub.

## 1. Subir el código a GitHub

1. En GitHub crea un repositorio **vacío** (sin README ni .gitignore), por ejemplo `tupa-unsaac`. Público es lo más simple: el código no contiene contraseñas.
2. En la carpeta del proyecto (necesitas Git instalado):

```bash
git status
git remote add origin https://github.com/USUARIO/tupa-unsaac.git
git push -u origin main
```

`git status` no debe mostrar `.env`. Ese archivo nunca se sube.

## 2. Crear la cuenta y la base de datos

1. Regístrate en <https://www.alwaysdata.com> y elige el plan **Free**. El nombre de cuenta define la dirección del sitio.
2. En el panel (<https://admin.alwaysdata.com>), ve a **Databases → MySQL**:
   - En **Users**, anota tu usuario de base de datos y asígnale una contraseña nueva.
   - Crea una base llamada `CUENTA_tupa` y dale todos los permisos a ese usuario.

## 3. Instalar el sistema

1. Entra a la consola: `https://ssh-CUENTA.alwaysdata.net` desde el navegador, o `ssh CUENTA@ssh-CUENTA.alwaysdata.net`. Si no te deja entrar con contraseña, actívala en **Remote access → SSH**.
2. Ejecuta:

```bash
node -v
git clone https://github.com/USUARIO/tupa-unsaac.git tupa
cd tupa
npm ci --omit=dev
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

`node -v` debe ser 20 o superior; si no, elige Node.js 22 en **Environment → Node.js**. Copia la clave larga que imprime el último comando.

3. Crea la configuración con `nano .env`, pega esto con tus datos y guarda (Ctrl+O, Enter, Ctrl+X):

```
NODE_ENV=production
DB_HOST=mysql-CUENTA.alwaysdata.net
DB_PORT=3306
DB_USER=TU_USUARIO_DE_BASE
DB_PASSWORD=TU_CONTRASEÑA_DE_BASE
DB_NAME=CUENTA_tupa
JWT_SECRET=LA_CLAVE_LARGA
TRUST_PROXY=1
MAX_UPLOAD_MB=2
APP_URL=https://CUENTA.alwaysdata.net
SEED_ADMIN_PASSWORD=CLAVE_NUEVA_DE_ADMIN
SEED_DEMO_PASSWORD=CLAVE_NUEVA_DE_DEMO
```

4. Prepara la base:

```bash
npm run setup
```

Debe terminar con `Demostración lista: 320 expedientes ficticios`.

5. **Obligatorio:** vuelve a `nano .env` y borra las dos líneas `SEED_...`.

## 4. Crear el sitio

En **Web → Sites → Add a site**:

| Campo | Valor |
|---|---|
| Address | `CUENTA.alwaysdata.net` |
| Type | Node.js |
| Command | `node /home/CUENTA/tupa/backend/src/server.js` |
| Working directory | `/home/CUENTA/tupa` |

En **Advanced**, pon el tiempo de inactividad (*idle time*) en `0` para que el sitio se detenga lo menos posible.

Abre `https://CUENTA.alwaysdata.net/api/salud`. Debe responder `{"estado":"ok"}`.

Si la primera visita tarda unos segundos, es normal: el sitio estaba detenido y está arrancando.

## 5. Actualizar después de un cambio

```bash
cd ~/tupa
git pull
npm ci --omit=dev
```

Luego reinicia el sitio desde **Web → Sites**.

## Plan B: publicar desde tu laptop

Si Alwaysdata falla el día de la exposición:

1. Con MySQL encendido, añade `TRUST_PROXY=1` a tu `.env` local y ejecuta `npm start`.
2. En otra terminal: `cloudflared tunnel --url http://localhost:3000` (en Windows se instala con `winget install Cloudflare.cloudflared`).
3. Comparte la dirección `https://...trycloudflare.com` que aparece. Funciona mientras la laptop y ese programa sigan abiertos, y cambia cada vez.

## Si algo falla

| Mensaje | Solución |
|---|---|
| `No se pudo conectar a MySQL (ER_ACCESS_DENIED_ERROR)` | Revisa `DB_USER`, `DB_PASSWORD` y los permisos de la base |
| `No se pudo conectar a MySQL (ENOTFOUND)` | `DB_HOST` debe ser `mysql-CUENTA.alwaysdata.net` |
| `JWT_SECRET debe ser propio` | Genera la clave del paso 3 |
| El sitio muestra error 502 | Revisa el comando del sitio y los registros en **Logs** |
| `Se registraron demasiados trámites desde esta red` | Espera 15 minutos o añade `LIMITE_REGISTROS=120` al `.env` y reinicia el sitio |

El espacio usado se ve en el panel. Cada trámite ocupa lo que pesan sus PDF; con `MAX_UPLOAD_MB=2` el disco alcanza de sobra para una prueba en clase.

Para publicarlo en Railway en lugar de Alwaysdata, sigue [DESPLIEGUE_RAILWAY.md](DESPLIEGUE_RAILWAY.md).
