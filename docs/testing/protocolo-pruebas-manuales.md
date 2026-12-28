# Protocolo manual con cámaras físicas

Estado inicial: NO EJECUTADO en esta implementación. No registrar aprobado sin observación física.

## Preparación

Usar voluntario adulto y código sintético, sin datos de niños. Registrar versión, SHA, dirty,
URLs de modelos, configuración, navegador, CPU/GPU, resolución de pantalla, dos cámaras físicas,
puertos USB, distancia, iluminación y si se ejecuta worker o fallback. Crear base/volumen exclusivo
de validación. Evitar grabar cámaras; evidencias escritas y métricas técnicas sin imágenes del voluntario.
No confundir aprobación funcional con validación científica o diagnóstico.

## Recorrido y criterios

| Paso | Acción                                                                | Criterio esperado                                                                               |
| ---- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1    | Abrir por localhost o HTTPS y preparar sesión sintética               | Se crea una sola sesión y aparece provenance                                                    |
| 2    | Denegar permiso, reintentar y autorizar                               | Error comprensible; recuperación sin sesión duplicada                                           |
| 3    | Seleccionar webcam integrada y USB                                    | IDs independientes; el mismo dispositivo no puede ocupar dos roles                              |
| 4    | Ver simultáneamente ambas cámaras                                     | CAM1 rostro/tronco; CAM2 cuerpo y extremidades; sin intercambiar roles                          |
| 5    | Calibrar mirando al centro                                            | ≥5 detecciones estables; valores iniciales válidos; sin rostro se rechaza                       |
| 6    | Girar cabeza, volver, parpadear                                       | Indicadores derivados coherentes con disponibilidad, sin interpretar como diagnóstico           |
| 7    | Mover tronco, brazos, manos, rodillas y pies                          | Fuente CAM1/CAM2 correcta; medidas disponibles donde corresponda                                |
| 8    | Ocluir rostro y partes del cuerpo; cambiar iluminación                | unavailable/null y aviso apropiado; no inventar cero ni episodios al recuperar                  |
| 9    | Desenchufar y conectar USB durante actividad                          | Aviso/evento de desconexión, CAM1 continúa; recuperación controlada                             |
| 10   | Entrar al círculo en aula, espacio y museo                            | Se abre actividad; Escape vuelve a explorar; salir/reentrar permite abrir nuevamente            |
| 11   | Completar práctica y todos los bloques reales de las tres actividades | Reglas, estímulos, distractores, ventanas y descansos originales; resultados guardados          |
| 12   | Provocar movimientos en estímulos/distractores                        | Sesión, intento, bloque, ensayo y timestamps corresponden al evento observado                   |
| 13   | Desconectar API brevemente y restablecer                              | Buffer conserva pendientes dentro de límites; reenvío sin duplicados; no cerrar pestaña         |
| 14   | En base exclusivamente de validación, interrumpir Mongo y restablecer | No se informa guardado exitoso durante caída; recuperación posterior verificable                |
| 15   | Medir 60s exploración y 60s actividad por escenario con dos cámaras   | Registrar FPS render/inferencia, p95 de frames, pausas y CPU; comparar mismo hardware y calidad |
| 16   | Interrumpir una actividad y rehacerla; intentar terminar incompleta   | Intento interrumpido no completa; incompleta rechazada; tres resultados válidos permiten cerrar |
| 17   | Finalizar y abrir resultados con especialista                         | Se liberan cámaras, se consolida sesión, consulta exige autenticación                           |
| 18   | Inspeccionar cuerpos de peticiones y colecciones de prueba            | Solo indicadores/eventos/resultados/configuración; sin fotografías, video ni landmarks crudos   |

## Acta por ejecución

Registrar fecha/hora, responsable, entorno, versión/SHA, pasos ejecutados, esperado/obtenido,
aprobado/fallido/no ejecutado, incidencia y referencia de evidencia sin información personal.
No fijar un umbral de rendimiento clínico arbitrario: acordar antes del ensayo un presupuesto
técnico de frame time/FPS según hardware y registrar valores medidos. No reducir calidad o
frecuencia de modelos para aprobar la prueba. Ante regresión, conservar evidencia y abrir fix/\*.
