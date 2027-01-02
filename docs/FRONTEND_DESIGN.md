# Workspace frontend design

## Account access

Sign-in, registration and invitation acceptance share `AuthScreen` and keep their mode-specific API paths. The desktop card pairs the local `loginGlass.svg` illustration with the form. At 900px and below, the form, theme control and legal links precede the artwork. Registration retains workspace naming and explicit consent.

In `frontend/src/accountAccess.css`, login and create modes share transparent buttons. Submit buttons span the form with a cyan outline. Icon buttons measure 44 × 44px. Text actions fit their labels with a minimum height of 44px. Hover raises buttons 2px on hover-capable devices. Pressing moves them down 1px and scales them to 97%. Transitions take 160ms. Reduced motion disables these transitions and transforms while preserving keyboard focus outlines.

Each field has a persistent label. Registration displays its password minimum beside the field. The single account switch moves focus to the new heading and resets the previous mode’s password visibility and recovery disclosure. Native validation, consent, and server errors retain their existing behavior. Entrance and control motion follow the system reduced-motion preference.

## UI inventory and shared presentation

| Surface | Entry point and layout | Navigation, actions, and plots |
| --- | --- | --- |
| Sign in, registration, invitation | `AuthScreen` at the application entry | Auth tabs, credential form, theme toggle, and consent links |
| Privacy, terms, cookie policy, legal notice | `LegalPage` at the four public document paths | Shared legal layout and footer links |
| Overview | `#overview`, portal-specific metrics and actions above the analytical sections | Executive trend, contribution bridge, Pareto, and quadrant; role-specific bars and authorship donut; category, time-series, histogram, and exploratory grids |
| Data catalog and Trash | `#catalog`, searchable table, selection toolbar, and dialogs | Import, inspect, combine, delete, and restore; the inspection drawer contains the enterprise chart builder, statistical views, map, and pinned report |
| Query Studio | `#sql`, editor and result panel | Run and export actions, result table, and numeric sparkline |
| Reports and Assistant | `#reports` and `#assistant` | Expandable reports and downloads; conversation composer and knowledge controls |
| Team, Audit, Profile | `#team`, `#audit`, and `#profile` | Role and assignment controls, audit table, and account settings |

The top bar and sidebar share the server-provided navigation contract. At mobile widths the drawer contains keyboard focus, disables interaction with the workspace behind it, and returns focus to its trigger on close. The active pill follows the current route in each navigation group.

`AnimatedButton` takes a semantic variant, a Lucide icon, and a loading flag. Loading replaces the leading icon with a busy indicator and prevents duplicate activation. Route entrances use a short capped stagger, and chart cards use a shallow perspective lift on fine pointers. Shared SVG paint definitions provide series gradients, and Recharts handles chart motion using its reduced-motion-aware animation mode. Tooltips share theme tokens while keeping their chart-specific labels and formatters.

The React 19 application retains its API client, server portal contract, capability guards, and data state in `frontend/src/main.tsx`. This redesign adds no dependencies or API changes. The existing profile and avatar changes are preserved.

The PostgreSQL assistant adds a source, role, and table selector above the consent and question fields. A table filter displays its column and value next to the reporting context badge. Responses show the role used, expandable SQL and Python blocks, and chart previews with expandable data tables. Charts render without animation, and failed or empty queries show their status in place of a preview.

## Roles and navigation

`workspaceModel.ts` defines the three frequent destinations per role. The server contract and `canView` filter are applied before presenting navigation. Remaining permitted views are in the keyboard-accessible **More workspace tools** disclosure, which opens when a secondary route is active. Authorization continues to live on the server.

| Role | Primary navigation | Workflow and visual emphasis |
| --- | --- | --- |
| Admin | Overview, Team & access, Audit trail | Blue identity rule; access review, recent activity, source health, and actual report authorship counts. Catalog, SQL, and publishing remain available in the disclosure. |
| Analyst | Overview, Data catalog, Query studio | Green identity rule; quality review, repeatable analysis, publishing, and direct source selection. Reports and assistant remain accessible. |
| Stakeholder | Overview, Shared reports, Ask AtlasIQ | Warm identity rule; verified trends, published briefs, and evidence-based questions. Duplicate analysis charts and exploratory tables are omitted from the briefing; no raw-data or authoring capabilities are added. |

