# Sedaia Admin

The Sedaia admin panel (`@sedaia/sedaia-admin`): a private, signed-in-only app for managing Sedaia's content, talking to the `/v2/admin` routes of the API Worker.

|           |                                                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------------------------------- |
| Framework | SolidJS 2 and Solid Router 2, with the route tree defined statically in `src/router.ts`                                     |
| Build     | Vite, through `@solidjs/vite-plugin` in client mode: `vite build` prerenders the document shell into a static `dist/client` |
| Styles    | Sass, with shared tokens and fonts from `@sedaia/ui`                                                                        |
| Tests     | Vitest with jsdom and `@solidjs/testing-library`                                                                            |
| Lint      | oxlint with `eslint-plugin-solid`'s `v2` rules                                                                              |
| Hosting   | Cloudflare Workers: static assets and a small Worker (`worker/index.ts`)                                                    |
| Local URL | http://localhost:3004                                                                                                       |

Solid 2 differs from both Solid 1.x and React. Read [AGENTS.md](AGENTS.md) (the Solid 2 primer) and the docs at https://v2.solidjs.com before writing components.

## Getting started

Run everything from the repository root. Install dependencies once with `pnpm install`; the workspace shares the root lockfile.

The panel needs the API Worker, and the API needs a database with an admin account in it:

```sh
npx nx run database:dev-seed            # local Postgres, migrations, and the `sakurasedaia` account (Docker must be running)
npx nx run api-worker:dev               # the API on http://localhost:8080 (needs services/api-worker/.env)
npx nx run @sedaia/sedaia-admin:dev     # the panel on http://localhost:3004
```

