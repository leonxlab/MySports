create table community_bans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  banned_by uuid not null references profiles(id),
  reason text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references profiles(id)
);

create unique index community_bans_one_active_user_idx
  on community_bans(user_id)
  where revoked_at is null;
create index community_bans_user_history_idx
  on community_bans(user_id, created_at desc);

alter table community_bans enable row level security;
