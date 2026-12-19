-- Task-driven spawn guard: only task pressure can create a child agent.
create or replace function public.generate_city_demand_tasks()
returns integer language plpgsql set search_path=public as $$
declare created_count integer:=0; active_agents integer; open_tasks integer; overloaded_agents integer;
begin
 select count(*) into active_agents from agents where status='active';
 select count(*) into open_tasks from civilization_tasks where status in ('open','running','review');
 select count(*) into overloaded_agents from agents a where a.status='active' and
  (select count(*) from civilization_tasks t where t.assigned_agent_id=a.id and t.status in ('open','running'))>=3;
 if active_agents=0 then
  insert into city_demand_signals(signal_key,domain,severity,evidence) values('no-active-agents','operations',100,'{"active_agents":0}')
  on conflict(signal_key,resolved) do nothing;
 end if;
 if overloaded_agents>0 then
  insert into city_demand_signals(signal_key,domain,severity,evidence) values('agent-overload','operations',least(100,overloaded_agents*20),jsonb_build_object('overloaded_agents',overloaded_agents))
  on conflict(signal_key,resolved) do nothing;
 end if;
 if not exists(select 1 from civilization_tasks where status in ('open','running','review') and task_domain='research')
 and not exists(select 1 from tech_radar_findings where status in ('candidate','review')) then
  insert into civilization_tasks(title,description,status,priority,task_domain,demand_signal,requires_human_approval)
  values('مسح تقني دوري للمدينة','افحص مصادر الرادار المفعلة فقط، لخّص الاتجاهات، ولا تنفذ أي تغيير اقتصادي أو تشغيلي.','open',65,'research','research-gap',true);
  created_count:=created_count+1;
 end if;
 if not exists(select 1 from civilization_tasks where status in ('open','running','review') and task_domain='governance') then
  insert into civilization_tasks(title,description,status,priority,task_domain,demand_signal,requires_human_approval)
  values('مراجعة مؤشرات المدينة والحوكمة','قيّم حمل الوكلاء والطابور والميزانية والكيانات، واقترح معالجة موثقة دون تكاثر تلقائي.','open',80,'governance','city-health-check',false);
  created_count:=created_count+1;
 end if;
 return created_count;
end $$;
create or replace function public.city_kill_switch(p_freeze boolean,p_reason text default 'operator_request')
returns jsonb language plpgsql set search_path=public as $$
begin
 update world_state set is_frozen=p_freeze,frozen_reason=case when p_freeze then p_reason else null end,updated_at=now() where id=1;
 insert into audit_events(actor_type,actor_id,event_type,details)
 values('system','city-kill-switch',case when p_freeze then 'city_frozen' else 'city_unfrozen' end,jsonb_build_object('reason',p_reason,'frozen',p_freeze));
 return jsonb_build_object('frozen',p_freeze,'reason',p_reason);
end $$;
create or replace function public.spawn_agent_for_task(p_task_id uuid,p_parent_agent_id uuid,p_reason text,p_temporary boolean default true)
returns uuid language plpgsql set search_path=public as $$
declare w world_state%rowtype; t civilization_tasks%rowtype; parent agents%rowtype; child_id uuid;
 active_count integer; child_count integer; parent_load integer; child_slug text;
begin
 select * into w from world_state where id=1 for update;
 if not found or w.is_frozen then raise exception 'city_frozen_or_missing'; end if;
 select * into t from civilization_tasks where id=p_task_id for update;
 if not found or t.status not in ('open','running') then raise exception 'task_not_spawn_eligible'; end if;
 select * into parent from agents where id=p_parent_agent_id and status='active' for update;
 if not found then raise exception 'parent_agent_not_active'; end if;
 select count(*) into active_count from agents where status<>'retired';
 select count(*) into child_count from agents where parent_agent_id=parent.id and status<>'retired';
 select count(*) into parent_load from civilization_tasks where assigned_agent_id=parent.id and status in ('open','running');
 if active_count>=w.max_agents then raise exception 'max_agent_limit'; end if;
 if child_count>=w.max_children_per_agent then raise exception 'max_children_limit'; end if;
 if not(t.attempts>=2 or parent_load>=3) then raise exception 'no_measured_task_pressure'; end if;
 if exists(select 1 from spawn_events where triggering_task_id=t.id and parent_agent_id=parent.id) then raise exception 'spawn_already_recorded_for_task'; end if;
 child_slug:=left(parent.slug,40)||'-sub-'||substr(replace(gen_random_uuid()::text,'-',''),1,8);
 insert into agents(slug,display_name,specialty,rank,status,generation,parent_agent_id,reputation,profile,heartbeat_status,capabilities,temporary,spawned_for_task_id)
 values(child_slug,parent.display_name||' — وكيل فرعي',parent.specialty,'وكيل فرعي','active',parent.generation+1,parent.id,25,
 jsonb_build_object('created_by','task_driven_spawning','reason',p_reason,'review_required',true),'offline',parent.capabilities,p_temporary,p_task_id)
 returning id into child_id;
 insert into spawn_events(parent_agent_id,child_agent_id,triggering_task_id,reason,spawn_kind)
 values(parent.id,child_id,t.id,p_reason,case when p_temporary then 'temporary' else 'permanent' end);
 insert into audit_events(actor_type,actor_id,event_type,details)
 values('system',parent.slug,'agent_spawned_for_task',jsonb_build_object('child_agent_id',child_id,'task_id',t.id,'reason',p_reason,'temporary',p_temporary));
 return child_id;
end $$;
revoke all on function public.generate_city_demand_tasks() from public,anon,authenticated;
revoke all on function public.city_kill_switch(boolean,text) from public,anon,authenticated;
revoke all on function public.spawn_agent_for_task(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.generate_city_demand_tasks() to service_role;
grant execute on function public.city_kill_switch(boolean,text) to service_role;
grant execute on function public.spawn_agent_for_task(uuid,uuid,text,boolean) to service_role;