Then sign in as described in [Accounts](#accounts). See the [database README](../../database/README.md) and the [API README](../../services/api-worker/README.md) for their setup.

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

| Path             | Development (`vite.config.ts`)             | Production (`worker/index.ts`)                     |
| ---------------- | ------------------------------------------ | -------------------------------------------------- |
| `/v1/*`, `/v2/*` | `http://localhost:8080` (the local Worker) | The `sedaia-api` Worker, through a service binding |
| `/creations/*`   | `https://assets.sedaia-designs.org`        | `https://assets.sedaia-designs.org`                |

The client for these routes is in `src/api`, built on `@sedaia/api`. Response types shared with the Worker come from `@sedaia/types`.

## Project layout

Below `src/`, every folder is named after an **area**, what its code is about (`session`, `renders`, `dashboard`, …), and an area uses the same name in `components/`, `lib/` and `styles/`.

| Path               | Holds                                                                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `src/App.tsx`      | The router and the root `<Loading>` boundary; imports `app.scss` once                                                                    |
| `src/Document.tsx` | The HTML document shell (replaces `index.html`)                                                                                          |
| `src/router.ts`    | The route tree, with each route's `preload` and `info`, and its typed `paths`                                                            |
| `src/api/`         | Typed calls to the API: sign-in, session, logout, step-up, account and renders, with their request and response shapes and error mapping |
| `src/layouts/`     | Route layouts. `Dashboard.tsx` is the signed-in layout every `/dashboard` page renders inside                                            |
| `src/pages/`       | Every route. `public/` is reachable without a session; `private/` is behind the dashboard layout's session check                         |
| `src/components/`  | Components, in a folder named after the page or layout they belong to. `shared/` holds those used by more than one area                  |
| `src/lib/`         | Helpers and primitives (`createX` functions) taken out of pages and components. Area folders hold one area's; the root holds shared ones |
| `src/types/`       | Types shared between a route, its components and its helpers. Types shared with other apps are in `@sedaia/types`                        |
| `src/styles/`      | Sass partials, in the same area folders as `components/`. See [Styles](#styles)                                                          |

The areas:

| Area            | `components/`                                                                                                            | `lib/`                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `dashboard/`    | The page ribbon, navigation shelf and breadcrumbs                                                                        | The navigation entries and breadcrumb trail                                                                                     |
| `home/`         | The home page's account summary, application cards, project list and the last 30 days' downloads, visits and storage     |                                                                                                                                 |
| `account/`      | The account page's profile, password, passkey and session sections, and the add, rename and remove passkey dialogs       | Passkey labels, which passkeys can be removed, and naming a session's device from its user agent                                |
| `audit/`        | The activity page's filter bar, table, entry dialog, reports and review actions                                          | Action labels, the filters synced to the URL, and entry and review helpers                                                      |
| `analytics/`    | The analytics page's filters, stat tiles, trend chart, ranked lists and its traffic, events and storage sections         | The range and site filters synced to the URL, totals and series from the responses, number and byte formats, and the chart axis |
| `session/`      | The idle and absolute timeout warnings                                                                                   | Session state, timeouts, activity tracking and the cross-tab channel                                                            |
| `step-up/`      | The password and passkey confirmation dialogs                                                                            | Confirmation before destructive actions, and retrying the refused call                                                          |
| `tool-history/` |                                                                                                                          | The per-user recent tools list shown in the navigation shelf                                                                    |
| `login/`        | The sign-in steps: password, password reset, passkey, start over, and the notice                                         |                                                                                                                                 |
| `renders/`      | `list/` (rows, menu, quick publish and delete dialogs, filters) and `editor/` (preview, fieldsets, publish confirmation) | Filters, tags, publish dates, preview and thumbnail making (`variants/`), and the editor's primitives (`editor/`)               |
| `shared/`       | The progress bar                                                                                                         | (the `lib/` root) dialogs, dates, redirects, request errors, password limits                                                    |

Where code goes:

- **Pages orchestrate.** A page reads top to bottom as data → state → handlers → layout. A concern whose state and handlers can't sit together moves into a `lib/` primitive; markup is extracted at natural sections (fieldsets, dialogs, forms, repeated blocks).
- **Placement follows use.** Used by one component, it stays in that file; by several files in one area, it goes in that area's folder; by more than one area, in the `lib/` root or `components/shared/`.
- **Naming.** Components are `PascalCase.tsx`; helpers and primitives are `kebab-case.ts`; folders are kebab-case. Specs sit beside their source as `<name>.spec.ts(x)`.
- **Requests.** On-demand calls use `createRequest` from `@sedaia/api/solid`, with their error text from `requestError` in `~/lib/request`.

Import from `src` through the `~` alias, and leave the `.ts` extension off relative imports. Each `lib/<area>/` folder has an `index.ts`, so imports read `~/lib/session`, not `~/lib/session/context`; specs import the file under test directly. `lib/renders/index.ts` doesn't re-export `variants/`: import it from `~/lib/renders/variants`, so the Web Worker launcher stays out of the render list's code.

### Routes

Every route is declared in `src/router.ts`, in one `createRouter` call. File names don't affect URLs; the tree does.

| Path                                    | Component                                    | Notes                                                                                                |
| --------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `/`                                     | `pages/public/Index.tsx`                     | Redirects to the dashboard, or to login without a session                                            |
| `/login`                                | `pages/public/Login.tsx`                     | Sign-in and account setup                                                                            |
| `/invite`                               | `pages/public/Invite.tsx`                    | Where an emailed invite link lands; account setup                                                    |
| `/privacy`                              | `pages/public/Privacy.tsx`                   | Privacy notice for account holders                                                                   |
| `/dashboard`                            | `layouts/Dashboard.tsx`                      | Signed-in layout; checks the session in `preload`                                                    |
| `/dashboard/`                           | `pages/private/Home.tsx`                     |                                                                                                      |
| `/dashboard/account`                    | `pages/private/Account.tsx`                  | The signed-in user's own account; linked from the ribbon                                             |
| `/dashboard/users`                      | `pages/private/Users.tsx`                    | Invite and manage accounts; sudoers and root only                                                    |
| `/dashboard/audit`                      | `pages/private/Audit.tsx`                    | Activity for users, Audit log for sudoers and root; `?entry=<id>` opens an entry                     |
| `/dashboard/analytics`                  | `pages/private/Analytics.tsx`                | Page traffic, events and storage for every role; `?range=` (7, 30, 90 or 365) and `site=` in the URL |
| `/dashboard/renders`                    | `pages/private/renders/RenderList.tsx`       |                                                                                                      |
| `/dashboard/renders/edit/:id`           | `pages/private/renders/RenderEditor.tsx`     | Edits a saved render                                                                                 |
| `/dashboard/renders/create`             | `pages/private/renders/RenderEditor.tsx`     | The same editor, for a new render                                                                    |
| `/dashboard/releases`                   | `pages/private/releases/ReleaseProjects.tsx` | The release projects                                                                                 |
| `/dashboard/releases/create`            | `pages/private/releases/ProjectSettings.tsx` | A new project                                                                                        |
| `/dashboard/releases/:project`          | `pages/private/releases/ReleaseList.tsx`     | The project's releases                                                                               |
| `/dashboard/releases/:project/edit/:id` | `pages/private/releases/ReleaseEditor.tsx`   | Edits a saved release                                                                                |
| `/dashboard/releases/:project/create`   | `pages/private/releases/ReleaseEditor.tsx`   | The same editor, for a new release                                                                   |
| `/dashboard/releases/:project/settings` | `pages/private/releases/ProjectSettings.tsx` | The project's settings                                                                               |
| `/dashboard/*404`                       | `pages/private/NotFound.tsx`                 | The panel's 404, see [Not-found pages](#not-found-pages)                                             |
| `*404`                                  | `pages/public/NotFound.tsx`                  | The generic 404                                                                                      |

To add a page:

1. Write the component in `src/pages/` (under `pages/private/` for a panel page, `pages/public/` otherwise), as a default export. Put its components in `src/components/<area>/`. It receives `RouteSectionProps` from `@solidjs/router`.
2. Add a route for it in `src/router.ts`, with `component: lazy(() => import('./pages/...'))` so its code loads only when it's needed. Panel pages go in the `/dashboard` route's `children`.
3. Put the route's `preload` and `info` on the route in `src/router.ts`, not in the page module. Importing from a page module would load it eagerly. Set `info.breadcrumb` to give the page a crumb in the ribbon's address bar.
4. Link to it through `paths` (`paths.dashboard.renders()`), which is typed from the tree; never hard-code a `/dashboard/...` string. Add it to `sections` in `src/lib/dashboard/navigation.ts` if it belongs in the navigation shelf.

Use `defineRoute` from `@solidjs/router` for a route with params, so `params` is typed inside its `component` and `preload`.

Every page that needs a signed-in user goes under `/dashboard`. The `Dashboard` layout route's `preload` calls `requireUser`, which redirects to `/login?redirect=<path>` without a session, before the page loads.

## Sessions

- The dashboard layout provides the session (`SessionContext`) and the recent tools (`ToolHistoryContext`) to every page under it.
- `SessionTimeout` warns before the idle or absolute deadline and sends the user to login when the session ends. Open tabs share new deadlines through a `BroadcastChannel`, so one tab doesn't warn about a session another is still using.
- Signing out in one tab signs out the others, and clears the recent tools for that user.
- Calls made after sign-in go through `guardSession`, so a 401 from the server ends the session here too.
- Destructive actions ask the user to confirm first (`src/lib/step-up`, with its dialogs in `src/components/step-up`): their password for minor ones, a passkey step-up for root-level ones. Any of the account's passkeys will do, synced or a security key. The ribbon shows how long an elevation lasts.
- The recent tools list is stored in `localStorage` under `sedaia-admin:tool-history:<username>`.

### The account page

`/dashboard/account`, opened from the display name in the ribbon, lets every signed-in user manage their own account through `/v2/admin/account`:

| Section  | What it does                                                                                       | Asks for                                     |
| -------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Profile  | Shows the username, role and creation date; changes the display name and the email address         | A password confirmation to change the email  |
| Password | Changes the password, signing out every other session and moving this one to a new cookie          | The current password, in the form            |
| Passkeys | Lists the passkeys with when each was added and last used; adds, renames and removes them          | A password confirmation to add or remove one |
| Sessions | Lists where the account is signed in, by browser, IP and activity; signs out one or all the others | Nothing: it only takes access away           |

Adding or removing a passkey asks for the passkey step-up, so a stolen session and password alone can't change an account's keys. Every role may use synced passkeys, the first one included. The API won't remove an account's last passkey; the page disables **Remove** with the reason in that case.

## Styles

`src/app.scss` is the only stylesheet. It loads each area folder in `src/styles/` once (`shared`, `login`, `dashboard`, `home`, `renders`, `releases`, `account`, `users`, `audit`, `analytics`, `session`), and `styles/shared` loads `@sedaia/ui`'s shared styles. Every partial scopes its rules with its own selectors, since all of them apply on every page.

- Each area folder's entry is its `_index.scss`, which `@use`s the area's partials. Never put a partial named after an area beside its folder (`styles/_renders.scss` next to `styles/renders/`): Vite resolves `styles/renders` to the folder's `_index.scss`, so that partial's styles would be dropped.
- Colour tokens for the panel live in the `:root` block of `src/styles/dashboard/_index.scss`, the chart series colours included. Those are the dataviz reference palette's dark steps, checked for colour-blind separation and contrast against the card surface; check again before changing them or the cards' colour.
- Transition timing and reduced-motion handling come from `@sedaia/ui`'s global styles. Don't set durations per component.
- Fonts are stored locally; images load from the CDN. Don't load assets from any other domain (the CSP blocks them in production anyway).

## Accounts

There is no sign-up. A sudoer or root invites people from the Users page (`/dashboard/users`), with a username, display name, email address and role (`user` or `sudoer`). The panel emails a link that works once and lasts 24 hours.

Opening the link and pressing **Set up your account** starts account setup, which has two mandatory steps:

1. Choose a password.
2. Register a passkey.

The account cannot be used for anything else until both steps are complete.

The Users page can also **Resend** an invite to an account that isn't set up, **Revoke** an open one, and **Disable** or **Enable** an account. Each of these, and inviting, asks for the passkey step-up. Nobody can disable root or their own account.

The API emails the account's address when its password changes, a passkey is added or removed, or its other sessions are signed out. Users change their own address on the account page, after a password confirmation. The new address gets a link to [`/confirm-email`](src/pages/public/ConfirmEmail.tsx) and takes over only once it is opened; the old address is told when the change is asked for and when it is confirmed. Accounts without an address, such as root, get nothing until they add one. Email never signs anyone in to a set-up account or recovers one. [`/privacy`](src/pages/public/Privacy.tsx) tells account holders what is stored; update it when that changes.

Locally, `wrangler dev` sends nothing: it logs each email and saves its text and HTML to local files, and prints their paths in the API's terminal. Open the invite's text file for the link.

### Local test account

For working on the sign-in flow against the local development database:

| Username       | Password   | Role     | Display name    | Email                     |
| -------------- | ---------- | -------- | --------------- | ------------------------- |
| `sakurasedaia` | `password` | `sudoer` | `Sakura Sedaia` | `email@sakura-sedaia.com` |

It exists only in the local database. Create or reset it from the repository root (see [database/README.md](../../database/README.md#local-development-database) for starting the database):

```sh
npx nx run database:dev-seed                   # normal sign-in: no password reset pending
node database/dev/seed-admin.mjs --temporary   # temporary password: starts account setup
```

Rerunning either one resets the password, clears any lockout and signs the account out everywhere; registered passkeys are kept. The script refuses any database that isn't on localhost.

After the password step, the panel shows the step the API returns:

- **Password reset**, after `--temporary`.
- **Passkey enrollment**, while the account has no passkey yet.
- **Passkey check** otherwise.

## Not-found pages

The panel has two 404 pages on purpose. Which one a visitor sees depends on where the path is, not on whether they are signed in:

| Path               | Page                             | Signed in                                    | Signed out     |
| ------------------ | -------------------------------- | -------------------------------------------- | -------------- |
| Under `/dashboard` | `src/pages/private/NotFound.tsx` | 404 inside the panel layout, with navigation | Login redirect |
| Anywhere else      | `src/pages/public/NotFound.tsx`  | Generic 404                                  | Generic 404    |

### Why signed-out visitors never see the panel's 404

If a signed-out visitor got a 404 for a missing page under `/dashboard` but a login redirect for a real one, comparing the two responses would show which pages exist. Anyone could probe for them without an account.

Instead, the dashboard layout checks the session before any page under it loads, the 404 included. So a signed-out visitor gets the same login redirect for every path under `/dashboard`, real or not, and learns nothing about which ones exist. Only a signed-in user, who can already see the panel, gets the 404 with navigation.

The repository is public, so the routes can be read from the source anyway. The concealment still matters: it keeps a live deployment from confirming what it serves, which version it runs, or whether a page exists there at all. Expose as little as possible.

When changing routes:

- Keep every panel page, and the panel's 404, in the `/dashboard` route's `children` in `src/router.ts`, so the session check runs first.
- Don't add a catch-all elsewhere that matches `/dashboard` paths.
- Keep the root 404 generic: no panel layout, no links into the panel, nothing that says this is an admin panel.

## Deployment

The panel is the Cloudflare Worker `sedaia-admin`, configured in `wrangler.jsonc` and served only from `admin.sedaia-designs.org`. CI deploys it when its `package.json` version is bumped (`docs/releasing.md`). To deploy it by hand, run this from the repository root, after the API (`npx nx run api-worker:deploy`), which it is bound to:

```sh
npx nx run @sedaia/sedaia-admin:deploy   # builds, tests, typechecks and lints first
```

- **Domain:** Wrangler creates the DNS record and certificate. Before the first deploy, delete the `admin` record that still points at Vercel, which would block it.
- **Files:** Cloudflare serves `dist/client`. Every page path without a file falls back to `index.html`, so the client router handles it. A missing file under `/assets/` answers 404 instead, so a page from an earlier deployment can't cache `index.html` as a script.
- **Worker:** `worker/index.ts` runs only for the `run_worker_first` paths. It passes `/v1` and `/v2` to the API and `/creations` to the CDN, without the session cookie, and sets their security headers.
- **Headers:** `public/_headers` sets them for the static files.
- Every page and static file sends a strict Content-Security-Policy, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex`; `Document.tsx` repeats the noindex rule as a meta tag. Hashed files under `/assets/` are cached for a year.
- The Content-Security-Policy allows three things beyond the panel's own files, the API and the CDN. Keep them if the hosting changes:
    - `'wasm-unsafe-eval'` in `script-src`, for the WebAssembly that makes a render's preview and thumbnail. It doesn't allow JavaScript `eval`.
    - `blob:` in `img-src`, for the preview of a picked image.
    - The Cloudflare account's R2 origin in `connect-src`, where release builds are uploaded. It must match the API's `R2_ACCOUNT_ID`. Don't widen it to `*.r2.cloudflarestorage.com`, which would allow uploads to anyone's account.
- The build is client-only. Passing `ssr: true` to the Solid plugin in `vite.config.ts` switches to streaming SSR, which needs a server runtime instead of static hosting.
