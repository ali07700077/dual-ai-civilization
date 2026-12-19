create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table if not exists public.runtime_cron_tokens (
  token_hash text primary key,
  purpose text not null,
  created_at timestamptz not null default now(),
  active boolean not null default true
);
alter table public.runtime_cron_tokens enable row level security;
revoke all on public.runtime_cron_tokens from anon, authenticated;

do $$
declare worker_token text;
begin
  if not exists (select 1 from vault.decrypted_secrets where name='agent_worker_cron_token') then
    worker_token := encode(gen_random_bytes(32), 'hex');
    perform vault.create_secret(worker_token, 'agent_worker_cron_token');
    insert into public.runtime_cron_tokens(token_hash,purpose)
    values (encode(digest(worker_token,'sha256'),'hex'),'agent-worker-scheduler')
    on conflict (token_hash) do update set active=true;
  end if;
  if not exists (select 1 from vault.decrypted_secrets where name='project_url') then
    perform vault.create_secret('https://bguzrqzauwkzyrcwecde.supabase.co','project_url');
  end if;
  if not exists (select 1 from vault.decrypted_secrets where name='publishable_key') then
    perform vault.create_secret('sb_publishable_re7-SvwotxS0QeXVPYLntQ_FCGXSSl0','publishable_key');
  end if;
end $$;

select cron.schedule(
  'dual-ai-agent-worker-every-five-minutes',
  '*/5 * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name='project_url') || '/functions/v1/agent-worker',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'apikey',(select decrypted_secret from vault.decrypted_secrets where name='publishable_key'),
        'x-worker-token',(select decrypted_secret from vault.decrypted_secrets where name='agent_worker_cron_token')
      ),
      body := '{"limit":2}'::jsonb,
      timeout_milliseconds := 25000
    );
  $job$
);