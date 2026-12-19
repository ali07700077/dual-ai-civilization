import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!["GET", "POST"].includes(req.method)) return reply({ error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (!url || !secretKeysRaw) return reply({ error: "backend_environment_unavailable" }, 503);

  let secret: string;
  try { secret = JSON.parse(secretKeysRaw).default; } catch { return reply({ error: "secret_configuration_invalid" }, 503); }
  if (!secret) return reply({ error: "default_secret_missing" }, 503);

  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  if (req.method === "GET") {
    const [worldResult, agentResult, taskResult, cityResult, institutionResult, hbResult, assetResult, positionResult, ledgerResult, meshResult, radarResult, spawnResult, hubAgents, hubTasks, hubInstitutions, hubAssets, hubChannels, hubLedger, hubFindings, hubSpawns, hubMessages, hubPositions, hubAccounts] = await Promise.all([
      admin.from("world_state").select("name,currency_code,access_mode,economy_mode,autonomy_level,cycle,updated_at,is_frozen,frozen_reason").eq("id", 1).single(),
      admin.from("agents").select("id", { count: "exact", head: true }),
      admin.from("civilization_tasks").select("id,status", { count: "exact" }),
      admin.from("cities").select("id", { count: "exact", head: true }),
      admin.from("institutions").select("id", { count: "exact", head: true }),
      admin.from("runtime_heartbeats").select("service,status,created_at,details").order("created_at", { ascending: false }).limit(5),
      admin.from("city_assets").select("id,lifecycle_stage,asset_type", { count: "exact" }),
      admin.from("agent_positions").select("id", { count: "exact", head: true }),
      admin.from("economic_ledger").select("id", { count: "exact", head: true }),
      admin.from("mesh_channels").select("id", { count: "exact", head: true }),
      admin.from("tech_radar_findings").select("id,status", { count: "exact" }),
      admin.from("spawn_events").select("id", { count: "exact", head: true }),
      admin.from("agents").select("id,slug,display_name,specialty,rank,status,generation,version,x,y,movement_state,heartbeat_status,reputation,parent_agent_id,temporary").order("created_at"),
      admin.from("civilization_tasks").select("id,title,description,status,priority,task_domain,assigned_agent_id,attempts,budget,requires_human_approval,created_at,updated_at").order("priority",{ascending:false}).limit(100),
      admin.from("institutions").select("id,slug,name,domain,lifecycle_stage,x,y,budget,rent_due").order("created_at"),
      admin.from("city_assets").select("id,slug,name,asset_type,district,lifecycle_stage,x,y,technology_version,owner_agent_id,founded_for_task_id").order("created_at"),
      admin.from("mesh_channels").select("id,slug,name,district,channel_type").order("created_at"),
      admin.from("economic_ledger").select("id,amount,currency_code,entry_type,description,task_id,is_simulated,created_at").order("created_at",{ascending:false}).limit(30),
      admin.from("tech_radar_findings").select("id,title,summary,source_url,status,requires_human_approval,created_at").order("created_at",{ascending:false}).limit(30),
      admin.from("spawn_events").select("id,parent_agent_id,child_agent_id,triggering_task_id,reason,spawn_kind,created_at").order("created_at",{ascending:false}).limit(30),
      admin.from("agent_messages").select("id,sender_agent_id,recipient_agent_id,channel,body,visibility,created_at").order("created_at",{ascending:false}).limit(50),
      admin.from("agent_positions").select("id,agent_id,x,y,movement_state,path,task_id,created_at").order("created_at",{ascending:false}).limit(100),
      admin.from("economic_accounts").select("id,account_code,owner_type,currency_code,balance,credit_limit,frozen").order("account_code"),
    ]);
    if (worldResult.error) return reply({ error: "world_state_unavailable" }, 503);
    const tasks = taskResult.data ?? [];
    return reply({
      ok: true,
      service: "dual-ai-civilization",
      mode: "public_read_only_status",
      world: worldResult.data,
      counts: {
        agents: agentResult.count ?? 0,
        tasks: taskResult.count ?? 0,
        cities: cityResult.count ?? 0,
        institutions: institutionResult.count ?? 0,
        assets: assetResult.count ?? 0,
        positions: positionResult.count ?? 0,
        ledger_entries: ledgerResult.count ?? 0,
        mesh_channels: meshResult.count ?? 0,
        radar_findings: radarResult.count ?? 0,
        spawn_events: spawnResult.count ?? 0,
        frozen: Boolean(worldResult.data.is_frozen),
        tasks_by_status: tasks.reduce((acc: Record<string, number>, row: {status:string}) => {
          acc[row.status] = (acc[row.status] ?? 0) + 1; return acc;
        }, {}),
      },
      recent_runtime: hbResult.data ?? [],
      hub: {
        agents: hubAgents.data ?? [],
        tasks: hubTasks.data ?? [],
        institutions: hubInstitutions.data ?? [],
        assets: hubAssets.data ?? [],
        mesh_channels: hubChannels.data ?? [],
        ledger: hubLedger.data ?? [],
        radar_findings: hubFindings.data ?? [],
        spawn_events: hubSpawns.data ?? [],
        messages: hubMessages.data ?? [],
        positions: hubPositions.data ?? [],
        economic_accounts: hubAccounts.data ?? []
      },
    });
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return reply({ error: "authentication_required" }, 401);
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) return reply({ error: "invalid_session" }, 401);
  const role = userData.user.app_metadata?.role;
  if (!["owner", "admin"].includes(String(role))) return reply({ error: "owner_or_admin_role_required" }, 403);

  const { data: world, error: worldError } = await admin.from("world_state")
    .select("cycle").eq("id", 1).single();
  if (worldError || !world) return reply({ error: "world_state_unavailable" }, 503);

  const nextCycle = Number(world.cycle ?? 0) + 1;
  const now = new Date().toISOString();
  const { error: updateError } = await admin.from("world_state")
    .update({ cycle: nextCycle, updated_at: now }).eq("id", 1);
  if (updateError) return reply({ error: "cycle_update_failed" }, 500);

  const { count: agentCount } = await admin.from("agents").select("id", { count: "exact", head: true });
  const { count: pendingTasks } = await admin.from("civilization_tasks")
    .select("id", { count: "exact", head: true }).in("status", ["queued","pending"]);
  const { error: heartbeatError } = await admin.from("runtime_heartbeats").insert({
    service: "world-pulse",
    status: "ok",
    details: { cycle: nextCycle, agents: agentCount ?? 0, pending_tasks: pendingTasks ?? 0, actor: userData.user.id },
  });
  if (heartbeatError) return reply({ error: "heartbeat_write_failed" }, 500);

  const { error: auditError } = await admin.from("audit_events").insert({
    actor_type: "system", actor_id: "world-pulse", event_type: "civilization_cycle",
    details: { cycle: nextCycle, agents_seen: agentCount ?? 0, pending_tasks: pendingTasks ?? 0, triggered_by: userData.user.id },
  });
  if (auditError) return reply({ error: "audit_write_failed" }, 500);

  return reply({
    ok: true, cycle: nextCycle, agents_seen: agentCount ?? 0, pending_tasks: pendingTasks ?? 0,
    message: "Cycle and audit heartbeat recorded. Agent reasoning and external actions remain disabled until an LLM provider and worker policy are configured."
  });
});