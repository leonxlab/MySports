import { timingSafeEqual } from "node:crypto";
import { forbidden, unauthorized } from "./errors";
import { type AuthUser, evaluateAccess, type Role } from "./roles";
import type { WorkerApp, WorkerPreHandler, WorkerReply, WorkerRequest } from "./worker-app";
import type { AppContext } from "./context";

async function authenticate(app: WorkerApp, req: WorkerRequest) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) throw unauthorized();
  req.user = await resolveUser(app.ctx, header.slice(7));
}

/**
 * Verifikasi token Supabase dari header Authorization HTTP, lalu ambil role user.
 * WebSocket tidak lagi memakai token: lihat tiket sekali pakai di core/realtime.ts.
 */
export async function resolveUser(ctx: AppContext, token: string | undefined): Promise<AuthUser> {
  if (!token) throw unauthorized();

  const { data, error } = await ctx.supabase.auth.getUser(token);
  if (error || !data.user) throw unauthorized("Token tidak valid");

  return resolveUserById(ctx, data.user.id);
}

/**
 * Ambil role user dari id yang sudah terverifikasi oleh pemanggil (misalnya user_id dari
 * tiket realtime yang sah). Jangan dipanggil dengan id dari input klien yang belum diverifikasi.
 */
export async function resolveUserById(ctx: AppContext, userId: string): Promise<AuthUser> {
  const { data: rows, error: roleError } = await ctx.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (roleError) throw roleError;

  const roles = (rows ?? []).map((r) => r.role as Role);
  // akun yang baru signup dan belum bootstrap tetap dianggap "user"
  if (!roles.includes("user")) roles.push("user");
  return { id: userId, roles };
}

export function registerAuth(app: WorkerApp) {
  app.requireRole = (...roles: Role[]): WorkerPreHandler => {
    return async (req, _reply) => {
      await authenticate(app, req);
      const { allowed, audit } = evaluateAccess(req.user!.roles, roles);
      if (audit) req.adminBypass = true;
      if (!allowed) throw forbidden();
    };
  };

  app.requireServiceKey = async (req, _reply) => {
    const given = String(req.headers["x-service-key"] ?? "");
    const expected = app.ctx.env.YOLO_SERVICE_KEY;
    // perbandingan constant-time supaya tidak bocor lewat timing
    const a = Buffer.from(given, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw unauthorized();
  };

  // Catat aksi admin pada endpoint berrole (rules.md bagian 5)
  app.addHook("onResponse", async (req, reply) => {
    if (!req.adminBypass || reply.statusCode >= 400 || req.method === "GET") return;
    const { error } = await app.ctx.supabase.from("admin_audit_log").insert({
      admin_id: req.user!.id,
      method: req.method,
      path: req.url,
      target: { params: req.params ?? null },
    });
    if (error) req.log.error({ error }, "gagal menulis audit log");
  });
}
