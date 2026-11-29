import "dotenv/config";
import { serve } from "@hono/node-server";
import { createClient } from "@supabase/supabase-js";
import { buildApp } from "./app";
import { loadEnv } from "./config/env";

async function main() {
  const env = loadEnv();
  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
  const app = await buildApp({
    env,
    supabase,
    realtime: {
      async publish() {
        throw new Error("Realtime publishing requires Cloudflare Durable Objects");
      },
      async connect() {
        return new Response("Realtime requires Cloudflare Durable Objects", { status: 501 });
      },
    },
  });
  serve({ fetch: app.fetch.bind(app), port: env.PORT, hostname: "0.0.0.0" });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
