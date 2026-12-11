-- modul: core. Pembatas percobaan (rate limit) bersama di Postgres.
-- Alasan (audit B9): limiter di memori isolate Cloudflare Workers tidak berlaku lintas isolate dan
-- hilang saat isolate didaur ulang. Status disimpan di sini agar semua isolate melihat hitungan yang sama.
--
-- Model: sliding window log. Satu baris per key; kolom `hits` berisi waktu percobaan yang masih
-- dalam jendela (paling banyak p_max elemen, urut naik). Baris key sendiri dibuat-atau-dikunci lebih dulu
-- lewat `insert ... on conflict do update` (atomik, selalu mengembalikan baris yang terkunci), jadi
-- permintaan paralel untuk key yang sama berjalan berurutan dan batas tidak terlewati.
-- Pembersihan baris kedaluwarsa key lain baru dijalankan SETELAH baris sendiri terkunci, dengan
-- `skip locked`, supaya transaksi tidak pernah menunggu baris lain sambil memegang kunci baris lain
-- (mencegah deadlock antar key) dan baris yang sedang dipakai tidak ikut terhapus (mencegah hit hilang).
--
-- Rollback: drop function core_rate_limit_refund(text);
--           drop function core_rate_limit_consume(text, integer, integer);
--           drop table core_rate_limits;

create table core_rate_limits (
  key text primary key check (char_length(key) between 1 and 200),
  hits timestamptz[] not null default '{}',
  -- kapan baris boleh dibuang: hit terakhir + jendela. Dipakai pembersihan terbatas.
  expires_at timestamptz not null default now()
);
create index core_rate_limits_expires_idx on core_rate_limits (expires_at);

-- RLS aktif tanpa policy: hanya backend (service role) yang boleh akses. Lihat rules.md bagian 6.
alter table core_rate_limits enable row level security;
revoke all on table core_rate_limits from public, anon, authenticated;

-- Cek dan catat satu percobaan secara atomik.
-- allowed = false bila sudah ada >= p_max percobaan dalam p_window_seconds terakhir (tidak dicatat).
-- allowed = true  bila masih di bawah batas; percobaan ini dicatat.
-- retry_after_seconds: perkiraan detik sampai percobaan berikutnya diizinkan (0 bila allowed).
create or replace function core_rate_limit_consume(p_key text, p_max integer, p_window_seconds integer)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql as $$
declare
  v_now timestamptz := now();
  v_window interval;
  v_hits timestamptz[];
  v_count integer;
begin
  if p_key is null or char_length(p_key) not between 1 and 200 then
    raise exception 'RATE_LIMIT_BAD_KEY' using errcode = '22023';
  end if;
  if p_max is null or p_max < 1 or p_window_seconds is null or p_window_seconds < 1 then
    raise exception 'RATE_LIMIT_BAD_ARGS' using errcode = '22023';
  end if;
  v_window := make_interval(secs => p_window_seconds);

  -- Buat atau kunci baris key ini dalam satu langkah. DO UPDATE mengambil kunci baris secara atomik
  -- dan selalu mengembalikan baris, jadi tidak ada celah di mana baris bisa dihapus transaksi lain.
  insert into core_rate_limits as r (key, hits, expires_at)
  values (p_key, '{}', v_now)
  on conflict (key) do update set key = r.key
  returning r.hits into v_hits;

  -- Sisakan hanya hit dalam jendela, urut dari yang terlama.
  select coalesce(array_agg(h order by h), '{}') into v_hits
    from unnest(v_hits) as h
   where h > v_now - v_window;
  v_count := cardinality(v_hits);
  -- Simpan paling banyak p_max hit terbaru: hanya itu yang menentukan kapan blokir berakhir.
  if v_count > p_max then
    v_hits := v_hits[v_count - p_max + 1 : v_count];
    v_count := p_max;
  end if;

  if v_count >= p_max then
    update core_rate_limits
       set hits = v_hits, expires_at = v_hits[v_count] + v_window
     where key = p_key;
  else
    v_hits := v_hits || v_now;
    update core_rate_limits
       set hits = v_hits, expires_at = v_now + v_window
     where key = p_key;
  end if;
  if not found then
    -- Tidak boleh terjadi: baris sudah dikunci transaksi ini di atas.
    raise exception 'RATE_LIMIT_ROW_MISSING' using errcode = 'P0002';
  end if;

  -- Pembersihan terbatas: buang paling banyak 100 baris kedaluwarsa key lain per panggilan.
  -- Dijalankan setelah baris sendiri terkunci; skip locked: tidak menunggu baris yang sedang dipakai.
  delete from core_rate_limits
   where key in (
     select c.key from core_rate_limits c
      where c.expires_at < v_now and c.key <> p_key
      order by c.expires_at
      limit 100
      for update skip locked
   );

  if v_count >= p_max then
    -- Diblokir sampai hit terlama di antara p_max terakhir keluar dari jendela.
    return query select false,
      greatest(1, ceil(extract(epoch from (v_hits[1] + v_window - v_now)))::integer);
  else
    return query select true, 0;
  end if;
end;
$$;

-- Kembalikan satu percobaan yang tercatat (hapus hit terbaru), mis. setelah kode ternyata benar.
-- Sengaja BUKAN menghapus seluruh hitungan: kalau kode benar mengosongkan hitungan, user yang tahu
-- satu kode valid bisa menebak tanpa batas (9 salah, 1 benar, ulangi). Dengan refund, hanya tebakan
-- salah yang terhitung dan tebakan salah sebelumnya tetap tercatat sampai keluar dari jendela.
create or replace function core_rate_limit_refund(p_key text)
returns void
language sql as $$
  update core_rate_limits
     set hits = hits[1 : cardinality(hits) - 1]
   where key = p_key and cardinality(hits) > 0;
$$;

-- Hanya backend (service role) yang boleh memanggil. PUBLIC juga dicabut karena Postgres
-- memberi EXECUTE ke PUBLIC secara default.
revoke execute on function core_rate_limit_consume(text, integer, integer) from public, anon, authenticated;
revoke execute on function core_rate_limit_refund(text) from public, anon, authenticated;
grant execute on function core_rate_limit_consume(text, integer, integer) to service_role;
grant execute on function core_rate_limit_refund(text) to service_role;
