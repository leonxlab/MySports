# Frontend modul scoring

Backend: `backend/src/modules/scoring/README.md`. Hanya tampilan, tanpa aturan bisnis.

Halaman:

- `/match/[id]/result`: Hasil match
- `/stats`: Statistik saya

Catatan:

- Input skor manual (`ManualActionPanel`) mengirim `clientEventId` per aksi (`actionIds.ts`): mengulang aksi yang sama setelah gagal atau tap ganda tidak menambah poin dua kali (backend B4). Bila backend menjawab `replayed: true`, panel menampilkan bahwa tap itu tidak menambah poin (`replayNotice`); tap berikutnya dengan isi sama memakai id baru.
- `useScoreboard` mengembalikan `forbidden` bila backend menolak (403 atau WebSocket 4403); polling dan WebSocket berhenti, halaman menampilkan `SCOREBOARD_FORBIDDEN_MESSAGE`.