## Tokens and component contracts

The final workspace-system section of `styles.css` is authoritative over the older theme rules. Components use the same tokens in light and dark mode. Existing compatibility tokens remain in place to avoid changing chart and form behavior.

| Token | Light | Dark / behavior |
| --- | --- | --- |
| `--canvas` | `#f4f5f2` | `#101918` |
| `--paper` | `#ffffff` | `#182321` |
| `--ink` | `#202c2b` | `#edf4ef` |
| `--muted` | `#526361` | `#b0c2b9` |
| `--accent` | `#247564` | `#85cbb0` |
| `--accent-soft` | `#e9f4ee` | `#263e34` |
| `--radius-sm/md/lg` | 10 / 16 / 24px | Same |
| `--space-1/2/3/4/6` | 4 / 8 / 12 / 16 / 24px | Existing spacing scale |
| `--motion-fast/layout` | 160 / 320ms | Reduced motion overrides both |

Manrope remains locally bundled. Titles use fluid 26–36px sizing and tighter tracking. Body and table text have increased spacing; numerical values retain tabular figures. Primary buttons and common icon controls have a minimum 44px target. Mobile inputs use 16px text. At 700px the existing navigation drawer replaces the fixed sidebar; at 420px the compact header prioritizes navigation, questions, appearance, and profile. Long tables scroll inside a bounded viewport with sticky headings.

### Component behavior

- **Overview:** Stakeholders receive decision charts, concise KPIs, findings, and reports; duplicate trend/category panels and exploratory tables are omitted. Analysts receive the full exploratory workspace. Admins receive governance charts and business summaries; role monitoring selects the corresponding chart set.
- **ExecutiveDashboard:** a lazy, role-aware five-row story view uses the existing role-summary response and Admin-only member/audit/source data. Global category filtering is debounced, charts and query previews are split behind intersection-driven lazy boundaries, and the variance table renders a bounded row window. Summary responses contain only six categories and no target or forecast fields, so unavailable values are disclosed rather than inferred. Admin quality thresholds apply to the current view and are not persisted.
- **RoleCommandCenter:** existing real-data actions in a vertical action stack beside a concise role introduction; stacks to one column below 1100px.
- **ReportsView:** `expandedReport` selects one brief at a time. The same report card grows using `grid-template-rows`, preserving source, evidence, title, and download controls. The reader renders the server's Markdown as plain text in a wrapping `pre`; it does not inject HTML. Closed reader content is inert. Search/author/date filters and download behavior remain intact.
- **ThemeToggle:** two permanently mounted icons crossfade opacity, blur, and scale over 180ms. Accessible button naming reflects the target theme.
- **useWorkspaceMotion:** one workspace-level effect delegates press feedback and edge scrolling, observes existing dialogs, traps Tab, restores opener focus, marks the background inert, and locks background scroll. Listeners and observation are removed on unmount.
- **LoadingWorkspace / refresh-feedback:** initial loading retains skeletons; subsequent refreshes retain existing content and expose a live status. Existing mutation spinners, API error handling, and optimistic profile rollback remain active.

## Implementation of the ten principles

| Principle | Implementation |
| --- | --- |
| 1. Pulse to Confirm | 180ms delegated button pulse; 280ms save, notification, and refresh confirmation feedback. Success messages remain tied to existing state/API outcomes. |
| 2. Expand the Same Element | Report cards expand inline into readable briefs over 320ms. No route or overlay replaces the selected card. |
| 3. Crossfade Icon with Blur | Theme icons remain mounted and transition opacity, `filter: blur(3px)`, and scale in 180ms. |
| 4. Rubber-Band Past the Edge | Scrollable tables, sidebar, and messages retain native scrolling and overscroll containment. Passive wheel/touch listeners add a capped 10px elastic return at a real edge. No animation is queued while one is active; reduced motion skips it. |
| 5. Reveal with Masks | KPI, chart, command, and dialog entrances use a 280ms `clip-path` inset reveal with a small translation. |
| 6. Stage the Focus | Role introductions precede action stacks; card entrances stagger by 35/70ms; dialogs dim/blur the background, contain keyboard focus, and restore focus on close. |
| 7. Frequency of Use | Three role-specific destinations stay visible; remaining permitted tools use progressive disclosure. |
| 8. Fitts's Law | Common controls use 44px minimum targets; primary role actions span the command stack. |
| 9. Hick's Law | Three primary destinations, contextual secondary navigation, one expanded report at a time, and existing grouped filters. |
| 10. Doherty Threshold | Immediate React state and press feedback; 160–320ms motion, charts capped at 280ms, welcome handoff capped at 240ms, nonblocking skeleton/refresh states. Network completion time is not guaranteed to be below 400ms. |

