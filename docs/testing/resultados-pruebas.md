# Resultados de verificación local

## Identificación y alcance

Inicio UTC: 2026-12-22T04:59:13.610Z. Fin UTC: 2026-12-22T05:03:24.434Z.
Runtime: v22.22.0; base 3ada636f494590917326846465a88820949d2864, con cambios locales sin commit.
No se crearon commits, tags, ramas remotas, imágenes GHCR, releases ni despliegues remotos.
La propuesta de versión global es 0.1.0 y todavía no es una release oficial.

## Resultados obtenidos

| Verificación ejecutada                               | Resultado                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------- |
| npm ci raíz/frontend/backend                         | Aprobado; lockfiles reproducibles                             |
| Versiones globales y YAML                            | Aprobado                                                      |
| Vitest completo, incluidas actividades               | 132 aprobadas / 27 archivos / 0 fallidas                      |
| Backend node:test                                    | 22 aprobadas / 0 fallidas                                     |
| Integración real MongoDB                             | 2 aprobadas / 0 fallidas; base aleatoria aislada              |
| Playwright Chromium                                  | 17 aprobadas / 0 fallidas                                     |
| TypeScript frontend/backend                          | Aprobado                                                      |
| Builds frontend/backend                              | Aprobado                                                      |
| Recursos                                             | 56 estáticos, guías WAV/manifest y 9 GLB de guías validados   |
| GitHub Actions actionlint                            | 1.7.12: aprobado                                              |
| Diff de protocolos, modelos, métricas y visuales     | Sin cambios en archivos existentes de esas áreas              |
| Docker Compose e imágenes locales                    | APROBADO posteriormente: ver evidencia Docker y sección final |
| Ejecución en GitHub / publicación GHCR               | NO EJECUTADO: cambios solo locales                            |
| Cámaras físicas y evaluación completa con voluntario | NO EJECUTADO                                                  |
| PostgreSQL                                           | No implementado; pendiente/no aplicable                       |

Los tres escenarios reales se ejecutaron en Chromium con renderizado software: selección desde
el menú, entrada al círculo, apertura de actividad, Escape, salida del volumen y reentrada.
La automatización posiciona la cámara 3D desde un arnés exclusivo de pruebas; no reemplaza
la comprobación manual de caminar con teclado ni la evaluación completa con cámaras.

Se verificó el cálculo real con respuestas conocidas y su paso por DataSync, API, Mongo y panel
del especialista. No se declararon ejecutados todos los bloques cognitivos a partir de esas
muestras controladas. Calibración conserva 3000 ms y usa orientaciones sintéticas.
Las cámaras son dispositivos simulados; la exactitud de inferencia MediaPipe requiere el
protocolo físico. PF-07/08/15 y los recorridos cognitivos tienen el alcance parcial de la matriz.

Se comprobó un resultado pendiente durante fallo de API y su guardado posterior sin duplicación.
El servidor de pruebas usa base aleatoria; globalTeardown la elimina explícitamente por un
endpoint que solo existe en backend/integration/e2e-server.ts, nunca en el servidor productivo.

## Evidencias verificables

- [Ejecución y estados por comando](evidence/local-validation.json).
- [Avisos de dependencias observados](evidence/dependency-alerts.json).
- reports/\*.log: transcripciones locales, ignoradas por Git.
- frontend/reports/vitest.xml y reports/e2e.xml: JUnit.
- playwright-report/index.html: reporte HTML; abrir con npx playwright show-report.
- test-results: trazas/capturas solo ante fallo; la ejecución final aprobada no requiere capturas.
- CI genera además JUnit backend/Mongo y artefactos de construcción; su ejecución remota sigue pendiente.

Para repetir: npm run verify:local. Requiere Node fijado, dependencias, Chromium y Mongo.
La salida local permite Docker bloqueado expresamente; el pipeline CI exige que Docker apruebe.
Consultar docs/devops/despliegue.md para los comandos Docker pendientes.

