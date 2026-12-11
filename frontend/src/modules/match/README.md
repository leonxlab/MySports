# Frontend modul match

Backend: `backend/src/modules/match/README.md`. Hanya tampilan, tanpa aturan bisnis.

Halaman:

- `/coach/match/[id]`: Control menu (controller)
- `/match/[id]`: Lihat match langsung
- `/match/[id]/settings`: Setting match

Catatan:

- `useLiveMatch` mengembalikan `forbidden` bila backend menolak (403 atau WebSocket 4403, lihat `canViewMatch` di backend); polling dan WebSocket berhenti, `MatchTimer` dan `CoachMatchControl` menampilkan `MATCH_FORBIDDEN_MESSAGE`.
- Tombol "Reset sesi" dinonaktifkan setelah match `finished`/`cancelled` (backend menolak dengan `409 MATCH_CLOSED`).
