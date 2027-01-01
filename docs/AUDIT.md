# Alasiq end-to-end audit

Audit date: 2026-12-31

This document records the Phase 0 baseline. See [current progress](PROGRESS.md) for later fixes and capabilities.

Scope: Phase 0 review only. No feature code was changed during this audit. The repository already contains working role-aware analytics features and a prior UI/RBAC upgrade. This document records the current state against the corporate production requirements.

## Stack and architecture

| Layer | Current implementation |
| --- | --- |
| Browser | React 19, TypeScript strict mode, Vite, Recharts, Lucide, Manrope |
| API | Node.js 20+, native `http` server, ES modules |
| Authentication | Scrypt password hashes, signed HttpOnly session cookies, process-local sessions |
| Authorization | Server-side role capabilities and workspace scoping in `backend/server.mjs` and `backend/config.mjs` |
| Data processing | In-memory row objects, universal ingestion parsers, inferred profiles, deterministic insights |
| Persistence | Optional Supabase REST JSON snapshot in `backend/lib/supabaseStore.mjs` |
| AI and RAG | Optional Gemini generation and embeddings, keyword fallback |
| Deployment | Docker multi-stage build, Nginx reverse-proxy template, GitHub Actions CI |

The browser loads `frontend/src/main.tsx`. It calls same-origin `/api` routes. `backend/server.mjs` authenticates the request, checks the capability and workspace, processes data through `backend/lib/analytics.mjs` and `backend/lib/ingestion.mjs`, builds role-specific insights through `backend/lib/insights.mjs`, and returns JSON. State mutations mark a snapshot dirty and enqueue Supabase persistence when configured.

## Run and verification commands

```sh
npm ci
npm run check
npm test
npm start
```

`npm run check` runs Node syntax validation and the strict TypeScript check. `npm test` builds the frontend, runs all 17 ingestion fixtures, and runs 11 API, security, RBAC, RAG, upload, deletion, and export scenarios.

Phase 0 verification completed on this checkout.

- `npm.cmd run check` passed.
- `npm.cmd test` passed with all 17 ingestion tests and all 11 E2E tests.
- A direct `npm.cmd start` smoke test with the repository `.env` failed during Supabase state loading because outbound network access to the configured Supabase endpoint was unavailable in the execution environment.

## Findings

### P0 broken or insecure

| Severity | Finding | Evidence | Impact |
| --- | --- | --- | --- |
| P0 | Startup depends on a live Supabase request when `SUPABASE_URL` and its key are configured. A network failure previously aborted the process before `/health` was available. | `backend/server.mjs:353-382`, `backend/lib/supabaseStore.mjs:18-37` | Resolved in P0.1. Local degraded mode now serves `/health` with `supabase-unavailable`. Production and explicit required mode fail closed with a bounded error. |
| P0 | Persistence is a single JSON snapshot row and sessions are process-local. | `backend/server.mjs:48-57`, `backend/lib/supabaseStore.mjs`, README architecture section | Multiple API instances cannot safely share sessions or coordinate concurrent writes. This is unsuitable for a horizontally scaled corporate deployment until replaced by transactional tables and shared session storage. |

### P1 core gaps

| Severity | Finding | Evidence | Impact |
| --- | --- | --- | --- |
| P1 | Reports are generated as Markdown and downloaded as Markdown. There is no PDF or Excel report export. | `frontend/src/main.tsx:624-646`, `backend/server.mjs:888-922` | Analyst publishing does not satisfy corporate report delivery requirements. |
| P1 | Reports previously lacked explicit version and snapshot metadata. | `backend/server.mjs:897-925`, `backend/lib/insights.mjs:270-292` | Partially resolved in P1.3. New reports now carry version, status, publication time, dataset ID, and dataset fingerprint. A durable report-version table remains required for multi-instance production. |
| P1 | Assignment workflow was missing from the original audit state. | `backend/server.mjs` assignment routes | Partially resolved in P1.2. Workspace-scoped assignment creation, due dates, assignee reads, validated status transitions, and audit events now exist. UI workflow and durable relational storage remain. |
| P1 | SQL is bounded and read-only, but there is no calculated-column or safe formula engine. | `backend/lib/sqlEngine.mjs`, README business value section | Spreadsheet and Power BI style calculated measures are missing. |
| P1 | Analysis persistence is absent. Dashboards compute current insights and reports are the only saved artifact. | `frontend/src/main.tsx`, `backend/server.mjs` route inventory | Analysts cannot create, edit, reproduce, or delete saved analyses. |
| P1 | Stakeholder filtering is limited to the shared dashboard controls and report list. There is no report-level filter state or drill-down workflow. | `frontend/src/main.tsx:521-530`, `frontend/src/main.tsx:399-452` | Stakeholders can read published results but cannot explore approved slices of a report deeply. |

