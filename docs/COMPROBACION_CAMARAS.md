# Comprobación técnica de cámaras e indicadores

## Estado de esta revisión — 20 de diciembre de 2026

Windows informa una **Integrated Camera (Realtek)** disponible. El usuario confirmó que por ahora solo dispone de esa webcam. No se verificó una segunda cámara física. El control remoto del navegador no pudo conectarse al servicio local; no se observaron imágenes ni se certificó el funcionamiento físico de los modelos.

Los cambios de software están separados de la validación de mediciones con personas. Las pruebas sintéticas comprueban cálculos, errores y estados; no estiman sensibilidad clínica ni precisión sobre población infantil.

## Correcciones

- Apertura por dispositivo exacto, exclusión de aperturas concurrentes y cancelación de aperturas tardías. Un evento de un stream antiguo no invalida la cámara actual. La recuperación busca el mismo dispositivo, sin sustituir CAM1 por otro encuadre.
- Una articulación necesita coordenadas finitas, visibilidad suficiente y posición dentro de la imagen. La visibilidad del modelo no garantiza que el punto esté dentro del cuadro.
- El encuadre de CAM2 exige ambos hombros, codos, muñecas, caderas, rodillas, tobillos e índices de los pies; no se aprueba por tener solo el 60 % de puntos. El encuadre necesita imágenes nuevas y al menos el 85 % de las detecciones comprobadas adecuadas.
- Si CAM2 está seleccionada y su encuadre falla o se desconecta durante la preparación, debe corregirse y comprobarse otra vez. También puede elegirse explícitamente trabajar solo con CAM1.
- Calibración con al menos seis imágenes distintas, al menos 70 % de intentos válidos, cobertura de al menos 70 % de la ventana y sin huecos mayores a 750 ms. Cada eje debe tener desviación estándar ≤3° y rango ≤12°. Son controles experimentales de estabilidad, pendientes de ajuste en equipo real; no garantizan exactitud angular. Una cabeza quieta mirando hacia otro punto aún requiere supervisión: hay que mirar al centro de la pantalla.
- Se pide a Face/Pose detectar hasta dos personas y se rechazan resultados cuando el modelo devuelve más de una. Esto no garantiza detectar siempre a un acompañante: debe permanecer fuera de ambos encuadres. No se identifica a la persona ni se verifica identidad entre cámaras.
- Los datos caducan a los 750 ms sin actualización; no se conservan indefinidamente como mediciones válidas después de errores. Tras oclusión o cambio de stream se reinicia la referencia de desplazamiento.
- Cada grupo corporal requiere todos sus puntos visibles en ambas muestras. Una rodilla oculta impide medir la pierna completa; pueden conservarse otros grupos disponibles.
- La distancia corporal corrige la relación ancho/alto: `sqrt(dx² + (dy/aspecto)² + dz²)`. Se divide por el ancho estimado entre hombros. Son unidades relativas y profundidad monocular estimada, no metros ni triangulación de las dos cámaras.
- Los cambios angulares usan la diferencia circular mínima, evitando un salto artificial de 358° entre 179° y −179°.
- CAM2 alterna Pose/Hands con dos turnos por ciclo, igual que Face/Pose en CAM1. En Worker, el objetivo de análisis no se reduce por el FPS de render; el modo compatible conserva reducción adaptativa. El rendimiento real debe medirse: el objetivo configurado no garantiza la frecuencia alcanzada.
- Los agregados excluyen valores marcados como no disponibles. El panel muestra cuántos registros tienen mediciones y aclara que orientación de cabeza no equivale a mirada ni atención.
- Las nuevas muestras incluyen `measurementVersion: camera-quality-v2`. El API acepta también registros anteriores sin esa marca y el resumen distingue las versiones presentes. No se reescriben ni recalculan las coordenadas históricas. No comparar directamente magnitudes entre versiones, cámaras, frecuencias de muestreo o encuadres distintos.

## Prueba local sin base de datos

Desde `frontend`, ejecutar `npm.cmd run dev` y abrir:

`http://127.0.0.1:5173/camera-check.html`

La página reutiliza cámaras, modelos, calibración, planificador y extractores reales, con una salida en memoria que no llama al API. Los modelos se descargan desde los orígenes configurados. Se puede introducir TEC01 como código de prueba; no se exporta el código. La página solo está disponible en desarrollo.

