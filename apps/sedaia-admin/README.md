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

| Path               | Page                                            | Signed in                                    | Signed out     |
| ------------------ | ----------------------------------------------- | -------------------------------------------- | -------------- |
| Under `/dashboard` | `src/routes/(protected)/dashboard/[...404].tsx` | 404 inside the panel layout, with navigation | Login redirect |
| Anywhere else      | `src/routes/[...404].tsx`                       | Generic 404                                  | Generic 404    |

### Why signed-out visitors never see the panel's 404

If a signed-out visitor got a 404 for a missing page under `/dashboard` but a login redirect for a real one, comparing the two responses would show which pages exist. Anyone could probe for them without an account.

Instead, the protected layout checks the session before any page under it loads, the 404 included. So a signed-out visitor gets the same login redirect for every path under `/dashboard`, real or not, and learns nothing about which ones exist. Only a signed-in user, who can already see the panel, gets the 404 with navigation.

The repository is public, so the routes can be read from the source anyway. The concealment still matters: it keeps a live deployment from confirming what it serves, which version it runs, or whether a page exists there at all. Expose as little as possible.

When changing routes:

- Keep every panel page, and the panel's 404, inside the `(protected)` group, so the session check runs first.
- Don't add a catch-all elsewhere that matches `/dashboard` paths.
- Keep the root 404 generic: no panel layout, no links into the panel, nothing that says this is an admin panel.

## Solid `with-sass` template

This is `basic` plus [Sass](https://sass-lang.com) — same routes, same demo, same tests; `src/App.css` becomes `src/styles/dashboard.scss`, re-expressed with variables and nesting. The diff against `basic` is the documentation of what Sass changes.

**Deployment contract** (inherited from `basic`): zero server dependencies — `vite build` emits a purely static site; deploy `dist/client` anywhere. No server, no `start` script: Node hosts that run `npm start` after building (Firebase App Hosting, most buildpacks) need either the platform's static product or the SSR flip — see `basic`'s README.

## How Sass fits this stack

- Vite compiles `.scss` files natively once the `sass` package is installed — there is no plugin and no config; the delta is one devDependency and the file extension.
- `src/styles/dashboard.scss` stays imported by `src/App.tsx`, so it flows into the prerendered document shell exactly like any app CSS; nothing about the turnkey setup changes. Everything Sass compiles to plain CSS at build time and ships zero runtime.
- Scoped styles work the same way: name a file `*.module.scss` and import it for CSS-modules class objects.
- If an `.scss` import fails, the `sass` package is missing — Vite names the fix in its error.

Everything else — file-system routing, data loading, testing, the one-boolean `ssr: true` flip — is `basic`; see its README.

## Usage

Those templates dependencies are maintained via [pnpm](https://pnpm.io) via `pnpm up -Lri`.

This is the reason you see a `pnpm-lock.yaml`. That being said, any package manager will work. This file can be safely be removed once you clone a template.

```bash
$ npm install # or pnpm install or yarn install
```

### Learn more on the [Solid Website](https://solidjs.com) and come chat with us on our [Discord](https://discord.com/invite/solidjs)

## Available Scripts

In the project directory, you can run:

### `npm run dev`

Runs the app in the development mode.<br>
Open [http://localhost:3004](http://localhost:3004) to view it in the browser.

The page will reload if you make edits.<br>

### `npm run build`

Builds the static production site to `dist/client`, routes code-split.

### `npm run serve`

Serves the production build locally.

### `npm test`

Runs the test suite.

## Deployment

Deploy the `dist/client` folder to any static host provider (netlify, surge, now, etc.)

## This project was created with the [Solid CLI](https://github.com/solidjs-community/solid-cli)
