# Alasiq progress

## Done

- Removed the `ALL_CAPABILITIES` / `admin` wildcard bypass in `backend/server.mjs` so authorization always evaluates `ROLE_CAPABILITIES[user.role]`, tightened report ownership checks to prefer immutable `report.author_id`, and added explicit `portal_id` / `portal_label` metadata to `ROLE_PORTAL` in `backend/config.mjs`. Confirmed `dataset:restore` remains Admin-only per existing E2E security regression. Verified with `npm run lint` (0 errors, 7 warnings), `npm run check`, and all 14 E2E tests.

- Added context-aware `suggestedFollowUps` to the PostgreSQL reporting assistant (`backend/lib/assistant.mjs`) and optional rendering in `frontend/src/AssistantArtifacts.tsx` without altering the strict `assistantOutput` contract.
- Added L2 vector normalization (`normalizeVector`) and `embedding_dimensions` persistence to `backend/lib/rag.mjs` for safer Gemini embeddings indexing.
- Added shared radius and section-spacing design tokens (`--radius-sm`, `--radius-md`, `--radius-lg`, `--space-section`) in `frontend/src/theme.css` and refined banner spacing, elevation, and typography in `frontend/src/executiveDashboard.css`.
- Verified with `npm run lint` (0 errors), `npm run check`, `vite build`, `vitest` (8/8), RAG fixture (3/3), and all 14 API E2E tests.

- Added workspace-scoped upload and deterministic dataset overviews for CSV, TSV, Excel/ODS, JSON/JSONL/NDJSON, and text/log files. Multipart files are staged with cleanup and streamed parsing for text formats; headers are normalized, previews formula-neutralized and redacted, and upload outcomes are audited. Added transfer progress, overview summaries, and an assistant dataset selector. Verified with `npm test`, `npm run check`, and `npm run lint`; manually checked upload preview/import and switching datasets in the browser. The automated browser suite was not run because `CHROME_PATH` is not configured.

- Hardened assistant and knowledge requests with scoped SQL projections, masked provider context and responses, structured request events, strict JSON and tenant quotas. See [AI controls](ai-security-controls.md) for release checks and infrastructure dependencies.

- Added the workspace-scoped PostgreSQL reporting assistant with Gemini role selection, bounded schema context, structured responses, read-only SQL previews, and accessible chart data. Live PostgreSQL and Google AI Studio verification requires a configured reporting workspace.

- Extended the sign-in artwork, typography and fields to registration and invitations. Standardized transparent account buttons at 44px with hover, press, focus and reduced-motion states. Added browser checks and documented UI/UX responsibilities in AGENTS.md.

- Restyled sign-in with the supplied dark grid, split layout, local glass-loop SVG and responsive form. Email authentication and explicit consent remain unchanged. Social sign-in and settings are omitted pending functional integrations.

- Matched registration to the sign-in reference with a shared split card, first and last name fields, an account-specific hero, three auth typography sizes, and reduced-motion-aware depth and form transitions. Kept workspace naming because registration provisions a workspace.
- Audited tracked source, deployment configuration, database migrations, tests, and local tooling. Removed unused authentication styles and empty legacy directories. The only repository skill is Impeccable, which is in active use.
- Kept hashed asset requests off the persistence queue, validated Supabase snapshot revisions, and rejected malformed registration field types and lengths. Limited browser referrers to the same origin.
- Live Supabase connectivity and deployed migration state remain unverified. Persistence regressions use a local PostgREST fixture, including failed saves and concurrent updates.

- Refined the midnight-navy sign-in canvas and centered 1080px card. The desktop grid keeps both panels equal as content changes, and at 900px and below the form leads a narrower stacked card. The sign-in surface stays dark, and its appearance control sets the workspace preference. Improved placeholder contrast and checkbox visibility, reduced decorative motion when requested, and removed the placeholder settings action.