### P2 advanced gaps

| Severity | Finding | Evidence | Impact |
| --- | --- | --- | --- |
| P2 | Statistics include profiling, IQR/Z-score outliers, grouped summaries, correlations, and deterministic text analysis. Regression, percentiles as a first-class API, forecasts, moving averages, variance-to-target, margins, and contribution measures are absent. | `backend/lib/insights.mjs`, `backend/lib/analytics.mjs` | Advanced business and statistical analysis remains incomplete. |
| P2 | Visuals include area, bar, histogram, correlation table, grouped table, and text frequency charts. Scatter, combo, pivot, cross-filtering, and drill-down interactions are absent. | `frontend/src/main.tsx:323-357`, `frontend/src/main.tsx:399-452` | The workspace cannot support the full requested analyst visualization workflow. |
| P2 | Dataset cleanup covers trimming and exact duplicate removal. Missing-value policies, type transformation workflows, duplicate-key handling, and user-defined transformations are limited. | `backend/server.mjs:795-832`, `frontend/src/main.tsx:1018-1025` | Analysts still need a more complete data preparation surface. |

## Existing feature matrix

| Requirement | Status | Notes |
| --- | --- | --- |
| CSV and Excel import | Working | Multipart upload, previews, sheet selection, type overrides, parser tests |
| Type detection and profiling | Working | Inferred profiles, completeness, validity, uniqueness, outliers, relationships |
| Cleaning and dataset CRUD | Partial | Upload, inspect, normalize, soft delete, restore and purge exist. Transformation policies are limited |
| Joins, unions and relationships | Working | Inner, left and union operations plus join suggestions |
| Calculated columns and measures | Missing | No safe formula or measure subsystem |
| Formula engine | Missing | SQL is read-only and bounded, with no spreadsheet formula API |
| Filter, sort, group and pivot | Partial | SQL and UI sorting/filtering exist. Pivot and reusable semantic measures are absent |
| Growth, running totals, moving averages, variance, ranking, contribution, margin | Missing | No dedicated metric engine |
| Descriptive statistics and percentiles | Partial | Profiles and grouped summaries exist, but no complete statistics API |
| Correlation and outlier detection | Working | Correlation matrix and IQR/Z-score signals exist |
| Regression and forecast | Missing | No implementation |
| Bar, line, area, pie, histogram, table and KPI visuals | Partial | Area, bar, histogram, tables and KPI cards exist. Pie is limited to the current role dashboard layer and line/scatter/combo are absent as reusable report types |
| Cross-filtering and drill-down | Missing | Visuals are presentation-only |
| Saved analyses CRUD | Missing | No analysis entity or routes |
| Admin users and roles | Working | Invite, list, role update, self-demotion protection, audit logging |
| Admin assignments and progress | Missing | No assignment/status entity |
| Analyst report CRUD and publishing | Partial | Generate and download Markdown reports. Editing, versioning, PDF and Excel export are absent |
| Stakeholder read-only reports and download | Working | API capability enforcement and Markdown download exist |
| Assigned → In Progress → Published → Archived | Missing | No workflow state model |
| Immutable published snapshots | Missing | Evidence IDs exist, but report snapshots are not stored as frozen payloads |
| Role-specific navigation and dashboards | Working | Server portal contract, route guards, role command centers, role-specific visualizations |
| Loading, empty, error and success states | Partial | Broad coverage exists. Automated browser coverage is absent |
| Responsive keyboard-accessible UI | Partial | Responsive CSS, focus styles and keyboard shortcuts exist. WCAG 2.1 AA audit is pending |

## Security and operations observations

- Server-side capability and workspace checks are present on the API route families. Existing E2E tests cover direct role access and cross-workspace isolation.
- CSRF checks, same-origin request headers, body limits, rate limits, password hashing, secure cookie flags, SQL restrictions, upload validation, and CSV formula neutralization are implemented.
- The repository `.env` contains configured Supabase and Gemini variables. Secret values were not printed or recorded in this audit. Local seed accounts are not provided. Registration and invitation flows create users dynamically.
- Supabase persistence writes are queued after responses and use a single snapshot. The queue logs failures and keeps the process alive after a write failure, while initial state loading currently prevents startup on a fetch failure.
- There is no repository lint script. CI runs syntax, TypeScript, build, ingestion, and E2E checks.