All added CSS and JavaScript motion respects `prefers-reduced-motion`. Elastic feedback does not prevent default input or replace native scrolling. There is no new carousel in the authenticated workspace.

## Files and checks

Changed: `frontend/src/main.tsx`, `frontend/src/styles.css`, `package.json`, `README.md`, `docs/PROGRESS.md`. Added: `frontend/src/workspaceModel.ts`, `frontend/src/workspaceMotion.ts`, `frontend/tests/workspaceModel.test.mjs`, `frontend/tests/workspace.browser.mjs`, and this document.

- `npm run check`: backend syntax and strict frontend TypeScript.
- `npm test`: production build; profile, authorship/role-priority, avatar, ingestion, and API regression suites.
- Optional actual-browser check after build: set `CHROME_PATH` to a Chromium executable and run `node frontend/tests/workspace.browser.mjs`. It starts an isolated in-memory API on 3682 and a headless browser debugger on 9382, creates test-only role accounts/data, and checks navigation, 1440/820/390/320px overflow, report expansion, dialog keyboard behavior, dark mode, and reduced motion. Screenshots and the temporary browser profile remain in the printed OS temp directory; no production service is used.

There is no configured lint command. TypeScript and syntax checks do not substitute for a full accessibility audit, performance trace, or human visual review. See `PROGRESS.md` for actual execution results and remaining validation gaps.

## Interface inventory and interaction update

| Entry point | Layout and navigation | Visualizations and actions |
| --- | --- | --- |
| Sign-in, registration and invitations | Task-led sign-in with a layered product preview; stacks into a single-column form as the viewport narrows | Submit, password visibility, theme and consent; preview depth is removed for reduced motion |
| Privacy, terms, cookie policy and legal notice | Shared article header, document and footer | Return to AtlasIQ and policy links |
| Overview | Role-specific dashboard, KPI grid and tools rail | Executive trends, comparisons, distribution, scatter and role summaries |
| Catalog and trash | Filterable inventory, upload review, inspection and analysis | Import, combine, clean, restore, delete and custom chart builder |
| SQL | Editor and result pane | Run, export and numeric result sparkline |
| Reports and assistant | Expandable briefs, conversation and knowledge library | Generate, download, ask and manage documents |
| Team, audit and profile | Member and assignment forms, event table and account settings | Invite, change access, inspect events and save preferences |

React and TypeScript render the shell from the server-provided portal contract. Vite splits the Recharts workbenches into lazy chunks. Primary and secondary navigation share the measured route indicator. The action button uses existing theme classes and Lucide icons, preserves native submit behavior and exposes pending state to assistive technology. Chart series use Recharts' system motion preference. Page entrances and card depth use transform and opacity, with reduced-motion overrides.

## Presentation architecture and cleanup

The route inventory above covers the application surfaces. The root npm manifest and CI own checks, Vite and TypeScript own frontend compilation, and the HTML entry provides the inline favicon. Main imports the workspace styles, tracks role routes and lazy-loads analytics views. The analytics views load their own CSS and Recharts. Backend modules, tests, Docker and Nginx files, Supabase migrations, and environment files remain in their existing locations.

Dataset, report, member, and command-palette search now share one controlled input component. Each caller owns its filter state. Workspace presentation tokens and responsive overrides live in workspacePresentation.css. The shared liquid-glass layer adds translucent workspace chrome, restrained surface highlights, and a bounded modal blur without blurring chart content. Shared actions use a short press/ripple response, a subtle hover attraction, a loading morph, and success-icon pop; all are reduced or removed for reduced-motion preferences. The obsolete fix_profile.ps1 repair script had only a historical documentation reference and was removed.