- Added revision-checked Supabase snapshot writes and conflict recovery so stale API processes reload the committed state and receive a retryable conflict instead of silently overwriting newer data. Added the required additive CAS migration; it has not yet been applied to a live Supabase project.
- Added single-use, hashed, expiring password recovery tokens, email-enumeration-resistant responses, Resend delivery configuration, and session revocation after password changes.
- Completed report draft editing, immutable publication versions, archive/restore transitions, and published-only stakeholder/assistant context.
- Assistant responses now return workspace-scoped dataset, published-report, and retrieved-knowledge source metadata; the UI presents expandable evidence/source citations.
- Documented the snapshot concurrency limitation, required Supabase migration, and recovery-email configuration. Added Chromium regression coverage to CI and included the recovery email module in syntax checks.
- Verification passed: production build and complete `npm test` suite (including 14 API E2E cases), `npm run check`, and Chromium browser regressions at desktop, tablet, and mobile widths, including source-citation rendering and tenant isolation.

- Rebuilt sign-in as a centered, boxed split card on a #090E1A midnight-navy canvas with a subtle grid and cyan ambient glow: equal 50/50 columns separated by a 1px divider, 22px corners, frosted surface, and a floating data-visualization panel. The form column carries the brand, mode switch, show/hide password, forgot-password help, consent, live validation errors, and loading state. At ≤900px the card becomes a single column with the form first and the hero visual beneath, the divider is removed, and floating cards hide; mobile stays free of horizontal overflow.
- Repaired a malformed `.atlasiq-card-br` rule and a stray declaration block in `accountAccess.css`, fixed light-theme contrast on the mode-switch link and footer links inside the dark card, and strengthened input borders. Added browser regression assertions for equal 50/50 columns, the 1px divider, mobile stacking and form-first order, consent alignment, and all breakpoints.

- Repaired stale JSX wrappers in the account screen layout; TypeScript checks, production build, and the full `npm test` suite pass.

- Updated the Overview to a full-width admin workspace with a live member-count access card, a working AI analyst action in the page header, and the existing dataset empty state. Replaced the monogram with the gradient ribbon mark across the sidebar and app icons, tightened the glass header, and made light mode the first-visit appearance while retaining stored preferences. Added browser regression assertions for the new Overview layout and branding.

- Redesigned sign-in and the shared account creation and invitation layout. Added a single mode switch, persistent labels, and reduced-motion-aware feedback while retaining the existing authentication flow.

- Unified workspace action variants and loading indicators. Added keyboard containment and focus restoration to the mobile navigation drawer, tightened route and panel spacing, and shared SVG gradients and tooltip styling across analytics views.

- Documented `http://127.0.0.1:3000` as the official local application URL; clarified that Vite's `5173` is optional hot-reload mode.
- Workspace pages use a viewport-locked shell with a fixed backdrop and independent content-pane scrolling; the header and sidebar stay in place on long views.
- Added workspace navigation and feedback motion, including a keyboard command palette, collapsible sidebar, inspection drawer, animated catalog sorting, chart feedback, and stacked notifications. Assistant replies reveal after the existing API response arrives.

- Refined the Overview for analytical scanning: key metrics lead the reading order, role-specific next actions follow, and the assistant/reports rail stays visible while scrolling on wide screens. The rail stacks naturally on smaller screens.
- Added a lazily loaded, role-aware executive briefing with a generated narrative, date and debounced category filters, KPI cards, trend and contribution charts, analyst-only segment quadrants, Pareto concentration, CSV/JSON/print export, and a windowed variance table. Admins see actual source freshness, workspace member and audit-event counts, and a view-scoped data-quality threshold.
- Executive summary calculations use existing role-view data only; absent targets, forecast intervals, category history, and correlations are explicitly shown as unavailable rather than estimated. Added focused model regression tests.

- Added per-user saved analysis settings for each dataset. Loading detects stale dataset revisions. Settings persist when Supabase snapshot storage is configured. Pinned charts still stay within the open analysis session.

- Audit retention now keeps up to 300 events per workspace and the API supports cursor pagination. Retention uses the configured snapshot store.
- Added a configurable workspace dataset quota covering active and trashed rows. Added a scored local RAG ranking fixture for top result, abstention, workspace isolation, and embedding model compatibility.

- Added assignment creation in Team & access and assignment status controls for Analysts on Overview.
- Addressed snapshot recovery and acknowledgement, assignment role checks, password session revocation, analytics correctness, Excel formula filtering, and dataset provenance. Added storage readiness and bounded AI operation deadlines.

