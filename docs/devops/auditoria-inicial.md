# Auditoría inicial y mapa del proyecto

Commit base: 3ada636f494590917326846465a88820949d2864. Rama: michael.
Sin etiquetas oficiales ni workflows existentes al comenzar; árbol limpio antes de esta tarea.

## Componentes

| Área              | Ubicación y responsabilidad                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------- |
| Inicio            | frontend/src/main.ts, AnalysisApplicationController.ts y specialist/SpecialistApp.ts        |
| Escenarios        | frontend/src/scenes: ClassroomScene, SpaceStationScene, VisualDiscriminationScene           |
| Reglas cognitivas | activities/GoNoGoTypes.ts, CPTTypes.ts, visual-discrimination/VisualDiscriminationConfig.ts |
| Métricas          | metrics/MetricsManager.ts, CPTMetricsManager.ts y VisualDiscriminationMetricsManager.ts     |
| Checkpoints       | environment/ActivityCheckpoint.ts y flow/EvaluationJourney.ts                               |
| Cámaras físicas   | analysis/cameras/CameraManager.ts; camera/CameraManager.ts mueve la cámara 3D               |
| Inferencia        | analysis/mediapipe: MediaPipeManager, worker y handler; Tasks Vision                        |
| Seguimiento       | analysis/tracking/BehaviorTrackingManager.ts, features y config/AnalysisConfig.ts           |
| Sincronización    | analysis/synchronization, buffer/BehaviorDataBuffer.ts y api/AnalysisApiClient.ts           |
| Arte y música     | frontend/public/assets/models, assets/audio, assets/guides; src/audio/AudioConfig.ts        |
| Especialista      | frontend/src/specialist: autenticación, listados y detalles                                 |
| API               | backend/src/app.ts, routes/api.ts, validation/schemas.ts                                    |
| Persistencia      | database/MongoDatabase.ts, repositories/AnalysisRepository.ts                               |
| Consolidación     | services/AnalysisService.ts y SummaryService.ts                                             |
| Control de acceso | middleware/SpecialistAuth.ts y scripts/configure-specialist.ts                              |

## Hallazgos y límites

Frontend 0.0.0/backend 1.0.0 sin tags: se propone versión global, sin inventar historia.
El script de Vitest omitía activities/tests; ahora descubre todo src. No había Docker ni CI/CD.
PostgreSQL, React y FaceAPI no están implementados. Mongo ya contiene sesiones, resultados
y resúmenes; no se cambia esa arquitectura. Buffer de red solo en memoria y acotado:
cerrar la pestaña puede perder pendientes. Con Mongo caído, health devuelve 503 y escritura 500.
No se altera este contrato ni se afirma persistencia offline duradera. Modelos/wasm se obtienen
de URLs remotas; no están incorporados en las imágenes. La versión experimental queda registrada.
Vite advierte de un bundle principal grande; dividirlo se considera trabajo posterior, sin
cambiar visuales ni inferencia dentro de este alcance.

## Historial reciente real

```text
3ada636 Mejora de los escenarios
4495209 Implementacion de Web Worker
58f89aa Merge pull request #3 from Mavillacres2/feature/escenario3-frontend-app
e461cf6 Se aplican mejoras
2754d3c Merge pull request #2 from Mavillacres2/feature/escenario3-frontend-app
096a58e Mejora de escenarios y primera prueba ya con datos
```

## Inventario de archivos versionados al iniciar

342 archivos registrados por Git. Este inventario incluye recursos binarios, que se
validan por estructura/cabeceras y mediante los validadores de guías/modelos. No implica
validación clínica ni inspección visual manual de cada modelo. Los nuevos archivos de esta
implementación aparecen en git status y en la documentación DevOps.

<details><summary>Rutas</summary>

