import { analyzeBehavior, compileBehaviorModel } from "./behavior-analysis";

let cancelled = false;
self.onmessage = event => {
  const request = event.data || {};
  if (request.type === "cancel") { cancelled = true; return; }
  if (request.type !== "analyze") return;
  cancelled = false;
  try {
    const compiled = compileBehaviorModel(request.source, request.diagram);
    const report = analyzeBehavior(compiled.model, compiled.diagnostics, {
      seed: request.seed,
      cancelled: () => cancelled,
      progress: progress => self.postMessage({ type: "progress", requestId: request.requestId, progress })
    });
    self.postMessage({ type: "result", requestId: request.requestId, report, model: compiled.model });
  } catch (error) {
    self.postMessage({ type: "error", requestId: request.requestId, message: error instanceof Error ? error.message : "Analysis failed." });
  }
};
