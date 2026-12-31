# Alasiq production plan

This plan follows the Phase 0 audit. Implementation starts after approval. Each milestone ends with code checks, focused regression tests, updated documentation, and an entry in `docs/PROGRESS.md`.

## P0 broken or insecure

### P0.1 Make persistence startup and readiness explicit

Scope

- Separate process startup from persistence readiness.
- Add bounded Supabase connection diagnostics without exposing credentials or response bodies.
- Make `/health` report operational state and persistence status clearly.
- Define the production behavior for unavailable Supabase state, including whether startup is blocked in strict production mode and how local development can run memory-only.

Acceptance criteria

- A Supabase timeout returns a structured startup or readiness error with the configured policy.
- No secret, request body, or provider response is logged.
- The API health contract is covered by tests for memory, connected, and unavailable persistence states.

### P0.2 Close production deployment gaps

Scope

- Review session, persistence, reverse proxy, cookie, and environment behavior against the corporate deployment model.
- Document explicit local seed/development setup without committing credentials.
- Add production configuration validation to CI and startup checks.

Acceptance criteria

- Production startup rejects invalid secrets and incomplete persistence configuration deterministically.
- Deployment documentation lists required variables, health behavior, migration order, and rollback steps.
- Direct API authorization and cross-workspace tests remain green.

## P1 core workflow

### P1.1 Introduce durable relational workspace storage

Scope

- Replace the single JSON snapshot with normalized Supabase tables and reversible migrations for users, workspaces, datasets, dataset versions, reports, report versions, analyses, assignments, and audit events.
- Move sessions to a shared durable mechanism.
- Preserve existing API contracts while migrating state access behind repository modules.

Acceptance criteria

- Two API processes can read and write the same workspace safely.
- Dataset, report, analysis, assignment, and audit records are workspace-scoped in database queries.
- Concurrent update and retry tests preserve consistent state.

### P1.2 Complete Admin assignment workflow

Scope

- Add assignment CRUD with permitted dataset or analysis, assignee, due date, status, notes, and audit history.
- Add Admin dashboard views for workload, overdue assignments, status distribution, and activity.

Acceptance criteria

- Admin can assign work to an Analyst and update or archive it.
- Analyst sees only permitted assignments and can move them through the allowed states.
- Stakeholder cannot access assignment mutation routes.

### P1.3 Add saved analyses and report lifecycle

Scope

- Add analysis CRUD with reproducible dataset references, query/formula configuration, chart configuration, and commentary.
- Add report drafts, publishing, archival, version numbers, and immutable published snapshots.

Acceptance criteria

- Analyst can create, edit, reproduce, publish, archive, and delete permitted analyses and reports.
- Published reports retain the exact dataset version, calculation configuration, visualization configuration, commentary, and evidence metadata used at publication.
- Stakeholder sees published versions only.

### P1.4 Complete analyst and stakeholder delivery

Scope

- Add PDF and Excel export through server-owned renderers.
- Add stakeholder report filters that operate on approved report data and preserve read-only access.
- Add download audit events and bounded export limits.

Acceptance criteria

- Analyst exports a report to PDF and Excel.
- Stakeholder filters and downloads a published report without changing its snapshot.
- Export permissions and formula-injection protections are tested directly through the API.

## P2 advanced analytics

### P2.1 Safe calculated columns and measures

Scope

- Define a typed expression grammar for math, logic, text, dates, lookups, and conditional aggregation.
- Parse and evaluate expressions without `eval`, dynamic imports, or arbitrary SQL.
- Add null, divide-by-zero, mixed-type, timezone, and lookup-cardinality rules.

Acceptance criteria

- Hand-checked formulas return expected values for supported types and edge cases.
- Invalid expressions return structured validation errors.
- Formula execution is bounded by rows, expression depth, and runtime.

### P2.2 Business and statistical metric engine

Scope

- Add growth metrics, running totals, moving averages, target variance, ranking, contribution, margin, percentiles, regression, trend signals, and basic forecasts.
- Store metric definitions with analyses and report versions.

Acceptance criteria

- Each metric has hand-checked fixtures covering nulls, dates, timezones, ties, divide by zero, and small samples.
- API responses include calculation metadata and evidence references.

### P2.3 Interactive visual analysis

Scope

- Add reusable bar, line, area, pie, scatter, histogram, combo, table, KPI, pivot, cross-filter, and drill-down components.
- Add visualization validation and responsive rendering states.

Acceptance criteria

- An Analyst can build a report with multiple chart types, filters, tables, and commentary.
- Cross-filter state is deterministic, keyboard accessible, and preserved in saved analyses.
- Empty, loading, error, and large-result states are covered.

## Delivery gates

- No P0 issues remain before P1 implementation begins.
- No P1 issues remain before P2 implementation begins.
- `npm run check`, `npm test`, database migration checks, and focused formula/statistics tests pass at every milestone.
- `README.md` and `docs/PROGRESS.md` describe the current setup, environment, seed procedure, deployment behavior, completed work, and known limitations.