## Hallazgos y correcciones

Se alinearon 0.0.0 del frontend y 1.0.0 del backend con 0.1.0 global, sin inventar releases.
Se incorporaron las pruebas de activities omitidas por el comando original. La procedencia
es opcional para mantener compatibilidad con sesiones anteriores y es inmutable durante reintentos.
Se restauraron todas las variables de ejemplo originales del frontend, sin cambiar sus valores.

Windows impedía npm ci porque frontend/node_modules/.vite-temp estaba ReadOnly. Se quitó
únicamente ese atributo del directorio generado y la reinstalación limpia fue aprobada.
Se utilizó un Node 22.22.0 auxiliar sin sustituir la instalación global del usuario.

Advertencias existentes observadas: bundle principal de Vite grande; avisos del museo sobre
AssessmentClearZone y museumFrontWall; siete MP3 opcionales ausentes con fallback procedural
documentado en el proyecto. No se ocultaron avisos ni se modificaron escenas para silenciarlos.

npm audit reportó avisos en dependencias preexistentes: frontend (vite crítica, vitest y
@vitest/mocker moderadas) y backend (mongodb crítica, zod y body-parser altas, qs moderada).
Las dependencias originales de ejecución/detección no se actualizaron en esta tarea.
Son deuda técnica pendiente que debe revisarse antes de exponer un despliegue; el éxito
funcional no significa una auditoría de seguridad aprobada. Los avisos no se presentan como
fallos funcionales ni se certifica su explotabilidad. Herramientas nuevas de raíz: npm audit
no reportó vulnerabilidades durante su instalación.

## Pendientes del equipo

1. Revisar cambios de michael respecto de main y crear PR; no publicar automáticamente.
2. Docker Desktop/Compose, login y healthchecks: realizados; ver sección Docker actualizada.
3. Configurar protección de main, tags y ambientes release/production con revisores.
4. Ejecutar CI en GitHub y comprobar paquetes/permisos de GITHUB_TOKEN antes de una release.
5. Revisar avisos de dependencias mediante una actualización controlada y nueva validación.
6. Ejecutar protocolo físico y documentar hardware/iluminación/rendimiento; PostgreSQL es trabajo posterior.
7. Al aprobar 0.1.0, fechar CHANGELOG, fusionar a main y crear tag según versionamiento.md.

## Archivos creados o modificados

Las modificaciones productivas se limitan a configuración DevOps y procedencia de la sesión.
Los demás archivos son pruebas, herramientas, contenedores y documentación.

```text
.dockerignore
.env.example
.github/workflows/cd.yml
.github/workflows/ci.yml
.gitignore
.nvmrc
CHANGELOG.md
README.md
VERSION
backend/.dockerignore
backend/.env.example
backend/Dockerfile
backend/integration/e2e-server.ts
backend/integration/export-fixtures.ts
backend/integration/fixtures.ts
backend/integration/mongo.test.ts
backend/package-lock.json
backend/package.json
backend/src/repositories/AnalysisRepository.ts
backend/src/validation/schemas.ts
docker-compose.yml
docs/devops/auditoria-inicial.md
docs/devops/ci-cd.md
docs/devops/despliegue.md
docs/devops/versionamiento.md
docs/testing/evidence/dependency-alerts.json
docs/testing/evidence/local-validation.json
docs/testing/matriz-casos-prueba.md
docs/testing/plan-pruebas-funcionales.md
docs/testing/protocolo-pruebas-manuales.md
docs/testing/resultados-pruebas.md
frontend/.dockerignore
frontend/Dockerfile
frontend/e2e/features.json
frontend/e2e/harness.html
frontend/e2e/harness.ts
frontend/e2e/scenes.html
frontend/e2e/scenes.ts
frontend/nginx.conf
frontend/package-lock.json
frontend/package.json
frontend/scripts/required-assets.json
frontend/scripts/validate-static-assets.mjs
frontend/src/analysis/api/AnalysisApiClient.ts
frontend/src/analysis/config/EvaluationProvenance.ts
frontend/src/analysis/tests/EvaluationProvenance.test.ts
frontend/src/analysis/tracking/AnalysisSessionManager.ts
frontend/src/build-info.d.ts
frontend/vite.config.ts
package-lock.json
package.json
playwright.config.ts
scripts/check-config.mjs
scripts/set-version.mjs
scripts/verify-local.mjs
tests/e2e/checkpoints.spec.ts
tests/e2e/functional.spec.ts
tests/e2e/teardown.ts
```

