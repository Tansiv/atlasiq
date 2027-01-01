# Profile picture upload + working header profile control

## Goal

Let a signed-in user upload, replace, or remove a profile picture on **Profile & preferences**, and make the header (and sidebar) profile control show that picture and reliably open the profile view on desktop and mobile.

## Current state (verified)

- `frontend/src/main.tsx` has a role-independent `ProfileView` with display name, password rotation, theme, and account details, but no avatar. The `User` type has no `avatar_url`.
- `AppShell` renders the header avatar and sidebar summary as `initials(user.name)`. The header control is a real button that calls `setView("profile")`, but it is hidden at `max-width: 700px` by `styles.css` and never displays an image.
- Backend `PATCH /api/auth/profile` exists for name/password. HEAD `publicUser()` does not expose `avatar_url`.
- The working tree contains uncommitted partial avatar work:
  - `backend/server.mjs` adds `avatar_url` to `publicUser` and accepts it in `PATCH`, but does not validate it, mutates the name before avatar validation, and can write duplicate audit events.
  - `styles.css` adds avatar preview rules, but `.profile-hero-avatar-img` has no fixed size and the header avatar is still hidden on mobile.
  - `frontend/src/main.tsx` is a full reformat that is syntactically broken: `ProfileView` is missing its closing brace, `AppShell` is nested inside it, a stray avatar `<span>` sits before `.sidebar-bottom`, and UTF-8 text was damaged (mojibake). Do not build on this file as-is.
- CSP allows `img-src 'self' data:`; Supabase stores the whole app state as JSONB in `app_state`. No schema migration is needed for a user field.

## Decisions (resolved)

1. **Storage:** compressed JPEG data URL (`data:image/jpeg;base64,...`) in `user.avatar_url`. Client resizes/crops to 256×256 and caps the input at 2 MB; server accepts PNG/JPEG/WebP data URLs with magic-byte checks and a 512 KB decoded cap. Rationale: the backend already persists one JSON snapshot, so the avatar stays atomic with the profile update with no new storage, service, or dependency. Data URLs are small at this size and CSP permits them.
2. **Save behavior:** selecting a file previews locally only; explicit **Save changes** persists name + avatar + optional password. **Remove** clears the preview and also requires Save. Header/sidebar update only after a successful save. This avoids partial writes and one audit trail per save.
3. **Header/sidebar:** show the saved avatar with an initials fallback if the image fails or is absent. Keep the header control as a real button with `aria-label`/`title`, make it visible on mobile, and remove the stray duplicate avatar node. The sidebar summary uses the same image.
4. **Validation:** client checks type/size/password match before any request; server re-validates everything and applies all changes atomically (no partial update on a 400).

## Implementation tasks

1. **Recover the working tree.** Back up the current diff to a patch file, then restore `frontend/src/main.tsx` from HEAD (preferred: the reformat damaged encoding and broke braces). Re-apply the avatar work cleanly. Do not run or reuse `fix_profile.ps1`; it is a stale helper that produced the broken section. Keep and repair the backend/CSS groundwork rather than discarding it.
2. **Backend (`backend/server.mjs`).**
   - Add `avatar_url` to `publicUser()` (already partially present).
   - Add `normalizeAvatarUrl(value)`: trim; empty means removal; reject non-data URLs, unsupported MIME types, base64/decode failures, decoded size > 512 KB, and non-image magic bytes (PNG, JPEG, WebP). Return a structured 400 (`INVALID_AVATAR` / `AVATAR_TOO_LARGE`).
   - In `PATCH /api/auth/profile`: validate name, password change, and avatar **before** mutating any field; compute all change flags; mutate once; add exactly one audit event (`auth.avatar_updated` when only the avatar changed, otherwise `auth.profile_updated`); set `stateDirty` once; return `publicUser`.
   - Default missing `avatar_url` to `""` for existing users.
   - Optional: rate-limit profile updates per IP.
