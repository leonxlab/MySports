// @ts-ignore OpenNext generates this entrypoint during the build.
import openNextWorker from "./.open-next/worker.js";
import apiWorker from "../backend/src/worker";
import { RealtimeDurableObject } from "../backend/src/core/realtime-do";

interface WorkerEnv extends Record<string, unknown> {
  REALTIME: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  props: unknown;
}

export { RealtimeDurableObject };

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    executionContext: WorkerExecutionContext,
  ): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (
      pathname === "/health" ||
      pathname === "/healthz" ||
      pathname === "/api" ||
      pathname.startsWith("/api/")
    ) {
      return apiWorker.fetch(request, env, executionContext);
    }
    return openNextWorker.fetch(request, env, executionContext);
  },
};