## Diagnóstico Docker previo al reinicio (resuelto)

Docker Desktop está instalado (cliente 29.0.1 y Compose 2.40.3-desktop.1), aunque su
CLI no aparecía en el PATH de esta sesión. Se utilizó
`C:\Program Files\Docker\Docker\resources\bin\docker.exe`.
`docker compose config --quiet` terminó con código 0.

Al iniciar Desktop, el motor quedó detenido con `Virtualization support not detected`.
La consulta de Windows confirma virtualización de firmware habilitada, VirtualMachinePlatform,
WSL y Hyper-V instalados, pero `HypervisorPresent=False`. La lectura de BCD requiere
privilegios de administrador, que no posee la sesión del asistente. No se modificó BCD
ni se reinició el equipo. No se construyeron imágenes ni se levantaron contenedores.

Siguiente paso recomendado por Docker: abrir PowerShell como administrador y ejecutar:

```powershell
bcdedit /set hypervisorlaunchtype auto
```

Después guardar el trabajo y reiniciar Windows manualmente. Esto habilita el arranque del
hipervisor y puede afectar la convivencia con herramientas de virtualización antiguas.
Tras reiniciar, abrir Docker Desktop y continuar con `docker compose build` y
`docker compose up -d --wait`. Si el motor sigue detenido, revisar la configuración
administrativa de arranque antes de cambiar archivos del proyecto.

