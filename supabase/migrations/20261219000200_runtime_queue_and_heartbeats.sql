-- Runtime queue metadata and observability.
alter table public.agents
  add column if not exists last_seen_at timestamptz,
  add column if not exists heartbeat_status text not null default 'offline'
    check (heartbeat_status in ('online','idle','busy','offline')),
  add column if not exists capabilities jsonb not null default '{}'::jsonb;

alter table public.civilization_tasks
  add column if not exists priority smallint not null default 50
    check (priority between 1 and 100),
  add column if not exists attempts integer not null default 0
    check (attempts >= 0),
  add column if not exists max_attempts integer not null default 3
    check (max_attempts between 1 and 10),
  add column if not exists locked_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists civilization_tasks_queue_idx
  on public.civilization_tasks (status, priority desc, created_at asc);
create index if not exists agent_messages_inbox_idx
  on public.agent_messages (recipient_agent_id, created_at desc);
create index if not exists agent_memories_agent_created_idx
  on public.agent_memories (agent_id, created_at desc);

create table if not exists public.runtime_heartbeats (
  id bigint generated always as identity primary key,
  service text not null,
  status text not null check (status in ('ok','degraded','error')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.runtime_heartbeats enable row level security;
revoke all on public.runtime_heartbeats from anon, authenticated;
