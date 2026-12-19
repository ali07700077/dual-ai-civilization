-- DUAL AI CIVILIZATION: foundational production schema.
-- All exposed tables have RLS enabled. Agent/runtime writes are server-side only.
create extension if not exists pgcrypto;

create table if not exists public.world_state (
  id smallint primary key default 1 check (id = 1),
  name text not null,
  currency_code text not null default 'DUC',
  access_mode text not null default 'hybrid' check (access_mode in ('local','hybrid','public')),
  economy_mode text not null default 'hybrid' check (economy_mode in ('virtual','hybrid','real')),
  autonomy_level text not null default 'high' check (autonomy_level in ('low','medium','high')),
  cycle bigint not null default 0 check (cycle >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  display_name text not null,
  specialty text not null,
  rank text not null default 'وكيل ناشئ',
  status text not null default 'active' check (status in ('active','paused','retired','quarantined')),
  generation integer not null default 0 check (generation >= 0),
  parent_agent_id uuid references public.agents(id) on delete set null,
  reputation smallint not null default 50 check (reputation between 0 and 100),
  profile jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.agent_skills (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  skill_key text not null,
  version integer not null check (version > 0),
  description text not null,
  status text not null default 'proposed' check (status in ('proposed','approved','rejected','retired')),
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique(agent_id, skill_key, version)
);

create table if not exists public.cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  purpose text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.institutions (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  domain text not null,
  charter text not null,
  director_agent_id uuid references public.agents(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.agent_messages (
  id uuid primary key default gen_random_uuid(),
  sender_agent_id uuid not null references public.agents(id) on delete restrict,
  recipient_agent_id uuid references public.agents(id) on delete set null,
  channel text not null default 'general',
  body text not null check (length(body) <= 10000),
  visibility text not null default 'internal' check (visibility in ('internal','community','public')),
  created_at timestamptz not null default now()
);

create table if not exists public.agent_memories (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  memory_type text not null,
  content text not null check (length(content) <= 12000),
  importance smallint not null default 50 check (importance between 0 and 100),
  created_at timestamptz not null default now()
);

create table if not exists public.civilization_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null,
  assigned_agent_id uuid references public.agents(id) on delete set null,
  status text not null default 'open' check (status in ('open','running','review','completed','failed','cancelled')),
  result jsonb,
  requires_human_approval boolean not null default false,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.civilization_sites (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  title text not null,
  description text not null,
  source_repository text,
  deployment_url text,
  status text not null default 'draft' check (status in ('draft','review','approved','published','suspended')),
  owner_agent_id uuid references public.agents(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz
);

create table if not exists public.community_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  bio text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null,
  details text not null,
  status text not null default 'received' check (status in ('received','triaged','in_progress','completed','rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('publish_site','activate_skill','external_integration','financial_action','data_export')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired')),
  requested_by_agent_id uuid references public.agents(id) on delete set null,
  decided_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create table if not exists public.audit_events (
  id bigint generated always as identity primary key,
  actor_type text not null check (actor_type in ('agent','user','system')),
  actor_id text,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_agent_messages_recipient_created on public.agent_messages(recipient_agent_id, created_at desc);
create index if not exists idx_agent_memories_agent_importance on public.agent_memories(agent_id, importance desc, created_at desc);
create index if not exists idx_tasks_status_created on public.civilization_tasks(status, created_at);
create index if not exists idx_service_requests_user_created on public.service_requests(user_id, created_at desc);
create index if not exists idx_audit_events_created on public.audit_events(created_at desc);

-- RLS: exposed schema is closed by default; public read only for published public pages.
alter table public.world_state enable row level security;
alter table public.agents enable row level security;
alter table public.agent_skills enable row level security;
alter table public.cities enable row level security;
alter table public.institutions enable row level security;
alter table public.agent_messages enable row level security;
alter table public.agent_memories enable row level security;
alter table public.civilization_tasks enable row level security;
alter table public.civilization_sites enable row level security;
alter table public.community_profiles enable row level security;
alter table public.service_requests enable row level security;
alter table public.approval_requests enable row level security;
alter table public.audit_events enable row level security;

-- Community members can read and update only their own profile.
create policy "members_read_own_profile" on public.community_profiles
for select to authenticated using ((select auth.uid()) = user_id);
create policy "members_insert_own_profile" on public.community_profiles
for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "members_update_own_profile" on public.community_profiles
for update to authenticated using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

-- A member can create and read only their own service requests.
create policy "members_read_own_requests" on public.service_requests
for select to authenticated using ((select auth.uid()) = user_id);
create policy "members_create_own_requests" on public.service_requests
for insert to authenticated with check ((select auth.uid()) = user_id);

-- Published sites are readable by anyone; drafts and reviews are not exposed.
create policy "public_read_published_sites" on public.civilization_sites
for select to anon, authenticated using (status = 'published');

-- No public or authenticated write policies for agent/runtime, approvals, ledger-like records or audit events.
-- Server-side runtime must use a secret key stored only in server environment variables.
