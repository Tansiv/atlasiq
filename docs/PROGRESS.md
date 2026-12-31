# Alasiq progress

## Done

- Phase 0 repository, configuration, architecture, security, feature, and run-command audit completed.
- P0.1 persistence readiness completed. Supabase startup failures now expose degraded health in local mode, while production and explicit required mode fail closed.
- P1.3 report provenance started. Newly published reports now carry version, status, publication time, dataset ID, and dataset SHA-256 metadata.
- P1.2 assignment API started. Admins can create workspace-scoped Analyst assignments, and assignees can move them through validated status transitions.
- Existing checks and E2E suite executed successfully.
- `docs/AUDIT.md` and `docs/PLAN.md` created.
- Direct startup smoke test attempted with the repository `.env`.
- Added a role-independent Profile & preferences view with editable display name, secure password rotation, appearance toggle, and workspace/account status details.
- Added the server-side `PATCH /api/auth/profile` endpoint with validation, audit logging, and persistence support.
- Refreshed navigation affordances, profile launch controls, responsive profile surfaces, interaction transitions, and the application favicon.
- Added E2E coverage for profile updates and invalid password changes.
- Added role-specific assistant prompts, evidence summaries, and suggestion copy for Admins, Analysts, and Stakeholders. The customization reuses the existing provider call path, and explicitly requested unavailable datasets now fail instead of silently switching context.
- Verified the current changes with the production build, all 17 ingestion-format checks, and all 11 API end-to-end tests.

## In progress

- P0.2 deployment and production configuration hardening.
- P1.3 complete saved analysis and report lifecycle.

## Next

- Implement P0.2 deployment and production configuration hardening.
- Implement P1 durable storage and report lifecycle.

## Known issues

- The configured Supabase endpoint was unreachable in the audit environment. Local `PERSISTENCE_REQUIRED=false` mode now starts with `/health` reporting degraded persistence.
- The current system uses process-local sessions and a single JSON snapshot for optional persistence.
- Browser-level visual regression coverage is still manual. Automated build, type, ingestion, API, and profile endpoint checks pass.
