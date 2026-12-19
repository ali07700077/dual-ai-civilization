# Supabase production database

This folder contains the first PostgreSQL migration for DUAL AI CIVILIZATION.

## Apply
1. Create a dedicated Supabase project for this civilization (do not reuse TAJER or crypto projects).
2. Apply `migrations/20261219000100_civilization_core.sql` through Supabase migrations.
3. Verify all public tables have RLS enabled.
4. Generate types after schema is applied.

## Security model
- Exposed tables use RLS.
- Community members can access only their own profile and service requests.
- Public users can read only published site metadata.
- Agent messages, memories, tasks, skills, approvals and audit events have no public/authenticated write policies.
- Backend service-role credentials must never be placed in the browser, GitHub repository, or NEXT_PUBLIC environment variables.

## Important
This migration is committed but has not been applied to a live Supabase project yet. Do not treat the database as active until the dedicated project is created and migration verification succeeds.
