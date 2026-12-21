#!/bin/sh
# Prepara la base y arranca el servidor. Se puede repetir sin perder datos.
set -e
python manage.py esperar_base
python manage.py migrate --noinput

# Los datos se cargan en paralelo: el servidor abre su puerto de inmediato
# (Render cancela el despliegue si tarda demasiado).
(
  python manage.py cargar_catalogo
  if [ "$SEED_ON_START" = "true" ]; then python manage.py crear_cuentas; fi
  if [ "$DEMO_ON_START" = "true" ]; then python manage.py crear_demo; fi
) &

exec gunicorn tupa.wsgi --bind "0.0.0.0:${PORT:-8000}" --workers 2 --threads 4 --timeout 60 --access-logfile -
