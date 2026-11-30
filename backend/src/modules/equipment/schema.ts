import { z } from "zod";

const sportSchema = z.enum(["basketball", "badminton", "tennis", "padel", "futsal"]);
const kindSchema = z.enum(["offer", "request"]);

export const listEquipmentSchema = z.object({
  kind: kindSchema.optional(),
  sport: sportSchema.optional(),
  mine: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const equipmentIdSchema = z.object({
  id: z.string().uuid(),
});

export const equipmentRequestParamsSchema = z.object({
  id: z.string().uuid(),
  requestId: z.string().uuid(),
});

export const createEquipmentSchema = z.object({
  kind: kindSchema,
  sport: sportSchema.nullable().optional(),
  name: z.string().trim().min(1).max(120),
  condition: z.string().trim().min(1).max(200),
  quantity: z.number().int().min(1).max(100),
  period: z.string().trim().min(1).max(120),
  location: z.string().trim().min(1).max(200),
  price_per_day: z.number().finite().min(0).max(100_000_000).default(0),
  deposit: z.number().finite().min(0).max(100_000_000).default(0),
  description: z.string().trim().max(1000).nullable().optional(),
});

export const updateEquipmentSchema = createEquipmentSchema
  .partial()
  .extend({ active: z.boolean().optional() })
  .refine((value) => Object.keys(value).length > 0, "Tidak ada perubahan");

export const requestEquipmentSchema = z.object({
  period: z.string().trim().min(1).max(120),
  quantity: z.number().int().min(1).max(100).default(1),
  message: z.string().trim().max(1000).nullable().optional(),
});

export const reviewEquipmentRequestSchema = z.object({
  status: z.enum(["approved", "rejected"]),
});
