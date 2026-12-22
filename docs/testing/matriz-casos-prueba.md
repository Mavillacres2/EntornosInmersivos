# Matriz de casos funcionales

Los estados obtenidos se registran en resultados-pruebas.md y evidencia JSON. «Parcial» describe
el alcance automático aunque sus aserciones pasen; no significa validar todo el caso con cámaras.

| ID    | Entrada y resultado esperado                                          | Automatización / evidencia                                         | Alcance                                                      |
| ----- | --------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------ |
| PF-01 | SYNTHETIC_E2E crea sesión con UUID y procedencia                      | functional.spec, Mongo integration                                 | API real desde navegador; arranque completo físico pendiente |
| PF-02 | cam1 y cam2 distintos; mismo ID rechazado                             | functional.spec, CameraManager.test                                | Dispositivos sintéticos                                      |
| PF-03 | orientaciones (2,-1,0), ≥5 muestras, mediana válida                   | calibrateHead real durante 3000ms; caso sin rostro rechaza         | Parcial: inferencia sintética                                |
| PF-04 | 1 acierto, 1 omisión, 1 comisión, 1 inhibición; 50%, RT 300           | MetricsManager real, guardado vía DataSync/API                     | Parcial: no ejecución completa de bloques                    |
| PF-05 | 1 hit, 1 omisión, 1 comisión, 1 rechazo; 50%, RT 300                  | CPTMetricsManager real + Mongo                                     | Parcial: no ejecución completa de bloques                    |
| PF-06 | 1 acierto, 1 error, 1 omisión; 33.333%, RT 300                        | VisualDiscriminationMetricsManager real + Mongo                    | Parcial: no ejecución completa de bloques                    |
| PF-07 | yaw 25 tras calibrar produce episodio fuera de orientación            | Extractor real; VisionServices/VisionWorker Vitest                 | Parcial: no valida inferencia física                         |
| PF-08 | desplazamiento normalizado produce movimiento; oclusión → null        | Extractor real + Vitest                                            | Parcial: CAM2 sintética                                      |
| PF-09 | muestra conserva sesión/intento/ensayo/distractor y tiempo ≥0         | DataSync real en navegador; AsyncTracking y ActivityContext Vitest | Contexto sintético controlado                                |
| PF-10 | ended emite desconexión; CAM2 ausente permite CAM1                    | CameraManager real en navegador y Vitest                           | Desconexión USB física pendiente                             |
| PF-11 | petición abortada no crea éxito; al restablecer crea sesión           | Playwright route.abort + ensureRemoteSession + resultado pendiente real; buffers Vitest       | Falla de red sintética; sin durabilidad al cerrar pestaña    |
| PF-12 | muestras/eventos/resultados persisten, reintentos no duplican         | Mongo real aislado, API autenticada e índices                      | Automatizado real                                            |
| PF-13 | historial consolidado PostgreSQL                                      | Ninguna: no implementado                                           | Pendiente / no aplicable                                     |
| PF-14 | no autorizado 401; autorizado consulta y panel presenta sesión        | functional.spec, SpecialistResultsView real + API                  | Datos sintéticos                                             |
| PF-15 | tres resultados requeridos; finish idempotente; stopAll libera tracks | Mongo integration + functional.spec                                | Parcial: liberación sintética; evaluación física pendiente   |
| PF-16 | sin frames/fotos/video en cargas, API los rechaza                     | Captura de cuerpos JSON, filtros frontend/backend y validación     | Alcance de rutas probadas; revisión física pendiente         |

## Negativos y pruebas adicionales

| Caso                                           | Prueba / verificación                                                                         |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Permiso denegado                               | getUserMedia simulado lanza NotAllowedError                                                   |
| CAM2 inexistente o mismo dispositivo           | CameraManager rechaza selección; CAM1 continúa                                                |
| Pérdida corporal temporal                      | extractor devuelve unavailable y null; recuperación cubierta por Vitest                       |
| Backend inaccesible                            | aborto de petición y reintento posterior sin éxito ficticio                                   |
| Mongo inaccesible                              | URI real al puerto 1: health 503, escritura 500                                               |
| DTO inválido / datos multimedia                | HTTP 400 antes de persistir; pruebas existentes y Playwright                                  |
| Consulta sin autorización / contraseña errónea | HTTP 401; bloqueo y rate limit cubiertos por backend                                          |
| Interrupción                                   | completion.test rechaza resultado de intento interrumpido; escenas verifican Escape/reentrada |
| Finalización incompleta                        | HTTP 409 en integración real; finish no depende de flags del cliente                          |
| Checkpoints de tres escenarios                 | checkpoints.spec: menú real, entrada, Escape, salida del volumen y nueva entrada              |

Ver nombres y pasos exactos en tests/e2e/_.spec.ts, backend/integration/mongo.test.ts
y las pruebas existentes bajo frontend/src/_/tests y backend/src/tests.
