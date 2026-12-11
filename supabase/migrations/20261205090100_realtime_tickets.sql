-- modul: realtime — tiket WebSocket berumur pendek (audit B8)
-- Browser tidak bisa memasang header Authorization pada WebSocket. Sebelumnya token Supabase
-- dikirim lewat ?token= sehingga bisa tercatat di log proxy/CDN. Sekarang klien meminta tiket
-- lewat REST (POST /api/v1/realtime/tickets), lalu membuka WS dengan ?ticket=.
-- Tiket: acak 32 byte, yang disimpan hanya sha256-nya, terikat satu kanal, berlaku 60 detik,
-- dan hanya bisa dipakai sekali (realtime_ticket_consume).
--
-- Rollback:
--   drop function if exists realtime_ticket_consume(text, text);
--   drop function if exists realtime_ticket_issue(text, uuid, text, integer);
--   drop table if exists realtime_tickets;

create table realtime_tickets (
  token_hash text primary key, -- sha256(ticket) dalam hex; tiket polos tidak pernah disimpan
  user_id uuid not null references profiles(id) on delete cascade,
  channel text not null check (channel ~ '^(match|devices):[0-9a-fA-F-]{36}$'),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- Untuk pembersihan baris kedaluwarsa saat penerbitan tiket.
create index realtime_tickets_expires_idx on realtime_tickets (expires_at);

-- RLS: backend memakai service role key (melewati RLS). Sengaja tanpa policy.
alter table realtime_tickets enable row level security;

-- Terbitkan tiket dan bersihkan sisa lama dalam satu panggilan. Waktu dihitung dengan jam
-- database (now()) supaya sama dengan realtime_ticket_consume, bukan jam worker.
-- Pembersihan dibatasi 500 baris per panggilan agar biaya per permintaan tetap kecil.
create or replace function realtime_ticket_issue(
  p_token_hash text,
  p_user_id uuid,
  p_channel text,
  p_ttl_seconds integer
) returns timestamptz
language plpgsql
set search_path = public
as $$
declare
  v_expires timestamptz;
begin
  if p_ttl_seconds is null or p_ttl_seconds < 1 or p_ttl_seconds > 300 then
    raise exception 'ttl tiket realtime di luar batas: %', p_ttl_seconds;
  end if;

  delete from realtime_tickets
  where token_hash in (
    select token_hash from realtime_tickets
    where expires_at < now() - interval '1 hour'
    order by expires_at
    limit 500
  );

  v_expires := now() + make_interval(secs => p_ttl_seconds);
  insert into realtime_tickets (token_hash, user_id, channel, expires_at)
  values (p_token_hash, p_user_id, p_channel, v_expires);
  return v_expires;
end;
$$;

-- Pakai tiket: atomik (UPDATE ... WHERE used_at is null mengunci baris; permintaan kedua yang
-- bersamaan mengevaluasi ulang syarat dan gagal). Mengembalikan user_id bila tiket belum dipakai,
-- belum kedaluwarsa, dan kanalnya persis sama; selain itu null.
create or replace function realtime_ticket_consume(p_token_hash text, p_channel text)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_user uuid;
begin
  update realtime_tickets
  set used_at = now()
  where token_hash = p_token_hash
    and channel = p_channel
    and used_at is null
    and expires_at > now()
  returning user_id into v_user;
  return v_user;
end;
$$;

revoke execute on function realtime_ticket_issue(text, uuid, text, integer) from public, anon, authenticated;
revoke execute on function realtime_ticket_consume(text, text) from public, anon, authenticated;
grant execute on function realtime_ticket_issue(text, uuid, text, integer) to service_role;
grant execute on function realtime_ticket_consume(text, text) to service_role;
