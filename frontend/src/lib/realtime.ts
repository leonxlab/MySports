import { ApiError, apiClient } from "./api-client";
import { env } from "./env";

/**
 * Satu-satunya pintu WebSocket ke backend (rute `/live`). Alur (backend/src/modules/realtime/README.md):
 * 1. Minta tiket sekali pakai: POST /api/v1/realtime/tickets { channel } lewat apiClient.
 * 2. Buka `ws(s)://<api>/api/v1/<path>?ticket=<tiket>`. Token login tidak pernah masuk URL.
 * 3. Putus: sambung ulang dengan backoff eksponensial + jitter (maks 30 detik), selalu dengan tiket baru.
 * 4. Ditutup 4403 (tidak berhak) atau tiket ditolak permanen (belum login, dsb.): berhenti dan laporkan status.
 * Polling di hook tetap jalan sebagai cadangan; helper ini hanya menambah jalur cepat.
 */

/** Kode tutup dari backend/src/core/realtime.ts */
export const WS_CLOSE_UNAUTHORIZED = 4401;
export const WS_CLOSE_FORBIDDEN = 4403;

export const BACKOFF_BASE_MS = 1_000;
export const BACKOFF_MAX_MS = 30_000;
/**
 * Lama koneksi harus bertahan (dihitung dari pesan pertama) sebelum hitungan backoff kembali ke 0.
 * Server mengirim `subscribed` segera setelah menerima socket, jadi pesan pertama saja belum bukti
 * koneksi sehat: kalau server menerima lalu langsung menutup (restart Durable Object, deploy, error),
 * reset di pesan pertama membuat klien menyambung ulang tiap 0,5-1 detik tanpa pernah melambat.
 */
export const STABLE_CONNECTION_MS = 10_000;

export type RealtimeStatus =
  /** Sedang minta tiket atau membuka koneksi pertama kali. */
  | "connecting"
  /** Terhubung dan sudah menerima pesan pertama dari server. */
  | "open"
  /** Putus; menunggu jadwal sambung ulang. */
  | "reconnecting"
  /** Server menolak akses ke kanal (4403 atau 403). Tidak menyambung ulang. */
  | "forbidden"
  /** Tiket tidak bisa diterbitkan untuk sesi ini (belum login, profil belum ada, kanal salah). Tidak menyambung ulang. */
  | "unavailable"
  /** Dihentikan oleh pemanggil (cleanup). */
  | "closed";

export interface RealtimeTicket {
  ticket: string;
  expiresAt: string;
}

/** Bagian minimal WebSocket yang dipakai helper ini (memudahkan test tanpa browser). */
export interface RealtimeSocket {
  onmessage: ((ev: MessageEvent) => void) | null;
  onclose: ((ev: CloseEvent) => void) | null;
  close(code?: number, reason?: string): void;
}

export interface RealtimeDeps {
  requestTicket(channel: string): Promise<RealtimeTicket>;
  createSocket(url: string): RealtimeSocket;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  random(): number;
  apiUrl: string;
}

export interface ConnectRealtimeOptions {
  /** Kanal backend, contoh `match:<id>` atau `devices:<id>`. Harus sama dengan channelOf di rute. */
  channel: string;
  /** Path rute WS di bawah /api/v1, contoh `/match/<id>/live`. */
  path: string;
  /** Pesan JSON dari server (sudah di-parse). */
  onMessage(message: unknown): void;
  onStatus?(status: RealtimeStatus): void;
}

/** Ubah base URL API http(s) menjadi ws(s) lalu pasang tiket. */
export function buildLiveUrl(apiUrl: string, path: string, ticket: string): string {
  const url = new URL(`${apiUrl.replace(/\/+$/, "")}/api/v1${path.startsWith("/") ? path : `/${path}`}`);
  if (url.protocol === "https:") url.protocol = "wss:";
  else if (url.protocol === "http:") url.protocol = "ws:";
  url.search = "";
  url.searchParams.set("ticket", ticket);
  return url.toString();
}

/**
 * Jeda sebelum percobaan ke-`attempt` (mulai 0): batas = min(30 dtk, 1 dtk * 2^attempt),
 * lalu "equal jitter": setengah batas tetap + setengah acak, supaya klien tidak menyerbu bersamaan
 * tetapi jeda tidak pernah nol.
 */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.min(safeAttempt, 30));
  const half = ceiling / 2;
  return Math.round(half + random() * half);
}

