export type EquipmentKind = "offer" | "request";
export type EquipmentRequestStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface EquipmentRequest {
  id: string;
  item_id: string;
  requester_id: string;
  period: string;
  quantity: number;
  message: string | null;
  status: EquipmentRequestStatus;
  created_at: string;
  updated_at: string;
  requester?: { id: string; display_name: string } | null;
}

export interface EquipmentItem {
  id: string;
  owner_id: string;
  kind: EquipmentKind;
  sport: string | null;
  name: string;
  condition: string;
  quantity: number;
  period: string;
  location_label: string;
  price_per_day: number;
  deposit: number;
  description: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
  owner: { id: string; display_name: string } | null;
  requests: EquipmentRequest[];
}

export interface CreateEquipmentInput {
  kind: EquipmentKind;
  sport: string | null;
  name: string;
  condition: string;
  quantity: number;
  period: string;
  location: string;
  price_per_day: number;
  deposit: number;
  description?: string | null;
}

export interface EquipmentRequestInput {
  period: string;
  quantity: number;
  message?: string | null;
}
