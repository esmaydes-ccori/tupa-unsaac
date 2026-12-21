# Publicar el sistema en Railway

> **Alternativa con costo.** Railway solo es gratuito durante su prueba de 30 días; su plan gratuito permanente admite un único volumen y este sistema necesita dos. Para publicarlo sin pagar, usa [DESPLIEGUE.md](DESPLIEGUE.md) (Alwaysdata).

Railway ejecuta la aplicación con el `Dockerfile` del proyecto y le da una dirección HTTPS. Se necesitan dos servicios en el mismo proyecto: **MySQL** y **la aplicación**.

## Antes de empezar

- Una cuenta de GitHub y otra de Railway (puedes entrar a Railway con GitHub).
- Dos contraseñas nuevas de 8 caracteres o más, una para ADMIN y otra para las cuentas de demostración. No uses las de tu computadora: el sitio será público.
- Revisa el plan (condiciones consultadas el 15/12/2026; confírmalas en <https://railway.com/pricing>):

| Plan | Volúmenes por proyecto | ¿Sirve para este sistema? |
|---|---|---|
| Trial (30 días, crédito único de $5) | 3 | Sí, para la presentación |
| Free | 1 | No completo: se necesitan dos, uno para la base y otro para los adjuntos |
| Hobby ($5 al mes) | 10 | Sí, para mantenerlo publicado |

El crédito del Trial se gasta mientras los servicios están encendidos y puede acabarse antes de los 30 días. Publica pocos días antes de exponer y revisa el consumo en **Usage**.

## 1. Subir el código a GitHub

Crea en GitHub un repositorio **privado y vacío** (sin README ni .gitignore). Luego, en la carpeta del proyecto:

```bash
git status
git remote add origin https://github.com/TU-USUARIO/TU-REPOSITORIO.git
git push -u origin main
```

`git status` no debe mostrar `.env`. Ese archivo contiene contraseñas y nunca se sube.

## 2. Crear la base de datos

En Railway: **New Project** → añade **MySQL**. Espera a que quede activo. Deja el nombre del servicio como `MySQL`.

## 3. Añadir la aplicación

En el mismo proyecto: **New** → **GitHub Repo** → elige el repositorio. El primer despliegue fallará porque aún no tiene variables; es normal.

## 4. Variables

En el servicio de la aplicación, abre **Variables** → **Raw Editor** y pega esto, cambiando los tres valores indicados:

```
DB_HOST=${{MySQL.MYSQLHOST}}
DB_PORT=${{MySQL.MYSQLPORT}}
DB_USER=${{MySQL.MYSQLUSER}}
DB_PASSWORD=${{MySQL.MYSQLPASSWORD}}
DB_NAME=${{MySQL.MYSQLDATABASE}}
TRUST_PROXY=1
JWT_SECRET=PEGA_AQUI_LA_CLAVE_GENERADA
SEED_ADMIN_PASSWORD=TU_CLAVE_DE_ADMIN
SEED_DEMO_PASSWORD=TU_CLAVE_DE_DEMO
SEED_ON_START=true
DEMO_ON_START=true
```

Las líneas con `${{MySQL...}}` se dejan tal cual: Railway las completa. Para generar `JWT_SECRET`, ejecuta en tu computadora:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## 5. Volumen para los adjuntos

Añade un volumen al servicio de la aplicación con la ruta de montaje `/app/uploads`. **Hazlo antes del primer arranque correcto**: sin volumen, los archivos adjuntos se pierden en cada despliegue.

## 6. Desplegar y obtener la dirección

1. Aplica los cambios (**Deploy**). En los registros debe aparecer `Demostración lista: 320 expedientes ficticios` y después `escuchando en`.
2. En **Settings** → **Networking**, genera un dominio. Si pide un puerto, usa el que aparece en los registros después de `localhost:`.
3. Abre `https://TU-DOMINIO/api/salud`. Debe responder `{"estado":"ok"}`.

## 7. Cerrar el primer arranque (obligatorio)

Cuando todo funcione, cambia `SEED_ON_START` y `DEMO_ON_START` a `false`, borra `SEED_ADMIN_PASSWORD` y `SEED_DEMO_PASSWORD`, y despliega. Si no, cada reinicio restablecería las contraseñas.

## 8. Comprobar

- [ ] Entra como ADMIN y como UTD_DEMO.
- [ ] Registra un trámite con un PDF de prueba y búscalo en la consulta pública.
- [ ] Obsérvalo desde la bandeja y subsánalo.
- [ ] Descarga un reporte en PDF y otro en Excel.
- [ ] Vuelve a desplegar y confirma que el PDF de prueba todavía se abre.

## Correos (opcional)

Railway bloquea SMTP en los planes Free, Trial y Hobby, así que la configuración de Gmail no funciona allí. El sistema también envía por HTTPS con Brevo:

1. Crea una cuenta en Brevo y verifica un remitente con el código que llega a ese correo.
2. Genera una clave de API (no una clave SMTP).
3. Añade estas variables en Railway y despliega:

```
BREVO_API_KEY=tu-clave
MAIL_FROM=TUPA UNSAAC <el-correo-verificado>
APP_URL=https://TU-DOMINIO
```

Con un remitente de Gmail, Brevo cambia la dirección visible por una suya y el mensaje puede llegar a spam. Si un aviso queda como `FALLIDA`, el motivo aparece en **Mantenimiento → Notificaciones**.

Sin estas variables el sistema funciona igual; los avisos quedan registrados como `OMITIDA`.

## Si algo falla

| En los registros | Solución |
|---|---|
| `Falta la variable de entorno obligatoria` o `JWT_SECRET debe ser propio` | Revisa el paso 4 |
| `No se pudo conectar a MySQL (ER_ACCESS_DENIED_ERROR)` | Las variables `DB_*` no apuntan al servicio MySQL |
| `No se pudo conectar a MySQL (ENOTFOUND)` | El servicio no se llama `MySQL` o está en otro proyecto |
| `Define SEED_ADMIN_PASSWORD` | Falta la contraseña o tiene menos de 8 caracteres |
| El sitio da error 502 | El puerto del dominio no coincide con el de los registros |

## Actualizar el sitio

Cada `git push` a `main` publica la nueva versión. El sitio se interrumpe unos segundos mientras cambia.
