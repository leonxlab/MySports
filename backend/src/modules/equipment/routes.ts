import type { WorkerApp } from "../../core/worker-app";
import {
  createEquipmentSchema,
  equipmentIdSchema,
  equipmentRequestParamsSchema,
  listEquipmentSchema,
  requestEquipmentSchema,
  reviewEquipmentRequestSchema,
  updateEquipmentSchema,
} from "./schema";
import { createEquipmentService } from "./service";

export async function routes(app: WorkerApp) {
  const equipment = createEquipmentService(app.ctx);

  app.get("/", { preHandler: app.requireRole() }, async (request) => {
    const input = listEquipmentSchema.parse(request.query);
    return equipment.list(request.user!.id, input);
  });

  app.get<{ Params: { id: string } }>(
    "/:id",
    { preHandler: app.requireRole() },
    async (request) => {
      const { id } = equipmentIdSchema.parse(request.params);
      return equipment.get(request.user!.id, id);
    },
  );

  app.post("/", { preHandler: app.requireRole() }, async (request) => {
    const input = createEquipmentSchema.parse(request.body);
    return equipment.create(request.user!.id, input);
  });

  app.patch<{ Params: { id: string } }>(
    "/:id",
    { preHandler: app.requireRole() },
    async (request) => {
      const { id } = equipmentIdSchema.parse(request.params);
      const input = updateEquipmentSchema.parse(request.body);
      return equipment.update(request.user!.id, id, input);
    },
  );

  app.post<{ Params: { id: string } }>(
    "/:id/rent",
    { preHandler: app.requireRole() },
    async (request) => {
      const { id } = equipmentIdSchema.parse(request.params);
      const input = requestEquipmentSchema.parse(request.body);
      return equipment.request(request.user!.id, id, input);
    },
  );

  app.patch<{ Params: { id: string; requestId: string } }>(
    "/:id/requests/:requestId",
    { preHandler: app.requireRole() },
    async (request) => {
      const params = equipmentRequestParamsSchema.parse(request.params);
      const input = reviewEquipmentRequestSchema.parse(request.body);
      return equipment.reviewRequest(request.user!.id, params.id, params.requestId, input);
    },
  );
}
