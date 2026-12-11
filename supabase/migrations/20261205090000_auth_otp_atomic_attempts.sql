-- modul: auth-otp — penghitungan percobaan verifikasi OTP yang atomik (audit B1)
-- Sebelumnya backend membaca `attempts`, membandingkan hash, lalu meng-update
-- `attempts` dalam request terpisah. Request paralel bisa membaca nilai lama yang
-- sama sehingga batas 5 percobaan salah terlewati.
--
-- Fungsi ini memesan SATU percobaan sebelum hash dibandingkan. UPDATE mengunci
-- baris; request paralel menunggu lalu mengevaluasi ulang WHERE terhadap nilai
-- terbaru, sehingga paling banyak `p_max_attempts` pemesanan yang berhasil per kode.
-- Mengembalikan jumlah percobaan setelah dipesan, atau NULL bila percobaan tidak
-- diizinkan (kode tidak ada, sudah dipakai, kedaluwarsa, atau batas tercapai).
--
-- Rollback: drop function public.auth_otp_reserve_attempt(uuid, integer);
create or replace function public.auth_otp_reserve_attempt(p_code_id uuid, p_max_attempts integer)
returns integer
language sql
volatile
set search_path = public, pg_temp
as $$
  update public.auth_otp_codes
     set attempts = attempts + 1
   where id = p_code_id
     and consumed_at is null
     and expires_at > now()
     and attempts < p_max_attempts
  returning attempts;
$$;

revoke execute on function public.auth_otp_reserve_attempt(uuid, integer) from public, anon, authenticated;
grant execute on function public.auth_otp_reserve_attempt(uuid, integer) to service_role;
