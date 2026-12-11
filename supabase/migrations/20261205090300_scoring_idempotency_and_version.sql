-- modul: scoring — idempotensi input skor manual dan kontrol konkurensi skor (audit B4, B5)
--
-- Masalah:
-- 1. Input manual Coach tidak punya kunci idempotensi: double tap atau retry jaringan menambah poin dua kali.
-- 2. addScoreEvent/review/void/reset memvalidasi terhadap snapshot kejadian lalu menulis tanpa kunci,
--    jadi dua request bersamaan bisa sama-sama lolos validasi (misal dua poin penentu game).
-- 3. Skor masih bisa diubah setelah match finished/cancelled.
--
-- Solusi:
-- * score_events.client_event_id (uuid dari klien, satu per aksi pengguna) + indeks unik parsial
--   (match_id, client_event_id). Indeks ini sengaja parsial (baris lama dan usulan AI tidak punya
--   client_event_id), jadi fungsi di bawah TIDAK memakai ON CONFLICT (yang wajib mengulang predikat
--   indeks parsial); pelanggaran unik ditangkap sebagai `duplicate`.
-- * Versi skor per match di tabel milik scoring: score_versions(match_id, version).
--   Keputusan: tidak memakai matches.score_version karena tabel matches milik modul match
--   (rules.md: modul hanya menulis tabelnya sendiri) dan baris matches sudah dikunci oleh kontrol
--   timer (UPDATE ... WHERE status = ...); memisahkan versi skor menghindari kontensi kunci antara
--   tombol skor dan tombol timer. Baris dibuat saat mutasi pertama; tanpa baris = versi 0.
-- * Fungsi scoring_add_event / scoring_update_event / scoring_reset_events: dalam SATU transaksi
--   memeriksa status match, menaikkan versi hanya bila masih sama dengan versi yang divalidasi backend
--   (optimistic concurrency), lalu menerapkan mutasi. Hasil jsonb { status, version? }:
--     ok        mutasi diterapkan, version = versi baru
--     conflict  versi sudah bergeser (atau kejadian berubah); backend memuat ulang dan mencoba lagi
--     duplicate client_event_id sudah pernah disimpan untuk match ini (hanya scoring_add_event)
--     closed    match finished/cancelled
--     not_found match tidak ada
--
-- * Fungsi scoring_add_foul / scoring_set_player_points (B5 untuk pelanggaran dan poin pemain):
--   status match dicek di bawah kunci FOR SHARE dan penulisan dilakukan dalam transaksi yang sama,
--   jadi finish/cancel yang bersamaan tidak bisa diselipi pelanggaran atau koreksi poin. Keduanya
--   tidak menaikkan versi skor (tidak mengubah skor terhitung). Hasil jsonb { status, foul? }:
--     ok / closed / not_found seperti di atas.
--
-- Usulan AI (ingestSuggestedEvents) tidak mengubah skor terhitung sehingga tidak memakai versi.
--
-- Rollback (urutan):
--   drop function if exists scoring_set_player_points(uuid, uuid, int, jsonb);
--   drop function if exists scoring_add_foul(uuid, uuid, text);
--   drop function if exists scoring_reset_events(uuid, bigint, uuid);
--   drop function if exists scoring_update_event(uuid, bigint, uuid, text, text, int, uuid, text, jsonb, uuid);
--   drop function if exists scoring_add_event(uuid, bigint, uuid, text, int, uuid, jsonb, int, uuid);
--   drop function if exists scoring_bump_version(uuid, bigint);
--   drop function if exists scoring_lock_open_match(uuid);
--   drop table if exists score_versions;
--   drop index if exists score_events_match_client_event_uidx;
--   alter table score_events drop column if exists client_event_id;

alter table score_events add column client_event_id uuid;

create unique index score_events_match_client_event_uidx
  on score_events (match_id, client_event_id)
  where client_event_id is not null;

create table score_versions (
  match_id uuid primary key references matches(id) on delete cascade,
  version bigint not null default 0 check (version >= 0),
  updated_at timestamptz not null default now()
);

-- RLS aktif tanpa policy: hanya backend (service role) yang boleh akses. Lihat rules.md bagian 6.
alter table score_versions enable row level security;

