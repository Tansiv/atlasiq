# AtlasIQ

[![AtlasIQ CI](https://github.com/Tansiv/atlasiq/actions/workflows/ci.yml/badge.svg)](https://github.com/Tansiv/atlasiq/actions/workflows/ci.yml)

AtlasIQ is a role-aware business intelligence workspace for small teams that need to inspect operational data, validate key measures, and share evidence-backed reports. The browser provides interactive dashboards and charts. A Node API owns authentication, workspace authorization, dataset processing, reporting, and optional AI responses.

## Business value

- Ingest CSV/TSV, XLS/XLSX/ODS, Parquet, Feather, SQLite/DB, JSON/JSONL/NDJSON, XML, YAML, text/log/Markdown, PDF, and ZIP bundles into the common row-based dataset store.
- Preview imported worksheets/tables and sample rows, override detected column types, and inspect archetype, missingness, duplicate rows, IQR/Z-score outliers, and candidate join keys.
- Flatten nested object fields into dot-notation columns and split nested object arrays into related child tables. Excel sheets and SQLite tables import as separate datasets.
- Normalize data with duplicate removal and whitespace/empty-value cleanup; roles and workspace boundaries apply to uploads and clean operations.
- Combine datasets with an inner join, left join, or union, then analyze the result.
- Admins and Analysts can select multiple datasets in the catalog and remove them with a confirmation dialog: soft delete moves them to a workspace trash view, and permanent delete removes them immediately. Admins can restore datasets from trash. All deletion actions are audit-logged.
- Use the bounded read-only SQL studio for filters, grouping, sorting, and `COUNT`, `SUM`, `AVG`, `MIN`, and `MAX` aggregates.
- Review deterministic role-aware insights and publish reports with evidence identifiers.
- Ask questions about verified summaries. When Gemini is configured, it receives summary and report context rather than raw dataset rows.
- Ask the PostgreSQL reporting assistant for analyst, scientist, or mentor guidance, verified query previews, and copyable SQL and Python examples.
- Add workspace knowledge notes for RAG. With Gemini configured, AtlasIQ embeds and retrieves relevant chunks; without a provider key, it uses workspace-scoped keyword retrieval.

The analytics are useful for operational exploration and reporting. They are not a spreadsheet formula engine, a general SQL database, or a substitute for validating business definitions and source data.

## Roles and workspaces

| Role | Workspace access |
| --- | --- |
| Admin | Full workspace-scoped access to all Analyst and Stakeholder capabilities, plus member/role management, audit monitoring, and role-specific dashboard previews. |
| Analyst | Upload, combine, and delete data; inspect profiles, run read-only SQL, and publish reports. Analysts can permanently delete items in Trash but cannot restore them. |
| Stakeholder | Read published reports and verified summaries and ask questions. Raw dataset browsing, upload, SQL, and report creation are denied by the API. |

The person who registers a workspace becomes its first Admin. Additional users join through single-use invitations. Roles and tenant scope are checked on the API; hiding a control in the UI is not the authorization boundary.

### Portal workflows

Each session receives a server-defined portal contract through `/api/auth/me`. The contract selects the default view, permitted navigation, and role workflow cues. The browser uses that contract for route guards and conditional controls, while every API mutation and read still calls the server capability guard. Admins work from the control center and audit trail, Analysts use the data-quality and query workbench to publish briefs, and Stakeholders receive a reports-and-questions briefing view.

Admins create assignments in Team & access. Analysts can view and update their assigned work on Overview.

Analysts and Admins can save and reload analysis settings from dataset inspection. Settings are private to the user and tied to the dataset revision. They survive restart when Supabase persistence is configured.

### PostgreSQL reporting assistant

Review [AI security controls](docs/ai-security-controls.md) for data classification, request limits, audit events and deployment checks.

To enable the reporting source for one workspace, set these variables on the Node API:

| Variable | Value |
| --- | --- |
| `GEMINI_API_KEY` | Google AI Studio API key |
| `GEMINI_MODEL` | Optional structured-output-capable model. Defaults to `gemini-2.5-flash`. |
| `ASSISTANT_DATABASE_URL` | Connection URL for the dedicated reporting login. Require certificate verification for remote connections. |
| `ASSISTANT_DATABASE_SCHEMA` | Reporting schema containing the approved tables or materialized views |
| `ASSISTANT_WORKSPACE_ID` | The AtlasIQ workspace ID authorized to use this reporting source |

Use an isolated reporting database with a non-owner login that can connect, use the reporting schema, and select only the data approved for that workspace. Effective grants include permissions inherited through other roles and `PUBLIC`. Do not grant temporary-table access, schema creation, write access, or access to application schemas, foreign servers, or custom routines that can have side effects. The SQL validator limits accepted syntax. Database grants enforce data access.

Admins and Analysts in the configured workspace can open **Assistant** and choose **PostgreSQL reporting**, a role, and optional table and equality filter. A selected table narrows model metadata. Active filters are guidance for generated SQL, so check the predicates in the copyable query. Gemini receives bounded metadata and filter values. PostgreSQL previews run in read-only transactions with a 2.5-second statement timeout and up to 100 returned rows. Chart values come from those query results. Python is available for copying.

`GET /api/assistant` lists reporting tables. `POST /api/assistant` accepts `question`, `role`, optional `table`, and optional `activeFilters` containing `{ column, value }` entries. Responses include safe per-query statuses and chart previews. Planner estimates in model context are approximate. Workspace evidence Q&A remains available through its existing source.

## Architecture

```text
Browser (React + TypeScript + Vite + Recharts)
                    |
            same-origin HTTP API
                    |
       Node.js HTTP server (ES modules)
        |          |             |
   analytics   auth/RBAC     reports + AI
        |                        |
 workspace state store     optional Gemini API
        |
 optional Supabase REST persistence
```

The API is implemented with Node's built-in HTTP server, not Express. Frontend source is TypeScript with strict compiler settings. Backend modules use JavaScript ES modules. The default state store is in memory; optional Supabase persistence uses a single JSON snapshot row with revision-checked commits so stale writes fail rather than silently overwrite newer data. Sessions are held in process memory. The snapshot and session design still requires a single API process and is not a horizontally scaled or high-availability architecture.

## Technology

- **Frontend:** React 19, TypeScript, Vite, Recharts, Lucide icons, Manrope.
- **API:** Node.js 20+, built-in HTTP server, ES modules, built-in crypto and filesystem APIs.
- **Persistence:** in-memory by default; optional Supabase REST adapter and SQL migrations.
- **AI:** optional Gemini `generateContent` integration with timeout and bounded output; evidence-only answers work without a provider key.
- **Deployment:** Dockerfile, Docker Compose, Nginx template, and GitHub Actions CI.

## Local setup

Requirements: Node.js 20 or newer.

```sh
npm ci
npm run check
npm test
npm start
```

The official local application URL is `http://127.0.0.1:3000`; `npm start` serves both the built frontend and API on that port. Frontend hot reload is an optional development mode: run `npm run api:dev` and `npm run dev` in separate terminals, then open the Vite-only URL `http://127.0.0.1:5173`. Vite always uses port `5173` and exits with an error if that port is occupied; it will not silently move to `5174`. The Node API uses `PORT` (default `3000`), and Vite proxies `/api` and `/health` to that same API port.

The test command builds the frontend, exercises every supported ingestion parser using generated fixtures, and runs API end-to-end/security checks. `npm run test:browser` runs the Chromium integration suite after a build when `CHROME_PATH` points to a Chrome/Chromium executable. The check command validates backend module syntax and performs the strict frontend TypeScript check.

Workspace dataset storage defaults to 128 MiB of serialized rows, including Trash, and can be configured with `MAX_WORKSPACE_DATASET_BYTES`. Uploads have no cumulative count limit: users can repeatedly import the same or different files, and a multipart request can contain more than 25 files. Each file defaults to a 64 MiB cap (`MAX_UPLOAD_MB`), with multipart framing limited to 2 MiB over that cap. CSV/TSV, JSONL/NDJSON, and text/log files are parsed incrementally from temporary disk files; spreadsheet and binary formats use their existing guarded parsers. Datasets are limited to 300,000 rows and 1,000 columns, and ZIP extraction has expansion limits. The preview step does not persist data and redacts sensitive fields and formula-like text. The API stores normalized row objects and inferred profile metadata in the current workspace state snapshot; it is not a Parquet/DuckDB columnar engine. XLS/XLSX/ODS parsing uses the patched `@e965/xlsx` fork; formulas are not evaluated or imported as values.

## Environment configuration

Copy `.env.example` to `.env` for local configuration. The API reads these values on startup; Vite reads `PORT` only to configure its local API proxy. The frontend dev server port remains fixed at `5173`. Keep `.env` outside source control; `.env` and `.env.*` are ignored, and `.env.example` contains placeholders only.

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No | API port; defaults to `3000`. |
| `HOST` | No | Bind address; defaults to `127.0.0.1`. |
| `SESSION_SECRET` | Production | Session signing secret; production requires at least 32 characters. |
| `SUPABASE_URL` | No | HTTPS Supabase project URL. Set together with the service role key. |
| `SUPABASE_SERVICE_ROLE_KEY` | No | Server-only Supabase credential. Never expose it to frontend code. |
| `PERSISTENCE_REQUIRED` | No | Set `true` to fail startup when configured Supabase state cannot be loaded. Production defaults to required. Set `false` only for local degraded-memory development. |
| `GEMINI_API_KEY` | No | Enables Gemini-assisted answers. |
| `GEMINI_MODEL` | No | Gemini answer model; defaults to `gemini-2.5-flash`. |
| `GEMINI_EMBEDDING_MODEL` | No | Gemini embedding model; defaults to `gemini-embedding-001`. |
| `RESEND_API_KEY` | No | Resend server API key for password recovery email. |
| `RESEND_FROM` | No | Verified Resend sender identity for recovery email. |
| `PUBLIC_APP_URL` | No | Public HTTPS app origin used to build recovery links; required with both Resend settings. |
| `MAX_UPLOAD_MB` | No | Per-file upload cap in MiB; defaults to `64`, accepts integers from 1 to 1024. Configure the reverse proxy body limit to at least this value plus 2 MiB. |

To enable Supabase persistence, apply `supabase/migrations/20261226000000_app_state_store.sql` followed by `supabase/migrations/20270102000000_app_state_revision_cas.sql`. The revision migration is required by the current API; it adds compare-and-swap writes to prevent silent stale-snapshot overwrites. A concurrent write conflict returns a retryable `409` and requires the client to reload. The separate `20261225000000_workspace_security.sql` migration is a schema foundation and is not connected to the current Node authentication flow. Without Supabase settings the API starts with empty in-memory state. When Supabase is configured, `/health` reports `supabase-ready` or `supabase-unavailable` and includes a persistence status. Production startup requires persistence by default. Local development can set `PERSISTENCE_REQUIRED=false` to keep the API available in degraded memory mode during an outage.

Password recovery is disabled unless `RESEND_API_KEY`, `RESEND_FROM`, and `PUBLIC_APP_URL` are all configured. Configure a verified sender and the app's public HTTPS origin in the deployment environment; never put the Resend key in frontend variables. Recovery request responses do not disclose whether an account exists. If email delivery is unavailable, the API reports an explicit error and health shows recovery as unavailable.

## Security practices

- Passwords are stored as salted scrypt hashes. Session cookies are `HttpOnly` and `SameSite=Strict`; production cookies also use `Secure`.
- Write requests require the same-origin check or the app's custom request header. API handlers enforce capability and workspace checks.
- Login, registration, invitation, and assistant endpoints have request limits. JSON bodies have a size cap.
- SQL accepts a constrained read-only grammar and rejects comments, statement separators, and write/admin commands. Query results are bounded.
- Uploads validate extension, declared MIME type, and binary signatures where formats provide them. Text encodings fall back from UTF-8 to Windows-1252; CSV/TSV parsing validates quoted records and headers. CSV exports neutralize spreadsheet formula prefixes.
- Browser code does not receive database or AI credentials. Optional AI requests contain verified summaries and report excerpts, so enable the provider only when that data flow is approved for your workspace.
- RAG documents are workspace-scoped and can be added or deleted by Admins and Analysts. With Gemini enabled, document chunks are embedded and relevant excerpts are sent with the question; without it, keyword retrieval runs locally. Documents are capped at 100,000 characters.
- Keep production credentials in the hosting environment or a secret manager. Do not use `VITE_` prefixes for server secrets, commit `.env`, or print secret values in logs.

Before a multi-instance or regulated production deployment, replace the single snapshot store and process-local sessions with a normalized concurrent persistence/session architecture, connect the database's tenant authorization model, and review provider/data-retention requirements. Configured snapshot writes complete before the API acknowledges a mutation. A failed initial load in optional persistence mode disables remote writes until restart. If a save fails after a successful load, the API returns 503 and requires a restart to reconcile with durable state. Use `/health` for liveness and `/ready` for persistence readiness. The snapshot design requires one API process even with revision checks enabled.

## Repository map

```text
frontend/src/main.tsx        React application, role-aware views, API client
frontend/src/styles.css      Responsive design system and component styling
frontend/vite.config.ts      Vite build and API proxy
backend/server.mjs           HTTP API, authentication, RBAC, reports, assistant
backend/config.mjs           Runtime configuration and role capabilities
backend/lib/analytics.mjs    CSV parsing, dataset profiling, and combination
backend/lib/ingestion.mjs    Format validation and parsers for universal ingestion
backend/lib/insights.mjs     Deterministic insights and report content
backend/lib/rag.mjs          Gemini embeddings and workspace-scoped retrieval
backend/lib/security.mjs     Password/session helpers, headers, CSRF, CSV safety
backend/lib/sqlEngine.mjs    Bounded read-only SQL execution
backend/lib/supabaseStore.mjs Optional Supabase snapshot adapter
backend/tests/ingestion.test.mjs  Parser fixtures for supported upload formats
backend/tests/e2e.test.mjs   API, role, upload, and security end-to-end checks
supabase/migrations/         Database schema foundations
deploy/                      Container and Nginx templates
```

## Frontend design system

Sign-in, account creation and invitation acceptance share a dark split layout with a glass-loop illustration. At 900px and below, the form comes first. Transparent buttons use a common 44px height, visible keyboard focus and subtle hover and press feedback. Reduced-motion preferences disable movement.

The workspace uses a shared sage-and-ink token system with role identity accents, responsive typography, 44px primary controls, and reduced-motion support. Admin navigation prioritizes access and audit, Analyst navigation prioritizes sources and queries, and Stakeholder navigation prioritizes published reports and questions. Other permitted tools are available under **More workspace tools**. Reports can be read by expanding the original card in place.

See [Frontend design and implementation report](docs/FRONTEND_DESIGN.md) for tokens, component contracts, all ten interaction principles, modified files, and browser-check instructions. Run `npm run check` for syntax and TypeScript validation, `npm run build` for the production bundle, `npm test` for regressions, and `npm run lint` for Oxlint.