3. **Frontend (`frontend/src/main.tsx`).**
   - Add `avatar_url: string` to `User`.
   - Add avatar helpers: `readAvatarFile(file)` validates type (PNG/JPEG/WebP; GIF only if explicitly supported) and size, loads the image, draws a 256×256 cover crop to a canvas, and returns a JPEG data URL; handle failures and revoke object URLs. Add a small `Avatar` component that renders `<img>` with an `onError` fallback to initials and `alt=""` when inside a labeled button.
   - `ProfileView`: initialize `avatarUrl` from `user.avatar_url`; file input with `accept="image/png,image/jpeg,image/webp"`; validate and resize on select; reset the input value so the same file can be re-selected; show preview in the form and hero; **Remove** clears the preview; `submit` always sends `avatar_url`, early-returns on password mismatch without calling the API, validates name/password, and calls `onSaved(response.user)` on success; clear password fields and the file input after save; show busy/error/saved states. Optionally show the member-since date from `created_at` instead of the current empty "MEMBER SINCE" label.
   - `AppShell`: header avatar uses `Avatar` and keeps `onClick={() => setView("profile")}`, `aria-label`, and `title`; sidebar summary uses `Avatar` with `profile-avatar-img`; delete the stray standalone avatar `<span>`.
4. **Styles (`frontend/src/styles.css`).**
   - Size `.profile-hero-avatar-img` to 58×58 with the same 18px radius/cover behavior as `.profile-hero-avatar` (or wrap the image in that fixed container).
   - Ensure `.profile-avatar-img` and `.top-avatar-img` fill their containers with `object-fit: cover`.
   - Remove `.top-avatar` from the `max-width: 700px` hide rule; hide or compact the mobile role chip/theme text as needed so the 28px avatar fits at 360px. Keep keyboard focus styles.
5. **Tests.**
   - Backend E2E (`backend/tests/e2e.test.mjs`): set avatar → 200 and `avatar_url` persisted via `/api/auth/me`; replace avatar; remove avatar → `""`; invalid MIME/data URL and oversized payload → 400 without changing the display name (all-or-nothing); exactly one audit event for avatar-only and name+avatar saves.
   - Frontend regression for the password-mismatch early return (no API call). Use a small pure helper compiled by the existing `tsc` and `node --test`, or the project's existing test approach; do not add a new test framework dependency without approval.
   - Run `npm run check`, `npm run build`, and `npm test` (ingestion + E2E).
6. **Manual checks:** desktop and 360px mobile, keyboard focus/activation, PNG/JPEG/WebP upload, oversized and non-image rejection, replace, remove, reload persistence, header/sidebar/profile consistency, light/dark theme.
7. **Docs:** update `docs/PROGRESS.md` (done/in progress/next/known issues) and any README user-facing note. Note the data-in-JSON-snapshot tradeoff as a known limitation if relevant.

## Validation / acceptance criteria

- A user can select a PNG/JPEG/WebP picture, see it in the form preview, save, and immediately see it in the header and sidebar; it survives reload.
- Replacing and removing the picture work; removing reverts to the initials fallback.
- Oversized, non-image, wrong-MIME, or malicious data URLs are rejected by the server with a clear error and do not partially change the profile.
- Password mismatch never submits or changes the password.
- Header profile icon is clickable and visible on mobile; keyboard users can reach it; the sidebar summary also opens profile and shows the picture.
- Build, typecheck, ingestion, and full E2E suites pass.

## Risks / notes

- Data URLs grow the JSON snapshot; the 256px resize and 512 KB cap keep this bounded. If the product later needs many large avatars or object storage, migrate to a dedicated upload/storage path.
- Client validation is UX only; the server is the authority.
- The broken working tree must be recovered before editing; otherwise the build will fail and the diff will be misleading.
- No database migration is required because the avatar is a field in the existing JSON user object.

## Out of scope

- Dedicated object storage/file serving, avatars for other users/team members, cropping UI beyond a square center crop, email changes, and social login.
