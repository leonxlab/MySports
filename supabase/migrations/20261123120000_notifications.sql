create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  href text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index notifications_user_created_idx on notifications(user_id, created_at desc, id desc);

alter table notifications enable row level security;
