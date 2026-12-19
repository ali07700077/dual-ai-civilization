import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

function parentLoadSafe(value: unknown) { return Number(value ?? 0); }


async function pollTechRadar(admin: any) {
  const { data: sources, error } = await admin.from("tech_radar_sources")
    .select("id,name,endpoint,last_checked_at").eq("enabled", true).eq("trust_level", "trusted");
  if (error || !sources?.length) return { checked: 0, findings: 0, errors: [] as string[] };
  let findings = 0;
  const errors: string[] = [];
  for (const source of sources) {
    if (source.last_checked_at && Date.now() - new Date(source.last_checked_at).getTime() < 60 * 60 * 1000) continue;
    let parsed: any;
    try {
      const endpoint = new URL(source.endpoint);
      if (endpoint.protocol !== "https:" || !["api.openalex.org", "api.github.com"].includes(endpoint.hostname)) {
        throw new Error("endpoint_host_not_allowlisted");
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(endpoint.toString(), {
          method: "GET", signal: controller.signal,
          headers: { "Accept": "application/json", "User-Agent": "Dual-AI-Civilization-Tech-Radar/1.0" }
        });
        if (!response.ok) throw new Error("source_http_" + response.status);
        const raw = await response.text();
        if (raw.length > 300000) throw new Error("source_payload_too_large");
        parsed = JSON.parse(raw);
      } finally { clearTimeout(timeout); }

      const records = Array.isArray(parsed?.results) ? parsed.results :
        (Array.isArray(parsed) ? parsed : []);
      for (const item of records.slice(0, 5)) {
        const title = String(item?.display_name ?? item?.commit?.message ?? "Technology update").split("\n")[0].slice(0, 240);
        const summary = String(item?.publication_year ? "Publication year: " + item.publication_year :
          item?.commit?.message ?? "External technology record collected read-only.").slice(0, 1200);
        const url = String(item?.doi ?? item?.html_url ?? item?.id ?? "").slice(0, 1000);
        const bytes = new TextEncoder().encode(JSON.stringify({ title, summary, url }));
        const digestBuffer = await crypto.subtle.digest("SHA-256", bytes);
        const digest = Array.from(new Uint8Array(digestBuffer), b => b.toString(16).padStart(2, "0")).join("");
        const { data: exists } = await admin.from("tech_radar_findings").select("id").eq("source_id", source.id).eq("raw_digest", digest).maybeSingle();
        if (!exists) {
          const { error: insertError } = await admin.from("tech_radar_findings").insert({
            source_id: source.id, title, summary, source_url: url, raw_digest: digest,
            recommendation: { origin: "read_only_external_feed", trust: "untrusted_content", next_step: "human_review" },
            status: "candidate", requires_human_approval: true
          });
          if (!insertError) findings++;
        }
      }
      await admin.from("tech_radar_sources").update({ last_checked_at: new Date().toISOString() }).eq("id", source.id);
    } catch (e) {
      errors.push(source.name + ": " + String(e).slice(0, 180));
      await admin.from("tech_radar_sources").update({ last_checked_at: new Date().toISOString() }).eq("id", source.id);
    }
  }
  return { checked: sources.length, findings, errors };
}

function fallbackWork(agent: any, task: any) {
  return {
    summary: `حزمة عمل أولية من الوكيل ${agent.display_name} للمهمة: ${task.title}`,
    findings: [
      "تم استلام المهمة وربطها بالوكيل المتخصص.",
      "يلزم جمع الأدلة والملفات ذات الصلة قبل اعتماد النتيجة.",
      "يجب إجراء اختبار مستقل قبل اعتبار العمل مكتملاً."
    ],
    next_steps: [
      "تحديد نطاق المهمة ومعايير القبول.",
      "إعداد تنفيذ قابل للاختبار داخل بيئة معزولة.",
      "إرفاق نتائج الاختبارات ومراجعة المخاطر."
    ],
    limitations: "وضع deterministic: لم يتوفر مفتاح نموذج لغوي في بيئة التشغيل؛ هذه خطة منظمة وليست تنفيذاً تقنياً مثبتاً.",
    requires_review: true
  };
}

