# Versionamiento del prototipo

## Estado inicial y decisión

Se verificaron el repositorio público Mavillacres2/EntornosInmersivos y la copia local
C:/Users/Micha/Documentos/TESIS_V2/EntornosInmersivos. Rama local michael, HEAD inicial
3ada636f494590917326846465a88820949d2864. GitHub usa main como rama por defecto
(53e95533100de3bf814b72e37a748d0ed4470d70 al consultar). No había tags.
Frontend declaraba 0.0.0 y backend 1.0.0; esto no constituye un historial de releases.
La versión global propuesta es 0.1.0, alineada en VERSION, los tres package.json y sus lockfiles.

## SemVer y trabajo de dos personas

- PATCH: corrección compatible, por ejemplo 0.1.1.
- MINOR: funcionalidad compatible, por ejemplo 0.2.0.
- MAJOR: cambio incompatible, por ejemplo 1.0.0 cuando se establezca el contrato estable.
- Durante 0.x documentar expresamente cualquier incompatibilidad experimental.
- main mantiene cambios revisados y CI aprobado. Cada integrante trabaja en feature/_ o fix/_ y abre PR.
- develop es opcional; no se crea para un equipo pequeño salvo que necesiten integrar varias funciones antes de main.
- No renombrar michael ni mezclar sus cambios automáticamente. Revisar su PR hacia main junto con esta implementación.

Conventional Commits: feat, fix, docs, test, refactor, ci, build y chore.
Ejemplos: feat(checkpoint): permitir reentrada; test(api): comprobar idempotencia;
ci: verificar frontend y MongoDB. Un cambio incompatible lleva ! o BREAKING CHANGE en el cuerpo.

## Preparar una versión (acciones a realizar por el equipo)

```powershell
npm run version:set -- 0.1.0
npm run test:config
```

Actualizar CHANGELOG con fecha y cambios reales. Revisar el diff, ejecutar las pruebas,
crear el commit y PR, esperar CI y fusionar a main. Después, en main actualizado:

```powershell
git pull --ff-only origin main
git tag -a v0.1.0 -m "EntornosInmersivos 0.1.0"
git push origin v0.1.0
```

Estos comandos no se han ejecutado. CD exige tag SemVer, coincidencia con VERSION,
commit perteneciente a main y una ejecución nueva del CI sobre ese SHA exacto.
No reutilizar tags. Para una corrección, subir PATCH y crear otro tag.

## Protección de main y releases en GitHub

Settings → Rules → Rulesets (o Branches): aplicar a main, exigir PR, una revisión del
otro integrante, resolver conversaciones y aprobar CI / ci-required. Ejecutar primero CI
para que aparezca la comprobación. Desactivar force push y eliminación; limitar bypass.
Para tags v\*, restringir creación y actualización a responsables de releases.
En Settings → Environments crear release y production con revisores obligatorios,
impedir autoaprobación cuando el plan de GitHub lo permita y restringir referencias.
Estas opciones requieren configuración real en GitHub: escribir YAML no activa protección.

## Reproducibilidad de una evaluación

Vite incluye build-info.json y **APP_BUILD**: versión, SHA, indicador dirty, fecha y versión
exacta de tasks-vision obtenida del lockfile. AnalysisSessionManager envía provenance;
MongoDB lo conserva con $setOnInsert, de modo que un reintento no reescribe la procedencia.
Se guardan las URLs de modelos/wasm, cámara/FPS/umbrales, VISION_CONFIG y configuraciones
cognitivas originales. No se alteran estímulos, duraciones, fórmulas ni modelos.

El SHA identifica el protocolo fuente. Una ejecución dirty es desarrollo y no equivale
a una release reproducible. Los valores originales de la sesión quedan consultables en
la API autenticada. Sesiones anteriores siguen siendo válidas sin provenance y no se les
atribuye retrospectivamente una versión. Un override de URL externo puede cambiar de contenido:
para estudios reproducibles usar recursos versionados e inmutables y archivar su checksum
verificado; esta implementación registra URL y versión, no descarga ni certifica pesos remotos.

## Publicar estos cambios después de revisarlos

La implementación permanece sin commit sobre michael. Una rama nueva creada desde ese
estado incluirá su historial reciente; revisar el diff del PR hacia main antes de fusionar.
Estos comandos quedan para ejecución del equipo, no fueron ejecutados por el asistente:

```powershell
git switch -c feature/devops-pruebas
git diff --stat
git add .
git diff --cached --stat
git commit -m "ci: agregar versionamiento, contenedores y pruebas"
git push -u origin feature/devops-pruebas
```

Abrir el Pull Request hacia main, solicitar revisión al otro integrante y esperar ci-required.
Publicar el tag únicamente después de fusionar y fechar el CHANGELOG.
