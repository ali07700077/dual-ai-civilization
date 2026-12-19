import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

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
  }

  const body = await req.json().catch(() => ({}));
  const limit = Math.max(1, Math.min(Number(body.limit ?? 2), 3));
  const processed: any[] = [];

  for (let i = 0; i < limit; i++) {
    const { data: candidates, error: findError } = await admin
      .from("civilization_tasks")
      .select("id,title,description,assigned_agent_id,status,attempts,max_attempts,requires_human_approval")
      .eq("status", "open")
      .order("priority", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(1);
    if (findError) return reply({ error: "task_queue_read_failed", detail: findError.message }, 500);
    const task = candidates?.[0];
    if (!task) break;

    const { data: claimed, error: claimError } = await admin
      .from("civilization_tasks")
      .update({ status: "running", attempts: Number(task.attempts ?? 0) + 1, locked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", task.id).eq("status", "open")
      .select("id,title,description,assigned_agent_id,requires_human_approval")
      .maybeSingle();
    if (claimError) return reply({ error: "task_claim_failed", detail: claimError.message }, 500);
    if (!claimed) continue;

    const { data: agent } = await admin.from("agents")
      .select("id,slug,display_name,specialty,rank")
      .eq("id", claimed.assigned_agent_id).maybeSingle();
    if (!agent) {
      await admin.from("civilization_tasks").update({ status: "failed", updated_at: new Date().toISOString() }).eq("id", claimed.id);
      processed.push({ task_id: claimed.id, status: "failed", reason: "assigned_agent_missing" });
      continue;
    }

    let work;
    try { work = await reasonWithModel(agent, claimed); }
    catch (error) {
      work = { mode: "deterministic", output: { ...fallbackWork(agent, claimed), model_error: String(error).slice(0, 180) } };
    }

    const output = { agent: agent.slug, execution_mode: work.mode, work_package: work.output, generated_at: new Date().toISOString(), external_actions: "disabled" };
    const finalStatus = "review";
    const { error: taskUpdateError } = await admin.from("civilization_tasks")
      .update({ status: finalStatus, result: output, locked_at: null, updated_at: new Date().toISOString() })
      .eq("id", claimed.id);
    if (taskUpdateError) return reply({ error: "task_result_save_failed", detail: taskUpdateError.message }, 500);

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

    processed.push({ task_id: claimed.id, agent: agent.slug, status: finalStatus, execution_mode: work.mode });
  }

  await admin.from("runtime_heartbeats").insert({
    service: "agent-worker", status: "ok",
    details: { processed: processed.length, actor, mode: processed.some(x => x.execution_mode === "llm") ? "mixed_or_llm" : "deterministic" }
  });
  return reply({ ok: true, processed, remaining_note: "Outputs are saved for review; the worker does not publish externally, spend money, or modify account security." });
});