# AtlasIQ Project Audit Report

## Summary

The project intentionally uses separate frontend and API ports during development. The reported “duplicate frontend port” behavior came from Vite automatically falling forward when its configured port was busy, alongside a separately configurable API port. The frontend now binds only to `127.0.0.1:5173` and fails clearly if that port is occupied. Production serves the frontend and API together on port `3000`.

The audit also found configuration and container-runtime inconsistencies. Those are corrected below. The UI now uses a cohesive slate-and-blue palette, solid bordered surfaces, persistent light/dark themes, and more compact animated controls.

## Port and environment findings

| Finding | Fix |
| --- | --- |
| Vite could select another port when `5173` was occupied, making a second frontend listener appear. | Set Vite `host` to `127.0.0.1`, keep `port: 5173`, and enable `strictPort`. Startup now fails instead of moving to `5174`. |
| The Vite proxy was hardcoded to API port `3000`, even though the API supports a configurable `PORT`. | Configure the proxy from the process `PORT`, then the project `.env` value, then default `3000`; reject invalid ports. Verified proxying `/health` to a mock API on port `3001`. |
| The Vite command and Vite configuration both specified host settings. | Removed the duplicate CLI host flag so `frontend/vite.config.ts` is the single source for the development server host and port. |
| The example Supabase URL was a placeholder while the service-role key was blank; the API requires these optional settings to be provided together. | Leave both example values blank and document Supabase as opt-in. |
| Invalid API port values were not explicitly rejected at startup. | Validate `PORT` as an integer from `1` through `65535` in backend configuration. |

### Intended port model

- Development frontend: `127.0.0.1:5173` only.
- Development API: `127.0.0.1:3000` by default, configurable with `PORT`; Vite proxies `/api` and `/health` to it.
- Production/container: one Node server on port `3000` serves both the built frontend and API.

The development frontend and API are separate services by design; they are not duplicate frontend servers.

## Other findings and fixes

- **Container runtime dependencies:** the runtime image copied the backend and built frontend but did not include the Node dependencies required by the server. The build stage now prunes development dependencies, and the runtime stage copies the resulting production `node_modules`.
- **Role colors:** the Admin and Stakeholder accent colors did not match the application’s updated palette. Their accents now use the shared blue color family.
- **Visual system:** replaced the inconsistent, saturated AI-style colors with a disciplined slate-and-blue palette, solid surfaces, 1px borders, and coordinated light/dark theme variables. Removed decorative dot grids, orbit rings, cursor-following glow, aurora sweeps, floating badges, and backdrop blur. The theme toggle is accessible and persists the selected theme.
- **Controls:** reduced button sizing and added restrained icon/button transitions while retaining reduced-motion support and responsive layout behavior.

## Verification

- `npm test` — passed: TypeScript/Vite production build, all 17 ingestion-format fixtures, and all 11 API end-to-end/security tests.
- `npm audit` — zero reported vulnerabilities.
- Strict-port collision check — passed: a second Vite instance exits when port `5173` is already occupied instead of binding to `5174`.
- Proxy check — passed: a request through Vite on port `5173` reached the mock API configured on port `3001`.
- Docker build — passed with `docker build --network=host -f deploy/Dockerfile -t atlasiq-audit-check .`.
- Container runtime smoke test — passed: production image returned HTTP `200` and `{"status":"ok" ...}` from `/health`; Docker reported the container healthy.
- Browser UI checks — light/dark toggle, theme persistence after reload, and mobile visibility passed.
- Latest surface and interaction check — the production build completes with solid workspace surfaces, no backdrop blur declarations, role command centers, route guards, and searchable/sortable data controls.
- `git diff --check` — passed; Git emitted only its Windows LF/CRLF normalization notices.

## Operational notes

The Docker image requires a production `SESSION_SECRET` of at least 32 characters, as enforced by the application. Provide a real secret through the deployment environment; the value used for the local container smoke test was temporary and must not be reused.
