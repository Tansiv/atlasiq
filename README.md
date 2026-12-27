# AtlasIQ

[![AtlasIQ CI](https://github.com/Tansiv/atlasiq/actions/workflows/ci.yml/badge.svg)](https://github.com/Tansiv/atlasiq/actions/workflows/ci.yml)

AtlasIQ is a role-aware business intelligence workspace for turning business data into decisions people can verify. The interface is built with React, Vite, TypeScript, and Recharts; the Node.js API supplies authentication, deterministic analysis, report generation, and an optional grounded AI assistant.

## Run locally

Requirements: Node.js 20 or newer.

```sh
npm install
npm run build
npm start
```

Open `http://127.0.0.1:3000`. To work on the UI with Vite hot reload, run `npm run api:dev` and `npm run dev` in separate terminals, then open `http://127.0.0.1:5173`.

Run the production build and API/security checks:

```sh
npm test
npm run check
```

## Demo sign-ins

These accounts are for local evaluation only. Change or disable demo credentials before deploying an instance for real users.

| Role | Email | Password | Access |
| --- | --- | --- | --- |
| Admin | `admin@atlasiq.local` | `Admin!Atlas2026` | Workspace roles, all datasets, analysis, reports, and audit |
| Analyst | `analyst@atlasiq.local` | `Analyst!Atlas2026` | Data catalog, uploads, joins, read-only SQL, reports, and AI |
| Stakeholder | `stakeholder@atlasiq.local` | `View!Atlas2026` | Dashboard, published reports, and report-grounded questions |

Creating an account provisions a new business workspace and makes its owner the initial Admin. New users cannot choose or change their own role. Admins can update member roles from Team & access; an Admin cannot demote their own account.

## Visual system

- **Palette:** forest green for workspace framing, warm off-white for the working canvas, restrained sage for primary actions, and a soft lime accent for verified status.
- **Hierarchy:** concise overlines establish context; large page titles and compact metric cards put the decision in focus; evidence IDs and data-quality details stay available without competing with the finding.
- **Interaction:** navigation and forms use consistent 8px controls, visible keyboard focus, responsive tables, clear loading/error states, and reduced-motion support. Red is reserved for security or error states.
- **Brand mark:** a geometric Atlas “A” is paired with the lowercase AtlasIQ wordmark; the mark is inline SVG, so the interface has no remote logo dependency.

## Product and access rules

- **Admin:** governs workspace membership and access; can inspect data, run analysis, publish reports, and review the audit trail.
- **Analyst:** can upload CSV/JSON/JSONL, profile and combine data, run constrained read-only SQL, and publish reports.
- **Stakeholder:** can see verified dashboard summaries and published reports and ask questions; raw dataset browsing, upload, SQL, and report creation are denied by the API.
- API endpoints check permissions independently of the UI. Workspaces scope their dataset registry, team directory, reports, SQL tables, and audit trail.
- The analytics engine computes aggregates and quality measures deterministically. Optional AI receives the verified summary and report context, not raw dataset rows; configure it only if your data-handling policy allows the provider.

## Supabase and Gemini setup

The API can persist workspace users, dataset contents, reports, invitations, and audit events in Supabase. It uses the Supabase service role key only on the Node server. Without Supabase settings it keeps the demo state in memory. The browser never receives database or Gemini credentials.

1. Create a Supabase project in the [Supabase dashboard](https://supabase.com/dashboard) and wait for it to finish provisioning.
2. Open **SQL Editor**, create a query, paste the contents of `supabase/migrations/20261226000000_app_state_store.sql`, and run it. This creates the private server persistence table. The existing `20261225000000_workspace_security.sql` is a separate Supabase Auth schema foundation; the current Node API does not use Supabase Auth, so it is not needed for this integration.
3. In Supabase **Project Settings → API**, copy the project URL and the **service_role** key. Treat the service role key as a server secret; never add it to frontend variables or commit it.
4. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/app/apikey).
5. In the project root, copy `.env.example` to `.env` if `.env` does not already exist, then fill these values:

   ```dotenv
   SESSION_SECRET=your-random-secret-at-least-32-characters
   SUPABASE_URL=https://your-project-ref.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
   GEMINI_API_KEY=your-google-ai-studio-key
   GEMINI_MODEL=gemini-2.5-flash
   ```

   `.env` is ignored by Git. Keep the keys there or in your hosting provider’s server environment. Do not use `VITE_` prefixes for these secrets.
6. Restart the API with `npm start` (or `npm run api:dev`). On startup, the API checks Supabase and loads the saved state. A new project is initialized with the demo workspace and sample data. Check `http://127.0.0.1:3000/health`; it reports `database: "supabase"` and `ai_provider: "gemini"` when configured.
7. Open the app and sign in. New workspace and data changes are saved to Supabase. Ask a question in the AI analyst view to verify Gemini.

Gemini uses the `generateContent` REST endpoint with a bounded response and timeout. The assistant sends verified aggregates, report excerpts, and the user’s question to Google; it does not send raw dataset rows. Without `GEMINI_API_KEY`, the assistant keeps its evidence-only answers.

The current persistence adapter stores one JSON snapshot in a locked-down `app_state` row, matching the existing single-process demo API architecture. It is suitable for local setup and a single API instance, not concurrent multi-instance production traffic. The app’s custom Node authentication remains in place; the separate workspace security migration is not wired into that auth flow.

## Production and deployment notes

- Provide a unique random `SESSION_SECRET` of at least 32 characters. Production startup fails if it is missing or too short; production cookies are `HttpOnly`, `Secure`, and `SameSite=Strict`.
- For Docker Compose, provide `SESSION_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `GEMINI_API_KEY` in the deployment environment.
- Supabase persistence currently uses one JSON snapshot row and assumes one API process. Move to normalized repositories and Supabase Auth/RLS before multi-instance production use.
- The read-only SQL parser rejects DDL/DML, comments, and multi-statement input; CSV export neutralizes spreadsheet formulas.

## Structure

```text
frontend/
  src/main.tsx             React dashboard, auth flow, role-aware workspaces
  src/styles.css           Responsive design system and component styling
  vite.config.ts           Vite build and API proxy
backend/
  server.mjs               Node HTTP API, auth, RBAC, reports, and assistant
  config.mjs               Runtime configuration and role capabilities
  lib/analytics.mjs        CSV profiling, quality scoring, outliers, joins
  lib/insights.mjs         Deterministic role-aware insights and reports
  lib/security.mjs         Password hashing, session signing, CSRF, exports
  lib/sqlEngine.mjs        Restricted read-only SQL execution
  data/                    Synthetic demonstration data
supabase/migrations/       Tenant schema and row-level security policies
deploy/                    Production Docker and Nginx templates
```
