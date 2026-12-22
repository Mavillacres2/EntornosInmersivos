# Ejecución, actualización y reversión

## Ambientes

Desarrollo: Node 22.22.0 y Mongo propios. Pruebas: bases aleatorias sintéticas que se eliminan
al terminar limpiamente. Evaluación: otra base y volumen, acceso local o HTTPS, sin reutilizar
datos de pruebas. PostgreSQL está pendiente de integración y no se incluye un servicio ficticio.

## Inicio con Docker

Instalar Docker Desktop con contenedores Linux y Compose v2 que soporte --wait.
En la raíz:

```powershell
Copy-Item .env.example .env
docker compose config --quiet
docker compose up -d --build --wait --wait-timeout 120
```

Abrir http://localhost:8080. Nginx sirve dist y reenvía /api/ a backend:3001/api/.
El backend usa mongo:27017; Mongo no publica puertos y su red persistence es interna.
Solo se expone 127.0.0.1:8080. Se conserva mongo-data y se comprueba salud de los tres servicios.
Las cámaras pertenecen al navegador; no se mapean dispositivos USB al contenedor.
MediaPipe/modelos remotos requieren conexión desde el navegador; Docker no los incorpora.

Para acceso desde otro equipo se necesita HTTPS y configurar el origen permitido antes
de publicar puertos. La variante local no configura TLS ni acceso público.

## Acceso del especialista

Sin hash configurado, la API bloquea la consulta de resultados. No existe contraseña por defecto.
En desarrollo, npm --prefix backend run auth:configure solicita una contraseña oculta y crea
backend/specialist-credentials.json ignorado por Git. Para preparar el hash sin Node anfitrión, usar una terminal interactiva. El volumen anónimo
aisla node_modules de Linux y conserva las dependencias Windows del anfitrión:

```powershell
docker run --rm -it -v "${PWD}/backend:/app" --mount type=volume,destination=/app/node_modules -w /app node:22.22.0-bookworm-slim sh -lc "npm ci && npm run auth:configure"
```

Si el archivo ya existe, el script no lo sobrescribe: usar su hash o respaldarlo y configurar
otro intencionalmente. Copiar únicamente passwordHash a .env en SPECIALIST_PASSWORD_HASH='valor',
con comillas simples para preservar los signos $. No publicar el archivo ni mostrarlo en logs.
Recrear backend: docker compose up -d --force-recreate backend frontend.
Consultar acceso en el navegador sobre localhost; cookies de producción son Secure.

## Usar un paquete de release

Descargar y verificar SHA256SUMS, extraer entornos-vX.Y.Z.tar.gz y conservar .env por separado.
release.env contiene imágenes por SHA, sin credenciales. Autenticarse en GHCR solo si el
paquete es privado, con un token de lectura gestionado por el equipo.

```powershell
docker compose --env-file .env --env-file release.env pull
docker compose --env-file .env --env-file release.env up -d --no-build --wait
docker compose ps
curl.exe --fail http://localhost:8080/api/health
```

Antes de cambiar, respaldar la base con mongodump a un destino protegido y registrar la
versión e imágenes anteriores. Verificar con datos sintéticos en otro volumen antes de evaluar.
No ejecutar down -v sobre una base de evaluación. Reiniciar no elimina el volumen.

## Reversión

Conservar los paquetes y release.env anteriores. Para volver, ejecutar los mismos comandos
con ese archivo de imágenes, preservando .env y el volumen. Comprobar health, autenticación y
consulta de una sesión autorizada. Esta entrega no introduce migraciones destructivas.
Una futura migración requiere su propio plan de compatibilidad y restauración; cambiar imágenes
por sí solo no revierte datos incompatibles. No restaurar un respaldo encima de datos nuevos
sin decisión explícita del responsable.

## Verificación Docker realizada

Tras habilitar el arranque del hipervisor y reiniciar Windows, Docker funciona.
Se construyeron ambas imágenes y se probaron los tres contenedores saludables.
La prueba aislada verifica frontend en Chromium, proxy /api, autenticación de producción,
cookie Secure/HttpOnly, bloqueo, rechazo de multimedia, persistencia/idempotencia MongoDB
y recuperación después de detener y arrancar backend y MongoDB.

Para repetirla (requiere Node, dependencias de raíz/backend y Chromium, además de Docker):

```powershell
docker compose build
npx playwright install chromium
npm run test:docker
```

El script usa un proyecto Compose único, puerto disponible y contraseña sintética efímera;
solo elimina sus contenedores y volumen temporales. No usa el volumen de la aplicación habitual.
Los resultados de esta prueba no equivalen a realizar actividades cognitivas ni a validar
cámaras físicas. Evidencia: docs/testing/evidence/docker-validation.json.

Para dejar la aplicación habitual ejecutándose: docker compose up -d --wait.
Acceder a http://localhost:8080. Configurar la contraseña propia del especialista según la
sección anterior: las credenciales sintéticas de la prueba no se aplican a esta instancia.

En la sesión Windows donde docker no aparece en PATH, se puede añadir temporalmente:

```powershell
$env:Path += ';C:\Program Files\Docker\Docker\resources\bin'
```

Referencia: [interpolación y comillas en .env](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/).

## Configurar la contraseña propia en Windows

Desde la raíz, ejecutar:

```powershell
powershell.exe -NoProfile -File .\scripts\configure-docker-specialist.ps1
```

El asistente solicita dos veces una contraseña oculta (12 a 256 caracteres), calcula
el hash usando la función existente del backend dentro de Docker y guarda únicamente
ese hash en .env, conservando las demás variables. Recrea backend y frontend sin
eliminar MongoDB ni su volumen. Comprueba inicio/cierre de una sesión de prueba con
la contraseña elegida, sin consultar resultados ni registrar la contraseña o el token.
El estado sin secretos queda en reports/specialist-setup-status.json, ignorado por Git.
No enviar contraseñas por chat ni pasarlas como argumentos de comandos.

Prueba técnica sin cambiar credenciales: ejecutar el mismo comando con -SelfTest.
Si la consola dificulta introducir la contraseña, usar el formulario privado:

```powershell
powershell.exe -NoProfile -STA -File .\scripts\configure-docker-specialist.ps1 -Gui
```

El contador muestra únicamente la longitud. El formulario valida al menos 12 caracteres
y que los dos campos coincidan antes de aplicar cambios; permite corregir sin cerrarse.
## Login inicial del especialista

La aplicación solicita usuario y contraseña antes de crear el motor 3D o mostrar el panel.
El servidor comprueba ambos campos y emite la cookie de sesión existente. El usuario se
configura con SPECIALIST_USERNAME (predeterminado: especialista); la contraseña se almacena
solo como hash en el entorno local. No hay contraseñas incorporadas al frontend ni a Git.
Una sesión válida se conserva al recargar. «Cerrar sesión» revoca el acceso y vuelve al login.
Antes de entregar el entorno al niño se mantiene el bloqueo existente; al volver a los
resultados del especialista se solicita acceso nuevamente. Las actividades y sus métricas
no cambian. La sesión mantiene su caducidad original de 15 minutos.

Evidencia del formulario en Docker: docs/testing/evidence/initial-login.json.