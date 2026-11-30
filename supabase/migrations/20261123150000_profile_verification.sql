alter table profiles
  add column is_verified boolean not null default false;

create table profile_verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  note text not null check (length(trim(note)) between 20 and 1000),
  proof_url text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_by uuid references profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index profile_verification_one_pending_per_user_idx
  on profile_verification_requests(user_id)
  where status = 'pending';
create index profile_verification_status_created_idx
  on profile_verification_requests(status, created_at desc, id desc);

alter table profile_verification_requests enable row level security;
