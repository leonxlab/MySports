import type { WorkerApp } from "../../core/worker-app";
import { listNotificationsSchema, notificationIdSchema } from "./schema";
import { createNotificationsService } from "./service";

export async function routes(app: WorkerApp) {
  const notifications = createNotificationsService(app.ctx);

  app.get("/", { preHandler: app.requireRole() }, async (request) => {
    const input = listNotificationsSchema.parse(request.query);
    return notifications.list(request.user!.id, input);
  });

  app.post("/read-all", { preHandler: app.requireRole() }, async (request) =>
    notifications.markAllRead(request.user!.id),
  );

  app.post<{ Params: { id: string } }>(
    "/:id/read",
    { preHandler: app.requireRole() },
    async (request) => {
      const { id } = notificationIdSchema.parse(request.params);
      return notifications.markRead(request.user!.id, id);
    },
  );
}
