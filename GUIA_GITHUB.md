# Guía de trabajo en GitHub · TUPA-WEB

La guía del docente pide que todo el código se gestione en GitHub **con un flujo de trabajo colaborativo** y que cada funcionalidad se pruebe **antes de integrarse**. Este documento explica cómo hacerlo en el repositorio `esmaydes-ccori/tupa-unsaac`.

> Hasta ahora todos los commits salieron de una sola cuenta. No hay que reescribir el historial: desde ahora, cada integrante trabaja con **su propia cuenta**, en **ramas**, y une sus cambios con **pull requests**. Así queda registrado quién hizo qué.

## 1. Preparar el repositorio (una sola vez, la dueña del repositorio)

1. **Agregar a los integrantes.** En GitHub: *Settings → Collaborators → Add people* e invitar la cuenta de cada integrante. Cada uno acepta la invitación desde su correo.
2. **Proteger la rama `main`.** *Settings → Branches → Add branch ruleset* (o *Add rule*) para `main`:
   - *Require a pull request before merging*, con **1 aprobación**.
   - *Require status checks to pass* y marcar **Pruebas** (el flujo de `.github/workflows/pruebas.yml`).
   - *Block force pushes*.
3. **Tablero del proyecto.** *Projects → New project → Board*, con las columnas *Por hacer*, *En curso*, *En revisión* y *Hecho*. Cada historia de usuario (HU) del plan es una *issue*.

## 2. Preparar la computadora (cada integrante)

```bash
git clone https://github.com/esmaydes-ccori/tupa-unsaac.git
cd tupa-unsaac
git config user.name  "Nombre Apellido"          # tu nombre real
git config user.email "tu-correo@ejemplo.com"    # el correo de TU cuenta de GitHub
cp .env.example .env                              # y completa los valores locales
```

El correo debe ser el de tu cuenta de GitHub; si no, tus commits no aparecerán a tu nombre.

## 3. Ciclo de trabajo por cada cambio

```bash
git switch main
git pull                                   # trae lo último
git switch -c feature/seguimiento-filtro   # rama nueva para tu cambio
# ... programas y pruebas ...
python manage.py test tramites             # todas las pruebas deben pasar
git add -A
git commit -m "Agregar filtro por fecha en el seguimiento"
git push -u origin feature/seguimiento-filtro
```

Luego, en GitHub, **Compare & pull request**: llena la plantilla (qué cambia, módulo o HU, cómo lo probaste) y asigna a otra persona del equipo para revisar. Cuando el revisor aprueba y la verificación **Pruebas** está en verde, se pulsa **Squash and merge** y se borra la rama.

### Nombres de ramas

| Tipo | Ejemplo |
|---|---|
| Nueva función | `feature/catalogo-ficha-pdf` |
| Corrección | `fix/pago-voucher-duplicado` |
| Documentación | `docs/informe-final` |
| Pruebas | `test/panel-estadisticas` |

### Mensajes de commit

En español, en infinitivo y diciendo qué hace el cambio: «Agregar…», «Corregir…», «Mostrar…». Un commit por idea; nada de «cambios» o «avance».

## 4. Reglas del equipo

- Nadie sube directo a `main`; todo entra por pull request revisado por otra persona.
- Si las pruebas fallan, el pull request no se une hasta corregirlo.
- Nunca se sube `.env`, contraseñas ni datos personales reales.
- Antes de la demostración, cada integrante debe tener pull requests propios unidos: se ve en *Insights → Contributors*.

## 5. Reparto sugerido de módulos

Es una propuesta: el equipo decide.

| Integrante | Módulos |
|---|---|
| Miguel Angel Moreano Villena | Catálogo, ficha en PDF y asistente Happy |
| Yeni Ruth Porroa Sivana | Registro de trámites, pagos y seguimiento |
| Esmaydes Ccori Taco | Panel General, bandeja y reportes |
| Yhasmin Graciela Ccansaya Corrales | Mantenimiento, despliegue y pruebas |

## 6. Despliegue

Render publica el sitio desde `main`. Después de unir un pull request, en el panel de Render: *Manual Deploy → Deploy latest commit* (ver `DESPLIEGUE.md`).