Evidencia: [docker-validation.json](evidence/docker-validation.json).
Fuente: [resolución oficial de virtualización de Docker](https://docs.docker.com/desktop/troubleshoot-and-support/troubleshoot/topics/#hypervisor-enabled-at-windows-startup).

## Docker: validación posterior al reinicio — APROBADA

Final UTC: 2026-12-22T05:26:04.118Z. Motor Linux 29.10.2, Compose 5.8.1.
Se construyeron entornos-frontend:local y entornos-backend:local. Los servicios MongoDB,
backend y frontend iniciaron saludables. Se registraron 14 comprobaciones
aprobadas en [docker-validation.json](evidence/docker-validation.json).

Se probaron frontend compilado en Chromium, versión, proxy Nginx, protección de consultas,
rechazo de multimedia, creación de sesión, muestras/eventos/resultados sintéticos,
finalización incompleta rechazada, reintentos sin duplicados y cierre idempotente.
Mongo real conservó 1 sesión, 1 muestra, 1 evento, 3 resultados y 1 resumen.
Las finalizaciones de estos fixtures son sintéticas; no simulan haber ejecutado todos
los bloques cognitivos ni validan resultados clínicos.

Se detuvieron y arrancaron backend y Mongo del proyecto temporal para comprobar recuperación.
La primera aserción del proxy esperaba solo HTTP 502; Nginx respondió HTTP 504 tras esperar
su timeout por defecto. Se ajustó la conexión del proxy a 3 segundos y la prueba acepta
502/504 como respuestas válidas de indisponibilidad. La repetición completa aprobó.
No se cambiaron tiempos de respuesta cognitivos, inferencia, métricas ni recursos visuales.

La autenticación de producción se verificó en navegador con contraseña sintética efímera,
cookie Secure/HttpOnly y bloqueo posterior. Esa contraseña no se instaló en la aplicación
habitual. Su acceso del especialista requiere configurar una contraseña propia.

El proyecto temporal y su volumen fueron eliminados; el volumen persistente de la aplicación
habitual no se eliminó. La instancia local se inicia con docker compose up -d --wait y se
consulta en http://localhost:8080. Las bases de datos no publican puertos al anfitrión.

Archivos adicionales: scripts/verify-docker.mjs; npm run test:docker; timeout de conexión
en frontend/nginx.conf; ampliación del trabajo Docker en CI y artefactos correspondientes.
Logs locales: reports/docker-build.log, docker-frontend-rebuild.log, docker-validation.log
y docker-start.log. La validación remota de GitHub y las cámaras físicas siguen pendientes.

## Login inicial implementado

Usuario validado por servidor mediante SPECIALIST_USERNAME; contraseña mediante el hash
local existente. Formulario de inicio previo al motor 3D y al panel; cierre de sesión y
revalidación al regresar de la evaluación. No se alteraron actividades, modelos ni métricas.
Prueba directa Docker aprobada: pantalla inicial, rechazo de usuario incorrecto, acceso
correcto, resultados autenticados, recarga, cierre y vista móvil. Evidencia: initial-login.json.
Regresión: 132 pruebas frontend y 23 backend aprobadas; compilaciones local y Docker aprobadas.
La ejecución ampliada Playwright se interrumpió tras timeout de aula/pérdida de WebGL;
el escenario espacial sí aprobó. No se declara aprobada esa batería completa.
La nueva integración Mongo local falló: espacio disponible inferior al mínimo de 500 MiB.
Se comprobó C: sin espacio libre y se detuvieron las pruebas afectadas. No se borraron datos.
Se requiere liberar espacio antes de repetir npm run test:e2e y la integración completa.
## Repetición tras liberar espacio — APROBADA

Se repitieron las comprobaciones interrumpidas por falta de disco. MongoDB real:
2 pruebas aprobadas, 0 fallidas. Playwright: 18 aprobadas, 0 fallidas.
Se comprobaron checkpoint/Escape/reentrada de los tres escenarios, login inicial,
usuario incorrecto, ingreso correcto, recarga y cierre de sesión, persistencia y reintentos.
Esta repetición resuelve el bloqueo registrado anteriormente; usa datos y cámaras sintéticos.
Los avisos previos del museo y la validación con cámaras físicas siguen pendientes.
Evidencia: [space-recovery-validation.json](evidence/space-recovery-validation.json).
Logs: reports/login-integration-retry.log y reports/login-e2e-retry.log.
## Primera comprobación remota en GitHub

Se abrió el PR #6 desde feature/ci-cd-versionamiento sin fusionar ni crear tags.
CI del PR aprobado en https://github.com/Mavillacres2/EntornosInmersivos/actions/runs/50988888768
sobre 94eca22af9d9893609fadf365bd23b2ce4e5d977. CD de comprobación aprobado en
https://github.com/Mavillacres2/EntornosInmersivos/actions/runs/50988826841; deliver y
prepare-deployment omitidos. No se publicaron imágenes ni release ni se desplegó.

La ejecución CI del push inicial detectó un timeout de 30 s en el navegador del smoke
Docker, mientras la del PR aprobó con el mismo commit. Se reforzó el test para requerir
el formulario real y la apertura del panel, con 60 s para arranque en frío en runners
Linux compartidos y captura de errores/HTML/captura sintética ante fallos. No se añade
reintento automático ni se ignora un fallo. La prueba reforzada aprobó localmente y
su cambio se vuelve a verificar en GitHub.
La ejecución duplicada del push ea2b188 también detectó una carrera del test de logout:
la aserción de 5 s podía ejecutarse mientras la página se recargaba. Se espera ahora el
evento domcontentloaded de esa navegación y después la visibilidad del login. El caso
focalizado aprobó localmente. No se modifica el flujo productivo ni se reintentan pruebas
automáticamente. Se repiten las comprobaciones remotas sobre esta corrección.