/** Setelah socket tertutup: sambung ulang kecuali server menyatakan tidak berhak (4403). */
export function shouldReconnect(closeCode: number): boolean {
  return closeCode !== WS_CLOSE_FORBIDDEN;
}

/**
 * Status permanen bila permintaan tiket gagal karena hal yang tidak akan berubah dengan mencoba lagi;
 * `null` berarti boleh dicoba lagi (jaringan, 429, 5xx).
 */
export function ticketFailureStatus(error: unknown): "forbidden" | "unavailable" | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 403) return "forbidden";
  if (error.status === 400 || error.status === 401 || error.status === 409) return "unavailable";
  return null;
}

const browserDeps = (): RealtimeDeps => ({
  requestTicket: (channel) =>
    apiClient.request<RealtimeTicket>("POST", "/realtime/tickets", { body: { channel } }),
  createSocket: (url) => new WebSocket(url),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
  random: Math.random,
  apiUrl: env.apiUrl,
});

/**
 * Buka kanal realtime dengan tiket dan sambung ulang otomatis.
 * Mengembalikan fungsi cleanup yang menutup socket dan menghentikan sambung ulang.
 */
export function connectRealtime(options: ConnectRealtimeOptions, deps: RealtimeDeps = browserDeps()): () => void {
  let stopped = false;
  let attempt = 0;
  let socket: RealtimeSocket | null = null;
  let timer: unknown = null;
  /** Timer "koneksi stabil": bila socket bertahan STABLE_CONNECTION_MS, backoff kembali dari awal. */
  let stableTimer: unknown = null;

  const clearStableTimer = () => {
    if (stableTimer !== null) deps.clearTimeout(stableTimer);
    stableTimer = null;
  };

  const report = (status: RealtimeStatus) => options.onStatus?.(status);

  const scheduleReconnect = () => {
    if (stopped) return;
    report("reconnecting");
    const delay = backoffDelay(attempt, deps.random);
    attempt += 1;
    timer = deps.setTimeout(() => {
      timer = null;
      void open();
    }, delay);
  };

  const open = async () => {
    if (stopped) return;
    let ticket: RealtimeTicket;
    try {
      ticket = await deps.requestTicket(options.channel);
    } catch (error) {
      if (stopped) return;
      const permanent = ticketFailureStatus(error);
      if (permanent) {
        stopped = true;
        report(permanent);
        return;
      }
      console.warn(`Tiket realtime ${options.channel} gagal, dicoba lagi`, error);
      scheduleReconnect();
      return;
    }
    if (stopped) return;

    let ws: RealtimeSocket;
    try {
      ws = deps.createSocket(buildLiveUrl(deps.apiUrl, options.path, ticket.ticket));
    } catch (error) {
      console.warn(`WebSocket ${options.channel} gagal dibuka`, error);
      scheduleReconnect();
      return;
    }
    socket = ws;
    let subscribed = false;

    ws.onmessage = (ev) => {
      if (socket !== ws) return;
      if (!subscribed) {
        // Pesan pertama (`subscribed`) berarti server menerima socket. Hitungan backoff baru kembali
        // ke 0 setelah koneksi bertahan STABLE_CONNECTION_MS (lihat konstanta di atas).
        subscribed = true;
        report("open");
        clearStableTimer();
        stableTimer = deps.setTimeout(() => {
          stableTimer = null;
          if (socket === ws) attempt = 0;
        }, STABLE_CONNECTION_MS);
      }
      let message: unknown;
      try {
        message = JSON.parse(String(ev.data));
      } catch (error) {
        console.warn(`Pesan realtime ${options.channel} bukan JSON, diabaikan`, error);
        return;
      }
      options.onMessage(message);
    };
    ws.onclose = (ev) => {
      if (socket !== ws) return;
      socket = null;
      clearStableTimer();
      if (stopped) return;
      if (!shouldReconnect(ev.code)) {
        stopped = true;
        report("forbidden");
        return;
      }
      // onerror selalu diikuti onclose, jadi sambung ulang cukup diatur di sini.
      scheduleReconnect();
    };
  };

  report("connecting");
  void open();

  return () => {
    const wasActive = !stopped;
    stopped = true;
    if (timer !== null) deps.clearTimeout(timer);
    timer = null;
    clearStableTimer();
    const ws = socket;
    socket = null;
    ws?.close(1000, "client closed");
    if (wasActive) report("closed");
  };
}
