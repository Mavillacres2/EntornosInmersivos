# Plan de pruebas funcionales

## Objetivos y niveles

Comprobar invariantes de actividades, sincronización, persistencia, recuperación y privacidad
sin usar participantes ni modificar protocolos cognitivos. Herramientas: Vitest, node:test/tsx,
MongoDB real temporal y Playwright Chromium. Separar pruebas unitarias, integración de API/base,
componentes reales ejecutados en navegador y recorrido visual de escenarios.

El arnés frontend/e2e solo se sirve por Vite en desarrollo y no entra en dist de producción.
Importa los gestores reales de métricas, cámaras, calibración, sincronización y resultados.
Las respuestas conocidas se entregan a gestores reales; no se simula su salida.
Sus cuatro ensayos controlados no sustituyen ejecutar los cuatro bloques completos de una
evaluación. Las escenas reales se prueban aparte para selección, checkpoint, Escape y reentrada.
No se aceleran ni cambian los tiempos productivos; calibración conserva 3000 ms.

Las cámaras son objetos sintéticos con eventos ended y dispositivos distintos. MediaPipe no
se ejecuta contra cámaras físicas: sus orientaciones/landmarks de entrada son sintéticos.
PF-07/08 comprueban extractores y oclusión, no exactitud de los modelos ni validez clínica.
PF-13 no se ejecuta porque PostgreSQL no existe. Un caso no aplicable no cuenta como aprobado.

## Ejecución reproducible

```powershell
npm ci
npm ci --prefix frontend
npm ci --prefix backend
npm --prefix frontend test
npm --prefix frontend run typecheck
npm --prefix frontend run build
npm --prefix backend test
npm --prefix backend run build
npm --prefix backend run test:integration
npx playwright install chromium
npm run test:e2e
npx playwright show-report
```

Mongo debe estar activo en 127.0.0.1:27017 o configurar TEST*MONGODB_URI para una instancia
exclusiva de pruebas. El nombre de base se genera con UUID y no lee la base de producción.
La integración falla si no puede conectar; no hay skip automático. No levantar manualmente
los puertos 3101/4173: Playwright arranca sus servidores y rechaza reutilizar instancias ajenas.
El teardown HTTP del servidor exclusivo de pruebas elimina su base al finalizar también en Windows.
Interrumpir a la fuerza puede dejar una base entornos_e2e*\* huérfana; revisarla antes de limpiar.

## Criterios y evidencia

Cada aserción fallida debe producir salida no cero. Cero reintentos automáticos en Playwright.
Reportes HTML en playwright-report, JUnit en reports/e2e.xml; capturas y trazas en test-results
únicamente ante fallos. Video desactivado. Datos sintéticos, sin acceso a webcam real ni a bases
de evaluación. Revisar trazas antes de compartirlas si se amplían las pruebas.
Los nuevos tests no usan llamadas a un endpoint ficticio ni consideran Mongo simulado como
persistencia real. La consulta autenticada comprueba que los resultados atravesaron la API.

En backend se comprueba finish incompleto 409, accesos 401, payloads inválidos 400,
fallo de escritura con Mongo inaccesible 500 y health degradado 503 (contratos actuales).
La reconexión cierra y reabre el cliente real; una caída física prolongada sigue en protocolo manual.

La validación científica/ clínica exige un estudio independiente: estas pruebas de software
no demuestran sensibilidad, especificidad ni capacidad diagnóstica del TDAH.
