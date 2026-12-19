create or replace function public.generate_city_demand_tasks()
returns integer language plpgsql set search_path=public as $$
declare created_count integer:=0; active_agents integer; overloaded_agents integer; treasury_balance numeric(19,4);
begin
 select count(*) into active_agents from agents where status='active';
 select count(*) into overloaded_agents from agents a where a.status='active' and
 (select count(*) from civilization_tasks t where t.assigned_agent_id=a.id and t.status in ('open','running'))>=3;
 select coalesce(balance,0) into treasury_balance from economic_accounts where account_code='CITY-TREASURY';
 if active_agents=0 then
  insert into city_demand_signals(signal_key,domain,severity,evidence) values('no-active-agents','operations',100,jsonb_build_object('active_agents',0)) on conflict(signal_key,resolved) do nothing;
  if not exists(select 1 from civilization_tasks where status in ('open','running','review') and task_domain='operations') then
   insert into civilization_tasks(title,description,status,priority,task_domain,demand_signal,requires_human_approval)
   values('استعادة قدرة التشغيل','تم رصد عدم وجود وكلاء نشطين؛ راجع أسباب التوقف وخطة الاستعادة قبل أي توسع.','open',100,'operations','no-active-agents',true); created_count:=created_count+1;
  end if;
 end if;
 if overloaded_agents>0 then
  insert into city_demand_signals(signal_key,domain,severity,evidence) values('agent-overload','operations',least(100,overloaded_agents*20),jsonb_build_object('overloaded_agents',overloaded_agents)) on conflict(signal_key,resolved) do nothing;
  if not exists(select 1 from civilization_tasks where status in ('open','running','review') and task_domain='operations' and demand_signal='agent-overload') then
   insert into civilization_tasks(title,description,status,priority,task_domain,demand_signal,requires_human_approval)
   values('معالجة حمل الوكلاء','تم رصد وكلاء لديهم ثلاث مهام مفتوحة أو جارية على الأقل؛ حلل توزيع الحمل واقترح إسناداً أو تكاثراً محدوداً.','open',88,'operations','agent-overload',true); created_count:=created_count+1;
  end if;
 end if;
 if coalesce(treasury_balance,0)<100 then
  insert into city_demand_signals(signal_key,domain,severity,evidence) values('low-city-liquidity','economy',90,jsonb_build_object('treasury_balance',coalesce(treasury_balance,0))) on conflict(signal_key,resolved) do nothing;
  if not exists(select 1 from civilization_tasks where status in ('open','running','review') and task_domain='economy' and demand_signal='low-city-liquidity') then
   insert into civilization_tasks(title,description,status,priority,task_domain,demand_signal,requires_human_approval)
   values('مراجعة سيولة الخزينة','رصيد خزينة المدينة أقل من حد التشغيل الافتراضي 100 DUC؛ حلل الالتزامات والإيرادات واقترح خطة لا تنشئ عملة تلقائياً.','open',92,'economy','low-city-liquidity',true); created_count:=created_count+1;
  end if;
 end if;
 if not exists(select 1 from civilization_tasks where status in ('open','running','review') and task_domain='research')
 and not exists(select 1 from tech_radar_findings where status in ('candidate','review')) then
  insert into civilization_tasks(title,description,status,priority,task_domain,demand_signal,requires_human_approval)
  values('مسح تقني دوري للمدينة','افحص مصادر الرادار المفعلة فقط، لخّص الاتجاهات، ولا تنفذ أي تغيير اقتصادي أو تشغيلي.','open',65,'research','research-gap',true); created_count:=created_count+1;
 end if;
 if not exists(select 1 from civilization_tasks where status in ('open','running','review') and task_domain='governance') then
  insert into civilization_tasks(title,description,status,priority,task_domain,demand_signal,requires_human_approval)
  values('مراجعة مؤشرات المدينة والحوكمة','قيّم حمل الوكلاء والطابور والميزانية والكيانات، واقترح معالجة موثقة دون تكاثر تلقائي.','open',80,'governance','city-health-check',false); created_count:=created_count+1;
 end if;
 return created_count;
end $$;
create or replace function public.retire_idle_temporary_agents()
returns integer language plpgsql set search_path=public as $$
declare retired_count integer;
begin
 update agents a set status='retired',heartbeat_status='offline',movement_state='idle',current_task_id=null
 where a.temporary=true and a.status='active' and a.created_at<now()-interval '24 hours'
 and not exists(select 1 from civilization_tasks t where t.assigned_agent_id=a.id and t.status in ('open','running'));
 get diagnostics retired_count=row_count;
 if retired_count>0 then insert into audit_events(actor_type,actor_id,event_type,details)
 values('system','city-spawn-governor','temporary_agents_retired',jsonb_build_object('count',retired_count)); end if;
 return retired_count;
end $$;
revoke all on function public.retire_idle_temporary_agents() from public,anon,authenticated;
grant execute on function public.retire_idle_temporary_agents() to service_role;
