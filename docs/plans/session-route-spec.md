# Session Route Spec

`GET /v2/admin/session` tells the admin app who is signed in and when their
session ends. It reads and never writes: it doesn't extend the session, rotate
the token or set a cookie.

Source of truth: [`admin-auth-plan.md`](admin-auth-plan.md), sections 5
(Sessions and the cookie), 6 (Routes and middleware) and 7 (The 15-minute
inactivity timeout), and query 14 (the guard).

## 1. Contract

|                 |                                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------- |
| Method and path | `GET /v2/admin/session`                                                                                     |
| Router          | `session` in `apps/api-worker/src/v2/admin/session/index.ts`, mounted as `admin.route('/session', session)` |
| Guard           | `requireSession()` (stage 2, `authenticated`)                                                               |
| Request body    | None                                                                                                        |
| Credentials     | The `__Host-sedaia_admin` cookie only. No `Authorization` header, no token in the body                      |
| Success         | `200` JSON, see [Response body](#response-body)                                                             |
| Failure         | `401` JSON `{ "error": "<message>" }`, see [Responses](#4-responses)                                        |

### Response body

Matches `PasskeyResponse` (`login/passkey.ts`), which `/login/passkey/verify`
returns, with `elevatedUntil` added. That way the client gets one shape for
"signed in" from login and from this route.

```ts
interface SessionResponse {
    username: string;
    displayName: string;
    role: 'user' | 'sudoer' | 'root';
    /** ISO time the session signs out without activity. */
    idleExpiresAt: string;
    /** ISO time the session ends however active it is. */
    absoluteExpiresAt: string;
    /** ISO time the sudo step-up ends, or null if the session never stepped up. */
    elevatedUntil: string | null;
}
```

Example:

```json
{
    "username": "sakura",
    "displayName": "Sakura",
    "role": "root",
    "idleExpiresAt": "2026-11-22T18:15:00.000Z",
    "absoluteExpiresAt": "2026-11-22T21:58:12.000Z",
    "elevatedUntil": null
}
```

## 2. Middleware chain

Requests pass through these in order:

1. `adminCors`: credentialed CORS for `admin.sedaia-designs.org` and
   `localhost:3004` / `127.0.0.1:3004`. Inherited from `admin`.
2. `adminCsrf`: rejects requests from other origins. Inherited from `admin`.
3. `closeAdminDatabase`: closes the database client after the response.
   Inherited from `admin`.
4. `requireSession()`: loads the session and puts it in `adminSession`. GET
   is not a user action, so it **does not** call `touchSession`.

`adminAuthRateLimit` passes GET, HEAD and OPTIONS through untouched, so it
does nothing on this route. The plan only rate-limits `/login/*` writes. Keep
it on the `session` router only if `POST /session/keepalive` should be
rate-limited too.

## 3. Steps

The guard does all the checks. The handler only maps what it loaded.

1. Read `c.get('adminSession').session`. This is the `SessionRow` that
   `requireSession()` loaded with `getSession` (query 14). Don't query the
   database again.
2. Return `c.json<SessionResponse>(...)`:

    | Field               | From `SessionRow`                       |
    | ------------------- | --------------------------------------- |
    | `username`          | `username`                              |
    | `displayName`       | `display_name`                          |
    | `role`              | `role`                                  |
    | `idleExpiresAt`     | `idle_expires_at.toISOString()`         |
    | `absoluteExpiresAt` | `absolute_expires_at.toISOString()`     |
    | `elevatedUntil`     | `elevated_until?.toISOString() ?? null` |

The handler writes no audit entry, because reads aren't audited events.

## 4. Responses

`requireSession()` checks these in order and stops at the first that fails:

| Status | Condition                                                                     | Body `error`                    | Row       | Cookie    |
| ------ | ----------------------------------------------------------------------------- | ------------------------------- | --------- | --------- |
| `401`  | No cookie, or a malformed one                                                 | `No Session located`            | n/a       | Deleted   |
| `401`  | No matching row, revoked, past `absolute_expires_at`, or the user is disabled | `Session Revoked`               | Revoked   | Deleted   |
| `401`  | Idle for `IDLE_TIMEOUT_MINUTES` or longer                                     | `Timed Out`                     | Revoked   | Deleted   |
| `401`  | Live, but still in stage 1 (`password_verified`)                              | `Invalid attempt`               | Kept      | Kept      |
| `500`  | Database fault                                                                | Generic, through `errorHandler` | Kept      | Kept      |
| `200`  | Live stage 2 session                                                          | `SessionResponse`               | Unchanged | Unchanged |

A stage 1 session keeps its row and cookie so the user can finish the passkey
step without signing in again.

## 5. Things to know

- **GET never extends the session.** If this route reset the idle timer, a
  page that polls it would keep the session alive forever (plan section 7).
  Activity is recorded only by POST, PUT and DELETE. The client reports
  clicks and typing with `POST /session/keepalive`, at most once a minute.
- **Not a login route.** Signing in is `POST /login/password` followed by
  `POST /login/passkey/verify`. This route never takes a username, password
  or credential.
- **The token never reaches JavaScript.** The cookie is `HttpOnly`,
  `SameSite=Strict` and `__Host-` prefixed. Don't return the token, and don't
  accept it in a header.
- **The expiry times are for display.** The client uses them for timers. The
  server still decides validity from the database flags (`idle`, `expired`,
  `elevated`), never the Worker's clock or the client's.
- **`elevatedUntil` doesn't grant anything.** `requireElevated()` reads the
  database's `elevated` flag on each request. The client may show a sudo
  countdown, but must expect a `403 Elevation required` anyway.
- **Any role may call it.** No `requireRole`. `user`, `sudoer` and `root` all
  get their own session back.

## 6. Frontend

`requireUser` in `apps/sedaia-admin/src/api/session.ts` calls this route
before rendering each protected page:

- Send with `credentials: 'include'` and `cache: 'no-store'`.
- On `401`, redirect to `/login?redirect=<from>`. The `error` message
  doesn't change what the client does; `Timed Out` may show a "signed out
  for inactivity" notice.
- On `200`, store the body as the current user and schedule:
    - the idle warning modal for `idleExpiresAt − 60s`, and sign out at
      `idleExpiresAt`;
    - the absolute-lifetime warning for `absoluteExpiresAt − 60s`.
- Reschedule the idle timers whenever a later response (keepalive, any
  write) returns a new `idleExpiresAt`.

## 7. Before shipping

- Mount the router: `admin.route('/session', session)` in
  `apps/api-worker/src/v2/admin/index.ts`, and remove the `GET /session`
  TODO there.
- The handler must be `session.get('/')`. A `session.post('/')` would reset
  the idle timer on every check.
- Update `apps/api-worker/src/v2/routes.test.ts`. It still expects a
  plain-text `Session Validated` placeholder at `/v2/admin/session`, and its
  CORS tests use that path without a cookie, so they will now get `401`.
  CORS headers are still set on the `401`, so the origin assertions can stay
  with the status check changed.
- Test cases: no cookie, malformed cookie, revoked, expired, idle (`Timed
Out`), disabled user, stage 1 (row and cookie kept), stage 2 (`200` with
  every field, `elevatedUntil` both null and set), and that a GET leaves
  `last_activity_at` unchanged.
