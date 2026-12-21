# Publicar el sistema en Railway

> **Alternativa con costo.** Railway solo es gratuito durante su prueba de 30 días; su plan gratuito permanente admite un único volumen y este sistema necesita dos. Para publicarlo sin pagar, usa [DESPLIEGUE.md](DESPLIEGUE.md) (Alwaysdata).

Railway ejecuta la aplicación con el `Dockerfile` del proyecto y le da una dirección HTTPS. Se necesitan dos servicios en el mismo proyecto: **PostgreSQL** y **la aplicación**.

## 1. Subir el código a GitHub

Igual que en el paso 1 de [DESPLIEGUE.md](DESPLIEGUE.md).

## 2. Crear la base de datos

En Railway: **New Project** → añade **PostgreSQL**. Deja el nombre del servicio como `Postgres`.

## 3. Añadir la aplicación

En el mismo proyecto: **New** → **GitHub Repo** → elige el repositorio. El primer despliegue fallará porque aún no tiene variables; es normal.

## 4. Variables

En el servicio de la aplicación, abre **Variables** → **Raw Editor** y pega esto, cambiando los tres valores indicados:

```
DB_HOST=${{Postgres.PGHOST}}
DB_PORT=${{Postgres.PGPORT}}
DB_USER=${{Postgres.PGUSER}}
DB_PASSWORD=${{Postgres.PGPASSWORD}}
DB_NAME=${{Postgres.PGDATABASE}}
TRUST_PROXY=1
SECRET_KEY=PEGA_AQUI_LA_CLAVE_GENERADA
SEED_ADMIN_PASSWORD=TU_CLAVE_DE_ADMIN
SEED_DEMO_PASSWORD=TU_CLAVE_DE_DEMO
SEED_ON_START=true
DEMO_ON_START=true
```

Para generar `SECRET_KEY`: `python -c "import secrets; print(secrets.token_hex(48))"`.

## 5. Volumen para los adjuntos

Añade un volumen al servicio de la aplicación con la ruta de montaje `/app/uploads`, antes del primer arranque correcto.

## 6. Desplegar

1. Aplica los cambios. En los registros debe aparecer `Demostración lista: 320 expedientes ficticios`.
2. En **Settings** → **Networking**, genera un dominio.
3. Abre `https://TU-DOMINIO/api/salud`. Debe responder `{"estado": "ok"}`.
4. **Obligatorio:** cambia `SEED_ON_START` y `DEMO_ON_START` a `false`, borra `SEED_ADMIN_PASSWORD` y `SEED_DEMO_PASSWORD`, y despliega.

Railway bloquea SMTP en sus planes básicos; para los correos usa Brevo, como en [DESPLIEGUE.md](DESPLIEGUE.md).
