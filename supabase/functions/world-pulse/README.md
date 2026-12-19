# world-pulse Edge Function

Deployed to Supabase project `bguzrqzauwkzyrcwecde`.

- Endpoint: `https://bguzrqzauwkzyrcwecde.supabase.co/functions/v1/world-pulse`
- JWT verification: enabled at the gateway.
- GET: authenticated health/status and aggregate counts.
- POST: records one bounded civilization cycle and an audit event.
- Privileged database key is read only from Supabase's injected server environment; it is never stored in this repository.
- No autonomous LLM reasoning, external publishing, payments, shell execution, or user-data export is performed by this function.

Deploy updates through the Supabase Edge Functions deployment workflow. Keep secrets out of GitHub.