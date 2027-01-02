# Alasiq: Data Analytics Management System

## Rules
- Inspect existing code before editing. Keep the current stack, conventions and working features.
- No mock data, placeholder buttons, TODOs or hardcoded results in delivered features.
- Enforce roles and record ownership on the server, not only in the UI.
- Validate all inputs and uploads. No secrets in code. Never eval user formulas.
- No destructive database or git operations without approval. Use reversible migrations.
- Ask before replacing a framework or adding a major dependency.

## UI/UX roles
- **UX designer** — Trace the user journey, preserve required fields and consent, and define loading, empty, error, success and recovery states. Specify mobile reading order and focus after navigation.
- **UI designer** — Reuse the documented typography, spacing, colors and control sizes. Define hover, pressed, focus and disabled states with sufficient contrast.
- **Frontend engineer** — Implement the design with shared components, semantic controls and scoped styles. Support keyboard use, touch and reduced motion. Preserve API and authorization behavior.
- **Accessibility and QA reviewer** — Check desktop and mobile screenshots, keyboard navigation, zoom, overflow, contrast and reduced motion. Add regression coverage and document any verification gaps.

One contributor can cover all four roles. Use [the frontend design guide](docs/FRONTEND_DESIGN.md) for component details.

## Verification
- After each change, run lint, type check, tests and build.
- Add a regression test for every bug fixed.
- Never report something as working unless you ran it. State what is unverified.

## Progress
- Keep docs/PROGRESS.md current: done, in progress, next, known issues.
