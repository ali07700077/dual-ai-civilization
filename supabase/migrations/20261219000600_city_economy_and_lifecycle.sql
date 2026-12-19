-- Internal DUC ledger caps and task-approved asset lifecycle.
alter table public.world_state add column if not exists duc_supply_cap numeric(19,4) not null default 100000;
alter table public.world_state add column if not exists duc_issued numeric(19,4) not null default 0;
alter table public.world_state add column if not exists monthly_issuance_cap numeric(19,4) not null default 1000;
update public.economic_accounts set balance=case account_code when 'CITY-TREASURY' then 1000 when 'TASK-RESERVE' then 200 else balance end
where account_code in ('CITY-TREASURY','TASK-RESERVE') and balance=0;
update public.world_state set duc_issued=(select coalesce(sum(balance),0) from economic_accounts where currency_code='DUC') where id=1 and duc_issued=0;
create or replace function public.city_post_ledger(p_debit_account uuid,p_credit_account uuid,p_amount numeric,p_entry_type text,p_description text,p_task_id uuid default null)
returns jsonb language plpgsql set search_path=public as $$
declare debit_row economic_accounts%rowtype; credit_row economic_accounts%rowtype; world world_state%rowtype; tx uuid; minted_this_month numeric(19,4);
begin
 if p_amount is null or p_amount<=0 or p_amount>1000000 then raise exception 'invalid_amount'; end if;
 if p_entry_type not in ('task_budget','rent','commission','grant','fee','adjustment','reversal') then raise exception 'invalid_entry_type'; end if;
 select * into world from world_state where id=1 for update;
 if not found or world.is_frozen then raise exception 'city_frozen'; end if;
 perform 1 from economic_accounts where id in (p_debit_account,p_credit_account) order by id for update;
 if p_debit_account is not null then select * into debit_row from economic_accounts where id=p_debit_account; if not found or debit_row.frozen then raise exception 'debit_account_unavailable'; end if; end if;
 if p_credit_account is not null then select * into credit_row from economic_accounts where id=p_credit_account; if not found or credit_row.frozen then raise exception 'credit_account_unavailable'; end if; end if;
 if p_debit_account is not null and p_credit_account is not null and debit_row.currency_code<>credit_row.currency_code then raise exception 'currency_mismatch'; end if;
 if p_entry_type='grant' then
  if p_debit_account is not null or p_credit_account is null then raise exception 'grant_must_be_issuance'; end if;
  select coalesce(sum(amount),0) into minted_this_month from economic_ledger where entry_type='grant' and created_at>=date_trunc('month',now());
  if minted_this_month+p_amount>world.monthly_issuance_cap then raise exception 'monthly_issuance_cap_exceeded'; end if;
  if world.duc_issued+p_amount>world.duc_supply_cap then raise exception 'duc_supply_cap_exceeded'; end if;
  update world_state set duc_issued=duc_issued+p_amount where id=1;
  update economic_accounts set balance=balance+p_amount,updated_at=now() where id=p_credit_account;
 else
  if p_debit_account is null or p_credit_account is null then raise exception 'transfer_requires_two_accounts'; end if;
  if debit_row.balance+coalesce(debit_row.credit_limit,0)<p_amount then raise exception 'insufficient_funds'; end if;
  update economic_accounts set balance=balance-p_amount,updated_at=now() where id=p_debit_account;
  update economic_accounts set balance=balance+p_amount,updated_at=now() where id=p_credit_account;
 end if;
 tx:=gen_random_uuid();
 insert into economic_ledger(transaction_ref,debit_account,credit_account,amount,currency_code,entry_type,description,task_id,is_simulated)
 values(tx,p_debit_account,p_credit_account,p_amount,coalesce(credit_row.currency_code,debit_row.currency_code,'DUC'),p_entry_type,left(p_description,2000),p_task_id,true);
 insert into audit_events(actor_type,actor_id,event_type,details) values('system','city-economy','ledger_posted',jsonb_build_object('transaction_ref',tx,'amount',p_amount,'entry_type',p_entry_type,'task_id',p_task_id));
 return jsonb_build_object('transaction_ref',tx,'amount',p_amount,'simulated',true);
