#!/bin/sh
set -e

echo "Esperando a que MySQL acepte conexiones en $DB_HOST:$DB_PORT..."
until node -e "
require('mysql2/promise')
  .createConnection({ host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USER, password: process.env.DB_PASSWORD })
  .then(c => c.end())
" 2>/dev/null; do
  sleep 2
done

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
