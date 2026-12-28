# Integración y entrega continua

## Objetivo y arquitectura comprobada

Frontend: TypeScript, Vite, Babylon.js, MediaPipe Tasks Vision y Web Workers.
Backend: Node.js, Express, Zod y driver oficial MongoDB. No hay React, FaceAPI ni
integración PostgreSQL. Node 22.22.0 queda fijado en .nvmrc y Docker; npm ci usa lockfiles.

```mermaid
flowchart LR
  PR[Push o Pull Request] --> F[Vitest completo + TypeScript + recursos + Vite]
  PR --> B[Pruebas API + validación + compilación]
  PR --> I[Mongo temporal + integración + Playwright]
  PR --> D[Compose config + imágenes + healthchecks]
  F --> G[ci-required]
  B --> G
  I --> G
  D --> G
  T[Tag SemVer o manual con tag] --> V[Validar VERSION y pertenencia a main]
  V --> R[Reejecutar CI en SHA exacto]
  R --> A[Ambiente release protegido]
  A --> P[GHCR + Release + Compose + evidencia]
  P --> M[Ambiente production: revisión manual]
  M --> N[Despliegue real pendiente de infraestructura]
```

## CI

.github/workflows/ci.yml responde a push, pull_request, workflow_dispatch y workflow_call.
Trabajos frontend, backend, integration-e2e y docker; ci-required falla si alguno falla
o se omite. No hay continue-on-error ni exclusión silenciosa de pruebas.
Vitest descubre todo src, incluidas actividades. Los validadores existentes comprueban
guías, WAV/manifest y GLB; el adicional revisa cabeceras de recursos públicos.
Vite conserva su advertencia de bundle grande: no se oculta ni cambia calidad para silenciarla.

Mongo 7.0.16 temporal vive solo dentro del runner. Cada prueba genera una base con prefijo
entornos*test* o entornos*e2e*; nunca se usa MONGODB_DB_NAME de una evaluación.
La integración es real: creación, muestras, eventos, resultados, consultas, finalización,
índices e idempotencia. Se prueba reconectar tras cerrar el cliente y URI inaccesible.
La reconexión no certifica un corte de red físico prolongado.

Artefactos: build-frontend, build-backend, reports-frontend, reports-backend,
reports-integration-e2e y reports-docker. Reportes JUnit y HTML; capturas/trazas solo en fallos
con datos y dispositivos sintéticos. No se graban videos. Caché almacena paquetes npm.
contents:read por defecto. No se necesitan credenciales de participantes ni secrets de Mongo.

## CD

.github/workflows/cd.yml valida tag y ejecuta el workflow reutilizable de CI antes de entregar.
No se limita a buscar un check antiguo de otra rama. Construye frontend/backend y publica
en ghcr.io/<propietario-en-minúsculas>/entornos-inmersivos-frontend y -backend con tags
vX.Y.Z y sha-<SHA completo>. No usa latest. Genera tar.gz de Compose/documentos y
otro de builds/reportes, con SHA256SUMS, y una GitHub Release con CHANGELOG.

El paquete usa imágenes por SHA para facilitar reproducción y rollback. La entrega exige
contents:write y packages:write únicamente en deliver y utiliza GITHUB_TOKEN.
Configurar Actions para permitir las acciones oficiales usadas, creación de paquetes y
releases. La política del repositorio u organización puede impedirlo y debe resolverse allí.
No se han configurado secrets persistentes ni publicado imágenes.

Crear release/production protegidos antes de publicar. Sin revisores configurados,
el nombre environment por sí solo no impone aprobación. El trabajo prepare-deployment
solo registra que el paquete fue revisado; no hace SSH ni declara un despliegue realizado.
No hay proveedor de nube, host ni credenciales inventados.

Una ejecución manual requiere un tag existente; usar Actions → CD → Run workflow → tag v0.1.0.
La ejecución desde una referencia de workflow modificada tiene que revisarse igual que código.
Validación definitiva de Actions/GHCR: pendiente de subir estos cambios y ejecutarlos en GitHub.

Referencias: [workflows reutilizables](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows),
[artefactos](https://docs.github.com/en/actions/how-tos/writing-workflows/choosing-what-your-workflow-does/storing-and-sharing-data-from-a-workflow),
[Playwright webServer](https://playwright.dev/docs/test-webserver).

## Comprobación funcional dentro de Docker

El trabajo docker también ejecuta npm run test:docker con las imágenes de producción.
El arnés scripts/verify-docker.mjs prueba API, Mongo y autenticación desde Chromium sobre
localhost, incluyendo cortes reales de los servicios temporales. Exporta JSON y logs sin
credenciales; elimina únicamente su propio proyecto de pruebas. La instancia principal
del smoke test de CI se verifica por separado con Compose y healthchecks.


## Comprobación remota sin publicar

CD se ejecuta en cada push de rama en modo de comprobación. Valida VERSION y configuración,
construye las imágenes localmente en el runner y genera un artefacto delivery-preview
marcado VALIDATION-ONLY. No inicia sesión en GHCR, no hace docker push, no crea releases
ni accede a ambientes de despliegue. En este modo verify-ci/deliver/prepare-deployment
quedan omitidos por una condición explícita. El workflow CI separado prueba la aplicación.

Una ejecución manual tiene dry_run=true por defecto. Solo publicar un tag SemVer o
desmarcar expresamente dry_run con un tag válido habilita la entrega real; también exige
pertenencia a main, CHANGELOG fechado y CI aprobado del mismo SHA. No se ha pedido
publicar ninguna versión en esta comprobación.
