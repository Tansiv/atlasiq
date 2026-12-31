# Alasiq: Data Analytics Management System

## Rules
- Inspect existing code before editing. Keep the current stack, conventions and working features.
- No mock data, placeholder buttons, TODOs or hardcoded results in delivered features.
- Enforce roles and record ownership on the server, not only in the UI.
- Validate all inputs and uploads. No secrets in code. Never eval user formulas.
- No destructive database or git operations without approval. Use reversible migrations.
- Ask before replacing a framework or adding a major dependency.

## Verification
- After each change, run lint, type check, tests and build.
- Add a regression test for every bug fixed.
- Never report something as working unless you ran it. State what is unverified.

## Progress
- Keep docs/PROGRESS.md current: done, in progress, next, known issues.