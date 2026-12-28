# EntornosInmersivos

Aplicacion Babylon.js con tres escenarios cognitivos existentes y una capa transversal de analisis conductual con dos camaras. MediaPipe se ejecuta en el navegador; el backend recibe solamente indicadores derivados, eventos y resultados.

## Estructura

```text
EntornosInmersivos/
  frontend/   Babylon.js + TypeScript + Vite + MediaPipe
  backend/    Express + TypeScript + MongoDB
  docs/       Documentacion de arquitectura
```

Cada aplicacion tiene su propio `package.json`, `package-lock.json`, dependencias, configuracion y build. Los archivos del frontend no dependen de rutas ubicadas en la raiz del repositorio.

## Requisitos

- Node.js 22.22.0 (versión fijada en .nvmrc).
- MongoDB local o una URI de MongoDB accesible.
- Navegador con `getUserMedia`; usar `localhost` o HTTPS.
- Una webcam para cabeza/tronco y, de forma preferente, una segunda webcam USB para cuerpo completo.

## Instalacion

```powershell
cd frontend
npm ci

cd ../backend
npm ci
```

Crea los archivos locales de configuracion a partir de `frontend/.env.example` y `backend/.env.example`. No guardes credenciales reales en Git.

## Ejecucion

Terminal del backend:

```powershell
cd backend
npm run dev
```

Terminal del frontend:

```powershell
cd frontend
npm run dev
```

El frontend usa `http://localhost:5173` y el API `http://localhost:3001/api` por defecto. El backend tambien permite `5174`, que Vite utiliza cuando `5173` esta ocupado. Para cualquier otro puerto, agrega el origen completo a `CORS_ORIGIN`.

## Flujo

1. Ingresa un codigo pseudonimizado, por ejemplo `P001`.
2. Concede permiso y selecciona CAM1 y CAM2 por dispositivo, no por nombre fijo.
3. Comprueba los encuadres y calibra mirando al centro.
4. Entra al selector existente y completa los escenarios que correspondan.
5. Finaliza la evaluacion desde el selector. Si el API esta caido, la pantalla permite reintentar el envio mientras la pagina siga abierta.

Con una sola webcam, CAM1 funciona y CAM2 queda marcada como no disponible; la aplicacion no lanza una excepcion no controlada.

## Privacidad

No se graban ni transmiten fotografias, video, frames, blobs o `MediaStream`. Los elementos de video existen solo en memoria para MediaPipe. Al finalizar, todos los `MediaStreamTrack` se detienen. El API tambien rechaza claves y valores multimedia.

## Verificacion

```powershell
cd frontend
npm test
npm run build

cd ../backend
npm test
npm run build
```

La arquitectura, modelos, variables, DTO, colecciones, indices y matriz de pruebas estan descritos en `docs/analysis-architecture.md`.

Para comprobar cámaras e indicadores sin MongoDB, ejecuta el frontend y abre `/camera-check.html` en desarrollo. La prueba reutiliza los modelos y extractores reales, muestra las dos vistas y permite exportar indicadores derivados sin guardar video. Preparación, correcciones y límites: [comprobación técnica de cámaras](docs/COMPROBACION_CAMARAS.md).

## Versionamiento, pruebas y contenedores

Versión global del prototipo: **0.1.0**. Consulte CHANGELOG.md y las Releases de GitHub para los artefactos publicados.

Desde la raíz, instalar herramientas con npm ci y dependencias de cada aplicación con
npm ci --prefix frontend y npm ci --prefix backend. MongoDB debe estar activo.

```powershell
npm run test:config
npm --prefix frontend test
npm --prefix backend test
npm --prefix backend run test:integration
npx playwright install chromium
npm run test:e2e
npx playwright show-report
```

Para iniciar todo con Docker Desktop/Compose v2, copiar .env.example a .env y ejecutar
`docker compose up -d --build --wait`; abrir http://localhost:8080. Configurar el hash del
especialista según la guía de despliegue; sin él las consultas permanecen bloqueadas.
Las cámaras siguen procesándose en el navegador sobre localhost o HTTPS.

- [Versionamiento y publicación manual](docs/devops/versionamiento.md).
- [CI/CD y configuración pendiente de GitHub](docs/devops/ci-cd.md).
- [Docker, actualización y rollback](docs/devops/despliegue.md).
- [Plan de pruebas](docs/testing/plan-pruebas-funcionales.md).
- [Matriz y alcance de cada caso](docs/testing/matriz-casos-prueba.md).
- [Protocolo físico pendiente](docs/testing/protocolo-pruebas-manuales.md).
- [Resultados y limitaciones](docs/testing/resultados-pruebas.md).

Los tests automatizados usan datos/dispositivos sintéticos y Mongo aislado. No certifican
exactitud científica de los indicadores ni un diagnóstico clínico. PostgreSQL no está integrado.

### Verificación Docker

Con Docker Desktop activo, ejecutar docker compose build y npm run test:docker.
La prueba crea un proyecto aislado con datos sintéticos, comprueba autenticación, persistencia
y recuperación, y elimina solo su volumen temporal. Requiere las herramientas de pruebas
de Node/Playwright; ejecutar la aplicación normal con Compose no necesita Node anfitrión.
Consultar [evidencias Docker](docs/testing/evidence/docker-validation.json).
