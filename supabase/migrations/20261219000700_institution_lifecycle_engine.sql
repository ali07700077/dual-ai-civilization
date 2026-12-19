create or replace function public.advance_institution_stage(p_institution_id uuid,p_next_stage text)
returns jsonb language plpgsql set search_path=public as $$
declare i institutions%rowtype; expected text;
begin
 select * into i from institutions where id=p_institution_id for update;
 if not found then raise exception 'institution_not_found'; end if;
 expected:=case i.lifecycle_stage when 'blueprint' then 'foundation' when 'foundation' then 'structure' when 'structure' then 'active' else null end;
 if expected is null or expected<>p_next_stage then raise exception 'invalid_institution_stage_transition'; end if;
 if not exists(select 1 from civilization_tasks where id=i.founded_for_task_id and status='completed') then raise exception 'institution_requires_approved_task'; end if;
 update institutions set lifecycle_stage=p_next_stage where id=p_institution_id;
 insert into audit_events(actor_type,actor_id,event_type,details) values('system','city-build-engine','institution_stage_advanced',jsonb_build_object('institution_id',p_institution_id,'from',i.lifecycle_stage,'to',p_next_stage));
 return jsonb_build_object('institution_id',p_institution_id,'stage',p_next_stage);
end $$;
revoke all on function public.advance_institution_stage(uuid,text) from public,anon,authenticated;
grant execute on function public.advance_institution_stage(uuid,text) to service_role;
