-- Task-Driven Autonomous City Engine v1
alter table public.world_state add column if not exists is_frozen boolean not null default false;
alter table public.world_state add column if not exists frozen_reason text;
alter table public.world_state add column if not exists max_agents integer not null default 30;
alter table public.world_state add column if not exists max_children_per_agent integer not null default 2;
alter table public.world_state add column if not exists last_cycle_at timestamptz;
alter table public.agents add column if not exists version integer not null default 1;
alter table public.agents add column if not exists x numeric(10,3) not null default 0;
alter table public.agents add column if not exists y numeric(10,3) not null default 0;
alter table public.agents add column if not exists movement_state text not null default 'idle';
alter table public.agents add column if not exists current_task_id uuid;
alter table public.agents add column if not exists temporary boolean not null default false;
alter table public.agents add column if not exists spawned_for_task_id uuid;
alter table public.agents add column if not exists workload integer not null default 0;
alter table public.agents add column if not exists last_outcome text;
alter table public.civilization_tasks add column if not exists task_domain text not null default 'general';
alter table public.civilization_tasks add column if not exists demand_signal text;
alter table public.civilization_tasks add column if not exists budget numeric(19,4) not null default 0;
alter table public.civilization_tasks add column if not exists outcome_score smallint;
alter table public.civilization_tasks add column if not exists blocked_reason text;
alter table public.institutions add column if not exists lifecycle_stage text not null default 'active';
alter table public.institutions add column if not exists x numeric(10,3) not null default 0;
alter table public.institutions add column if not exists y numeric(10,3) not null default 0;
alter table public.institutions add column if not exists budget numeric(19,4) not null default 0;
alter table public.institutions add column if not exists rent_due numeric(19,4) not null default 0;
alter table public.institutions add column if not exists commission_rate numeric(8,5) not null default 0;
alter table public.institutions add column if not exists founded_for_task_id uuid;
create table if not exists public.city_assets (
 id uuid primary key default gen_random_uuid(), slug text not null unique, name text not null,
 asset_type text not null check(asset_type in ('building','store','lab','network_node','observatory','optics')),
 district text not null default 'development',
 lifecycle_stage text not null default 'blueprint' check(lifecycle_stage in ('blueprint','foundation','structure','active','suspended')),
 x numeric(10,3) not null default 0,y numeric(10,3) not null default 0,
 technology_version integer not null default 1, owner_agent_id uuid references public.agents(id),
 founded_for_task_id uuid references public.civilization_tasks(id), specification jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table if not exists public.agent_positions (
 id bigserial primary key, agent_id uuid not null references public.agents(id) on delete cascade,
 x numeric(10,3) not null,y numeric(10,3) not null,
 movement_state text not null check(movement_state in ('idle','moving','researching','negotiating','building','testing')),
 path jsonb not null default '[]'::jsonb,task_id uuid references public.civilization_tasks(id),created_at timestamptz not null default now()
);
create table if not exists public.mesh_channels (
 id uuid primary key default gen_random_uuid(),slug text not null unique,name text not null,
 district text not null default 'citywide',channel_type text not null default 'coordination',
 routing_policy jsonb not null default '{"mode":"task_and_district"}'::jsonb,created_at timestamptz not null default now()
);
create table if not exists public.mesh_meetings (
 id uuid primary key default gen_random_uuid(),channel_id uuid references public.mesh_channels(id),
 subject text not null,minutes jsonb not null default '{}'::jsonb,participants uuid[] not null default '{}',
 related_task_id uuid references public.civilization_tasks(id),created_at timestamptz not null default now()
);
create table if not exists public.economic_accounts (
 id uuid primary key default gen_random_uuid(),account_code text not null unique,
 owner_type text not null check(owner_type in ('city','agent','institution','store','system')),
 owner_id uuid,currency_code text not null default 'DUC',balance numeric(19,4) not null default 0,
 credit_limit numeric(19,4) not null default 0,frozen boolean not null default false,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table if not exists public.economic_ledger (
 id bigserial primary key,transaction_ref uuid not null default gen_random_uuid(),
 debit_account uuid references public.economic_accounts(id),credit_account uuid references public.economic_accounts(id),
 amount numeric(19,4) not null check(amount>0),currency_code text not null default 'DUC',
 entry_type text not null check(entry_type in ('task_budget','rent','commission','grant','fee','adjustment','reversal')),
 description text not null,task_id uuid references public.civilization_tasks(id),
 is_simulated boolean not null default true,created_at timestamptz not null default now(),
 check(debit_account is not null or credit_account is not null)
);
create table if not exists public.tech_radar_sources (
 id uuid primary key default gen_random_uuid(),name text not null,endpoint text not null,
 source_type text not null default 'json_readonly',enabled boolean not null default false,
 trust_level text not null default 'unverified' check(trust_level in ('unverified','trusted','blocked')),
 last_checked_at timestamptz,created_at timestamptz not null default now()
);
create table if not exists public.tech_radar_findings (
 id uuid primary key default gen_random_uuid(),source_id uuid references public.tech_radar_sources(id),
 title text not null,summary text not null,source_url text,raw_digest text,
 recommendation jsonb not null default '{}'::jsonb,
 status text not null default 'candidate' check(status in ('candidate','review','accepted','rejected')),
 requires_human_approval boolean not null default true,created_at timestamptz not null default now()
);
create table if not exists public.spawn_events (
 id bigserial primary key,parent_agent_id uuid references public.agents(id),child_agent_id uuid references public.agents(id),
 triggering_task_id uuid not null references public.civilization_tasks(id),reason text not null,
 spawn_kind text not null check(spawn_kind in ('temporary','permanent')),created_at timestamptz not null default now(),
 unique(triggering_task_id,parent_agent_id)
);
create table if not exists public.city_demand_signals (
 id bigserial primary key,signal_key text not null,domain text not null,severity smallint not null check(severity between 1 and 100),
 evidence jsonb not null default '{}'::jsonb,resolved boolean not null default false,created_at timestamptz not null default now(),
 unique(signal_key,resolved)
);
alter table public.city_assets enable row level security;
alter table public.agent_positions enable row level security;
alter table public.mesh_channels enable row level security;
alter table public.mesh_meetings enable row level security;
alter table public.economic_accounts enable row level security;
alter table public.economic_ledger enable row level security;
alter table public.tech_radar_sources enable row level security;
alter table public.tech_radar_findings enable row level security;
alter table public.spawn_events enable row level security;
alter table public.city_demand_signals enable row level security;
revoke all on public.city_assets,public.agent_positions,public.mesh_channels,public.mesh_meetings,public.economic_accounts,
 public.economic_ledger,public.tech_radar_sources,public.tech_radar_findings,public.spawn_events,public.city_demand_signals
 from anon,authenticated;
insert into public.mesh_channels(slug,name,district,channel_type) values
 ('city-council','قناة مجلس المدينة','citywide','governance'),
 ('research-net','شبكة البحث والتقنية','innovation','research'),
 ('build-net','شبكة البناء والتنفيذ','development','execution') on conflict(slug) do nothing;
insert into public.economic_accounts(account_code,owner_type,currency_code) values
 ('CITY-TREASURY','city','DUC'),('TASK-RESERVE','system','DUC'),
 ('INSTITUTION-RENT','system','DUC'),('NETWORK-FEES','system','DUC') on conflict(account_code) do nothing;
insert into public.tech_radar_sources(name,endpoint,source_type,enabled,trust_level) values
 ('OpenAlex API','https://api.openalex.org/works?search=artificial%20intelligence&per-page=5&sort=publication_date:desc','json_readonly',false,'unverified'),
 ('GitHub Changelog API','https://api.github.com/repos/supabase/supabase/commits?per_page=5','json_readonly',false,'unverified');