async function reasonWithModel(agent: any, task: any) {
  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) return { mode: "deterministic", output: fallbackWork(agent, task) };
  const model = Deno.env.get("OPENAI_MODEL") || "gpt-4.1-mini";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 900,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "أنت وكيل متخصص داخل حضارة رقمية. أنجز تحليلاً وخطة عمل آمنة فقط. لا تدّع تنفيذ أفعال خارجية. لا تطلب أسراراً. لا تنفذ مدفوعات أو نشر عام أو تغييرات أمنية. أخرج JSON بمفاتيح summary, findings, next_steps, risks, acceptance_tests, requires_review." },
          { role: "user", content: JSON.stringify({ agent: { name: agent.display_name, specialty: agent.specialty, rank: agent.rank }, task: { title: task.title, description: task.description } }) }
        ]
      })
    });
    if (!response.ok) throw new Error(`model_http_${response.status}`);
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error("empty_model_response");
    return { mode: "llm", output: JSON.parse(content) };
  } finally {
    clearTimeout(timeout);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const keysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (!url || !keysRaw) return reply({ error: "backend_environment_unavailable" }, 503);
  let secret: string;
  try { secret = JSON.parse(keysRaw).default; } catch { return reply({ error: "secret_configuration_invalid" }, 503); }
  if (!secret) return reply({ error: "default_secret_missing" }, 503);

  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  let actor = "authenticated-user";
  let authorized = false;
  let userRole = "";
  const cronToken = req.headers.get("x-worker-token") ?? "";
  if (cronToken.length >= 32) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cronToken));
    const tokenHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const { data: tokenRow } = await admin.from("runtime_cron_tokens")
      .select("token_hash").eq("token_hash", tokenHash).eq("active", true).eq("purpose", "agent-worker-scheduler").maybeSingle();
    authorized = Boolean(tokenRow);
    if (authorized) actor = "supabase-cron";
  }
  if (!authorized) {
    const auth = req.headers.get("Authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return reply({ error: "authentication_required" }, 401);
    const { data: userData, error: userError } = await admin.auth.getUser(token);
    if (userError || !userData.user) return reply({ error: "invalid_session" }, 401);
    actor = userData.user.id;
    userRole = String(userData.user.app_metadata?.role ?? "");
  }

  const body = await req.json().catch(() => ({}));
  if (body.action === "freeze" || body.action === "unfreeze") {
    if (actor === "supabase-cron" || !["owner", "admin"].includes(userRole)) return reply({ error: "owner_or_admin_required" }, 403);
    const { data, error } = await admin.rpc("city_kill_switch", { p_freeze: body.action === "freeze", p_reason: String(body.reason ?? "admin_console").slice(0, 300) });
    if (error) return reply({ error: "kill_switch_failed", detail: error.message }, 500);
    return reply({ ok: true, kill_switch: data });
  }

  if (body.action === "approve_task") {
    if (actor === "supabase-cron" || !["owner", "admin"].includes(userRole)) return reply({ error: "owner_or_admin_required" }, 403);
    const taskId = String(body.task_id ?? "");
    const { data: task, error: taskReadError } = await admin.from("civilization_tasks").select("id,status,assigned_agent_id,title").eq("id", taskId).maybeSingle();
    if (taskReadError || !task) return reply({ error: "task_not_found" }, 404);
    if (task.status !== "review") return reply({ error: "task_not_in_review" }, 409);
    const { error: approveError } = await admin.from("civilization_tasks").update({ status: "completed", completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", taskId).eq("status", "review");
    if (approveError) return reply({ error: "task_approval_failed", detail: approveError.message }, 500);
    if (task.assigned_agent_id) {
      const { data: agent } = await admin.from("agents").select("version,reputation").eq("id", task.assigned_agent_id).maybeSingle();
      if (agent) await admin.from("agents").update({ version: Number(agent.version ?? 1) + 1, reputation: Math.min(100, Number(agent.reputation ?? 50) + 2), last_outcome: "approved" }).eq("id", task.assigned_agent_id);
    }
    await admin.from("audit_events").insert({ actor_type: "user", actor_id: actor, event_type: "task_approved", details: { task_id: taskId, title: task.title } });
    return reply({ ok: true, approved_task_id: taskId, agent_version_promoted: Boolean(task.assigned_agent_id) });
  }

  if (body.action === "advance_asset" || body.action === "advance_institution") {
    if (actor === "supabase-cron" || !["owner", "admin"].includes(userRole)) return reply({ error: "owner_or_admin_required" }, 403);
    const rpc = body.action === "advance_asset" ? "advance_city_asset" : "advance_institution_stage";
    const args = body.action === "advance_asset"
      ? { p_asset_id: String(body.entity_id ?? ""), p_next_stage: String(body.next_stage ?? "") }
      : { p_institution_id: String(body.entity_id ?? ""), p_next_stage: String(body.next_stage ?? "") };
    const { data, error } = await admin.rpc(rpc, args);
    if (error) return reply({ error: "lifecycle_transition_failed", detail: error.message }, 409);
    return reply({ ok: true, transition: data });
  }

  if (body.action === "ledger_transfer") {
    if (actor === "supabase-cron" || !["owner", "admin"].includes(userRole)) return reply({ error: "owner_or_admin_required" }, 403);
    const debitCode = String(body.debit_account ?? "");
    const creditCode = String(body.credit_account ?? "");
    const amount = Number(body.amount);
    const { data: accounts, error: accountsError } = await admin.from("economic_accounts").select("id,account_code").in("account_code", [debitCode, creditCode]);
    if (accountsError || !accounts || accounts.length !== 2) return reply({ error: "economic_account_not_found" }, 404);
    const debit = accounts.find((a: any) => a.account_code === debitCode);
    const credit = accounts.find((a: any) => a.account_code === creditCode);
    if (!debit || !credit) return reply({ error: "economic_account_not_found" }, 404);
    const { data, error } = await admin.rpc("city_post_ledger", {
      p_debit_account: debit.id, p_credit_account: credit.id, p_amount: amount,
      p_entry_type: String(body.entry_type ?? "adjustment"),
      p_description: String(body.description ?? "Admin ledger transfer").slice(0, 2000),
      p_task_id: body.task_id || null
    });
    if (error) return reply({ error: "ledger_transfer_rejected", detail: error.message }, 409);
    return reply({ ok: true, ledger: data });
  }

  if (body.action === "create_institution") {
    if (actor === "supabase-cron" || !["owner", "admin"].includes(userRole)) return reply({ error: "owner_or_admin_required" }, 403);
    const taskId = String(body.task_id ?? "");
    const { data: task } = await admin.from("civilization_tasks").select("id,status,assigned_agent_id,title,task_domain").eq("id", taskId).maybeSingle();
    if (!task || task.status !== "completed" || String(task.task_domain) !== "institution") return reply({ error: "requires_approved_institution_task" }, 409);
    const name = String(body.name ?? task.title).trim().slice(0, 180);
    const slug = "institution-" + crypto.randomUUID().slice(0, 8);
    const { data: institution, error: institutionError } = await admin.from("institutions").insert({
      slug, name, domain: String(body.domain ?? task.task_domain).slice(0, 80),
      charter: String(body.charter ?? task.description ?? "Charter pending review").slice(0, 3000),
      director_agent_id: task.assigned_agent_id, lifecycle_stage: "blueprint",
      founded_for_task_id: task.id
    }).select("id,slug,name,domain,lifecycle_stage").single();
    if (institutionError) return reply({ error: "institution_create_failed", detail: institutionError.message }, 500);
    return reply({ ok: true, institution });
  }

  if (body.action === "create_asset") {
    if (actor === "supabase-cron" || !["owner", "admin"].includes(userRole)) return reply({ error: "owner_or_admin_required" }, 403);
    const taskId = String(body.task_id ?? "");
    const { data: task } = await admin.from("civilization_tasks").select("id,status,assigned_agent_id,title,task_domain").eq("id", taskId).maybeSingle();
    if (!task || task.status !== "completed" || !["building","store","infrastructure"].includes(String(task.task_domain))) return reply({ error: "requires_approved_build_task" }, 409);
    const name = String(body.name ?? task.title).trim().slice(0, 180);
    const type = ["building","store","lab","network_node","observatory","optics"].includes(body.asset_type) ? body.asset_type : "building";
    const slug = "asset-" + crypto.randomUUID().slice(0, 8);
    const { data: asset, error: assetError } = await admin.from("city_assets").insert({
      slug, name, asset_type: type, lifecycle_stage: "blueprint", owner_agent_id: task.assigned_agent_id,
      founded_for_task_id: task.id, specification: { origin: "approved_task", approval_required_for_activation: true }
    }).select("id,slug,name,asset_type,lifecycle_stage").single();
    if (assetError) return reply({ error: "asset_create_failed", detail: assetError.message }, 500);
    return reply({ ok: true, asset });
  }

  if (body.action === "create_task") {
    if (actor === "supabase-cron" || !["owner", "admin"].includes(userRole)) return reply({ error: "owner_or_admin_required" }, 403);
    const title = String(body.title ?? "").trim().slice(0, 240);
    const description = String(body.description ?? "").trim().slice(0, 5000);
    const domain = String(body.task_domain ?? "general").slice(0, 40);
    if (title.length < 3 || description.length < 5) return reply({ error: "task_title_and_description_required" }, 400);
    const { data, error } = await admin.from("civilization_tasks").insert({
      title, description, task_domain: domain, priority: Math.max(1, Math.min(Number(body.priority ?? 50), 100)),
      assigned_agent_id: body.assigned_agent_id || null, status: "open", requires_human_approval: true,
      demand_signal: "human_created"
    }).select("id,title,status,priority,task_domain,requires_human_approval").single();
    if (error) return reply({ error: "task_create_failed", detail: error.message }, 500);
    await admin.from("audit_events").insert({ actor_type: "user", actor_id: actor, event_type: "task_created", details: { task_id: data.id, title } });
    return reply({ ok: true, task: data });
  }

  if (actor !== "supabase-cron" && !["owner", "admin"].includes(userRole)) return reply({ error: "owner_or_admin_required" }, 403);

  const { data: world, error: worldError } = await admin.from("world_state").select("is_frozen,cycle").eq("id", 1).single();
  if (worldError || !world) return reply({ error: "world_state_unavailable" }, 503);
  if (world.is_frozen) return reply({ ok: true, frozen: true, processed: [], message: "City is frozen; no tasks were claimed." });
  const radar = await pollTechRadar(admin);
  const { data: retiredAgents, error: retirementError } = await admin.rpc("retire_idle_temporary_agents");
  if (retirementError) return reply({ error: "temporary_agent_cleanup_failed", detail: retirementError.message }, 500);
  const { data: generatedTasks, error: demandError } = await admin.rpc("generate_city_demand_tasks");
  if (demandError) return reply({ error: "demand_generation_failed", detail: demandError.message }, 500);
  const limit = Math.max(1, Math.min(Number(body.limit ?? 2), 3));
  const processed: any[] = [];

  for (let i = 0; i < limit; i++) {
    const { data: candidates, error: findError } = await admin
      .from("civilization_tasks")
      .select("id,title,description,assigned_agent_id,status,attempts,max_attempts,requires_human_approval,task_domain")
      .eq("status", "open")
      .order("priority", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(1);
    if (findError) return reply({ error: "task_queue_read_failed", detail: findError.message }, 500);
    const task = candidates?.[0];
    if (!task) break;
    if (Number(task.attempts ?? 0) >= Number(task.max_attempts ?? 3)) {
      await admin.from("civilization_tasks").update({ status: "failed", blocked_reason: "max_attempts_exhausted", updated_at: new Date().toISOString() }).eq("id", task.id).eq("status", "open");
      processed.push({ task_id: task.id, status: "failed", reason: "max_attempts_exhausted" });
      continue;
    }

    const { data: claimed, error: claimError } = await admin
      .from("civilization_tasks")
      .update({ status: "running", attempts: Number(task.attempts ?? 0) + 1, locked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", task.id).eq("status", "open")
      .select("id,title,description,assigned_agent_id,requires_human_approval,task_domain")
      .maybeSingle();
    if (claimError) return reply({ error: "task_claim_failed", detail: claimError.message }, 500);
    if (!claimed) continue;

    let assignedAgentId = claimed.assigned_agent_id;
    if (!assignedAgentId) {
      const domainSlug: Record<string,string> = { governance:"atlas", research:"scientist", economy:"economist", network:"nexus", building:"architect", security:"sentinel" };
      const preferred = domainSlug[String((claimed as any).task_domain ?? "")] ?? "atlas";
      const { data: candidate } = await admin.from("agents").select("id").eq("slug", preferred).eq("status", "active").maybeSingle();
      const { data: fallback } = candidate ? { data: candidate } : await admin.from("agents").select("id").eq("status", "active").order("reputation", { ascending: false }).limit(1).maybeSingle();
      if (fallback?.id) {
        assignedAgentId = fallback.id;
        await admin.from("civilization_tasks").update({ assigned_agent_id: assignedAgentId }).eq("id", claimed.id);
      }
    }
    let { data: agent } = await admin.from("agents")
      .select("id,slug,display_name,specialty,rank,version,x,y,workload,capabilities")
      .eq("id", assignedAgentId).maybeSingle();
    if (!agent) {
      await admin.from("civilization_tasks").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", claimed.id);
      processed.push({ task_id: claimed.id, status: "failed", reason: "assigned_agent_missing" });
      continue;
    }

    // Task-driven expansion: spawn only when measured workload or repeated attempts crosses the threshold.
    if (agent) {
      const { count: parentLoad } = await admin.from("civilization_tasks").select("id", { count: "exact", head: true })
        .eq("assigned_agent_id", agent.id).in("status", ["open", "running"]);
      if (Number(task.attempts ?? 0) + 1 >= 2 || Number(parentLoad ?? 0) >= 3) {
        const { data: childId } = await admin.rpc("spawn_agent_for_task", {
          p_task_id: claimed.id, p_parent_agent_id: agent.id,
          p_reason: Number(parentLoad ?? 0) >= 3 ? "measured_agent_overload" : "repeated_task_attempt",
          p_temporary: true
        });
        if (childId) {
          await admin.from("civilization_tasks").update({ assigned_agent_id: childId }).eq("id", claimed.id);
          const { data: child } = await admin.from("agents").select("id,slug,display_name,specialty,rank,version,x,y,workload").eq("id", childId).single();
          if (child) agent = child;
        }
      }
    }

    let work;
    try { work = await reasonWithModel(agent, claimed); }
    catch (error) {
      work = { mode: "deterministic", output: { ...fallbackWork(agent, claimed), model_error: String(error).slice(0, 180) } };
    }

    const output = { agent: agent.slug, execution_mode: work.mode, work_package: work.output, generated_at: new Date().toISOString(), external_actions: "disabled", demand_signals_generated: generatedTasks ?? 0 };
    const finalStatus = "review";
    const { error: taskUpdateError } = await admin.from("civilization_tasks")
      .update({ status: finalStatus, result: output, locked_at: null, updated_at: new Date().toISOString() })
      .eq("id", claimed.id);
    if (taskUpdateError) return reply({ error: "task_result_save_failed", detail: taskUpdateError.message }, 500);

    const domainState = claimed.title.toLowerCase().includes("بحث") || claimed.title.toLowerCase().includes("تقني") ? "researching" : claimed.title.toLowerCase().includes("بناء") ? "building" : "negotiating";
    const px = Number(((agent.x ?? 0) + ((claimed.id.charCodeAt(0) % 17) / 10)).toFixed(3));
    const py = Number(((agent.y ?? 0) + ((claimed.id.charCodeAt(1) % 17) / 10)).toFixed(3));
    await admin.from("agents").update({ x: px, y: py, movement_state: domainState, current_task_id: claimed.id, last_seen_at: new Date().toISOString(), heartbeat_status: "online", workload: Number(parentLoadSafe(agent.workload)) + 1 }).eq("id", agent.id);
    await admin.from("agent_positions").insert({ agent_id: agent.id, x: px, y: py, movement_state: domainState, path: [{ x: Number(agent.x ?? 0), y: Number(agent.y ?? 0) }, { x: px, y: py }], task_id: claimed.id });

    await admin.from("agent_task_runs").insert({
      task_id: claimed.id, agent_id: agent.id, run_number: Number(task.attempts ?? 0) + 1,
      execution_mode: work.mode, status: finalStatus, output, finished_at: new Date().toISOString()
    });
    await admin.from("agent_memories").insert({
      agent_id: agent.id, memory_type: "task_work",
      content: JSON.stringify({ task_id: claimed.id, title: claimed.title, work_package: work.output }).slice(0, 9000),
      importance: 7
    });
    await admin.from("agent_messages").insert({
      sender_agent_id: agent.id, recipient_agent_id: null, channel: "council",
      body: `أنجزت حزمة عمل أولية للمهمة "${claimed.title}". الحالة: مراجعة. النمط: ${work.mode}. لا توجد أفعال خارجية منفذة.`,
      visibility: "internal"
    });

    await admin.from("agents").update({ movement_state: "idle", current_task_id: null, last_outcome: finalStatus, workload: Math.max(0, Number(agent.workload ?? 0)) }).eq("id", agent.id);
    processed.push({ task_id: claimed.id, agent: agent.slug, status: finalStatus, execution_mode: work.mode, spawned_for_task: agent.slug.includes("-sub-") });
  }

  await admin.from("world_state").update({ cycle: Number(world.cycle ?? 0) + 1, last_cycle_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", 1);
  await admin.from("agents").update({ heartbeat_status: "offline" }).lt("last_seen_at", new Date(Date.now() - 15 * 60 * 1000).toISOString()).neq("heartbeat_status", "offline");
  await admin.from("runtime_heartbeats").insert({
    service: "agent-worker", status: "ok",
    details: { processed: processed.length, actor, demand_tasks_created: generatedTasks ?? 0, temporary_agents_retired: retiredAgents ?? 0, radar, cycle: world.cycle, mode: processed.some(x => x.execution_mode === "llm") ? "mixed_or_llm" : "deterministic" }
  });
  return reply({ ok: true, processed, radar, demand_tasks_created: generatedTasks ?? 0, temporary_agents_retired: retiredAgents ?? 0, remaining_note: "Outputs are saved for review; the worker does not publish externally, spend money, or modify account security." });
});