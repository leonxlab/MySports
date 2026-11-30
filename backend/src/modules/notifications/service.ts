import type { AppContext } from "../../core/context";
import { AppError, notFound } from "../../core/errors";

type NotificationInput = {
  user_id: string;
  kind: string;
  title: string;
  body: string;
  href: string;
};

type Cursor = { created_at: string; id: string };

function encodeCursor(cursor: Cursor) {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

function decodeCursor(value?: string): Cursor | undefined {
  if (!value) return undefined;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("created_at" in parsed) ||
      !("id" in parsed) ||
      typeof parsed.created_at !== "string" ||
      typeof parsed.id !== "string"
    ) {
      throw new Error("invalid cursor");
    }
    return { created_at: parsed.created_at, id: parsed.id };
  } catch {
    throw new AppError(400, "INVALID_CURSOR", "Cursor notifikasi tidak valid");
  }
}

export function createNotificationsService(ctx: AppContext) {
  const { supabase } = ctx;

  return {
    async list(userId: string, input: { limit: number; cursor?: string }) {
      const cursor = decodeCursor(input.cursor);
      let query = supabase
        .from("notifications")
        .select("id, kind, title, body, href, created_at, read_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(input.limit + 1);
      if (cursor) {
        query = query.or(
          `created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`,
        );
      }

      const { data, error } = await query;
      if (error) throw error;
      const rows = data ?? [];
      const hasMore = rows.length > input.limit;
      const items = rows.slice(0, input.limit);
      const last = items.at(-1);
      return {
        items: items.map((item) => ({ ...item, unread: item.read_at === null })),
        next_cursor:
          hasMore && last
            ? encodeCursor({ created_at: last.created_at, id: last.id })
            : null,
      };
    },

    async markRead(userId: string, id: string) {
      const { data, error } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id)
        .eq("user_id", userId)
        .select("id, read_at")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw notFound("NOTIFICATION_NOT_FOUND", "Notifikasi tidak ditemukan");
      return data;
    },

    async markAllRead(userId: string) {
      const { data, error } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("user_id", userId)
        .select("id");
      if (error) throw error;
      return { updated: data?.length ?? 0 };
    },

    async create(input: NotificationInput) {
      const { data, error } = await supabase
        .from("notifications")
        .insert(input)
        .select("id, user_id, kind, title, body, href, created_at, read_at")
        .single();
      if (error) throw error;
      return data;
    },

    async createMany(userIds: string[], input: Omit<NotificationInput, "user_id">) {
      const recipients = [...new Set(userIds)];
      if (recipients.length === 0) return [];
      const rows = recipients.map((user_id) => ({ user_id, ...input }));
      const { data, error } = await supabase
        .from("notifications")
        .insert(rows)
        .select("id, user_id, kind, title, body, href, created_at, read_at");
      if (error) throw error;
      return data ?? [];
    },

    async notifyAdmins(input: Omit<NotificationInput, "user_id">) {
      const { data, error } = await supabase
        .from("user_roles")
        .select("user_id")
        .eq("role", "admin");
      if (error) throw error;
      return this.createMany((data ?? []).map((row) => row.user_id as string), input);
    },
  };
}

export type NotificationsService = ReturnType<typeof createNotificationsService>;
