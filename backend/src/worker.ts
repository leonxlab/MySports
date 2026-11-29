import { createClient } from "@supabase/supabase-js";
import { buildApp } from "./app";
import { loadEnv } from "./config/env";
import { DurableRealtimeClient } from "./core/realtime";

interface DurableObjectStub {
  fetch(request: Request): Promise<Response>;
}

interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStub;
}

interface WorkerBindings extends Record<string, unknown> {
  REALTIME: DurableObjectNamespace;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  props: unknown;
}

const apps = new WeakMap<object, ReturnType<typeof buildApp>>();

async function getApp(bindings: WorkerBindings) {
  let app = apps.get(bindings);
  if (!app) {
    const env = loadEnv(bindings);
    const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });
    app = buildApp({
      env,
      supabase,
      realtime: new DurableRealtimeClient(bindings.REALTIME),
    });
    apps.set(bindings, app);
  }
  return app;
}

export default {
  async fetch(
    request: Request,
    bindings: WorkerBindings,
    executionContext: WorkerExecutionContext,
  ): Promise<Response> {
    const app = await getApp(bindings);
    return app.fetch(request, bindings, executionContext);
  },
};