-- Kunci baris match (FOR SHARE) dan laporkan apakah skornya masih boleh diubah:
-- 'open', 'closed' (finished/cancelled), atau 'not_found'. matches hanya DIBACA (milik modul match).
-- FOR SHARE menahan finish/cancel (UPDATE matches) yang bersamaan sampai transaksi pemanggil selesai,
-- sehingga tidak ada perubahan skor, pelanggaran, atau poin pemain yang masuk setelah match ditutup.
create or replace function scoring_lock_open_match(p_match_id uuid)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_match_status text;
begin
  select status into v_match_status from matches where id = p_match_id for share;
  if not found then
    return 'not_found';
  end if;
  if v_match_status in ('finished', 'cancelled') then
    return 'closed';
  end if;
  return 'open';
end;
$$;

-- Langkah bersama: cek status match lalu naikkan versi bila masih p_expected_version.
-- UPDATE score_versions mengunci baris versi: request paralel menunggu lalu mengevaluasi ulang
-- `version = p_expected_version` terhadap nilai terbaru, jadi hanya satu yang lolos per versi.
create or replace function scoring_bump_version(p_match_id uuid, p_expected_version bigint)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_open text;
  v_version bigint;
begin
  v_open := scoring_lock_open_match(p_match_id);
  if v_open <> 'open' then
    return jsonb_build_object('status', v_open);
  end if;

  insert into score_versions (match_id) values (p_match_id)
  on conflict (match_id) do nothing;

  update score_versions
     set version = version + 1,
         updated_at = now()
   where match_id = p_match_id
     and version = p_expected_version
  returning version into v_version;
  if not found then
    return jsonb_build_object('status', 'conflict');
  end if;
  return jsonb_build_object('status', 'ok', 'version', v_version);
end;
$$;

