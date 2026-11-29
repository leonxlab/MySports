import type { WorkerApp } from "../../core/worker-app";
import { createAdminService } from "./service";
import { listAuditSchema } from "./schema";

export async function routes(app: WorkerApp) {
  const admin = createAdminService(app.ctx);

  app.get("/overview", { preHandler: app.requireRole("admin") }, () => admin.getOverview());
  app.get("/audit-log", { preHandler: app.requireRole("admin") }, async (request) => {
    const input = listAuditSchema.parse(request.query);
    return admin.listAuditLog(input);
  });
}
