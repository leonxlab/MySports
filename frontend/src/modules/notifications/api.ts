import { apiClient } from "@/lib/api-client";
import type { NotificationPage } from "./types";

export const notificationsApi = {
  list: (query: { limit?: number; cursor?: string } = {}) =>
    apiClient.request<NotificationPage>("GET", "/notifications", { query }),
  markRead: (id: string) =>
    apiClient.request<{ id: string; read_at: string }>("POST", "/notifications/:id/read", {
      params: { id },
    }),
  markAllRead: () => apiClient.request<{ updated: number }>("POST", "/notifications/read-all"),
};
