/// <reference lib="webworker" />

import { evaluateScreenerCsv } from "../lib/screener";

type WorkerRequest = {
  file: File;
};

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  try {
    self.postMessage({ type: "status", label: "Reading CSV…" });
    const text = await event.data.file.text();
    self.postMessage({ type: "status", label: "Applying screening rules…" });
    const run = evaluateScreenerCsv(text, event.data.file.name);
    self.postMessage({ type: "complete", run });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : "Unable to screen this CSV",
    });
  }
};

export {};
