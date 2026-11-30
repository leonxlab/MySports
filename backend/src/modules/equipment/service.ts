import type { AppContext } from "../../core/context";
import { AppError, forbidden, notFound } from "../../core/errors";
import { createAccountsApi } from "../accounts";
import { createNotificationsApi } from "../notifications";
import type {
  createEquipmentSchema,
  listEquipmentSchema,
  requestEquipmentSchema,
  reviewEquipmentRequestSchema,
  updateEquipmentSchema,
} from "./schema";
import type { z } from "zod";

type CreateEquipmentInput = z.infer<typeof createEquipmentSchema>;
type ListEquipmentInput = z.infer<typeof listEquipmentSchema>;
type RequestEquipmentInput = z.infer<typeof requestEquipmentSchema>;
type ReviewEquipmentRequestInput = z.infer<typeof reviewEquipmentRequestSchema>;
type UpdateEquipmentInput = z.infer<typeof updateEquipmentSchema>;

const itemColumns =
  "id, owner_id, kind, sport, name, condition, quantity, period, location_label, price_per_day, deposit, description, active, created_at, updated_at";
const requestColumns =
  "id, item_id, requester_id, period, quantity, message, status, created_at, updated_at";

export function createEquipmentService(ctx: AppContext) {
  const { supabase } = ctx;
  const accounts = createAccountsApi(ctx);
  const notifications = createNotificationsApi(ctx);

  async function getItem(id: string) {
    const { data, error } = await supabase
      .from("equipment_items")
      .select(itemColumns)
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound("EQUIPMENT_NOT_FOUND", "Postingan alat tidak ditemukan");
    return data;
  }

  async function addOwner(item: Record<string, unknown>) {
    const [owner] = await accounts.getProfileSummaries([item.owner_id as string]);
    return { ...item, owner: owner ?? null };
  }

  async function addRequests(itemId: string) {
    const { data, error } = await supabase
      .from("equipment_requests")
      .select(requestColumns)
      .eq("item_id", itemId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    const rows = data ?? [];
    const profiles = await accounts.getProfileSummaries([
      ...new Set(rows.map((request) => request.requester_id as string)),
    ]);
    const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
    return rows.map((request) => ({
      ...request,
      requester: profileById.get(request.requester_id as string) ?? null,
    }));
  }

  return {
    async list(userId: string, input: ListEquipmentInput) {
      const mine = input.mine === "true";
      let query = supabase
        .from("equipment_items")
        .select(itemColumns)
        .order("created_at", { ascending: false })
        .limit(input.limit);
      if (mine) query = query.eq("owner_id", userId);
      else query = query.eq("active", true);
      if (input.kind) query = query.eq("kind", input.kind);
      if (input.sport) query = query.eq("sport", input.sport);
      const { data, error } = await query;
      if (error) throw error;
      const items = data ?? [];
      const [profiles, requests] = await Promise.all([
        accounts.getProfileSummaries([...new Set(items.map((item) => item.owner_id as string))]),
        mine
          ? Promise.all(items.map((item) => addRequests(item.id as string)))
          : Promise.resolve(items.map(() => [])),
      ]);
      const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
      return items.map((item, index) => ({
        ...item,
        owner: profileById.get(item.owner_id as string) ?? null,
        requests: requests[index],
      }));
    },

    async get(userId: string, id: string) {
      const item = await getItem(id);
      const owner = await addOwner(item);
      const requests =
        item.owner_id === userId
          ? await addRequests(id)
          : await (async () => {
              const { data, error } = await supabase
                .from("equipment_requests")
                .select(requestColumns)
                .eq("item_id", id)
                .eq("requester_id", userId)
                .order("created_at", { ascending: false });
              if (error) throw error;
              return data ?? [];
            })();
      return { ...owner, requests };
    },

    async create(userId: string, input: CreateEquipmentInput) {
      const { data, error } = await supabase
        .from("equipment_items")
        .insert({
          owner_id: userId,
          kind: input.kind,
          sport: input.sport ?? null,
          name: input.name,
          condition: input.condition,
          quantity: input.quantity,
          period: input.period,
          location_label: input.location,
          price_per_day: input.kind === "offer" ? input.price_per_day : 0,
          deposit: input.kind === "offer" ? input.deposit : 0,
          description: input.description ?? null,
          active: true,
        })
        .select(itemColumns)
        .single();
      if (error) throw error;
      await notifications.notifyAdmins({
        kind: "equipment",
        title: input.kind === "offer" ? "Penawaran alat baru" : "Permintaan alat baru",
        body: `${input.name} ditambahkan ke peminjaman alat.`,
        href: "/equipment",
      });
      return addOwner(data);
    },

    async update(userId: string, id: string, input: UpdateEquipmentInput) {
      const item = await getItem(id);
      if (item.owner_id !== userId) throw forbidden("Kamu tidak dapat mengubah postingan ini");
      const patch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (input.kind !== undefined) patch.kind = input.kind;
      if (input.sport !== undefined) patch.sport = input.sport;
      if (input.name !== undefined) patch.name = input.name;
      if (input.condition !== undefined) patch.condition = input.condition;
      if (input.quantity !== undefined) patch.quantity = input.quantity;
      if (input.period !== undefined) patch.period = input.period;
      if (input.location !== undefined) patch.location_label = input.location;
      if (input.price_per_day !== undefined) patch.price_per_day = input.price_per_day;
      if (input.deposit !== undefined) patch.deposit = input.deposit;
      if (input.description !== undefined) patch.description = input.description;
      if (input.active !== undefined) patch.active = input.active;

      const { data, error } = await supabase
        .from("equipment_items")
        .update(patch)
        .eq("id", id)
        .eq("owner_id", userId)
        .select(itemColumns)
        .maybeSingle();
      if (error) throw error;
      if (!data) throw notFound("EQUIPMENT_NOT_FOUND", "Postingan alat tidak ditemukan");
      return addOwner(data);
    },

    async request(userId: string, id: string, input: RequestEquipmentInput) {
      const item = await getItem(id);
      if (item.kind !== "offer" || !item.active) {
        throw new AppError(409, "EQUIPMENT_UNAVAILABLE", "Alat ini tidak tersedia untuk dipinjam");
      }
      if (item.owner_id === userId) {
        throw new AppError(400, "CANNOT_REQUEST_OWN_EQUIPMENT", "Kamu tidak dapat meminjam alat sendiri");
      }
      const { data, error } = await supabase
        .from("equipment_requests")
        .insert({
          item_id: id,
          requester_id: userId,
          period: input.period,
          quantity: input.quantity,
          message: input.message ?? null,
        })
        .select(requestColumns)
        .single();
      if (error?.code === "23505") {
        throw new AppError(409, "EQUIPMENT_REQUEST_EXISTS", "Permintaan pinjam kamu masih menunggu");
      }
      if (error) throw error;
      await notifications.create({
        user_id: item.owner_id as string,
        kind: "equipment",
        title: "Permintaan pinjam alat",
        body: `Ada permintaan untuk meminjam ${item.name as string}.`,
        href: `/equipment/${id}`,
      });
      return data;
    },

    async reviewRequest(
      ownerId: string,
      itemId: string,
      requestId: string,
      input: ReviewEquipmentRequestInput,
    ) {
      const item = await getItem(itemId);
      if (item.owner_id !== ownerId) throw forbidden("Kamu tidak dapat memproses permintaan ini");
      const { data, error } = await supabase
        .from("equipment_requests")
        .update({ status: input.status, updated_at: new Date().toISOString() })
        .eq("id", requestId)
        .eq("item_id", itemId)
        .eq("status", "pending")
        .select(requestColumns)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new AppError(409, "EQUIPMENT_REQUEST_PROCESSED", "Permintaan sudah diproses");
      }
      await notifications.create({
        user_id: data.requester_id as string,
        kind: "equipment",
        title: input.status === "approved" ? "Permintaan alat disetujui" : "Permintaan alat ditolak",
        body: `Permintaan untuk ${item.name as string} telah ${input.status === "approved" ? "disetujui" : "ditolak"}.`,
        href: `/equipment/${itemId}`,
      });
      return data;
    },
  };
}

export type EquipmentService = ReturnType<typeof createEquipmentService>;