```text
.gitignore
README.md
VISION_EVOLUTION.md
backend/.env.example
backend/README.md
backend/package-lock.json
backend/package.json
backend/scripts/configure-specialist.ts
backend/src/app.ts
backend/src/config/env.ts
backend/src/database/MongoDatabase.ts
backend/src/middleware/SpecialistAuth.ts
backend/src/middleware/errors.ts
backend/src/repositories/AnalysisRepository.ts
backend/src/routes/api.ts
backend/src/server.ts
backend/src/services/AnalysisService.ts
backend/src/services/SummaryService.ts
backend/src/tests/api.test.ts
backend/src/tests/completion.test.ts
backend/src/tests/summary.test.ts
backend/src/tests/validation.test.ts
backend/src/validation/schemas.ts
backend/tsconfig.json
docs/FASE_V0_AUDITORIA_VISUAL.md
docs/FLUJO_EVALUACION_Y_ANFITRION.md
docs/GUIAS_ANIMADOS_Y_MEJORA_VISUAL.md
docs/REDISENO_V2_AUDITORIA_Y_ENTREGA.md
docs/UI_UX_INFANTIL.md
docs/analysis-architecture.md
docs/capturas/guia-museo.jpg
docs/comparacion-v2/aula-antes.jpg
docs/comparacion-v2/aula-comparacion.jpg
docs/comparacion-v2/aula-despues.jpg
docs/comparacion-v2/estacion-antes.jpg
docs/comparacion-v2/estacion-comparacion.jpg
docs/comparacion-v2/estacion-despues.jpg
docs/comparacion-v2/index.html
docs/comparacion-v2/luma-antes.jpg
docs/comparacion-v2/luma-comparacion.jpg
docs/comparacion-v2/luma-despues.jpg
docs/comparacion-v2/mica-antes.jpg
docs/comparacion-v2/mica-comparacion.jpg
docs/comparacion-v2/mica-despues.jpg
docs/comparacion-v2/museo-antes.jpg
docs/comparacion-v2/museo-comparacion.jpg
docs/comparacion-v2/museo-despues.jpg
docs/comparacion-v2/nova-antes.jpg
docs/comparacion-v2/nova-comparacion.jpg
docs/comparacion-v2/nova-despues.jpg
docs/comparacion-v2/rendimiento-aula.json
docs/comparacion-v2/rendimiento-estacion-instrucciones.json
docs/comparacion-v2/rendimiento-estacion.json
docs/comparacion-v2/rendimiento-museo.json
docs/comparacion-v2/retirada-aula.json
docs/comparacion-v2/retirada-estacion.json
docs/comparacion-v2/retirada-museo.json
docs/flujo-sesion/acceso-especialista.jpg
docs/flujo-sesion/bienvenida-640.jpg
docs/flujo-sesion/bienvenida.jpg
docs/flujo-sesion/boton-en-evaluacion.jpg
docs/flujo-sesion/confirmacion-salida.jpg
docs/flujo-sesion/despedida.jpg
docs/flujo-sesion/finalizacion.jpg
docs/flujo-sesion/progreso-dos-aventuras.jpg
docs/flujo-sesion/revision-evaluacion.json
docs/flujo-sesion/revision-final.json
docs/flujo-sesion/revision-interrupcion.json
docs/flujo-sesion/revision-pendiente.json
docs/flujo-sesion/revision-practica.json
frontend/.env.example
frontend/README.md
frontend/flow-preview.html
frontend/guide-preview.html
frontend/index.html
frontend/package-lock.json
frontend/package.json
frontend/public/assets/audio/ambient/README.md
frontend/public/assets/audio/ambient/aula-ambiente.mp3
frontend/public/assets/audio/space/ambient/README.md
frontend/public/assets/audio/space/ambient/station-hum.mp3
frontend/public/assets/audio/space/distractors/README.md
frontend/public/assets/guides/ASSET_SOURCES.md
frontend/public/assets/guides/es-MX-v1/classroom-demo.envelope.json
frontend/public/assets/guides/es-MX-v1/classroom-demo.wav
frontend/public/assets/guides/es-MX-v1/classroom-ready.envelope.json
frontend/public/assets/guides/es-MX-v1/classroom-ready.wav
frontend/public/assets/guides/es-MX-v1/classroom-rules.envelope.json
frontend/public/assets/guides/es-MX-v1/classroom-rules.wav
frontend/public/assets/guides/es-MX-v1/classroom-welcome.envelope.json
frontend/public/assets/guides/es-MX-v1/classroom-welcome.wav
frontend/public/assets/guides/es-MX-v1/manifest.json
frontend/public/assets/guides/es-MX-v1/museum-demo.envelope.json
frontend/public/assets/guides/es-MX-v1/museum-demo.wav
frontend/public/assets/guides/es-MX-v1/museum-ready.envelope.json
frontend/public/assets/guides/es-MX-v1/museum-ready.wav
frontend/public/assets/guides/es-MX-v1/museum-rules.envelope.json
frontend/public/assets/guides/es-MX-v1/museum-rules.wav
frontend/public/assets/guides/es-MX-v1/museum-welcome.envelope.json
frontend/public/assets/guides/es-MX-v1/museum-welcome.wav
frontend/public/assets/guides/es-MX-v1/space-demo.envelope.json
frontend/public/assets/guides/es-MX-v1/space-demo.wav
frontend/public/assets/guides/es-MX-v1/space-ready.envelope.json
frontend/public/assets/guides/es-MX-v1/space-ready.wav
frontend/public/assets/guides/es-MX-v1/space-rules.envelope.json
frontend/public/assets/guides/es-MX-v1/space-rules.wav
frontend/public/assets/guides/es-MX-v1/space-welcome.envelope.json
frontend/public/assets/guides/es-MX-v1/space-welcome.wav
frontend/public/assets/guides/es-MX-v3/classroom-demo.envelope.json
frontend/public/assets/guides/es-MX-v3/classroom-demo.timing.json
frontend/public/assets/guides/es-MX-v3/classroom-demo.wav
frontend/public/assets/guides/es-MX-v3/classroom-ready.envelope.json
frontend/public/assets/guides/es-MX-v3/classroom-ready.timing.json
frontend/public/assets/guides/es-MX-v3/classroom-ready.wav
frontend/public/assets/guides/es-MX-v3/classroom-rules.envelope.json
frontend/public/assets/guides/es-MX-v3/classroom-rules.timing.json
frontend/public/assets/guides/es-MX-v3/classroom-rules.wav
frontend/public/assets/guides/es-MX-v3/classroom-welcome.envelope.json
frontend/public/assets/guides/es-MX-v3/classroom-welcome.timing.json
frontend/public/assets/guides/es-MX-v3/classroom-welcome.wav
frontend/public/assets/guides/es-MX-v3/manifest.json
frontend/public/assets/guides/es-MX-v3/museum-demo.envelope.json
frontend/public/assets/guides/es-MX-v3/museum-demo.timing.json
frontend/public/assets/guides/es-MX-v3/museum-demo.wav
frontend/public/assets/guides/es-MX-v3/museum-ready.envelope.json
frontend/public/assets/guides/es-MX-v3/museum-ready.timing.json
frontend/public/assets/guides/es-MX-v3/museum-ready.wav
frontend/public/assets/guides/es-MX-v3/museum-rules.envelope.json
frontend/public/assets/guides/es-MX-v3/museum-rules.timing.json
frontend/public/assets/guides/es-MX-v3/museum-rules.wav
frontend/public/assets/guides/es-MX-v3/museum-welcome.envelope.json
frontend/public/assets/guides/es-MX-v3/museum-welcome.timing.json
frontend/public/assets/guides/es-MX-v3/museum-welcome.wav
frontend/public/assets/guides/es-MX-v3/space-demo.envelope.json
frontend/public/assets/guides/es-MX-v3/space-demo.timing.json
frontend/public/assets/guides/es-MX-v3/space-demo.wav
frontend/public/assets/guides/es-MX-v3/space-ready.envelope.json
frontend/public/assets/guides/es-MX-v3/space-ready.timing.json
frontend/public/assets/guides/es-MX-v3/space-ready.wav
frontend/public/assets/guides/es-MX-v3/space-rules.envelope.json
frontend/public/assets/guides/es-MX-v3/space-rules.timing.json
frontend/public/assets/guides/es-MX-v3/space-rules.wav
frontend/public/assets/guides/es-MX-v3/space-welcome.envelope.json
frontend/public/assets/guides/es-MX-v3/space-welcome.timing.json
frontend/public/assets/guides/es-MX-v3/space-welcome.wav
frontend/public/assets/guides/host-es-MX-v1/host-farewell.envelope.json
frontend/public/assets/guides/host-es-MX-v1/host-farewell.timing.json
frontend/public/assets/guides/host-es-MX-v1/host-farewell.wav
frontend/public/assets/guides/host-es-MX-v1/host-welcome.envelope.json
frontend/public/assets/guides/host-es-MX-v1/host-welcome.timing.json
frontend/public/assets/guides/host-es-MX-v1/host-welcome.wav
frontend/public/assets/guides/host-es-MX-v1/manifest.json
frontend/public/assets/models/characters/README.md
frontend/public/assets/models/characters/student.glb
frontend/public/assets/models/characters/student01.glb
frontend/public/assets/models/characters/student04.glb
frontend/public/assets/models/characters/student08.glb
frontend/public/assets/models/characters/student09.glb
frontend/public/assets/models/characters/student10.glb
frontend/public/assets/models/characters/teacher.glb
frontend/public/assets/models/guides-v2/ASSET_SOURCES.md
frontend/public/assets/models/guides-v2/classroom-balanced.glb
frontend/public/assets/models/guides-v2/classroom-high.glb
frontend/public/assets/models/guides-v2/classroom-low.glb
frontend/public/assets/models/guides-v2/manifest.json
frontend/public/assets/models/guides-v2/museum-balanced.glb
frontend/public/assets/models/guides-v2/museum-high.glb
frontend/public/assets/models/guides-v2/museum-low.glb
frontend/public/assets/models/guides-v2/space-balanced.glb
frontend/public/assets/models/guides-v2/space-high.glb
frontend/public/assets/models/guides-v2/space-low.glb
frontend/public/assets/models/space/README.md
frontend/public/assets/models/space/characters/README.md
frontend/public/assets/models/space/characters/space-student-01.glb
frontend/public/assets/models/space/characters/space-student-02.glb
frontend/public/assets/models/space/characters/space-student-03.glb
frontend/public/cognitive-assessment-hero.png
frontend/public/favicon.svg
frontend/public/icons.svg
frontend/public/museum/posters/ciencia.png
frontend/public/museum/posters/observa-las-caras.png
frontend/public/neuroexplora-logo-v2.png
frontend/public/neuroexplora-logo.png
frontend/public/neuroexplora-symbol-v2.png
frontend/public/neuroexplora-symbol.png
frontend/scripts/build-guide-envelopes.mjs
frontend/scripts/build-guide-models.mjs
frontend/scripts/generate-guide-audio.ps1
frontend/scripts/lib/NarrationRecorder.cs
frontend/scripts/lib/write-glb.mjs
frontend/scripts/serve-visual-comparison.mjs
frontend/scripts/validate-guide-assets.mjs
frontend/scripts/validate-guide-models.mjs
frontend/src/activities/ActivityVisuals.ts
frontend/src/activities/CPTActivity.ts
frontend/src/activities/CPTTypes.ts
frontend/src/activities/CPTVisuals.ts
frontend/src/activities/GoNoGoActivity.ts
frontend/src/activities/GoNoGoTypes.ts
frontend/src/activities/GoNoGoVisuals.ts
frontend/src/activities/tests/ActivityPresentationRegression.test.ts
frontend/src/activities/tests/GoNoGoVisuals.test.ts
frontend/src/activities/visual-discrimination/FaceStimulusGenerator.ts
frontend/src/activities/visual-discrimination/StimulusValidator.ts
frontend/src/activities/visual-discrimination/TrialLogger.ts
frontend/src/activities/visual-discrimination/TrialScheduler.ts
frontend/src/activities/visual-discrimination/VisualDiscriminationConfig.ts
frontend/src/activities/visual-discrimination/VisualDiscriminationController.ts
frontend/src/activities/visual-discrimination/VisualDiscriminationDistractorManager.ts
frontend/src/activities/visual-discrimination/VisualDiscriminationMetricsManager.ts
frontend/src/activities/visual-discrimination/VisualDiscriminationTypes.ts
frontend/src/activities/visual-discrimination/VisualDiscriminationVisuals.ts
frontend/src/ambient/AmbientBehaviorManager.ts
frontend/src/ambient/SpaceAmbientManager.ts
frontend/src/analysis/AnalysisApplicationController.ts
frontend/src/analysis/api/AnalysisApiClient.ts
frontend/src/analysis/buffer/BehaviorDataBuffer.ts
frontend/src/analysis/cameras/CameraConfig.ts
frontend/src/analysis/cameras/CameraManager.ts
frontend/src/analysis/cameras/CameraTypes.ts
frontend/src/analysis/config/AnalysisConfig.ts
frontend/src/analysis/features/BlinkFeatureExtractor.ts
frontend/src/analysis/features/FeatureMath.ts
frontend/src/analysis/features/FullBodyFeatureExtractor.ts
frontend/src/analysis/features/HandFeatureExtractor.ts
frontend/src/analysis/features/HeadFeatureExtractor.ts
frontend/src/analysis/features/MovementFeatureExtractor.ts
frontend/src/analysis/features/OrientationFeatureExtractor.ts
frontend/src/analysis/features/TrunkFeatureExtractor.ts
frontend/src/analysis/features/VisionGeometry.ts
frontend/src/analysis/mediapipe/FaceAnalysisService.ts
frontend/src/analysis/mediapipe/HandAnalysisService.ts
frontend/src/analysis/mediapipe/MediaPipe.worker.js
frontend/src/analysis/mediapipe/MediaPipeManager.ts
frontend/src/analysis/mediapipe/MediaPipeRuntime.ts
frontend/src/analysis/mediapipe/PoseAnalysisService.ts
frontend/src/analysis/mediapipe/VisionVideo.ts
frontend/src/analysis/mediapipe/VisionWorkerClient.ts
frontend/src/analysis/mediapipe/VisionWorkerHandler.ts
frontend/src/analysis/mediapipe/VisionWorkerProtocol.ts
frontend/src/analysis/synchronization/ActivityContextAdapter.ts
frontend/src/analysis/synchronization/DataSyncManager.ts
frontend/src/analysis/tests/ActivityContextAdapter.test.ts
frontend/src/analysis/tests/AnalysisPrivacy.test.ts
frontend/src/analysis/tests/AnalysisScheduler.test.ts
frontend/src/analysis/tests/AnalysisSessionManager.test.ts
frontend/src/analysis/tests/AsyncTracking.test.ts
frontend/src/analysis/tests/BehaviorDataBuffer.test.ts
frontend/src/analysis/tests/CameraManager.test.ts
frontend/src/analysis/tests/ConnectionMonitor.test.ts
frontend/src/analysis/tests/DataSyncManager.test.ts
frontend/src/analysis/tests/FeatureExtractors.test.ts
frontend/src/analysis/tests/LandmarkOverlayRenderer.test.ts
frontend/src/analysis/tests/MediaPipeManager.test.ts
frontend/src/analysis/tests/VisionInputParity.test.ts
frontend/src/analysis/tests/VisionMetrics.test.ts
frontend/src/analysis/tests/VisionServices.test.ts
frontend/src/analysis/tests/VisionWorker.test.ts
frontend/src/analysis/tracking/AnalysisSessionManager.ts
frontend/src/analysis/tracking/BehaviorTrackingManager.ts
frontend/src/analysis/types/AnalysisTypes.ts
frontend/src/analysis/types/BehaviorTypes.ts
frontend/src/analysis/ui/AnalysisDebugOverlay.ts
frontend/src/analysis/ui/EvaluationSetupView.ts
frontend/src/analysis/ui/LandmarkOverlayRenderer.ts
frontend/src/art/ArtGeometry.ts
frontend/src/assets/hero.png
frontend/src/assets/typescript.svg
frontend/src/assets/vite.svg
frontend/src/audio/AudioConfig.ts
frontend/src/audio/AudioManager.ts
frontend/src/camera/CameraManager.ts
frontend/src/characters/CharacterConfig.ts
frontend/src/characters/CharacterManager.ts
frontend/src/characters/CharacterTypes.ts
frontend/src/characters/MuseumCharacterManager.ts
frontend/src/characters/README.md
frontend/src/characters/SpaceCharacterConfig.ts
frontend/src/characters/SpaceCharacterManager.ts
frontend/src/dev/RenderingReviewRecorder.ts
frontend/src/dev/flowPreview.ts
frontend/src/dev/guidePreview.ts
frontend/src/dev/visualBenchmark.ts
frontend/src/distractors/CPTDistractorManager.ts
frontend/src/distractors/DistractorManager.ts
frontend/src/environment/ActivityCheckpoint.ts
frontend/src/environment/ClassroomBuilder.ts
frontend/src/environment/ExplorationAccents.ts
frontend/src/environment/ExplorationArtDirection.ts
frontend/src/environment/ExplorationVisuals.ts
frontend/src/environment/ModernGeometry.ts
frontend/src/environment/MuseumBuilder.ts
frontend/src/environment/SpaceStationBuilder.ts
frontend/src/environment/SurfaceMaterials.ts
frontend/src/environment/tests/ArtGeometry.test.ts
frontend/src/environment/tests/Checkpoint.test.ts
frontend/src/environment/tests/CheckpointMarker.test.ts
frontend/src/environment/tests/CheckpointScenes.test.ts
frontend/src/environment/tests/ModernGeometry.test.ts
frontend/src/flow/EvaluationFlow.ts
frontend/src/flow/EvaluationJourney.ts
frontend/src/flow/MenuHost.ts
frontend/src/flow/flow.css
frontend/src/flow/tests/EvaluationFlow.test.ts
frontend/src/guides/CharacterAnimationController.ts
frontend/src/guides/GuideCharacter.ts
frontend/src/guides/GuideNarrationLog.ts
frontend/src/guides/GuideSceneConfiguration.ts
frontend/src/guides/LipSyncController.ts
frontend/src/guides/SpeechPlaybackService.ts
frontend/src/guides/TutorialFlowController.ts
frontend/src/guides/VirtualGuideManager.ts
frontend/src/guides/VisualRuleDemo.ts
frontend/src/guides/guide.css
frontend/src/guides/host-narration.es.json
frontend/src/guides/narration.es.json
frontend/src/guides/tests/GuideSafety.test.ts
frontend/src/guides/tests/VisualRuleDemo.test.ts
frontend/src/main.ts
frontend/src/metrics/CPTMetricsManager.ts
frontend/src/metrics/MetricsManager.ts
frontend/src/performance/PerformanceProbe.ts
frontend/src/scenes/ClassroomScene.ts
frontend/src/scenes/SceneVisuals.ts
frontend/src/scenes/SpaceStationScene.ts
frontend/src/scenes/VisualDiscriminationScene.ts
frontend/src/specialist/PrivacyFooter.ts
frontend/src/specialist/SpecialistAccess.ts
frontend/src/specialist/SpecialistApp.ts
frontend/src/specialist/SpecialistComponents.ts
frontend/src/specialist/SpecialistDataApi.ts
frontend/src/specialist/SpecialistResultsView.ts
frontend/src/style.css
frontend/src/ui/ExplorationHud.ts
frontend/src/ui/ExplorationPreferences.ts
frontend/src/ui/ExplorationQuality.ts
frontend/src/ui/ScenarioArtwork.ts
frontend/src/ui/ScenarioPresentation.ts
frontend/src/ui/ScenarioSelector.ts
frontend/src/ui/world-ui.css
frontend/src/v1.css
frontend/tsconfig.json
```

</details>
