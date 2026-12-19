import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!["GET", "POST"].includes(req.method)) {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), { status: 405, headers: cors });
  }

  const url = Deno.env.get("SUPABASE_URL");
  const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (!url || !secretKeysRaw) {
    return new Response(JSON.stringify({ error: "backend_environment_unavailable" }), { status: 503, headers: cors });
  }

  // Supabase gateway JWT verification is enabled for this function.
  // Elevated credentials remain server-side and are never returned to callers.
  const secretKeys = JSON.parse(secretKeysRaw);
  const secret = secretKeys.default;
  if (!secret) return new Response(JSON.stringify({ error: "default_secret_missing" }), { status: 503, headers: cors });
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: world, error: worldError } = await admin
    .from("world_state")
    .select("id,name,currency_code,access_mode,economy_mode,autonomy_level,cycle")
    .eq("id", 1).single();
  if (worldError || !world) {
    return new Response(JSON.stringify({ error: "world_state_unavailable", detail: worldError?.message }), { status: 500, headers: cors });
  }

  if (req.method === "GET") {
    const [agents, tasks, cities, institutions] = await Promise.all([
      admin.from("agents").select("id", { count: "exact", head: true }),
      admin.from("civilization_tasks").select("id", { count: "exact", head: true }),
      admin.from("cities").select("id", { count: "exact", head: true }),
      admin.from("institutions").select("id", { count: "exact", head: true }),
    ]);
    return new Response(JSON.stringify({
      ok: true, service: "dual-ai-civilization-world-pulse", world,
      counts: { agents: agents.count ?? 0, tasks: tasks.count ?? 0, cities: cities.count ?? 0, institutions: institutions.count ?? 0 },
      mode: "authenticated_read_only",
    }), { headers: cors });
  }

  const nextCycle = Number(world.cycle ?? 0) + 1;
  const { error: updateError } = await admin.from("world_state")
    .update({ cycle: nextCycle, updated_at: new Date().toISOString() }).eq("id", 1);
  if (updateError) return new Response(JSON.stringify({ error: "cycle_update_failed", detail: updateError.message }), { status: 500, headers: cors });

  const { data: agents, error: agentsError } = await admin.from("agents")
    .select("id,slug,display_name,status").order("created_at", { ascending: true });
  if (agentsError) return new Response(JSON.stringify({ error: "agents_unavailable", detail: agentsError.message }), { status: 500, headers: cors });

  const { error: auditError } = await admin.from("audit_events").insert({
    actor_type: "system",
    actor_id: "world-pulse",
    event_type: "civilization_cycle",
    details: { cycle: nextCycle, agents_seen: agents?.length ?? 0, execution: "bounded_bootstrap_cycle" },
  });
  if (auditError) return new Response(JSON.stringify({ error: "audit_write_failed", detail: auditError.message }), { status: 500, headers: cors });

  return new Response(JSON.stringify({
    ok: true, cycle: nextCycle, agents_seen: agents?.length ?? 0,
    message: "World cycle recorded. No external actions or autonomous model reasoning were executed.",
  }), { headers: cors });
});