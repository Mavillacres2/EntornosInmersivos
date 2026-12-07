import { cancelledVisionRequest } from "./VisionWorkerProtocol";
import type { VisionCommand, VisionResponse } from "./VisionWorkerProtocol";

/** RPC only: no inference, timers for trials, or feature calculations on this side. */
export class VisionWorkerClient {
  private readonly worker: Worker;
  private nextId = 1;
  private failure: Error | null = null;
  private readonly pending = new Map<number, {
    resolve: (response: VisionResponse) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();

  constructor(worker: Worker) {
    this.worker = worker;
    worker.onmessage = (event: MessageEvent<VisionResponse>) => {
      const response = event.data;
      const operation = this.pending.get(response.id);
      if (!operation) return;
      this.pending.delete(response.id);
      clearTimeout(operation.timer);
      if (response.type === "error") operation.reject(new Error(response.message));
      else operation.resolve(response);
    };
    worker.onerror = event => {
      event.preventDefault();
      this.fail(new Error(event.message || "El Worker de detección dejó de responder."));
    };
    worker.onmessageerror = () => this.fail(new Error("No se pudo recibir la detección del Worker."));
  }

  request(command: VisionCommand, transfers: Transferable[] = []): Promise<VisionResponse> {
    if (this.failure) return Promise.reject(this.failure);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.fail(new Error("Se agotó el tiempo de espera del Worker de detección."));
      }, command.type === "initialize" ? 120_000 : 15_000);
      this.pending.set(id, { resolve, reject, timer });
      try { this.worker.postMessage({ ...command, id }, transfers); }
      catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  dispose(): void { this.fail(cancelledVisionRequest()); }

  private fail(error: Error): void {
    if (this.failure) return;
    this.failure = error;
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    this.pending.clear();
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.onmessageerror = null;
    this.worker.terminate();
  }
}
