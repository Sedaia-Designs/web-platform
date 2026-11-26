# Sedaia Admin

The Sedaia admin panel (`@sedaia/sedaia-admin`): a private, signed-in-only app for managing Sedaia's content, talking to the `/v2/admin` routes of the API Worker.

|           |                                                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------------------------------- |
| Framework | SolidJS 2 and Solid Router 2, with the route tree defined statically in `src/router.ts`                                     |
| Build     | Vite, through `@solidjs/vite-plugin` in client mode: `vite build` prerenders the document shell into a static `dist/client` |
| Styles    | Sass, with shared tokens and fonts from `@sedaia/ui`                                                                        |
| Tests     | Vitest with jsdom and `@solidjs/testing-library`                                                                            |
| Lint      | oxlint with `eslint-plugin-solid`'s `v2` rules                                                                              |
| Hosting   | Vercel, as a static site                                                                                                    |
| Local URL | http://localhost:3004                                                                                                       |

Solid 2 differs from both Solid 1.x and React. Read [AGENTS.md](AGENTS.md) (the Solid 2 primer) and the docs at https://v2.solidjs.com before writing components.

## Getting started

Run everything from the repository root. Install dependencies once with `pnpm install`; the workspace shares the root lockfile.

The panel needs the API Worker, and the API needs a database with an admin account in it:

```sh
npx nx run database:dev-seed            # local Postgres, migrations, and the `test` account (Docker must be running)
npx nx run api-worker:dev               # the API on http://localhost:8080 (needs apps/api-worker/.env)
npx nx run @sedaia/sedaia-admin:dev     # the panel on http://localhost:3004
```