1. Crear la sesión técnica y conectar la cámara mediante los controles. Elegir la cámara integrada para CAM1. Mientras no exista webcam externa, dejar CAM2 sin seleccionar.
2. Sentarse frente a la pantalla. Mantener toda la cabeza y los hombros visibles, con luz frontal y cámara fija. Procurar incluir codos y muñecas. Una mesa puede ocultar las caderas: la inclinación de tronco que las requiere aparecerá ausente.
3. Comprobar el encuadre y calibrar mirando al centro sin moverse durante unos segundos. Si falla, corregir posición/luz y repetir, sin reducir arbitrariamente los umbrales.
4. Iniciar la captura técnica. Verificar quietud durante 10 segundos, giros hacia ambos lados y regreso al centro. Cambiar la etiqueta antes de cada acción. Comprobar dirección y magnitud relativa, sin asignar una precisión angular que no se haya contrastado con referencia externa.
5. Mover cada brazo, cubrir brevemente una parte y volver. Ausencia no debe aparecer como cero ni generar un salto al recuperar detección. CAM2 y sus indicadores deben mantenerse ausentes mientras no esté conectada.
6. Con una segunda webcam física, repetir toda la preparación. Colocarla con vista amplia que incluya brazos, caderas, piernas y pies, sin obstrucción por la mesa. Confirmar visualmente que ambas cámaras ven al mismo participante. Probar cada extremidad por separado y desconectar/reconectar CAM2.
7. Detener cámaras. Descargar el informe JSON si se necesita revisar indicadores y disponibilidad. Contiene observaciones derivadas, calibración, etiquetas y marcas temporales, sin imágenes, audio, landmarks ni identificadores de dispositivo. Hasta 3000 registros; informa descartes si se supera ese límite. Es un informe técnico, no una evaluación clínica.

Conviene comenzar con un adulto operador. Antes de evaluar con niños, contrastar mediciones con observación de referencia y seguir el protocolo aprobado del estudio. Registrar cámara, resolución, iluminación, encuadre, frecuencia realmente alcanzada y errores; una demo visual no prueba validez clínica.

## Límites pendientes

- No se ha comprobado aquí una captura física: el navegador remoto no estuvo disponible y falta CAM2. La compilación de la página no sustituye esa comprobación.
- Las magnitudes por fotograma dependen del intervalo efectivo de inferencia. Las dos cámaras son vistas independientes; no están calibradas para reconstrucción 3D ni fusionadas espacialmente.
- La variable histórica `motorActivity.velocity` representa el cambio de magnitud entre registros, no velocidad física del cuerpo; `trunk.movementVelocity` sí divide desplazamiento relativo por tiempo. No usar el primero como m/s ni equipararlos.
- El pestañeo necesita al menos dos muestras de cierre y una reapertura. Con el objetivo facial actual de 8 Hz, puede perder cierres breves; con huecos >180 ms se cancela el episodio. Sus recuentos son observados, no un conteo exhaustivo certificado.
- No hay estimación validada de fijación ocular, inquietud clínica, atención o diagnóstico. No se añaden índices clínicos ni puntos de corte nuevos.
- Los recuentos de disponibilidad se calculan sobre registros guardados: pueden repetir un resultado reciente del modelo. No son número de inferencias independientes, cobertura exacta de tiempo ni porcentaje de precisión.

Referencia técnica de coordenadas y visibilidad: [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker). Salidas faciales: [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker).

## Verificación de software realizada

- Frontend: 112 pruebas aprobadas en 23 archivos. Incluyen regresiones de encuadre, estabilidad de calibración, oclusión, cancelación de apertura, stream antiguo, diferencias angulares, aspecto de imagen, caducidad tras fallo y preparación con CAM2.
- Backend: 23 pruebas aprobadas, incluidas compatibilidad de versión, exclusión de datos no disponibles y recuentos de disponibilidad.
- Compilación de frontend y backend correcta. Persiste la advertencia previa de Vite por el tamaño del paquete principal (~6,47 MB).
- La página técnica y su módulo responden HTTP 200 en el servidor de desarrollo. TypeScript comprueba también el módulo técnico.
- Sin verificación visual de la página, inferencia real, precisión angular, frecuencia real de modelos o captura simultánea con dos dispositivos. No se generó un informe de una persona ni se almacenaron datos de participantes.
