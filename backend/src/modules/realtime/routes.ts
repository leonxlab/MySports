import type { WorkerApp } from "../../core/worker-app";
import { issueTicketBody } from "./schema";
import { createRealtimeService } from "./service";

export async function routes(app: WorkerApp) {
  const realtime = createRealtimeService(app.ctx);

  // POST /api/v1/realtime/tickets: Tiket WebSocket sekali pakai untuk satu kanal [login]
  app.post("/tickets", { preHandler: app.requireRole() }, async (request, reply) => {
    const { channel } = issueTicketBody.parse(request.body);
    const result = await realtime.issueTicket(request.user!.id, channel);
    return reply.code(201).send(result);
  });
}