end $$;
create or replace function public.advance_city_asset(p_asset_id uuid,p_next_stage text)
returns jsonb language plpgsql set search_path=public as $$
declare a city_assets%rowtype; expected text;
begin
 select * into a from city_assets where id=p_asset_id for update;if not found then raise exception 'asset_not_found';end if;
 expected:=case a.lifecycle_stage when 'blueprint' then 'foundation' when 'foundation' then 'structure' when 'structure' then 'active' else null end;
 if expected is null or expected<>p_next_stage then raise exception 'invalid_asset_stage_transition';end if;
 if not exists(select 1 from civilization_tasks where id=a.founded_for_task_id and status='completed') then raise exception 'asset_requires_approved_task';end if;
 update city_assets set lifecycle_stage=p_next_stage,updated_at=now() where id=p_asset_id;
 insert into audit_events(actor_type,actor_id,event_type,details) values('system','city-build-engine','asset_stage_advanced',jsonb_build_object('asset_id',p_asset_id,'from',a.lifecycle_stage,'to',p_next_stage));
 return jsonb_build_object('asset_id',p_asset_id,'stage',p_next_stage);
end $$;
create or replace function public.advance_institution_stage(p_institution_id uuid,p_next_stage text)
returns jsonb language plpgsql set search_path=public as $$
declare i institutions%rowtype; expected text;
begin
 select * into i from institutions where id=p_institution_id for update;if not found then raise exception 'institution_not_found';end if;
 expected:=case i.lifecycle_stage when 'blueprint' then 'foundation' when 'foundation' then 'structure' when 'structure' then 'active' else null end;
 if expected is null or expected<>p_next_stage then raise exception 'invalid_institution_stage_transition';end if;
 if not exists(select 1 from civilization_tasks where id=i.founded_for_task_id and status='completed') then raise exception 'institution_requires_approved_task';end if;
 update institutions set lifecycle_stage=p_next_stage where id=p_institution_id;
 insert into audit_events(actor_type,actor_id,event_type,details) values('system','city-build-engine','institution_stage_advanced',jsonb_build_object('institution_id',p_institution_id,'from',i.lifecycle_stage,'to',p_next_stage));
 return jsonb_build_object('institution_id',p_institution_id,'stage',p_next_stage);
end $$;
revoke all on function public.city_post_ledger(uuid,uuid,numeric,text,text,uuid) from public,anon,authenticated;
revoke all on function public.advance_city_asset(uuid,text) from public,anon,authenticated;
revoke all on function public.advance_institution_stage(uuid,text) from public,anon,authenticated;
grant execute on function public.city_post_ledger(uuid,uuid,numeric,text,text,uuid) to service_role;
grant execute on function public.advance_city_asset(uuid,text) to service_role;
grant execute on function public.advance_institution_stage(uuid,text) to service_role;

-- Supporting foreign-key indexes
create index if not exists idx_agent_positions_task on public.agent_positions(task_id);
create index if not exists idx_mesh_meetings_channel on public.mesh_meetings(channel_id);
create index if not exists idx_mesh_meetings_task on public.mesh_meetings(related_task_id);
create index if not exists idx_economic_ledger_debit on public.economic_ledger(debit_account);
create index if not exists idx_economic_ledger_credit on public.economic_ledger(credit_account);
create index if not exists idx_economic_ledger_task on public.economic_ledger(task_id);
create index if not exists idx_city_assets_owner on public.city_assets(owner_agent_id);
create index if not exists idx_city_assets_task on public.city_assets(founded_for_task_id);
create index if not exists idx_spawn_events_parent on public.spawn_events(parent_agent_id);
create index if not exists idx_spawn_events_child on public.spawn_events(child_agent_id);
create index if not exists idx_tech_radar_source on public.tech_radar_findings(source_id);
