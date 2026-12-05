# Admin App Authentication: Remaining Client Work

The client half of [admin-auth-plan.md](admin-auth-plan.md), phase 6 onward. The worker
already serves every route this plan uses; the one exception is user management (phase 6
below), which needs new worker routes first.

## Where things stand (2026-11-24)

**Done in `apps/sedaia-admin`:**

- `src/api/login`: the password step (`postLogin`) and passkey step (`postPasskeyLogin`).
- `src/api/session`: `getSession`, `postKeepalive`, and the `requireUser` query, which
  redirects to `/login?redirect=<path>` on a 401.
- `src/api/logout.ts`: `postLogout`.
- `layouts/Protected.tsx`: guarded by `requireUser` (in its `preload` and a `createMemo`), shows
  `displayName`, and signs out through the API.

**Worker routes the client doesn't call yet:**

| Route                                 | Body / answer                                              |
| ------------------------------------- | ---------------------------------------------------------- |
| `POST /v2/admin/login/password/reset` | `{ newPassword }` → `PasswordResetResponse` (`next`)       |
| `POST /v2/admin/login/enroll/options` | → WebAuthn registration options                            |
| `POST /v2/admin/login/enroll/verify`  | `{ credential }` → `PasskeyResponse`                       |
| `POST /v2/admin/auth/check`           | `{ password }` → 204; unlocks one minor destructive action |
| `POST /v2/admin/auth/elevate/options` | → WebAuthn authentication options                          |
| `POST /v2/admin/auth/elevate/verify`  | `{ credential }` → `ElevateResponse` (`elevatedUntil`)     |

**Test stubs to remove:** the login page still sets the `authenticated` and `username`
cookies, and `pages/Index.tsx` still reads `authenticated` to pick between the dashboard
and the login page.

## Phase 1: Finish the sign-in flow

Each step ends in a commit.

