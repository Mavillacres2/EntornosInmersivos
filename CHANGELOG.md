# Registro de cambios

## [Sin publicar]

Los próximos cambios se registrarán aquí.

## [0.1.0] - 2026-12-22

Primera versión etiquetada del prototipo EntornosInmersivos. Incluye la base existente
hasta ahora sin releases oficiales y la infraestructura verificada en el PR #6.

### Funcionalidades

- Aula Go/No-Go, estación espacial CPT y museo de discriminación visual.
- Checkpoints visibles, salida con Escape y reentrada a las actividades.
- Procesamiento MediaPipe mediante Web Workers y cámaras desde el navegador.
- Login inicial del especialista y consulta autenticada de resultados.
- API Express y MongoDB para sesiones, indicadores derivados, eventos y resultados.

### Infraestructura y verificación

- Versionamiento global 0.1.0 y procedencia de software/modelos/configuración por sesión.
- Contenedores frontend, backend y MongoDB con proxy, persistencia y healthchecks.
- CI de frontend, backend, integración MongoDB, Playwright y pruebas Docker.
- Entrega con imágenes versionadas GHCR, paquete Compose, reportes y checksums.
- Pruebas de actividades incluidas en Vitest y correcciones de sincronización de pruebas CI.
- Documentación de versionamiento, operación, pruebas, actualización y reversión.

### Límites conocidos

- Versión de prototipo: los indicadores no constituyen un diagnóstico clínico.
- Las pruebas automatizadas usan datos/dispositivos sintéticos; validación física y clínica pendientes.
- PostgreSQL no está implementado. Se conservan advertencias de dependencias y del museo documentadas.
- Los modelos y WASM se descargan desde las URLs configuradas; se requiere conexión del navegador.
- Esta release entrega artefactos e imágenes. No implica un despliegue de servicios.

No se reconstruyen versiones históricas a partir de los números anteriores de package.json.