Then sign in as described in [Accounts](#accounts). See the [database README](../../database/README.md) and the [API README](../api-worker/README.md) for their setup.

## Nx targets

Run each target with `npx nx run @sedaia/sedaia-admin:<target>`, not with the package manager. Nx takes them from the scripts in `package.json`; the workspace's `@nx/vite` and `@nx/js/typescript` plugins skip this app.

| Target      | Runs               | Notes                                                                                |
| ----------- | ------------------ | ------------------------------------------------------------------------------------ |
| `dev`       | `vite --port 3004` | Dev server with the API proxies below                                                |
| `build`     | `vite build`       | Static site in `dist/client`; cached, and builds its workspace dependencies first    |
| `serve`     | `vite preview`     | Serves the production build locally                                                  |
| `test`      | `vitest --run`     | Cached                                                                               |
| `lint`      | `oxlint src`       | The app's linter. Nx also infers an `eslint:lint` target from the root ESLint config |
| `typecheck` | `tsc --noEmit`     |                                                                                      |

To check only what a change touches, use `npx nx affected -t lint test typecheck build`.

## API and proxies

The browser calls the API on the panel's own origin, so the session cookie stays first-party and no API URL is built into the app:

| Path             | Development (`vite.config.ts`)             | Production (`vercel.json`)          |
| ---------------- | ------------------------------------------ | ----------------------------------- |
| `/v1/*`, `/v2/*` | `http://localhost:8080` (the local Worker) | `https://api.sedaia-designs.org`    |
| `/creations/*`   | `https://assets.sedaia-designs.org`        | `https://assets.sedaia-designs.org` |

The client for these routes is in `src/api`, built on `@sedaia/api`. Response types shared with the Worker come from `@sedaia/types`.

## Project layout

| Path                | Holds                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `src/App.tsx`       | The router and the root `<Loading>` boundary; imports `app.scss` once                         |
| `src/Document.tsx`  | The HTML document shell (replaces `index.html`)                                               |
| `src/router.ts`     | The route tree, with each route's `preload` and `info`, and its typed `paths`                 |
| `src/layouts/`      | Route layouts. `Protected.tsx` is the signed-in layout every `/dashboard` page renders inside |
| `src/pages/`        | Route pages. `pages/dashboard/` holds the panel's pages; the rest are outside the panel       |
| `src/components/`   | Layout parts: the navigation shelf and the breadcrumb bar                                     |
| `src/api/`          | Calls to the API: sign-in, session, logout, step-up                                           |
| `src/session/`      | Session state, idle and absolute timeouts, and the cross-tab channel                          |
| `src/step-up/`      | Confirmation before destructive actions: password, or security key elevation                  |
| `src/tool-history/` | The per-user recent tools list shown in the navigation shelf                                  |
| `src/types/`        | Types private to this app                                                                     |
| `src/styles/`       | Sass partials, see [Styles](#styles)                                                          |

Import from `src` through the `~` alias (`~/api`, `~/session/context`), and leave the `.ts` extension off relative imports.

### Routes

Every route is declared in `src/router.ts`, in one `createRouter` call. File names don't affect URLs; the tree does.

| Path                 | Component                      | Notes                                                     |
| -------------------- | ------------------------------ | --------------------------------------------------------- |
| `/`                  | `pages/Index.tsx`              | Redirects to the dashboard, or to login without a session |
| `/login`             | `pages/Login.tsx`              | Sign-in and account setup                                 |
| `/dashboard`         | `layouts/Protected.tsx`        | Signed-in layout; checks the session in `preload`         |
| `/dashboard/`        | `pages/dashboard/Home.tsx`     |                                                           |
| `/dashboard/renders` | `pages/dashboard/Renders.tsx`  |                                                           |
| `/dashboard/*404`    | `pages/dashboard/NotFound.tsx` | The panel's 404, see [Not-found pages](#not-found-pages)  |
| `*404`               | `pages/NotFound.tsx`           | The generic 404                                           |

To add a page:

1. Write the component in `src/pages/` (under `pages/dashboard/` for a panel page), as a default export. It receives `RouteSectionProps` from `@solidjs/router`.
2. Add a route for it in `src/router.ts`, with `component: lazy(() => import('./pages/...'))` so its code loads only when it's needed. Panel pages go in the `/dashboard` route's `children`.
3. Put the route's `preload` and `info` on the route in `src/router.ts`, not in the page module. Importing from a page module would load it eagerly. Set `info.breadcrumb` to give the page a crumb in the ribbon's address bar.
4. Link to it through `paths` (`paths.dashboard.renders()`), which is typed from the tree, and add it to `NavShelf` if it belongs in the navigation.

Use `defineRoute` from `@solidjs/router` for a route with params, so `params` is typed inside its `component` and `preload`.

Every page that needs a signed-in user goes under `/dashboard`. The `Protected` route's `preload` calls `requireUser`, which redirects to `/login?redirect=<path>` without a session, before the page loads.

## Sessions

- The protected layout provides the session (`SessionContext`) and the recent tools (`ToolHistoryContext`) to every page under it.
- `SessionTimeout` warns before the idle or absolute deadline and sends the user to login when the session ends. Open tabs share new deadlines through a `BroadcastChannel`, so one tab doesn't warn about a session another is still using.
- Signing out in one tab signs out the others, and clears the recent tools for that user.
- Calls made after sign-in go through `guardSession`, so a 401 from the server ends the session here too.
- Destructive actions ask the user to confirm first (`src/step-up`): their password for minor ones, a security key (passkey) step-up for root-level ones. The ribbon shows how long an elevation lasts.
- The recent tools list is stored in `localStorage` under `sedaia-admin:tool-history:<username>`.

## Styles

`src/app.scss` is the only stylesheet. It loads `@sedaia/ui`'s shared styles and each partial in `src/styles/`; every partial scopes its rules with its own selectors, since all of them apply on every page.

- Colour tokens for the panel live in the `:root` block of `src/styles/_dashboard.scss`.
- Transition timing and reduced-motion handling come from `@sedaia/ui`'s global styles. Don't set durations per component.
- Fonts are stored locally; images load from the CDN. Don't load assets from any other domain (the CSP blocks them in production anyway).

## Accounts

> [!NOTE]
> Users cannot create accounts from the admin panel. A sudoer must create the user account and give the user a temporary sign-in password before account setup can begin.
>
> Signing in with the temporary password opens account setup, which has two mandatory steps:
>
> 1. Reset the temporary password to a new password.
> 2. Register a passkey.
>
> The account cannot be used for anything else until both steps are complete.

### Local test account

For working on the sign-in flow against the local development database:

| Username | Password   | Role     |
| -------- | ---------- | -------- |
| `test`   | `password` | `sudoer` |

It exists only in the local database. Create or reset it from the repository root (see [database/README.md](../../database/README.md#local-development-database) for starting the database):

```sh
npx nx run database:dev-seed                   # normal sign-in: no password reset pending
node database/dev/seed-admin.mjs --temporary   # temporary password: starts account setup
```

Rerunning either one resets the password, clears any lockout and signs the account out everywhere; registered passkeys are kept. The script refuses any database that isn't on localhost.

After the password step, the panel shows the step the API returns:

- **Password reset**, after `--temporary`.
- **Passkey enrollment**, while the account has no passkey yet.
- **Passkey check** otherwise. Until the passkey routes exist, it is a stand-in code form; enter `123456`.

## Not-found pages

The panel has two 404 pages on purpose. Which one a visitor sees depends on where the path is, not on whether they are signed in:

| Path               | Page                               | Signed in                                    | Signed out     |
| ------------------ | ---------------------------------- | -------------------------------------------- | -------------- |
| Under `/dashboard` | `src/pages/dashboard/NotFound.tsx` | 404 inside the panel layout, with navigation | Login redirect |
| Anywhere else      | `src/pages/NotFound.tsx`           | Generic 404                                  | Generic 404    |

### Why signed-out visitors never see the panel's 404

If a signed-out visitor got a 404 for a missing page under `/dashboard` but a login redirect for a real one, comparing the two responses would show which pages exist. Anyone could probe for them without an account.

Instead, the protected layout checks the session before any page under it loads, the 404 included. So a signed-out visitor gets the same login redirect for every path under `/dashboard`, real or not, and learns nothing about which ones exist. Only a signed-in user, who can already see the panel, gets the 404 with navigation.

The repository is public, so the routes can be read from the source anyway. The concealment still matters: it keeps a live deployment from confirming what it serves, which version it runs, or whether a page exists there at all. Expose as little as possible.

When changing routes:

- Keep every panel page, and the panel's 404, in the `/dashboard` route's `children` in `src/router.ts`, so the session check runs first.
- Don't add a catch-all elsewhere that matches `/dashboard` paths.
- Keep the root 404 generic: no panel layout, no links into the panel, nothing that says this is an admin panel.

## Deployment

The panel is its own Vercel project, configured in `vercel.json`:

- Vercel builds with `npx nx run @sedaia/sedaia-admin:build` and serves `dist/client`. Every path without a file falls back to `index.html`, so the client router handles it.
- `scripts/vercel-ignore-build.sh` skips the deployment unless `apps/sedaia-admin` or `packages/icons`, or their lockfile entries, changed since the last one. Add a package to that list when the app starts depending on it.
- Every response sends a strict Content-Security-Policy, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex`; `Document.tsx` repeats the noindex rule as a meta tag. Hashed files under `/assets/` are cached for a year.
- The build is client-only. Passing `ssr: true` to the Solid plugin in `vite.config.ts` switches to streaming SSR, which needs a server runtime instead of static hosting.
