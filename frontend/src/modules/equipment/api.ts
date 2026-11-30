import { apiClient } from "@/lib/api-client";
import type { CreateEquipmentInput, EquipmentItem, EquipmentRequestInput } from "./types";

export const equipmentApi = {
  searchEquipment: (query: { kind?: string; sport?: string; mine?: boolean; limit?: number } = {}) =>
    apiClient.request<EquipmentItem[]>("GET", "/equipment", { query }),
  getEquipment: (id: string) =>
    apiClient.request<EquipmentItem>("GET", "/equipment/:id", { params: { id } }),
  createEquipment: (input: CreateEquipmentInput) =>
    apiClient.request<EquipmentItem>("POST", "/equipment", { body: input }),
  updateEquipment: (id: string, input: Partial<CreateEquipmentInput> & { active?: boolean }) =>
    apiClient.request<EquipmentItem>("PATCH", "/equipment/:id", {
      params: { id },
      body: input,
    }),
  rentEquipment: (id: string, input: EquipmentRequestInput) =>
    apiClient.request("POST", "/equipment/:id/rent", { params: { id }, body: input }),
  reviewRequest: (id: string, requestId: string, status: "approved" | "rejected") =>
    apiClient.request("PATCH", "/equipment/:id/requests/:requestId", {
      params: { id, requestId },
      body: { status },
    }),
};
