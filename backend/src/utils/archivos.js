const fs = require('fs/promises');
const AppError = require('./AppError');

const FIRMAS = [
  { mime: 'application/pdf', extensiones: ['.pdf'], bytes: Buffer.from('%PDF-') },
  { mime: 'image/png', extensiones: ['.png'], bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { mime: 'image/jpeg', extensiones: ['.jpg', '.jpeg'], bytes: Buffer.from([0xff, 0xd8, 0xff]) }
];

async function detectarTipo(ruta) {
  const archivo = await fs.open(ruta, 'r');
  try {
    const cabecera = Buffer.alloc(8);
    await archivo.read(cabecera, 0, 8, 0);
    return FIRMAS.find(f => cabecera.subarray(0, f.bytes.length).equals(f.bytes)) || null;
  } finally {
    await archivo.close();
  }
}

/** Comprueba el contenido real: renombrar un archivo a .pdf no basta. */
async function validarContenido(files = []) {
  for (const file of files) {
    const tipo = await detectarTipo(file.path);
    const nombre = file.filename.toLowerCase();
    if (!tipo || !tipo.extensiones.some(ext => nombre.endsWith(ext))) {
      throw new AppError(400, `El archivo "${file.originalname}" no es un PDF, JPG o PNG válido.`);
    }
    file.mimetype = tipo.mime;
  }
}

async function borrarArchivos(files = []) {
  await Promise.all(files.map(file => fs.unlink(file.path).catch(() => {})));
}

module.exports = { validarContenido, borrarArchivos };
