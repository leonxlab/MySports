-- keamanan (audit B13): defense in depth untuk fungsi yang hanya boleh dipanggil backend.
-- Postgres memberi EXECUTE ke PUBLIC secara default saat fungsi dibuat. Migrasi lama hanya mencabut
-- dari anon dan authenticated, jadi hak lewat PUBLIC masih tersisa (anon/authenticated mewarisinya).
-- Di sini EXECUTE dicabut dari public, anon, authenticated dan diberikan eksplisit ke service_role
-- (backend memakai service role key, lihat backend/src/server.ts).
--
-- Signature argumen disalin persis dari migrasi asal; nilai default tidak ikut signature.
-- Tidak termasuk: set_updated_at() (fungsi trigger, tidak dipanggil lewat API) dan fungsi dari
-- migrasi 2026120509xxxx (grant diurus oleh migrasi masing-masing).
--
-- Rollback (mengembalikan perilaku lama, tidak disarankan):
--   grant execute on function <fungsi>(<argumen>) to public;

-- 20261108001000_devices.sql, 20261109160000_devices_worker_recovery_and_order.sql
-- (sudah dicabut dari public di migrasi asal; diulang agar daftar ini lengkap dan idempoten)
revoke execute on function claim_next_segment(text) from public, anon, authenticated;
grant execute on function claim_next_segment(text) to service_role;

revoke execute on function requeue_stale_segments(integer) from public, anon, authenticated;
grant execute on function requeue_stale_segments(integer) to service_role;

-- 20261109000100_venues_geo.sql
revoke execute on function venues_nearby(double precision, double precision, double precision, sport_type)
  from public, anon, authenticated;
grant execute on function venues_nearby(double precision, double precision, double precision, sport_type)
  to service_role;

-- 20261109000200_payments_atomic.sql
revoke execute on function payments_settle(uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function payments_settle(uuid, uuid, numeric) to service_role;

revoke execute on function wallet_withdraw(uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function wallet_withdraw(uuid, numeric, numeric) to service_role;

-- 20261109000300_open_play_atomic.sql
revoke execute on function open_play_join(uuid, uuid, int) from public, anon, authenticated;
grant execute on function open_play_join(uuid, uuid, int) to service_role;

revoke execute on function open_play_leave(uuid, uuid) from public, anon, authenticated;
grant execute on function open_play_leave(uuid, uuid) to service_role;

revoke execute on function open_play_confirm(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function open_play_confirm(uuid, uuid, uuid) to service_role;
