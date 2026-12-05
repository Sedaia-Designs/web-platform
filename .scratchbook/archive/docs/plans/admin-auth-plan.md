# Admin Panel Authentication Plan

Password → passkey sign-in, server-side sessions, a mandatory idle timeout, and
Unix-style roles for `apps/sedaia-admin` (SolidJS 2) on the Hono Workers API
(`apps/api-worker`, `/v2/admin`), with PostgreSQL on Neon through Hyperdrive.
Written 2026-11-12; updated 2026-11-16 to replace Ktor with Hono on Cloudflare
Workers, and 2026-11-18 to name the three [sign-in stages](#stages).

## Contents

1. [The mental model](#model)
2. [Database tables](#schema)
3. [The login flow](#flow)
4. [Account setup](#enroll)
5. [Sessions and the cookie](#session)
6. [Routes and middleware](#routes)
7. [The inactivity timeout](#idle)
8. [Roles and sudo](#roles)
9. [Build order](#order)
10. [Decisions made](#decisions)
11. [SQL queries](#sql)

<a id="model"></a>

## 1. The mental model: three separate problems

| Problem            | Question it answers              | Your answer                                                           |
| ------------------ | -------------------------------- | --------------------------------------------------------------------- |
| **Authentication** | "Who are you?"                   | Password, then passkey                                                |
| **Session**        | "Is it still you?" (after login) | A random token in a cookie, checked against a DB row on every request |
| **Authorization**  | "What may you do?"               | root / sudoer / user, plus temporary elevation                        |

Most auth bugs come from mixing these up. For example, a route checks "is there
a session?" when it should check "is there a **stage 2 (Authenticated)**
session with the right role?" Keep them as separate pieces of code.

<a id="schema"></a>

## 2. Database tables

### `admin_users`

- `id` (uuid), `username` (unique, stored lowercased)
- `password_hash`: one self-describing string, like
  `$scrypt$ln=16,r=8,p=2$salt$hash` (see the [password step](#password-step)).
  The algorithm, settings and salt are stored inside the string, so they need
  no columns of their own, and you can change algorithms later by rehashing on
  the next successful login.
- `role` (`root` | `sudoer` | `user`)
- `webauthn_user_handle`: 64 random bytes. WebAuthn needs a user ID; never use
  the DB id or the username for it.
- `password_reset_required` (default `true`): the password is a temporary one
  a sudoer set, so the next sign-in must change it.
- `password_expires_at`: when a temporary password stops working. Set it only
  alongside `password_reset_required`, and clear both when the user picks their
  own password.
- `disabled_at`, `failed_attempts`, `locked_until`, `created_at`

### `admin_passkeys`

- `credential_id` (text, PK: the base64url ID exactly as SimpleWebAuthn returns
  it), `user_id` → users, `public_key_cose` (bytea), `sign_count` (bigint)
- `transports` (text[]): hints such as `usb` or `internal`, passed back in
  `allowCredentials` so the browser offers the right authenticator
- `backup_eligible` (bool): tells synced passkeys (iCloud, Proton) apart from
  device-bound ones (YubiKey)
- `nickname`, `created_at`, `last_used_at`

### `admin_sessions`

- `token_hash` (PK): the **SHA-256 of the token, never the token itself**, so a
  leaked DB can't be used to take over live sessions
- `user_id`, `stage` (`password_verified` = stage 1 | `authenticated` =
  stage 2; see [Sign-in stages](#stages))
- `pending_challenge`: the base64url challenge from the last `…/options` call,
  single-use (clear it on every verify, success or failure)
- `created_at`, `last_activity_at`, `absolute_expires_at`, `elevated_until`,
  `revoked_at`, `ip`, `user_agent`

### `admin_audit_log`

Who, what, when, IP, result. Log every login attempt, elevation and publish.

<a id="flow"></a>

## 3. The login flow

<a id="stages"></a>

### Sign-in stages

Every request is in exactly one of three **stages**, numbered 0 to 2. Its stage
comes only from its session cookie and the row that cookie points to, never
from anything the client says. The `admin.stage` enum (the `Stage` type in
`lib/sql.ts`) stores stages 1 and 2; stage 0 has no row.

| Stage | Name                  | `stage` value       | Lifetime                         | Reaches                                                 | Guard                               |
| ----- | --------------------- | ------------------- | -------------------------------- | ------------------------------------------------------- | ----------------------------------- |
| 0     | **Signed out**        | (no session)        | n/a                              | Public routes and the password step                     | None                                |
| 1     | **Password Verified** | `password_verified` | 5 minutes, never extended        | Password reset, passkey enrollment and the passkey step | `requireStage('password_verified')` |
| 2     | **Authenticated**     | `authenticated`     | 4 hours absolute, 15-minute idle | Session routes and the app routes                       | `requireSession()`                  |

- **Stage vs step.** A **step** is a sign-in route that moves a request between
  stages, or finishes account setup within one: the password step, password
  reset, passkey enrollment and the passkey step. Steps are named, never
  numbered, so "stage 1" can't be mistaken for "step 1".
- **Say "stage 1 session" and "stage 2 session"**, not "pre-login", "pre-auth"
  or "signed-in session".
- **Sessions only move forward:** stage 0 → 1 (password step) → 2 (passkey step
  or passkey enrollment), each move under a new token. Revocation, logout or
  running out of time drops a session to stage 0. Nothing moves a session from
  stage 2 back to stage 1, and a failed passkey attempt leaves a stage 1
  session where it is.
- **Not stages:** account setup (the session stays in stage 1 through a
  password reset) and sudo elevation (a time-limited flag on a stage 2
  session).

```text
Browser                                   Worker (Hono)
  │ POST /v2/admin/login/password {u, p}    │ verify password hash → create session row
  │ ◄── Set-Cookie (stage 1 session,         │   with stage=password_verified (stage 1), 5-min expiry
  │     5 min)  {next:"check-passkey"}       │   (or "password-reset"/"enroll-passkey": see Account setup)
  │ POST /login/passkey/options              │ needs a stage 1 session
  │ ◄── request options JSON                 │ generateAuthenticationOptions({ rpID,
  │                                          │   allowCredentials: user's passkeys,
  │                                          │   userVerification: 'required' })
  │                                          │ save options.challenge on the session row
  │ navigator.credentials.get(...)           │ (YubiKey touch / Face ID)
  │ POST /login/passkey/verify {credential}  │ verifyAuthenticationResponse({ response,
  │                                          │   expectedChallenge, expectedOrigin,
  │                                          │   expectedRPID, credential: stored row })
  │                                          │ CHECK: passkey owner == session's user
  │                                          │ NEW token, stage=authenticated (stage 2)
  │ ◄── Set-Cookie (new token)  {user, role, │
  │     idleExpiresAt}                        │
```

<a id="password-step"></a>

### Password step

- Return the same generic "Invalid attempt" whether the username exists or not.
  Also **run a password verify against a dummy hash when the user doesn't
  exist**. Skip it and the response comes back faster, so an attacker can tell
  which usernames exist just by timing it.
- **Hashing on Workers is the one real change from the JVM plan.** Checked on
  2026-11-16 against the local Workers runtime (workerd 1.20261113.1,
  `nodejs_compat`):
    - `node:crypto` has **no Argon2** (`argon2` is undefined).
    - Libraries that compile WASM at runtime, such as `hash-wasm`, fail: "Wasm
      code generation disallowed by embedder". A WASM Argon2 only works if the
      `.wasm` file is imported as a module at build time.
    - `node:crypto` **scrypt works natively**. OWASP's scrypt minimum (N=2^17,
      r=8, p=1) took about 150 ms locally. It needs 128 MiB, though, which leaves
      nothing of the 128 MB Worker limit.
- **Chosen: scrypt** with N=2^16, r=8, p=2, a 16-byte random salt and a 64-byte
  output, over the NFKC-normalized password. OWASP lists this as equal in
  strength to N=2^17, r=8, p=1, and it needs half the memory (64 MiB instead of
  128 MiB), which stays clear of the 128 MB Worker limit. Pass a `maxmem` of
  96 MiB: Node refuses anything above 32 MiB by default, and verification
  refuses stored hashes that would need more. Compare hashes with
  `timingSafeEqual`, never `===`. The settings live in the `SCRYPT_*` constants
  in `apps/api-worker/src/v2/admin/constants.ts`;
  `database/dev/seed-admin.mjs` must hash the same way. Argon2id from a
  build-time WASM module was the alternative, but it's one more dependency to
  vet. _Decided, see [Decisions](#decisions)._
- **CPU limit:** the Workers Free plan allows 10 ms of CPU per request, which
  is far too little for either hash. The Paid plan allows 30 s by default.
  Measure a real hash after deploying with `wrangler tail` and the dashboard's
  CPU-time metric, and aim for roughly 100–500 ms.
- Throttle failures per username and per IP, and lock out temporarily, never
  permanently. A permanent lockout lets anyone lock you out of your own panel.
  Per username: 5 wrong passwords lock the account for 5 minutes
  (`MAX_FAILED_LOGIN_ATTEMPTS`, `LOCKOUT_DURATION_MINUTES`). Per IP: the
  `ADMIN_AUTH_RATE_LIMIT` binding allows 10 auth writes a minute, then answers 429.

### Passkey step

- Use `@simplewebauthn/server`. It's pure TypeScript on Web Crypto, so it runs
  on Workers. There's no repository interface to implement: you load the rows
  from `admin_passkeys` yourself and pass them in. You'll use four functions:
  `generateRegistrationOptions`, `verifyRegistrationResponse`,
  `generateAuthenticationOptions` and `verifyAuthenticationResponse`.
- Set `userVerification: 'required'` in the options and keep
  `requireUserVerification: true` (the default) when verifying. That forces a
  PIN or biometric on the key itself.
- After each verify, store `authenticationInfo.newCounter` in `sign_count`. If
  the count goes _backwards_, the key may have been cloned. Synced passkeys
  always report 0, so only enforce this for credentials with a non-zero count.
- At registration, set `backup_eligible` from
  `registrationInfo.credentialDeviceType`: `'multiDevice'` means synced
  (iCloud, Proton) and `'singleDevice'` means device-bound (YubiKey).

> **Warning: the critical check.** The passkey must belong to the same user who
> passed the password step. Without it, someone with user A's password and user
> B's passkey gets in.

> **Warning: issue a new token when the stage changes.** Never "upgrade" the
> existing row. Otherwise, anyone who planted or saw the stage 1 cookie now
> holds a stage 2 session. This attack is called _session fixation_.

### RP ID (WebAuthn's name for your site)

- Production: `admin.sedaia-designs.org`. Dev: `localhost` with origin
  `http://localhost:3004`.
- The Worker at `api.sedaia-designs.org` runs the checks, but the RP ID and
  expected origin are the **admin app's**, because that's the page calling
  `navigator.credentials`. They are the wrangler `vars` `WEBAUTHN_RP_ID`,
  `WEBAUTHN_ORIGIN` and `WEBAUTHN_RP_NAME`, with dev overrides in
  `apps/api-worker/.env` (see `.env.example`). Read them with
  `getWebAuthnConfig(c.env)` from `~/v2/admin/lib`, which fails closed on a
  missing or mismatched value.
- Passkeys are tied to the RP ID, so **dev and prod need separate
  enrollments**. That's expected, not a bug.

### Browser side

- `PublicKeyCredential.parseRequestOptionsFromJSON(opts)` →
  `navigator.credentials.get({ publicKey })` → `credential.toJSON()` → POST it.
- SimpleWebAuthn's options are already the bare JSON, with no
  `{ publicKey: … }` wrapper to remove.
- Simplest path: `@simplewebauthn/browser`'s `startAuthentication({ optionsJSON })`
  and `startRegistration({ optionsJSON })`. They handle the encoding and fill in
  for any browser that's missing the JSON helpers.

<a id="enroll"></a>

## 4. Account setup

Nobody can sign up from the panel. A **sudoer creates every account** and gives
the new user a temporary password. A brand-new account has no passkey, and the
rule "no passkey means skip 2FA" must **never** exist. Instead, the temporary
password only opens a setup flow that can do nothing else:

1. A sudoer creates the user with a temporary password. The row gets
   `password_reset_required = true` and a short `password_expires_at` (for
   example 24 hours). The sudoer hands the password over outside the panel.
2. The user signs in with it. The password verifies, the server sees
   `password_reset_required` and answers `{next: "password-reset"}`. If
   `password_expires_at` has passed, refuse the sign-in and tell them to ask a
   sudoer for a new one. Check this **only after the password verifies**, so
   the message tells nothing to someone who doesn't know it.
3. **Mandatory reset:** the user picks a new password. In one transaction, save
   the new hash, set `password_reset_required = false` and clear
   `password_expires_at`. Reject a new password that's the same as the
   temporary one. Issue a new session token, since what the session may do just
   changed.
4. **Mandatory passkey registration:** the user has zero passkeys, so the
   server answers `{next: "enroll-passkey"}`. `generateRegistrationOptions`
   (with `userID` = the `webauthn_user_handle` bytes) /
   `verifyRegistrationResponse` → insert the passkey → this counts as the
   passkey step, so the session moves to stage 2 (`authenticated`) → normal
   login from then on.

The server works out the step from the user's row every time, so account setup
adds no stage: the session stays in stage 1 throughout. Reset required →
`reset`; no passkeys → `enroll`; otherwise → `passkey`. The setup routes
enforce the same order, so a user can't register a passkey before resetting.

- The whole setup has to fit in the 5-minute stage 1 window. If that's too
  tight in practice, the user simply signs in again with the new password and
  lands on `enroll`.
- A forgotten password works the same way: a sudoer sets a new temporary
  password, which turns the flag back on. Adding a backup passkey later happens
  from a stage 2 session, not from setup.
- **The first two accounts** (root and yours) exist before any sudoer can
  create users, so you seed them with SQL yourself. Hash a temporary password
  locally with the same hashing utility the Worker uses, insert the rows, and
  sign in to go through setup. Never hardcode passwords in code.

<a id="session"></a>

## 5. Sessions and the cookie

- Token: 32 bytes from `crypto.getRandomValues`, base64url-encoded. Hash it
  with `crypto.subtle.digest('SHA-256', …)` for the `token_hash` column.
- Cookie: `__Host-sedaia_admin`, with `Secure; HttpOnly; SameSite=Strict; Path=/`.
  In Hono:
  `setCookie(c, 'sedaia_admin', token, { prefix: 'host', httpOnly: true, sameSite: 'Strict' })`
  from `hono/cookie`. The prefix option adds `__Host-`, `Secure` and `Path=/`
  for you.
    - **Pass the prefix when reading and deleting too:**
      `getCookie(c, 'sedaia_admin', 'host')` and
      `deleteCookie(c, 'sedaia_admin', { prefix: 'host' })`. Without it, Hono
      looks for `sedaia_admin` and finds nothing.
    - The cookie is set by and sent to `api.sedaia-designs.org`. The admin app at
      `admin.sedaia-designs.org` is a different origin but the **same site**, so
      `SameSite=Strict` still sends it. The frontend needs
      `fetch(…, { credentials: 'include' })`, and `adminCors` already allows
      credentials.
    - Signed cookies (`setSignedCookie`) are optional here. The token is already
      random and only its hash is stored, so a forged cookie matches no row.
      Signing would only reject it before the database lookup.
    - The `__Host-` prefix makes the browser refuse the cookie unless it's
      Secure, has no Domain and uses Path=/.
    - `HttpOnly` means JavaScript, and so any injected script, can't read the
      cookie.
- CSRF (another site tricking the browser into sending a request): because the
  admin app and the API are the same site, SameSite=Strict does most of the
  work. Also reject state-changing requests whose `Origin` header isn't the
  admin origin, using Hono's `csrf({ origin: [...] })` middleware from
  `hono/csrf`.
- Local dev: the admin app runs on `localhost:3004` and the Worker on
  `localhost:8080`. These are the same site, and Chrome and Firefox accept
  `Secure` cookies on `http://localhost`. Safari has historically refused them,
  so test the login in Chrome first.

### The guard

Write one Hono middleware, `requireSession()`, with `createMiddleware` from
`hono/factory`. On success it stores the row with `c.set('session', row)`, and
handlers read it with `c.get('session')` instead of querying again. To make
that typed, add a `Variables` entry to the Env type used by `createRouter()` in
`src/lib/router.ts`. On every request it should:

1. Read the cookie and hash it.
2. Load the row and check, in order: not revoked → stage 2 (`authenticated`) →
   not past `absolute_expires_at` → `now - last_activity_at < idleTimeout`.
3. If any check fails, revoke the row, delete the cookie and return 401. If all
   pass, bump `last_activity_at` **only** for `POST`, `PUT` and `DELETE`. These
   are user actions, and `/session/keepalive` is one of them. `GET` never bumps
   it, so `GET /session` and background polling can't keep a session alive
   (see [the inactivity timeout](#idle)).

<a id="routes"></a>

## 6. Routes and middleware

All routes live under `/v2/admin`.

```text
PUBLIC  (adminCors + adminCsrf; /login/* writes also pass the per-IP rate limit)
  POST   /login/password          {username, password}
         → 200 {next: "password-reset" | "enroll-passkey" | "check-passkey"}, plus a stage 1 session cookie (5 min)
         → 401 the same generic error for a wrong user or a wrong password
         → 401 "Password expired, please contact the Administrator" (only after the password verifies)
         → 413 body over 4 KB · 429 too many attempts from this IP

STAGE 1 (password_verified) SESSION → requireStage('password_verified')
  POST   /login/passkey/options   → authentication options, challenge saved on the row
  POST   /login/passkey/verify    {credential}
         → new token, session moves to stage 2 (authenticated)
         → 200 {user, role, idleExpiresAt, absoluteExpiresAt}
  POST   /login/password/reset    {newPassword}       only when password_reset_required
         → new hash, flag cleared, new token → 200 {next: "enroll-passkey" | "check-passkey"}
  POST   /login/enroll/options    only when reset is done and the user has no passkeys
  POST   /login/enroll/verify     {credential}        inserts the passkey, then counts as a passkey login

STAGE 2 (authenticated) SESSION     → requireSession()
  GET    /session                 → {user, role, idleExpiresAt, absoluteExpiresAt, elevatedUntil}
  POST   /session/keepalive       → bumps last_activity_at, returns the new idleExpiresAt
  POST   /logout                  → revoke row, deleteCookie, 204
  POST   /auth/elevate/options    → step-up challenge, device-bound passkeys only
  POST   /auth/elevate/verify     → elevated_until = now + 5 min

  ...app routes                   → requireRole(...), requireElevated() as needed
```

- **Every passkey step is the same pair of calls:** `options` creates a
  challenge and saves it, and `verify` checks the answer and clears the
  challenge. Login, enrollment and elevation differ only in the stage they
  require and what happens when the check succeeds.
- **Apply guards to groups, not routes.** Make a sub-router per level with
  `createRouter()`, call `.use('*', requireSession())` on it, and mount it with
  `admin.route('/', sub)`. A route that needs one more check can take inline
  middleware: `sub.post('/x', requireElevated(), handler)`.
- **One check per middleware:** `requireStage`, `requireSession`,
  `requireRole` and `requireElevated` are each small and separate, matching
  the three problems in [section 1](#model).

<a id="idle"></a>

## 7. The 15-minute inactivity timeout

> **The server decides; the client only displays it.** A timer that only runs
> in the browser isn't security.

- **Config:** `"ADMIN_IDLE_TIMEOUT_MINUTES": "15"` in the `vars` of
  `wrangler.jsonc`, read as `c.env.ADMIN_IDLE_TIMEOUT_MINUTES`. Workers have no
  startup step that can refuse to boot, so enforce the **5–60 minute** range in
  two places, never by silently clamping:
    - At request time, the admin routes fail closed with a 500 if the value is
      missing, not a whole number, or out of range.
    - A Vitest test reads `wrangler.jsonc` and fails if the value is out of
      range, so a typo is caught before deploy.
- **Absolute lifetime: 4 hours**, fixed. Set
  `absolute_expires_at = created_at + 4h` when the session reaches stage 2, and
  never extend it. After 4 hours you sign in again, however active you've been.
  The client warns 1 minute before this deadline too.
- **What counts as activity:** actively interacting with page elements,
  meaning clicking and typing. In the browser, that's `pointerdown` and
  `keydown`. Hovering, mouse movement and scrolling don't count. Since this
  activity doesn't always call the API, the client sends a throttled
  `POST /session/keepalive`, at most once a minute while you're active.
- Ignore synthetic events: check `event.isTrusted`, so a script dispatching
  fake clicks can't keep a session alive.
- **Background requests must not count**, or a polling widget keeps the
  session alive forever. The guard's rule handles this: `GET` never bumps, so
  polling has to use `GET`.
- **Client timers:** every stage 2 response returns `idleExpiresAt`.
    - Schedule the warning modal for `idleExpiresAt - 60s` and the sign-out for
      `idleExpiresAt`.
    - Store **deadlines, not countdowns**, because browsers throttle timers in
      background tabs. Recompute on `visibilitychange`.
- **Multiple tabs:** use a `BroadcastChannel`, so activity, "Stay signed in"
  and sign-out in one tab update all of them.

<a id="roles"></a>

## 8. Roles and sudo

| Role       | Unix analogy         | Behaviour                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **root**   | `PermitRootLogin no` | **Break-glass only.** Nobody signs in as root day to day. It exists to recover access if every sudoer is locked out. It has its own YubiKey, stored offline, and every sign-in is audit-logged.                                                                                                                                                                                                |
| **sudoer** | `sudo`               | Your daily account, with enough privileges to run the platform day to day without root. For a root-level action, you invoke root privileges by re-verifying **your own** credential, not root's, using the device-bound YubiKey (`backup_eligible = false`). Success sets `elevated_until = now + 5 min`, like sudo's `timestamp_timeout`. Elevation is dropped on idle timeout and on logout. |
| **user**   | regular user         | Drafts, publishes and deletes content in their own space.                                                                                                                                                                                                                                                                                                                                      |

### Three levels of action

| Level          | Examples                                                                                                                                                                      | What it takes                                                                                                                                                    |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Own space**  | Delete your own blog post, edit your own drafts                                                                                                                               | A stage 2 session, plus a confirmation prompt in the UI for deletes                                                                                              |
| **Day to day** | Platform management that isn't destructive to the platform as a whole                                                                                                         | `requireRole('sudoer')`, with no elevation                                                                                                                       |
| **Root-level** | Making a user a sudoer, overriding critical safety features (for example the idle-timeout bounds or the passkey requirement), anything destructive to the platform as a whole | `requireRole('sudoer')` + `requireElevated()`: a fresh YubiKey step-up within the last 5 minutes. Root itself can do these, but only in a break-glass situation. |

**Authorization checks** are small Hono middlewares: `requireRole('sudoer')`
and `requireElevated()`, plus a plain function,
`requireOwner(session, content)`, called inside handlers once the content is
loaded. Enforce them on the server. The confirmation prompt is a UI courtesy
against misclicks, not a security check.

> **Tip:** keep the list of root-level actions in one place in code, such as a
> `const` object of permissions mapped to the level they need, typed with
> `satisfies Record<Permission, Level>`. A new feature then has to choose a
> level instead of quietly getting none.

<a id="order"></a>

## 9. Suggested build order

Each phase can be tested with curl against `npx nx dev api-worker` on port 8080
before the next one starts.

1. SQL for the four tables, plus seed rows for root and your account. You apply
   it to Neon yourself.
2. Write the scrypt password hashing utility with Vitest unit tests (hash →
   verify, wrong password fails, the hash string parses).
3. `POST /login/password`, session token and cookie, `GET /session`,
   `POST /logout`.
4. Account setup: the mandatory temporary-password reset, then passkey
   registration.
5. Passkey login step, plus the `requireSession()` middleware with idle and
   absolute expiry.
6. SolidJS: two-step login page, session store, route guard, idle warning
   modal, BroadcastChannel.
7. Roles and sudo elevation.
8. Hardening: rate limiting with the Workers Rate Limiting binding (a
   `ratelimits` entry in `wrangler.jsonc`, keyed by IP for `/login/*`), audit
   log, lockouts, then a vulnerability audit pass. The binding's counts are
   kept per Cloudflare location and are approximate, so it's a coarse first
   filter. The per-username `failed_attempts` / `locked_until` columns in
   Postgres are the real lockout. **Done for the password step (2026-11-18):**
   the rate limit (10 writes per IP per minute), an audit entry for every login
   attempt, the lockout (5 wrong passwords lock the account for 5 minutes), a
   4 KB body limit and the origin-checked CSRF middleware. Still to do: audit
   entries for the later steps, then the vulnerability audit pass.

> **Tests as a spec:** for each phase, Claude can write the tests first, for
> example "password step with an unknown user returns 401 in about the same
> time as a wrong password", or "a stage 1 cookie can't reach `/admin/`". You
> or Claude write the code until they pass.

<a id="decisions"></a>

## 10. Decisions made

| Question                            | Decision (2026-11-12)                                                                                                                                                                        |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which actions need root privileges? | Anything destructive to the platform as a whole, such as making a user a sudoer or overriding critical safety features. Deleting content in your own space needs only a confirmation prompt. |
| Can root sign in day to day?        | No, break-glass only. Sudoers have enough privileges to run the platform day to day.                                                                                                         |
| What counts as activity?            | Actively interacting with page elements: clicking and typing. Hovering doesn't count.                                                                                                        |
| Timeout limits                      | Idle timeout configurable from 5 to 60 minutes (default 15). Absolute session lifetime of 4 hours.                                                                                           |
| API platform (2026-11-16)           | Hono on Cloudflare Workers (`apps/api-worker`), PostgreSQL on Neon through Hyperdrive. Ktor is retired. WebAuthn uses `@simplewebauthn/server` and `@simplewebauthn/browser`.                |
| Password hash                       | Native scrypt (N=2^16, r=8, p=2), because Workers have no native Argon2. It needs 64 MiB, half of OWASP's equally strong N=2^17, r=8, p=1, so it fits the 128 MB Worker memory limit.        |
| Multi-user support (2026-11-23)     | Only the owner's account for now. Build as if there are more users, so adding them later, once the codebase is mature, needs no retrofit.                                                    |

<a id="sql"></a>

## 11. SQL queries

Every query for the flow above, against the tables in
`database/016_admin_profiles.sql`. Each one goes into
`db.query({ text, values })` after `const db = await useDatabase(c)`; the
comment lists what `values` holds, in order. The numbers below are query
numbers, not sign-in steps. `closeDatabase` in `src/app.ts` closes the
connection after the response, so routes never close it.

A statement ending in `RETURNING` that comes back with no rows means the
session or user didn't qualify: answer 401. Lockout numbers are placeholders
until decided.

### Login: `POST /login/password`

#### 1. Look up the user

Run your password hash on a dummy value when no row comes back, so response
timing can't reveal which usernames exist.

```sql
-- $1 username (case-insensitive)
SELECT id, username, display_name, password_hash, role,
       password_reset_required,
       password_expires_at IS NOT NULL AND password_expires_at <= now() AS password_expired,
       disabled_at IS NOT NULL AS disabled,
       locked_until IS NOT NULL AND locked_until > now() AS locked
FROM admin.users
WHERE username = lower($1);
```

#### 2. Wrong password: count it and lock if needed

Inside `SET`, `failed_attempts` still means the old value. The lock is
temporary, never permanent (section 3).

```sql
-- $1 user id, $2 max attempts (MAX_FAILED_LOGIN_ATTEMPTS, 5), $3 lock minutes (LOCKOUT_DURATION_MINUTES, 5)
UPDATE admin.users
SET failed_attempts = failed_attempts + 1,
    locked_until = CASE WHEN failed_attempts + 1 >= $2
                        THEN now() + make_interval(mins => $3)
                        ELSE locked_until END
WHERE id = $1
RETURNING failed_attempts, locked_until;
```

#### 3. Right password: reset the counter

```sql
-- $1 user id
UPDATE admin.users SET failed_attempts = 0, locked_until = NULL WHERE id = $1;
```

#### 4. Create the stage 1 session (5 minutes)

`stage` defaults to `'password_verified'` (stage 1). Query 11 moves it to
stage 2 and extends the lifetime to 4 hours once the passkey checks out.

```sql
-- $1 token_hash (Buffer, 32 bytes), $2 user id, $3 ip (string or null), $4 user agent (or null)
INSERT INTO admin.sessions (token_hash, user_id, absolute_expires_at, ip, user_agent)
VALUES ($1, $2, now() + interval '5 minutes', $3::inet, $4);
```

#### 5. Decide `next`: does the user have a passkey yet?

With `password_reset_required` from query 1, this picks `"password-reset"`,
`"enroll-passkey"` or `"check-passkey"`.

```sql
-- $1 user id
SELECT EXISTS (SELECT 1 FROM admin.passkeys WHERE user_id = $1) AS has_passkey;
```

### Passkey: `/login/passkey/options`, `/login/passkey/verify`

#### 6. Save the challenge (every `options` route)

Pass `'password_verified'` (stage 1) for login and enrollment, and
`'authenticated'` (stage 2) for elevation. No row back means the session is
invalid: 401.

```sql
-- $1 token_hash, $2 challenge (base64url from @simplewebauthn), $3 stage
UPDATE admin.sessions
SET pending_challenge = $2
WHERE token_hash = $1
  AND stage = $3::admin.stage
  AND revoked_at IS NULL
  AND absolute_expires_at > now()
RETURNING user_id;
```

#### 7. List the user's credentials (`allowCredentials`)

For elevation, pass `true` so only device-bound keys (the YubiKey) are offered.

```sql
-- $1 user id, $2 device-bound only (bool)
SELECT credential_id, transports
FROM admin.passkeys
WHERE user_id = $1
  AND (NOT $2 OR NOT backup_eligible);
```

#### 8. Load the session and its challenge (every `verify` route)

```sql
-- $1 token_hash, $2 stage
SELECT s.user_id, s.pending_challenge, u.webauthn_user_handle
FROM admin.sessions s
JOIN admin.users u ON u.id = s.user_id
WHERE s.token_hash = $1
  AND s.stage = $2::admin.stage
  AND s.pending_challenge IS NOT NULL
  AND s.revoked_at IS NULL
  AND s.absolute_expires_at > now()
  AND u.disabled_at IS NULL;
```

#### 9. Load the credential the browser used

The `user_id` check stops one user's passkey from signing in another user.

```sql
-- $1 credential id, $2 user id
SELECT public_key_cose, sign_count, transports, backup_eligible
FROM admin.passkeys
WHERE credential_id = $1 AND user_id = $2;
```

#### 10. After verifying: update the counter

```sql
-- $1 credential id, $2 new sign count
UPDATE admin.passkeys SET sign_count = $2, last_used_at = now() WHERE credential_id = $1;
```

#### 11. Promote the session and rotate the token

Changing `token_hash` in place is the same as "new token, old row deleted" in
section 6, in one atomic statement. Matching and clearing `pending_challenge`
makes each challenge single-use. Set the new cookie afterwards.

```sql
-- $1 old token_hash, $2 the challenge you verified against, $3 new token_hash
UPDATE admin.sessions
SET token_hash = $3,
    stage = 'authenticated',
    pending_challenge = NULL,
    last_activity_at = now(),
    absolute_expires_at = now() + interval '4 hours'
WHERE token_hash = $1
  AND stage = 'password_verified'
  AND pending_challenge = $2
  AND revoked_at IS NULL
  AND absolute_expires_at > now()
RETURNING user_id, absolute_expires_at;
```

### Account setup: `/login/password/reset`, `/login/enroll/*`

#### 12. Replace the temporary password and rotate the token

Run both statements in one transaction: `BEGIN`, both queries, then `COMMIT`
(or `ROLLBACK` if either returns no row). Both user columns change together
because of the `users_temporary_password_expires` constraint.

```sql
-- $1 user id, $2 new password hash
UPDATE admin.users
SET password_hash = $2, password_reset_required = false, password_expires_at = NULL
WHERE id = $1 AND password_reset_required
RETURNING id;

-- $1 old token_hash, $2 new token_hash, $3 user id
UPDATE admin.sessions
SET token_hash = $2, absolute_expires_at = now() + interval '5 minutes'
WHERE token_hash = $1 AND user_id = $3 AND stage = 'password_verified' AND revoked_at IS NULL
RETURNING user_id;
```

#### 13. Register the passkey (`/login/enroll/verify`)

After this, the enrollment counts as a passkey login, so continue with queries
10 and 11.

```sql
-- $1 credential id, $2 user id, $3 public key (Buffer), $4 sign count,
-- $5 transports (string[]), $6 backup eligible (bool), $7 nickname (or null)
INSERT INTO admin.passkeys
    (credential_id, user_id, public_key_cose, sign_count, transports, backup_eligible, nickname)
VALUES ($1, $2, $3, $4, $5::text[], $6, $7);
```

### The guard: `requireSession()`

#### 14. Load the session on every protected request

Deliberately unfiltered, so the middleware can check in the order section 5
gives and revoke the row when a check fails. Put the row in
`c.set('session', row)`.

```sql
-- $1 token_hash, $2 idle minutes (5 to 60, default 15)
SELECT s.user_id, u.username, u.display_name, u.role,
       s.revoked_at IS NOT NULL AS revoked,
       s.stage,
       s.absolute_expires_at <= now() AS expired,
       s.last_activity_at <= now() - make_interval(mins => $2) AS idle,
       u.disabled_at IS NOT NULL AS disabled,
       s.absolute_expires_at,
       s.last_activity_at + make_interval(mins => $2) AS idle_expires_at,
       s.elevated_until,
       COALESCE(s.elevated_until > now(), false) AS elevated
FROM admin.sessions s
JOIN admin.users u ON u.id = s.user_id
WHERE s.token_hash = $1;
```

#### 15. Record activity (`POST`, `PUT`, `DELETE` only)

```sql
-- $1 token_hash, $2 idle minutes
UPDATE admin.sessions SET last_activity_at = now()
WHERE token_hash = $1 AND revoked_at IS NULL
RETURNING last_activity_at + make_interval(mins => $2) AS idle_expires_at;
```

### Sudo, logout and housekeeping

#### 16. Elevate after the YubiKey check (`/auth/elevate/verify`)

Queries 6 to 10 come first, with stage 2 (`'authenticated'`) and device-bound
keys only.

```sql
-- $1 token_hash, $2 the challenge you verified against
UPDATE admin.sessions
SET elevated_until = now() + interval '5 minutes', pending_challenge = NULL
WHERE token_hash = $1
  AND stage = 'authenticated'
  AND pending_challenge = $2
  AND revoked_at IS NULL
RETURNING elevated_until;
```

#### 17. Logout, and revoking a session the guard rejected

```sql
-- $1 token_hash
UPDATE admin.sessions SET revoked_at = now()
WHERE token_hash = $1 AND revoked_at IS NULL;
```

#### 18. Sign out every other session (e.g. after a password change)

```sql
-- $1 user id, $2 current token_hash (stays signed in)
UPDATE admin.sessions SET revoked_at = now()
WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $2;
```

#### 19. Audit log

The table only accepts actions shaped like `word.word`, such as `auth.login`
or `auth.passkey_register`.

```sql
-- $1 user id (or null), $2 username (or null), $3 action, e.g. 'auth.login',
-- $4 'success' | 'failure' | 'denied', $5 ip, $6 user agent, $7 details object (JSON)
INSERT INTO admin.audit_log (user_id, username, action, result, ip, user_agent, details)
VALUES ($1, $2, $3, $4, $5::inet, $6, $7::jsonb);
```

#### 20. A sudoer creates an account

`password_reset_required` defaults to true, which forces account setup on
first sign-in.

```sql
-- $1 username, $2 display name, $3 temporary password hash,
-- $4 'sudoer' | 'user', $5 webauthn user handle (Buffer, 64 random bytes)
INSERT INTO admin.users
    (username, display_name, password_hash, role, webauthn_user_handle, password_expires_at)
VALUES (lower($1), $2, $3, $4::admin.role, $5, now() + interval '24 hours')
RETURNING id;
```

#### 21. Cleanup (optional, from a scheduled job)

```sql
DELETE FROM admin.sessions
WHERE absolute_expires_at < now() - interval '1 day'
   OR revoked_at < now() - interval '1 day';
```
