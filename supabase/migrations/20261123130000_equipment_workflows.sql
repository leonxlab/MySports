alter table equipment_items
  add column kind text not null default 'offer' check (kind in ('offer', 'request')),
  add column condition text not null default '',
  add column quantity integer not null default 1 check (quantity between 1 and 100),
  add column period text not null default 'Fleksibel',
  add column location_label text not null default '',
  add column deposit numeric(12,2) not null default 0 check (deposit >= 0),
  add column description text,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();

create table equipment_requests (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references equipment_items(id) on delete cascade,
  requester_id uuid not null references profiles(id) on delete cascade,
  period text not null check (length(trim(period)) > 0),
  quantity integer not null default 1 check (quantity between 1 and 100),
  message text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index equipment_requests_one_pending_per_user_idx
  on equipment_requests(item_id, requester_id)
  where status = 'pending';
create index equipment_requests_item_created_idx
  on equipment_requests(item_id, created_at desc);

alter table equipment_requests enable row level security;
