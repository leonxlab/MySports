/**
 * Kunci idempotensi input skor manual (`clientEventId`, backend audit B4).
 *
 * Satu UUID per aksi pengguna. Aturannya:
 * - Aksi yang sama (isi sama) diulang SEBELUM aksi sebelumnya berhasil (retry setelah galat jaringan,
 *   atau tap kedua yang lolos sebelum tombol dinonaktifkan) memakai id yang sama. Bila request pertama
 *   ternyata sudah tersimpan, backend membalas papan skor tanpa menambah poin lagi.
 * - Setelah berhasil (`settle`), aksi berikutnya mendapat id baru walau isinya sama (poin kedua yang sah).
 * - Aksi dengan isi berbeda selalu mendapat id baru.
 *
 * Batasnya: setelah galat, klien tidak bisa membedakan "ulangi aksi tadi" dari "poin baru yang isinya
 * sama" (misal +1 tuan rumah dua kali di cabang rally). Karena itu backend menandai jawaban replay
 * dengan `replayed: true` dan UI WAJIB menampilkan replayNotice: Coach tahu tidak ada poin baru, lalu
 * menekan lagi (id baru, karena sudah di-settle) bila memang poin berikutnya.
 */
export interface ActionIds {
  /** Id untuk aksi dengan kunci isi `key`. */
  idFor(key: string): string;
  /** Aksi `key` berhasil disimpan: aksi berikutnya adalah aksi baru. */
  settle(key: string): void;
}

/**
 * UUID v4. `crypto.randomUUID` hanya ada di secure context (HTTPS/localhost); saat controller dibuka
 * lewat HTTP di jaringan lokal, dipakai `crypto.getRandomValues` (tersedia di semua konteks).
 */
export function randomUuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function createActionIds(newId: () => string = randomUuid): ActionIds {
  let pending: { key: string; id: string } | null = null;
  return {
    idFor(key) {
      if (pending?.key !== key) pending = { key, id: newId() };
      return pending.id;
    },
    settle(key) {
      if (pending?.key === key) pending = null;
    },
  };
}

/** Kunci isi aksi manual: aksi dianggap sama bila semua bagian ini sama. */
export function manualActionKey(body: {
  kind: string;
  team: string;
  points?: number;
  scorerId?: string;
  action?: string;
}): string {
  return JSON.stringify([body.kind, body.team, body.points ?? null, body.scorerId ?? null, body.action ?? null]);
}

/**
 * Pesan untuk Coach saat backend menjawab replay (`replayed: true`): aksi tadi sudah tercatat
 * sebelumnya, tap ini tidak menambah poin. `null` bila aksi tersimpan sebagai poin baru.
 */
export function replayNotice(result: { replayed?: boolean }): string | null {
  return result.replayed
    ? "Aksi sebelumnya ternyata sudah tercatat, jadi tap ini tidak menambah poin. Tekan lagi bila ini poin baru."
    : null;
}
