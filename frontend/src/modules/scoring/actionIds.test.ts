import { describe, expect, it } from "vitest";
import { createActionIds, manualActionKey, randomUuid, replayNotice } from "./actionIds";

function sequentialIds() {
  let n = 0;
  return () => `id-${++n}`;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const goalHome = manualActionKey({ kind: "goal", team: "home" });
const goalAway = manualActionKey({ kind: "goal", team: "away" });

describe("createActionIds (B4: clientEventId per aksi pengguna)", () => {
  it("retry aksi yang sama setelah gagal memakai id yang sama", () => {
    const ids = createActionIds(sequentialIds());
    const first = ids.idFor(goalHome);
    // request gagal (galat jaringan): tidak di-settle, pengguna menekan lagi
    expect(ids.idFor(goalHome)).toBe(first);
  });

  it("double tap sebelum respons pertama datang memakai id yang sama", () => {
    const ids = createActionIds(sequentialIds());
    expect(ids.idFor(goalHome)).toBe(ids.idFor(goalHome));
  });

  it("setelah berhasil, aksi berikutnya dengan isi sama adalah aksi baru", () => {
    const ids = createActionIds(sequentialIds());
    const first = ids.idFor(goalHome);
    ids.settle(goalHome);
    expect(ids.idFor(goalHome)).not.toBe(first);
  });

  it("aksi dengan isi berbeda selalu mendapat id baru", () => {
    const ids = createActionIds(sequentialIds());
    const home = ids.idFor(goalHome);
    const away = ids.idFor(goalAway);
    expect(away).not.toBe(home);
    // aksi lama yang ditinggalkan dianggap aksi baru bila ditekan lagi
    expect(ids.idFor(goalHome)).not.toBe(home);
  });

  it("settle untuk aksi lain tidak menghapus id aksi yang sedang tertunda", () => {
    const ids = createActionIds(sequentialIds());
    const home = ids.idFor(goalHome);
    ids.settle(goalAway);
    expect(ids.idFor(goalHome)).toBe(home);
  });

  it("bawaan menghasilkan UUID v4 (format yang diterima backend)", () => {
    expect(createActionIds().idFor(goalHome)).toMatch(UUID_V4);
  });
});

describe("randomUuid", () => {
  it("tanpa crypto.randomUUID (HTTP non-localhost) tetap menghasilkan UUID v4 unik", () => {
    // Bayangi method prototipe dengan properti milik objek, lalu hapus lagi di finally.
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
    try {
      const a = randomUuid();
      const b = randomUuid();
      expect(a).toMatch(UUID_V4);
      expect(b).toMatch(UUID_V4);
      expect(a).not.toBe(b);
    } finally {
      Reflect.deleteProperty(crypto, "randomUUID");
    }
  });
});

describe("manualActionKey", () => {
  it("membedakan poin, pencetak, dan label aksi", () => {
    const base = { kind: "basket_made", team: "home", points: 2 };
    expect(manualActionKey(base)).not.toBe(manualActionKey({ ...base, points: 3 }));
    expect(manualActionKey(base)).not.toBe(manualActionKey({ ...base, scorerId: "p1" }));
    expect(manualActionKey(base)).not.toBe(manualActionKey({ ...base, action: "layup" }));
    expect(manualActionKey(base)).toBe(manualActionKey({ ...base }));
  });
});

describe("replayNotice (B4: replay tidak boleh menelan poin baru tanpa pesan)", () => {
  it("jawaban replay memberi pesan, aksi baru tidak", () => {
    expect(replayNotice({ replayed: true })).toMatch(/sudah tercatat/);
    expect(replayNotice({ replayed: false })).toBeNull();
    expect(replayNotice({})).toBeNull();
  });

  it("setelah replay di-settle, tap berikutnya dengan isi sama mendapat id baru", () => {
    const ids = createActionIds(sequentialIds());
    const first = ids.idFor(goalHome);
    // galat jaringan, lalu tap ulang: id sama, backend menjawab replayed=true
    expect(ids.idFor(goalHome)).toBe(first);
    ids.settle(goalHome);
    expect(ids.idFor(goalHome)).not.toBe(first);
  });
});
