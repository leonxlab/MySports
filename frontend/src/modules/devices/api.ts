import { apiClient } from "@/lib/api-client";
import { connectRealtime, type RealtimeStatus } from "@/lib/realtime";
import { getSupabase } from "@/lib/supabase";
import type { Sport } from "@/modules/venues";
import type {
  Calibration,
  Capability,
  DeviceRole,
  DeviceView,
  DevicesLiveMessage,
  SessionView,
  SignedSegment,
  SignSegmentBody,
} from "./types";

// Panggilan API modul devices. Daftar endpoint: backend/src/modules/devices/README.md
export const devicesApi = {
  /** Buat sesi pairing (kode sesi dan QR) [coach] */
  createSession: (body: { matchId?: string; sport?: Sport }) =>
    apiClient.request<SessionView>("POST", "/devices/sessions", { body }),
  /** Pasang device dengan kode */
  joinSession: (code: string, role: DeviceRole) =>
    apiClient.request<{ session: SessionView; device: DeviceView }>("POST", "/devices/sessions/join", {
      body: { code, role },
    }),
  /** Status sesi dan device */
  getSession: (id: string) => apiClient.request<SessionView>("GET", "/devices/sessions/:id", { params: { id } }),
  /** Laporkan kemampuan device */
  reportCapability: (id: string, body: Capability) =>
    apiClient.request<DeviceView>("POST", "/devices/sessions/:id/capability", { params: { id }, body }),
  heartbeat: (id: string) => apiClient.request<DeviceView>("POST", "/devices/sessions/:id/heartbeat", { params: { id } }),
  /** Catat persetujuan pemain sebelum direkam */
  recordConsent: (id: string) =>
    apiClient.request<SessionView>("POST", "/devices/sessions/:id/consent", { params: { id }, body: { agreed: true } }),
  /** Simpan kalibrasi (bentuk: contracts/calibration.schema.json) [coach] */
  saveCalibration: (id: string, body: Calibration) =>
    apiClient.request<SessionView>("POST", "/devices/sessions/:id/calibration", { params: { id }, body }),
  /** Minta signed URL upload segmen (maks 50 MB) */
  signSegmentUpload: (id: string, body: SignSegmentBody) =>
    apiClient.request<SignedSegment>("POST", "/devices/sessions/:id/segments/sign", { params: { id }, body }),
  /** Tandai segmen siap diproses */
  markSegmentUploaded: (id: string, segmentId: string) =>
    apiClient.request<{ segmentId: string; status: string }>(
      "POST",
      "/devices/sessions/:id/segments/:segmentId/uploaded",
      { params: { id, segmentId } },
    ),
  /** Unggah langsung ke Supabase Storage lewat signed URL, tidak lewat backend (rules.md bagian 2). */
  async uploadToSignedUrl(signed: SignedSegment, blob: Blob) {
    const { error } = await getSupabase().storage.from("segments").uploadToSignedUrl(signed.path, signed.token, blob, {
      contentType: blob.type,
      upsert: true,
    });
    if (error) throw error;
  },
  /**
   * Langganan WebSocket status sesi dengan tiket sekali pakai dan sambung ulang otomatis
   * (lib/realtime.ts). Mengembalikan fungsi berhenti.
   */
  subscribeLive: (
    id: string,
    onMessage: (msg: DevicesLiveMessage) => void,
    onStatus?: (status: RealtimeStatus) => void,
  ) =>
    connectRealtime({
      channel: `devices:${id}`,
      path: `/devices/sessions/${encodeURIComponent(id)}/live`,
      // Bentuk pesan ditentukan backend (devices/types.ts DevicesLiveMessage); pemanggil tetap memeriksa `type`.
      onMessage: (msg) => onMessage(msg as DevicesLiveMessage),
      onStatus,
    }),
};
