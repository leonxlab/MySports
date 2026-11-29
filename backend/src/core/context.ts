import type { SupabaseClient } from "@supabase/supabase-js";
import type { Env } from "../config/env";
import type { RealtimeService } from "./realtime";

/** Dependensi yang dipakai semua modul. Dibuat sekali di server.ts. */
export interface AppContext {
  env: Env;
  supabase: SupabaseClient;
  realtime: RealtimeService;
}

export async function publishRealtime(
  ctx: AppContext,
  channel: string,
  message: unknown,
): Promise<void> {
  try {
    await ctx.realtime.publish(channel, message);
  } catch (error) {
    console.error("Realtime publish failed", error);
  }
}
