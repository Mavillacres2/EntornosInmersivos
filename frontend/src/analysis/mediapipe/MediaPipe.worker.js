// Keep this small bootstrap as JavaScript: TS moduleDetection=force adds an
// `export {}` in development, which cannot execute in a classic worker.
// A classic worker is required by the unchanged MediaPipe WASM loader.
const handler = import("./VisionWorkerHandler").then(({ VisionWorkerHandler }) => new VisionWorkerHandler());
let queue = Promise.resolve();
self.onmessage = event => {
  // Serialize initialization, resets and inference without queueing animation frames.
  queue = queue.then(async () => { self.postMessage(await (await handler).handle(event.data)); })
    .catch(error => { self.postMessage({ id: event.data.id, type: "error",
      message: error instanceof Error ? error.message : String(error) }); });
};