-- Input skor manual (source manual, status confirmed). Idempoten lewat p_client_event_id.
create or replace function scoring_add_event(
  p_match_id uuid,
  p_expected_version bigint,
  p_client_event_id uuid,
  p_team text,
  p_points int,
  p_scorer_id uuid,
  p_detail jsonb,
  p_occurred_at_ms int,
  p_confirmed_by uuid
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_bump jsonb;
  v_constraint text;
begin
  if p_client_event_id is not null and exists (
    select 1 from score_events
     where match_id = p_match_id and client_event_id = p_client_event_id
  ) then
    return jsonb_build_object('status', 'duplicate');
  end if;

  -- Blok dengan EXCEPTION = subtransaksi: bila insert kalah oleh request kembar yang commit lebih dulu,
  -- kenaikan versi ikut dibatalkan.
  begin
    v_bump := scoring_bump_version(p_match_id, p_expected_version);
    if v_bump->>'status' <> 'ok' then
      return v_bump;
    end if;

    insert into score_events (
      match_id, team, points, scorer_id, source, status, detail, occurred_at_ms, confirmed_by, client_event_id
    ) values (
      p_match_id, p_team, p_points, p_scorer_id, 'manual', 'confirmed', coalesce(p_detail, '{}'::jsonb),
      p_occurred_at_ms, p_confirmed_by, p_client_event_id
    );
    return v_bump;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint is distinct from 'score_events_match_client_event_uidx' then
      raise;
    end if;
    return jsonb_build_object('status', 'duplicate');
  end;
end;
$$;

-- Konfirmasi, koreksi, atau pembatalan satu kejadian. Baris harus milik match ini dan statusnya masih
-- p_expected_status (yang divalidasi backend); bila tidak, versi tidak naik dan hasilnya conflict.
create or replace function scoring_update_event(
  p_match_id uuid,
  p_expected_version bigint,
  p_event_id uuid,
  p_expected_status text,
  p_team text,
  p_points int,
  p_scorer_id uuid,
  p_status text,
  p_detail jsonb,
  p_confirmed_by uuid
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_bump jsonb;
begin
  begin
    -- Versi dikunci lebih dulu (urutan kunci sama dengan scoring_reset_events: versi, lalu baris
    -- kejadian) supaya tidak terjadi deadlock antar fungsi.
    v_bump := scoring_bump_version(p_match_id, p_expected_version);
    if v_bump->>'status' <> 'ok' then
      return v_bump;
    end if;

    update score_events
       set team = p_team,
           points = p_points,
           scorer_id = p_scorer_id,
           status = p_status,
           detail = coalesce(p_detail, '{}'::jsonb),
           confirmed_by = p_confirmed_by
     where id = p_event_id
       and match_id = p_match_id
       and status = p_expected_status;
    if not found then
      -- Batalkan kenaikan versi (subtransaksi) dan laporkan conflict.
      raise exception 'score event changed' using errcode = 'PS409';
    end if;
    return v_bump;
  exception when sqlstate 'PS409' then
    return jsonb_build_object('status', 'conflict');
  end;
end;
$$;

-- Reset papan skor tanpa menghapus jejak: semua kejadian aktif (termasuk usulan AI) menjadi voided.
create or replace function scoring_reset_events(
  p_match_id uuid,
  p_expected_version bigint,
  p_confirmed_by uuid
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_bump jsonb;
begin
  v_bump := scoring_bump_version(p_match_id, p_expected_version);
  if v_bump->>'status' <> 'ok' then
    return v_bump;
  end if;
  update score_events
     set status = 'voided',
         confirmed_by = p_confirmed_by
   where match_id = p_match_id
     and status in ('suggested', 'confirmed', 'corrected');
  return v_bump;
end;
$$;

-- Catat pelanggaran (B5: ditolak bila match sudah ditutup, atomik dengan finish/cancel).
create or replace function scoring_add_foul(p_match_id uuid, p_player_id uuid, p_kind text)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_open text;
  v_foul fouls%rowtype;
begin
  v_open := scoring_lock_open_match(p_match_id);
  if v_open <> 'open' then
    return jsonb_build_object('status', v_open);
  end if;
  insert into fouls (match_id, player_id, kind)
  values (p_match_id, p_player_id, p_kind)
  returning * into v_foul;
  return jsonb_build_object(
    'status', 'ok',
    'foul', jsonb_build_object(
      'id', v_foul.id,
      'match_id', v_foul.match_id,
      'player_id', v_foul.player_id,
      'kind', v_foul.kind,
      'created_at', v_foul.created_at
    )
  );
end;
$$;

-- Isi atau koreksi poin peserta (B5: ditolak bila match sudah ditutup, atomik dengan finish/cancel).
create or replace function scoring_set_player_points(
  p_match_id uuid,
  p_user_id uuid,
  p_points int,
  p_stats jsonb
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_open text;
begin
  v_open := scoring_lock_open_match(p_match_id);
  if v_open <> 'open' then
    return jsonb_build_object('status', v_open);
  end if;
  insert into player_match_stats (match_id, user_id, points, stats)
  values (p_match_id, p_user_id, p_points, coalesce(p_stats, '{}'::jsonb))
  on conflict (match_id, user_id) do update
    set points = excluded.points,
        stats = excluded.stats;
  return jsonb_build_object('status', 'ok');
end;
$$;

revoke execute on function scoring_lock_open_match(uuid) from public, anon, authenticated;
grant execute on function scoring_lock_open_match(uuid) to service_role;

revoke execute on function scoring_add_foul(uuid, uuid, text) from public, anon, authenticated;
grant execute on function scoring_add_foul(uuid, uuid, text) to service_role;

revoke execute on function scoring_set_player_points(uuid, uuid, int, jsonb) from public, anon, authenticated;
grant execute on function scoring_set_player_points(uuid, uuid, int, jsonb) to service_role;

revoke execute on function scoring_bump_version(uuid, bigint) from public, anon, authenticated;
grant execute on function scoring_bump_version(uuid, bigint) to service_role;

revoke execute on function scoring_add_event(uuid, bigint, uuid, text, int, uuid, jsonb, int, uuid)
  from public, anon, authenticated;
grant execute on function scoring_add_event(uuid, bigint, uuid, text, int, uuid, jsonb, int, uuid)
  to service_role;

revoke execute on function scoring_update_event(uuid, bigint, uuid, text, text, int, uuid, text, jsonb, uuid)
  from public, anon, authenticated;
grant execute on function scoring_update_event(uuid, bigint, uuid, text, text, int, uuid, text, jsonb, uuid)
  to service_role;

revoke execute on function scoring_reset_events(uuid, bigint, uuid) from public, anon, authenticated;
grant execute on function scoring_reset_events(uuid, bigint, uuid) to service_role;
