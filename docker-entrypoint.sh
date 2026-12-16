#!/bin/sh
set -e

node backend/src/scripts/esperarBase.js

echo "Preparando la base de datos..."
node backend/src/scripts/crearBase.js
node backend/src/scripts/cargarCatalogo.js

# Solo si se pide: si no, cada reinicio restablecería las contraseñas.
if [ "$SEED_ON_START" = "true" ]; then
  echo "Preparando las cuentas de demostración..."
  node backend/src/scripts/seedDemoUsers.js
fi

if [ "$DEMO_ON_START" = "true" ]; then
  node backend/src/scripts/crearDemo.js
fi

echo "Iniciando el servidor..."
exec node backend/src/server.js