1. **Honour `?redirect=` after sign-in.** Read it with `useSearchParams`, and accept it only
   if it is a path on this site: it starts with `/` but not `//` or `/\`. Otherwise fall back to
   `paths.dashboard()`. This blocks open redirects.
2. **Temporary password reset step.**
    - `src/api/login/reset.ts`: `postPasswordReset(newPassword)` → `PasswordResetResponse`,
      with `LoginError` messages written the same way as in `password.ts`.
    - Login page `password-reset` step: a new-password field and a confirm field, with
      `minlength=8` / `maxlength=64` to match `PASSWORD_MIN_LENGTH` / `PASSWORD_MAX_LENGTH`.
      The server still makes the final check. On success, move to the `next` step the API
      returns.
    - Keep the length limits as admin-only constants next to the client (decision 3). They
      are only form hints, so a drift from the worker just means the server rejects the
      password with its own message.
3. **First passkey enrollment step.**
    - `src/api/login/enroll.ts`: `postEnrollPasskey()`: options →
      `startRegistration({ optionsJSON })` → verify, with the same error mapping as
      `passkey.ts`. Add a spec modelled on `passkey.spec.ts`.
    - Login page `enroll-passkey` step: explain what is about to happen. Start it from a
      button, because Safari only opens the prompt after a user gesture.
4. **Remove the test cookies.**
    - `pages/Index.tsx`: decide with `getSession()` (a 401 goes to login, success goes to
      the dashboard).
    - Login page: stop setting the cookies. If a session already exists, send the user
      straight to the redirect target.
    - `layouts/Protected.tsx`: drop the `invalidateCookie` calls.
5. **Sign-in and sign-out invalidate the session query.** Call `revalidate(requireUser.key)`
   after a successful sign-in and after sign-out, so the 5-second query cache can't serve
   a stale session.

## Phase 2: Session state and the idle timeout

From section 7 of the auth plan. The server enforces the timeout; the client only shows
it and keeps an active session alive.

1. **Session context.** `layouts/Protected.tsx` provides `SessionResponse` plus the latest
   `idleExpiresAt` through a context (`src/session/context.ts`). `postKeepalive` and
   elevation update the deadlines without refetching the whole session.
2. **Activity tracking.** Listen for `pointerdown` and `keydown` on `document`, ignore
   events where `event.isTrusted` is false, and send `postKeepalive` at most once a minute
   while the user is active. Hovering, mouse movement and scrolling don't count.
3. **Deadlines, not countdowns.** Store `idleExpiresAt` and `absoluteExpiresAt` as
   timestamps. Schedule timers from them and recompute on `visibilitychange`, because
   browsers throttle timers in background tabs.
4. **Warning dialog** at `idleExpiresAt - 60s`, with a "Stay signed in" button that sends a
   keepalive. Show a separate notice 1 minute before `absoluteExpiresAt`, where staying
   signed in isn't possible. Use a native `<dialog>` element.
5. **Expiry.** At either deadline, clear local state and go to
   `/login?redirect=<current path>`. Don't call logout: the server has already ended the
   session.
6. **Multiple tabs.** Use one `BroadcastChannel('sedaia-admin-session')` to share
   activity, keepalive results ("deadlines moved") and sign-out, so every tab follows the
   one in use.
7. **A 401 mid-session.** Add a small wrapper, or a check in each client, that treats a
   401 from any `/v2/admin` call after sign-in as an ended session: revalidate
   `requireUser`, which redirects.

Write the timer logic as plain functions (deadline → delay, throttle) with Vitest specs.
Leave the browser event wiring thin.

## Phase 3: Step-up prompts

1. **Clients** in `src/api/auth/`: `postConfirmPassword(password)` (`/auth/check`) and
   `postElevate()` (elevate options → `startAuthentication` → verify →
   `ElevateResponse`).
2. **Reusable modal `<dialog>`s** (decision 2), opened with `showModal()` over the current
   page. One asks for the password before a minor destructive action. The other runs the
   YubiKey step-up before a root-level action. Each wraps an action:
   it runs the prompt, retries the action once, and gives up if the user cancels.
3. **Elevation indicator.** Show "Elevated until hh:mm" in the navbar from
   `elevatedUntil`, clear it when that time passes, and update it after `postElevate`.
4. **Retry on demand.** When the worker answers that an action needs confirmation or
   elevation, open the matching dialog and retry. Find out which status and body
   `requireDangerConfirmed` and `requireElevated` send, and keep the client's check in
   one place.

## Phase 4: Role-aware UI

- Hide navigation and buttons the session's `role` can't use. Build it from a
  `Permission → Level` map like the one suggested in section 8 of the auth plan. It stays
  private to the admin app, next to `src/types` (decision 3); the worker keeps its own map
  for enforcement.
- This is only a display layer; the worker stays the authority.

## Phase 5: Hardening and verification

- **Manual pass against `npx nx dev api-worker`:** every `LoginNext` path, a wrong
  password, lockout, the passkey prompt cancelled, the pre-login session expired, the
  idle warning, idle expiry, absolute expiry, sign-out in one of two tabs, and an
  elevation that expires mid-action.
- Make sure no auth state lives in `localStorage` or readable cookies. The session cookie
  is `HttpOnly`, and the client only keeps deadlines in memory.
- Then do the vulnerability audit pass listed in phase 8 of the auth plan.

## Phase 6: User management (needs worker routes first)

The worker's planned routes: create user (temporary password), revoke other sessions,
and changes to role and passkeys, behind `requireRole('sudoer')` plus `requireElevated()`.
Write a spec for those routes before building the screens.

## Decisions made (2026-11-24)

1. **`requireUser` keeps the return path in its cache key.** The admin side has one user
   and no plans for a large user base, and `GET /session` is cheap, so checking the
   session again on each protected page change is fine.
2. **Step-up prompts are modal `<dialog>`s**, not inline panels, to keep the page layouts
   simple.
3. **`@sedaia/types` holds only types that both apps genuinely need**, such as API
   responses and database schemas. Private types and constants, such as the password
   length hints and the permission map, stay in the app that uses them (`src/types` in the
   admin app).
