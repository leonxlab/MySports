import { z } from "zod";

/** Kanal yang punya rute WebSocket: match/routes.ts (`match:<id>`) dan devices/routes.ts (`devices:<id>`). */
export const REALTIME_CHANNEL_PATTERN =
  /^(match|devices):[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export const issueTicketBody = z.object({
  channel: z
    .string()
    .regex(REALTIME_CHANNEL_PATTERN, "Kanal harus berbentuk match:<uuid> atau devices:<uuid>"),
});

export type IssueTicketBody = z.infer<typeof issueTicketBody>;