- Redesigned the shared workspace surfaces, typography, touch targets, responsive header, scrollable tables, and light/dark tokens.
- Added role-prioritized primary navigation with progressive disclosure for remaining permitted tools; server portal/capability filtering remains authoritative.
- Made the signed-in Admin, Analyst, or Stakeholder portal identity explicit in the Overview, with a role-specific accent; Admin monitoring is labeled as a monitored view, not a portal switch.
- Bound deferred chart visibility to the workspace’s internal scroll pane so below-the-fold visualizations load when users scroll the portal.
- Added inline report reading with same-card expansion, inert collapsed content, and preserved downloads.
- Wired press/save/refresh pulses, theme icon blur crossfades, mask reveals, staggered entrances, passive wheel/touch elastic edge feedback, and reduced-motion overrides.
- Added shared dialog focus containment, background inertness, Escape compatibility, focus restoration, and a skip link.
- Corrected the Admin report-authorship chart to count actual reports; added role-priority/authorship regression coverage.
- Added `docs/FRONTEND_DESIGN.md` with component contracts, tokens, ten-principle implementation mapping, changed files, and browser test instructions; linked it from README.
- Strict checks, production build, profile/avatar regressions, all 17 ingestion formats, and all 13 API E2E tests passed during the redesign. No lint script is configured.
- Chromium verified role navigation, report expansion, and no page overflow for Admin, Analyst, and Stakeholder at 1440/820/390/320px; verified initial empty state, delayed loading, API failure display, dialog focus/Tab/Escape/restore, dark theme, reduced-motion CSS, and no uncaught browser exceptions. Tablet header/control overflow and the compact theme icon were corrected during review.
- Stakeholder briefings now omit duplicate analytics/EDA panels; Analyst exploratory tables remain available. Added route-preserving skip navigation and hid closed mobile navigation from keyboard focus.

- Added routed Privacy, Terms, Cookie, and Legal Notice pages with global footer links and explicit placeholders.
- Added unchecked required consent language to account, profile, invitation, workspace knowledge, and assistant data-capturing forms.
- Added Escape-key handling for main-shell and team modal surfaces and descriptive focus states.
- Confirmed no customer reviews, ratings, payment/refund workflow, or non-essential analytics/marketing trackers are present.
- Fixed avatar file-preview failure by allowing `blob:` only in the CSP image source list; other CSP restrictions remain intact.
- Added strict avatar data URL/size/structure validation and server-side EXIF/metadata chunk removal for JPEG, PNG, and WebP.
- Added editable, bounded profile bio; display-name and bio updates validate client- and server-side and are optimistic with rollback on API failure.
- Added avatar sanitizer unit tests and profile/CSP/IDOR regression coverage. Role changes remain admin-managed, not user-editable.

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
- Added profile picture upload, replace, and remove: client-side type/size validation and 256×256 JPEG cover-crop resize, server-side data URL/MIME/magic-byte/512 KB validation, atomic all-or-nothing profile saves, and a single audit event per save (`auth.avatar_updated` for avatar-only, `auth.profile_updated` otherwise).
- Header and sidebar now display the saved avatar with an initials fallback, are clickable on desktop and mobile, and keyboard-accessible.
- Added a pure profile-form validation helper with unit coverage for password mismatch, name length, and password length; the mismatch path returns before any API call.
- Added E2E coverage for avatar set/replace/remove, invalid and oversized avatars, all-or-nothing rejection, and exact audit-event counts.
- Added role-specific assistant prompts, evidence summaries, and suggestion copy for Admins, Analysts, and Stakeholders. The customization reuses the existing provider call path, and explicitly requested unavailable datasets now fail instead of silently switching context.
- Avatars are stored as compressed JPEG data URLs in the existing JSON user object; the client resizes to 256×256 and the server caps decoded input at 512 KB.
- Added an analytics mode switch for AI Recommended, Analyst Custom, and Hybrid views without resetting mappings, filters, or chart configuration when switching modes.
- Added deterministic, signal-ranked recommendations and rationale badges; manual chart aggregation (SUM, AVG, MEDIAN, COUNT, P90, and timestamp-based YoY %), category filters, scatter charts, selectable Welch-test groups, outlier/contribution diagnostics, and pinned chart snapshots in JSON/CSV Final Report exports.
- Added entity-keyed cohort-retention matrices over distinct cohort/activity timestamp fields; the API returns only monthly entity counts and rates.
- Added regression cases for ranked recommendations, custom chart aggregations, invalid field/aggregation and cohort mappings, selectable test groups, and API chart aggregation responses.
- Chromium verified mode switching, chart calculation, and pinned-report state retention across mode changes within the open analysis session.

