# Live Supabase project

Project: `dual-ai-civilization`
Project ref: `bguzrqzauwkzyrcwecde`
Region: `eu-central-1`
API URL: `https://bguzrqzauwkzyrcwecde.supabase.co`

The first PostgreSQL migration was applied successfully and the initial world seed was inserted.

Verified counts:
- 8 founder agents
- 5 cities
- 6 institutions
- 8 initial approved skills
- 2 initial tasks
- 1 bootstrap audit event
- RLS enabled on all 13 application tables

A publishable browser key exists and is safe to expose subject to RLS. The legacy anon key is not used in new code. No service-role or secret key has been added to this repository.

Important remaining work:
- Implement server-side agent runtime using a secret stored in a server environment, never in browser code.
- Implement Auth signup/login and member-owned request APIs.
- Add policies only after endpoint and threat-model review.
- Connect Vercel server functions to this project.
- Add automated database policy tests and backup/monitoring.
