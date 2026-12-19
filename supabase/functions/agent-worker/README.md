# Agent Worker

Supabase Edge Function `agent-worker` processes up to three open tasks per authenticated request. It assigns work to the configured agent, writes a structured work package, task-run record, memory, internal council message, and heartbeat. It uses OpenAI only when `OPENAI_API_KEY` is configured as a Supabase Edge Function secret; otherwise it clearly labels deterministic fallback output. It does not publish externally, execute shell commands, spend money, or change account permissions. All outputs are placed in review.