## In progress

- Verify the additive snapshot CAS migration against the deployed Supabase project; live database access was unavailable during this implementation.
- Replace process-local sessions and the single JSON snapshot before using multiple API instances or claiming high availability.
- Dual-mode analytics follow-up: pinned custom charts and saved analysis/report lifecycle need durable normalized storage.

## Next

- Add resumable/chunked uploads or durable background ingestion jobs before treating interrupted large transfers as recoverable.
- Verify the upload path against configured proxy and persistence infrastructure, then define dataset retention and cleanup policy and review ISO control evidence.
- Verify Supabase-backed startup, readiness, and revision-conflict recovery after applying the CAS migration.
- Plan a normalized persistent store and shared session architecture before horizontal scaling.

## Known issues

- Uploaded datasets remain row objects in the existing workspace snapshot/in-memory store, not materialized PostgreSQL tables or a Parquet/DuckDB analytical cache. A configured reverse proxy must allow `MAX_UPLOAD_MB + 2 MiB`; durable retention and cleanup policy for persisted datasets remain infrastructure follow-ups.
- Uploads use one multipart request with browser transfer progress; resumable chunks and background job status are not implemented. Interrupted uploads must be retried from the beginning.
- The configured Supabase endpoint was unreachable in the audit environment. Local `PERSISTENCE_REQUIRED=false` mode now starts with `/health` reporting degraded persistence.
- The current system uses process-local sessions and a single JSON snapshot for optional persistence; CAS prevents silent stale writes but does not make the architecture multi-instance safe.
- Pinned custom charts are session-local snapshots; reopening the analysis view clears them. Persisted normalized saved-report storage is not implemented.
- Password recovery remains unavailable until deployment configures `RESEND_API_KEY`, `RESEND_FROM`, and `PUBLIC_APP_URL`.
- Optional Chromium browser regression coverage is available in `frontend/tests/workspace.browser.mjs`; it requires `CHROME_PATH` and may need execution outside the Windows sandbox because Chromium GPU subprocess startup is denied there. Physical-device touch/screen-reader testing and production performance traces remain outstanding. Local feedback is immediate, but network completion under 400ms is not guaranteed.
- Role-view summaries expose only six leading categories and do not contain target values or forecast intervals. The executive variance table therefore reports actuals only, while target variances and forecasting are unavailable; admin quality thresholds are view-scoped and not persisted. The existing analysis workbench has Welch and chi-square tests, but no ANOVA calculation.
- Avatar data URLs grow the JSON snapshot; the 256px client resize and 512 KB server cap keep this bounded. Large-scale or many-avatar deployments should move to dedicated object storage.

## Shared interface upgrade

Mapped public pages and role workspaces in docs/FRONTEND_DESIGN.md. Updated action buttons, navigation indicators, page transitions and chart presentation. The production build, TypeScript check and full npm test suite passed. The repository has no standalone lint command.

Shared search controls and workspace presentation tokens are implemented. Removed the retired profile repair script. Browser coverage includes clearing and refocusing command-palette search.

- Added motion to session startup, workspace loading, login, and sign-out feedback, with reduced-motion support.
- Refined sign-in hierarchy, input readability and touch targets, corrected consent-label alignment, and layered the existing preview with restrained CSS depth in light and dark themes. Added browser regression coverage for consent alignment, responsive layouts, reduced motion, and dark placeholder contrast.
- Added the shared liquid-glass styling layer with lightly frosted workspace chrome and modal overlays, legible unblurred chart surfaces, and reduced-motion-aware button press/ripple, hover, loading, and success feedback.
