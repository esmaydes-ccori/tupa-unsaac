# Publicar el sistema gratis: Render + Neon

- **Neon** guarda la base de datos PostgreSQL (plan gratuito permanente, 1 GB, sin tarjeta).
- **Render** ejecuta la aplicación con el `Dockerfile` y le da una dirección HTTPS (plan gratuito, sin tarjeta).
- Los archivos adjuntos se guardan dentro de PostgreSQL, así que no se pierden aunque Render reinicie el servidor.

Condiciones revisadas en diciembre de 2026.

| Servicio | Plan | Costo |
|---|---|---|
| GitHub | Free, repositorio público | 0 |
| Neon | Free | 0 |
| Render | Free | 0 |
| Brevo (correos, opcional) | Gratuito, hasta 300 correos al día | 0 |

**A tener en cuenta:** el plan gratuito de Render apaga el sitio tras 15 minutos sin visitas y tarda alrededor de un minuto en despertar con la siguiente. Abre el sitio unos minutos antes de una demostración.

## 1. Base de datos en Neon

1. Entra a <https://neon.com> con tu cuenta de GitHub.
2. Crea un proyecto (por ejemplo `tupa-unsaac`), con PostgreSQL 17 y la región más cercana (por ejemplo, São Paulo o Virginia).
3. En **Connect**, copia la dirección de conexión. Empieza con `postgresql://` y termina con `?sslmode=require`. **Contiene la contraseña de la base: no la compartas.**

## 2. Aplicación en Render

1. Entra a <https://render.com> con tu cuenta de GitHub.
2. **New → Blueprint**, elige el repositorio `tupa-unsaac` y continúa. Render lee el archivo `render.yaml`.
3. Completa los valores que pide:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | La dirección copiada de Neon |
| `SEED_ADMIN_PASSWORD` | Una contraseña nueva para ADMIN (8 caracteres o más) |
| `SEED_DEMO_PASSWORD` | Otra contraseña nueva para las cuentas de demostración |

4. Pulsa **Apply**. El primer despliegue tarda unos minutos. En **Logs** debe aparecer `Demostración lista: 320 expedientes ficticios` y luego `Listening at`.
5. Abre `https://tupa-unsaac.onrender.com/api/salud` (o la dirección que muestre Render). Debe responder `{"estado": "ok"}`.

En cada arranque, el servidor aplica las migraciones, carga el catálogo si falta, renueva las contraseñas de las cuentas de demostración y carga la demostración solo si la base no tiene expedientes. Para que una contraseña cambiada desde el panel no se renueve, borra `SEED_ADMIN_PASSWORD` y `SEED_DEMO_PASSWORD` en **Environment** y pon `SEED_ON_START` en `false`.

## Actualizar el sitio

Cada `git push` a `main` publica la nueva versión automáticamente.

## Correos (opcional)

Crea una cuenta gratuita en Brevo, verifica un remitente y genera una clave de API. En Render, **Environment**, agrega `BREVO_API_KEY`, `MAIL_FROM` (por ejemplo `TUPA UNSAAC <el-correo-verificado>`) y `APP_URL` (la dirección del sitio).

## Si algo falla

| En los registros | Solución |
|---|---|
| `No se pudo conectar a PostgreSQL` | Revisa `DATABASE_URL`: debe ser la de Neon completa |
| `Define SEED_ADMIN_PASSWORD` | Falta la contraseña o tiene menos de 8 caracteres |
| El sitio tarda en abrir | Estaba dormido; espera un minuto |

## Otras opciones

- [DESPLIEGUE_ALWAYSDATA.md](DESPLIEGUE_ALWAYSDATA.md): Alwaysdata (gratuito, pero exige validar una tarjeta al registrarse).
- [DESPLIEGUE_RAILWAY.md](DESPLIEGUE_RAILWAY.md): Railway (gratuito solo durante la prueba).
- **Plan B sin cuenta:** en tu laptop, con la base preparada, `python manage.py runserver` y en otra terminal `cloudflared tunnel --url http://localhost:8000`.
