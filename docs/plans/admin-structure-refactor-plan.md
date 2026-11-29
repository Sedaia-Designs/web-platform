# Admin app structure refactor

Plan for reorganising `apps/sedaia-admin/src` before V1 development continues. The goal is readability: anyone opening the app can tell where a file belongs from what it is about, and no file is too large to follow.

Behaviour does not change, except where this plan says so. Every phase passes `typecheck`, `test`, `lint` and `build` before it is committed.

## Why

Most of the difficulty in reading the app comes from three things, in this order:

1. **Files that can't be read top to bottom.** `ModifyRender.tsx` (1127 lines, five components), `render-list-item.tsx` (400) and `Login.tsx` (359). In the editor, about 25 signals and variables for six separate concerns (fields, image picking, saving, regenerating, publishing, partial-save recovery) are declared together at the top, and the handlers for each come 100–300 lines later, interleaved. The size is a symptom; the interleaving is the problem.
2. **The same job done two ways.** Requests use `createRequest` in some places and hand-written `pending` / `error` signals in others. Errors go through `errorMessage` or `renderErrorMessage`. Links come from `paths` or from hard-coded strings.
3. **No single rule for folders.** `session/`, `step-up/` and `images/` group by feature, `components/` holds both helpers and components, and `types/` holds constants and an unused type.

Moving files fixes only the third. Splitting the large files (phases 5–7) and the shared helpers (phase 2) fix the first two, and they are where most of the gain is.

## Target layout

Six root folders, plus `styles/`. Below the root, every folder is named after an **area**: what the code is about. The same area name is used in every root folder, so all of the session code is under `session/` in `lib/`, `components/` and `styles/`.

```
src/
├── App.tsx  Document.tsx  router.ts  app.scss  vite-env.d.ts    entry points and plugin conventions
├── api/
│   ├── auth/  login/  session/  renders/
│   ├── step-up.ts  logout.ts  routes.ts  index.ts
├── layouts/
│   └── Dashboard.tsx
├── pages/
│   ├── public/     Index.tsx  Login.tsx  NotFound.tsx
│   └── private/    Home.tsx  NotFound.tsx  renders/RenderList.tsx  renders/RenderEditor.tsx
├── components/
│   ├── dashboard/  PageRibbon  NavShelf  NavLink  NavGroup  Breadcrumbs
│   ├── session/    SessionTimeout
│   ├── step-up/    StepUp
│   ├── login/      PasswordStep  PasswordResetStep  PasskeyStep  StartOver  LoginNotice
│   ├── renders/
│   │   ├── list/   RenderListItem  RenderActionsMenu  QuickPublishDialog  DeleteRenderDialog  FilterPane  HistoryGraph
│   │   └── editor/ ImagePreview  DetailsFieldset  PublishingFieldset  PublishConfirmDialog  VariantStatus  ResetButton  TagPicker  RenderMetadataDialog
│   └── shared/     ProgressBar
├── lib/
│   ├── dialog.ts  dates.ts  redirect.ts  request.ts  password.ts
│   ├── dashboard/     crumbs  navigation
│   ├── session/       activity  channel  context  timing
│   ├── step-up/       cancelled  context  gate  retry
│   ├── tool-history/  context  history
│   └── renders/       filters  tags  publish  variants/  editor/
├── types/          route-info  renders  tool-history  navigation
└── styles/         shared/  dashboard/  session/  login/  renders/
```

### What each root folder holds

| Folder        | Holds                                                                                                                                                                         |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api/`        | API translation and communication: typed calls to`/v2/admin`, their queries, request and response shapes, and error mapping                                                   |
| `lib/`        | Helpers and primitives (`createX` functions) taken out of pages, layouts and components. Area folders hold helpers for one area; the root holds helpers used by more than one |
| `pages/`      | Every route a user can navigate to.`public/` is reachable without a session; `private/` is behind the dashboard session                                                       |
| `components/` | Components, in a folder named after the page or layout they belong to.`shared/` holds components used by more than one area                                                   |
| `layouts/`    | Layouts for route groups and their children. Only the dashboard has one                                                                                                       |
| `types/`      | Types shared between a route, its components and its helpers                                                                                                                  |
| `styles/`     | Sass partials, in the same area folders as`components/`. `app.scss` stays the single entry                                                                                    |

### Rules

1. **Pages orchestrate, and read top to bottom as data → state → handlers → layout.** A page loads its data, declares the state its children share, defines the handlers that change it, then returns the layout that wires them to components.
2. **Extract a concern when its state and handlers can't sit together.** If a concern's state has to be declared in the state section and its handlers a long way below, among other concerns' handlers, it moves into a `lib/` primitive (`createX`) that keeps them side by side. The page then reads as one line per concern in its state section.
3. **Extract markup at natural sections:** fieldsets, dialogs, forms and repeated blocks. Never cut markup at an arbitrary point to shorten a file.
4. **At most three components per file**, unless the file is a deliberate collection of tiny components (for example icon wrappers).
5. **About 500 lines of page logic is a signal, not a limit.** Comments, props, markup density and the number of states all affect line count. A page past it is a prompt to check rules 1–3, and a page under it can still need them. A file is never split only to meet a number.
6. **Placement follows use:**
    - used by one component → stays in that component's file;
    - used by several files in one area → `lib/<area>/` or `components/<area>/`;
    - used by more than one area → the `lib/` root or `components/shared/`.
7. **Area names match across root folders.** A new area adds the same name to `components/`, `lib/` and `styles/` as needed.
8. **Naming:** components are `PascalCase.tsx`; helpers and primitives are `kebab-case.ts`; folders are kebab-case; tests sit beside their source as `<name>.spec.ts(x)`.
9. **Each `lib/<area>/` folder has an `index.ts`** that re-exports its public API, so imports read `~/lib/session`, not `~/lib/session/context`. Specs import the file under test directly.
10. **`types/` holds shared types only.** Constants go in `lib/`. A type used by one file stays in it. Types shared with other apps stay in `@sedaia/types`.
11. **Routes come from `paths`** in `router.ts`, never hard-coded `'/dashboard/...'` strings.
12. **One request pattern:** on-demand calls use `createRequest`, and their error text comes from `requestError` (phase 2).

## File mapping

### Root and `lib/`

| Current                                                                          | New                           | Notes                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dialog.ts` (+spec)                                                              | `lib/dialog.ts`               |                                                                                                                                                                                                                                                                  |
| `time/format.ts`, `time/get.ts`, `time/index.ts`                                 | `lib/dates.ts`                | Also takes`localDate`, `localDateTime` and the duplicate `localToday` from `render-list-item.tsx`                                                                                                                                                                |
| `session/redirect.ts` (+spec)                                                    | `lib/redirect.ts`             | Used by the router, Login and the layout                                                                                                                                                                                                                         |
| new                                                                              | `lib/request.ts`              | `requestError` (phase 2)                                                                                                                                                                                                                                         |
| `types/password.ts`                                                              | `lib/password.ts`             | Constants, not types                                                                                                                                                                                                                                             |
| `session/activity.ts`, `channel.ts`, `context.ts`, `timing.ts` (+specs)          | `lib/session/`                |                                                                                                                                                                                                                                                                  |
| `step-up/cancelled.ts`, `context.ts`, `gate.ts`, `retry.ts`, `index.ts` (+specs) | `lib/step-up/`                |                                                                                                                                                                                                                                                                  |
| `tool-history/context.ts`, `history.ts`, `index.ts` (+specs)                     | `lib/tool-history/`           | `MAX_HISTORY_LENGTH` moves into `history.ts`                                                                                                                                                                                                                     |
| `components/crumbs.ts` (+spec)                                                   | `lib/dashboard/crumbs.ts`     |                                                                                                                                                                                                                                                                  |
| `NavShelf.tsx`: `home`, `sections`, `asGroup`, `isWithin`                        | `lib/dashboard/navigation.ts` |                                                                                                                                                                                                                                                                  |
| `images/make-variants.ts`, `variant-worker.ts`, `variants.ts` (+spec)            | `lib/renders/variants/`       | The worker is loaded with`new URL('./variant-worker.ts', import.meta.url)`, so it stays beside `make-variants.ts`. `lib/renders/index.ts` doesn't re-export it: import from `~/lib/renders/variants`, so the worker launcher stays out of the render list's code |
| `components/renders/render-filters.ts` (+spec)                                   | `lib/renders/filters.ts`      |                                                                                                                                                                                                                                                                  |
| `components/renders/tags.ts` (+spec)                                             | `lib/renders/tags.ts`         |                                                                                                                                                                                                                                                                  |
| new                                                                              | `lib/renders/publish.ts`      | `publishDateProblem` (phase 2)                                                                                                                                                                                                                                   |
| new                                                                              | `lib/renders/editor/`         | Editor primitives (phase 7)                                                                                                                                                                                                                                      |

### `types/`

| Current                       | New                     | Notes                                                                                                                                                        |
| ----------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `types/route-info.ts`         | unchanged               |                                                                                                                                                              |
| `types/tool-history.ts`       | `types/tool-history.ts` | `ToolRecord` only                                                                                                                                            |
| `types/renders.ts`            | replaced                | `RenderImage` is unused and imports `@neondatabase/serverless`, which is not a dependency. The file is reused for `PickedImage` and `RenderFields` (phase 7) |
| `NavShelf.tsx` nav interfaces | `types/navigation.ts`   | Shared by`navigation.ts`, `NavShelf`, `NavLink` and `NavGroup`                                                                                               |

### `api/`

The folder already fits. `api/renders.ts` (453 lines, 18 exports) becomes a folder like `auth/` and `login/`:

| New file                   | Holds                                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `api/renders/queries.ts`   | `listRenders`, `listRenderTags`, `getRender`, `getRenderFiles`                                                                     |
| `api/renders/mutations.ts` | `patchRender`, `createRender`, `changeRenderImage`, `publishRender`, `deleteRender`, `restoreRender`, `RenderEdit`, `RenderCreate` |
| `api/renders/files.ts`     | `uploadRenderImage`, `uploadRenderVariant`, the private `upload`, `UploadProgress`, `downloadRenderImage`, `RENDER_IMAGE_TYPES`    |
| `api/renders/urls.ts`      | `renderImageUrl`, `stagedVariantUrl` and their private helpers                                                                     |
| `api/renders/error.ts`     | `renderErrorMessage` and its helpers                                                                                               |
| `api/renders/index.ts`     | Re-exports                                                                                                                         |

Imports from `~/api` don't change.

### `layouts/` and `components/dashboard/`, `session/`, `step-up/`

| Current                                     | New                                                                                  | Notes                                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `layouts/Protected.tsx`                     | `layouts/Dashboard.tsx`                                                              | Named after its route group. Keeps the session, tool history, sign-out and the providers         |
| `Protected.tsx` page ribbon markup          | `components/dashboard/PageRibbon.tsx`                                                | Takes the shelf state, elevation, display name and`onSignOut`                                    |
| `components/NavShelf.tsx` (four components) | `components/dashboard/NavShelf.tsx`, `NavLink.tsx` (with `ItemIcon`), `NavGroup.tsx` |                                                                                                  |
| `components/Breadcrumbs.tsx`                | `components/dashboard/Breadcrumbs.tsx`                                               |                                                                                                  |
| `session/SessionTimeout.tsx`                | `components/session/SessionTimeout.tsx`                                              |                                                                                                  |
| `step-up/StepUp.tsx`                        | `components/step-up/StepUp.tsx`                                                      | `StepUp` leaves `lib/step-up/index.ts`; the layout imports it from `~/components/step-up/StepUp` |
| `components/progress-bar.tsx`               | `components/shared/ProgressBar.tsx`                                                  |                                                                                                  |

### `pages/`

| Current                                    | New                                      | Route                                                      |
| ------------------------------------------ | ---------------------------------------- | ---------------------------------------------------------- |
| `pages/Index.tsx`                          | `pages/public/Index.tsx`                 | `/` (reachable without a session; only redirects)          |
| `pages/Login.tsx`                          | `pages/public/Login.tsx`                 | `/login`                                                   |
| `pages/NotFound.tsx`                       | `pages/public/NotFound.tsx`              | `*404`                                                     |
| `pages/dashboard/Home.tsx`                 | `pages/private/Home.tsx`                 | `/dashboard`                                               |
| `pages/dashboard/NotFound.tsx`             | `pages/private/NotFound.tsx`             | `/dashboard/*404`                                          |
| `pages/dashboard/Renders.tsx`              | `pages/private/renders/RenderList.tsx`   | `/dashboard/renders`                                       |
| `pages/dashboard/renders/ModifyRender.tsx` | `pages/private/renders/RenderEditor.tsx` | `/dashboard/renders/edit/:id`, `/dashboard/renders/create` |

### Login: `components/login/`

`Login.tsx` has four steps inlined in one `<Switch>`. Each becomes a component that takes its values, pending state, error text and submit handler as props:

| New file                | Holds                                                                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `PasswordStep.tsx`      | Username and password form                                                                                                               |
| `PasswordResetStep.tsx` | New and confirm password form                                                                                                            |
| `PasskeyStep.tsx`       | Passkey check and first enrollment: one component with a`mode` prop, since they differ only in text and labels. Split it if they diverge |
| `StartOver.tsx`         | The "Start over" form shared by the reset and passkey steps                                                                              |
| `LoginNotice.tsx`       | The restricted-area notice                                                                                                               |

The page keeps the step state, the four `createRequest`s, `signedIn` and the redirect: each step's request and submit handler are short enough to sit together, so no logic is extracted (rule 2). The forms are the natural markup sections (rule 3). The page reads: redirect and session check (data) → step, field and request state → submit handlers → the `<Switch>` of step components.

### Render list: `components/renders/list/`

| Current                                   | New                                                                                               |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `components/renders/filter-pane.tsx`      | `FilterPane.tsx`                                                                                  |
| `Renders.tsx`: `HistoryGraph`, `Polyline` | `HistoryGraph.tsx` (two components)                                                               |
| `components/renders/render-list-item.tsx` | `RenderListItem.tsx`, `RenderActionsMenu.tsx`, `QuickPublishDialog.tsx`, `DeleteRenderDialog.tsx` |

`RenderListItem` keeps the row markup and decides which menu options to show. Each dialog owns its form state and calls `onDone` so the row revalidates. `QuickPublishDialog` picks a date and publishes; it is named apart from the editor's `PublishConfirmDialog`, which only confirms a schedule set in the form.

### Render editor: `components/renders/editor/` and `lib/renders/editor/`

**Components**

| New file                   | From                                                                                                                                                                                                                                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ImagePreview.tsx`         | The`<figure>`: preview, drop overlay, picker buttons, variant and regenerate progress. Owns the state only the preview uses: `savedImageMissing` (resets when the render's `uploadTimestamp` changes), `hasImage` and the file input ref. Takes the picker, the render and `imageEditable` as props |
| `DetailsFieldset.tsx`      | Name, description, alt text, tags, mature and hidden                                                                                                                                                                                                                                                |
| `PublishingFieldset.tsx`   | Schedule toggle, date, publish button and problem message                                                                                                                                                                                                                                           |
| `PublishConfirmDialog.tsx` | The publish confirmation                                                                                                                                                                                                                                                                            |
| `VariantStatus.tsx`        | `VariantStatus` and `missingMessage`                                                                                                                                                                                                                                                                |
| `ResetButton.tsx`          | `ResetButton`                                                                                                                                                                                                                                                                                       |
| `TagPicker.tsx` (+spec)    | `components/renders/tag-picker.tsx`                                                                                                                                                                                                                                                                 |
| `RenderMetadataDialog.tsx` | `components/renders/edit/metadata-modal.tsx`, with `RenderFileDetails`                                                                                                                                                                                                                              |

**Primitives, in `lib/renders/editor/`**

| New file          | Holds                                                                        |
| ----------------- | ---------------------------------------------------------------------------- |
| `editable.ts`     | `createEditable` and `Editable`                                              |
| `image-picker.ts` | `createImagePicker(options)`: see its interface below                        |
| `save.ts`         | `createRenderSave(options)`: see its interface below. Also holds `imageInfo` |
| `regenerate.ts`   | `createRegenerate()`: see its interface below                                |
| `files.ts`        | `sendFiles` and `variantUploads`, used by both `save.ts` and `regenerate.ts` |
| `index.ts`        | Re-exports                                                                   |

**Primitive interfaces**

Each primitive is called once in the editor body, so its signals and its `onSettled` cleanup belong to the editor's owner, as they do today.

`createImagePicker(options)`

- **Options:**
    - `render: () => RenderResponse | undefined`: the picked image clears when its `uploadTimestamp` changes, as after a save uploads it.
    - `enabled: () => boolean`: whether drops are accepted. The page passes `() => imageEditable() && !save.request.pending()`.
    - `decode?: (file: File) => Promise<{ width: number; height: number }>`, defaulting to reading the size with `createImageBitmap`.
    - `makeVariants?`, defaulting to `makeVariants` from `lib/renders/variants`.
    - The last two let its specs run in jsdom, which has neither `createImageBitmap` nor `Worker`.
- **Owns:** the picked image, its error, dragging, the preview URL, the pick counter, the variant job, its progress and whether the variants are ready.
- **Returns:**
    - accessors `image`, `error`, `dragging`, `variantProgress`, `variantsReady`;
    - `variants(): Promise<RenderVariants> | undefined`, the current job's result, which saving waits for;
    - `pick(file)`, `clear()`, and `dragOver`, `dragLeave`, `drop` handlers for the preview.
- **Cleanup:** revokes the preview URL and cancels the job on dispose.

`createRenderSave(options)`

- **Options:** `render: () => RenderResponse | undefined` and `picker`, the image picker.
- **Owns:** `created`, the render a save that failed partway left behind (clears when the render's `updatedAt` changes), and the upload progress.
- **Returns:** `request`, a `createRequest` over the save (`run(fields, updatedAt)`, `pending`, `error`), and `uploadProgress`.
- The save itself keeps today's order: wait for the variants, create or patch the row, change the image, then upload the image and its variants.

`createRegenerate()`

- **Owns:** the regenerate job and its progress, with the existing 85/15 split between making and uploading.
- **Returns:** `request`, a `createRequest` over `regenerate(render)`, and `progress`.
- **Cleanup:** cancels the job on dispose.

**Why these are extracted**

Image picking, saving and regenerating each have state that only their own handlers use, and those handlers are long. Left in the page, their state would sit in the state section and their handlers 100–300 lines below, mixed in with the others (rule 2). Field state (`createEditable`, tags, schedule) and publishing stay in the page, because each concern's state and handlers fit side by side.

`RenderEditor.tsx` then holds the route switch (`RenderEditorPage` → `EditRender` → `RenderEditor`, the editor body: three components) and reads:

1. **Data:** the render, known tags.
2. **State:** one line per concern: the editables, tags, schedule, `createImagePicker()`, `createRenderSave()`, `createRegenerate()`, `createRequest(publishRender)`.
3. **Handlers:** `submitChanges`, `openPublish`, `confirmPublish`.
4. **Layout:** `ImagePreview`, the form with `DetailsFieldset` and `PublishingFieldset`, the actions, `PublishConfirmDialog`, `RenderMetadataDialog`.

**Props fallback:** `DetailsFieldset` and `PublishingFieldset` receive values, setters and handlers as props. If either needs more than about eight props, the editor state they share goes into an editor context in `lib/renders/editor/context.ts` instead of a long props interface.

### `styles/`

The partials move into the same area folders as `components/`:

| Current                                                             | New                                                                                                                                                                            |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `_shared.scss`                                                      | `shared/_base.scss`                                                                                                                                                            |
| `dashboard/_progress-bar.scss`                                      | `shared/_progress-bar.scss`                                                                                                                                                    |
| new                                                                 | `shared/_index.scss`: `@use`s `base` and `progress-bar`                                                                                                                        |
| `_login.scss`                                                       | `login/_index.scss`                                                                                                                                                            |
| `_session.scss`                                                     | `session/_index.scss`                                                                                                                                                          |
| `_dashboard.scss`                                                   | `dashboard/_index.scss`: keeps its `:root` variables and `@use`s only `layout`, `nav-shelf` and `not-found`. It stops loading the render, tag picker and progress bar partials |
| `dashboard/_layout.scss`, `_nav-shelf.scss`, `_not-found.scss`      | `dashboard/`                                                                                                                                                                   |
| `dashboard/_renders.scss`, `_render-list.scss`, `_filter-pane.scss` | `renders/list/`                                                                                                                                                                |
| `dashboard/_modify-render.scss`, `_tag-picker.scss`                 | `renders/editor/`, with `_modify-render.scss` renamed `_render-editor.scss` and its `#modify-render` selector `#render-editor`, matching the page                              |
| new                                                                 | `renders/list/_index.scss` and `renders/editor/_index.scss`, each `@use`ing its partials                                                                                       |
| new                                                                 | `renders/_index.scss`: `@use`s `list` and `editor`                                                                                                                             |
| `dashboard/_index.scss` (empty)                                     | deleted, replaced by the new`dashboard/_index.scss` above                                                                                                                      |

`app.scss` `@use`s each area once: `shared`, `login`, `session`, `dashboard`, `renders`. The order stays as today (shared first, then layouts, then components), so the cascade doesn't change. Compare the built CSS before and after phase 1: rule order may shift between areas, but no rule may be added or lost. Watch the existing trap noted in `app.scss`: Vite resolves a bare `styles/dashboard` to the folder's `_index.scss`, so each area folder's entry must be its `_index.scss`, with no same-named partial beside the folder.

## Shared helpers

| Pattern                                                                                                      | Where                                                     | Replacement                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `const x = () => { const cause = r.error(); return cause === undefined ? undefined : errorMessage(cause); }` | 7 copies in`Login.tsx` and `ModifyRender.tsx`             | `lib/request.ts`: `requestError(request, format = errorMessage)`, returning the accessor. The `format` argument lets the render list pass `renderErrorMessage` |
| Hand-written`pending` / `error` signals                                                                      | `render-list-item.tsx` publish, restore and delete        | `createRequest`, in the new dialog components (see phase 6)                                                                                                    |
| `localToday` and date formatting                                                                             | `time/`, `render-list-item.tsx`                           | `lib/dates.ts`                                                                                                                                                 |
| Publish date checks                                                                                          | Editor`openPublish`, list `onPublishSubmit`               | `lib/renders/publish.ts`: `publishDateProblem(scheduled, date)`                                                                                                |
| Hard-coded dashboard paths                                                                                   | `NavShelf`, `Renders`, `ModifyRender`, `render-list-item` | `paths`                                                                                                                                                        |

## Phases and commits

One commit per phase, or per listed step where a phase has several. Each must pass:

```sh
npx nx run-many -t typecheck test lint build -p @sedaia/sedaia-admin
```

Only 1 phase at a time, when complete give a short, 1 line prompt for a fresh agent to continue the next phase

### 0. Before starting (done)

Checked on 2026-11-28: `origin/feat/admin-panel` is fully merged into `feat/admin-panel-v1`, so phase 1 won't conflict with it.

### 1. Move files

`git mv` every file to its new place and update imports. No code changes besides imports, `index.ts` re-exports, the `Protected` → `Dashboard` rename, the router's `lazy()` paths and deleting `types/renders.ts` and the empty `dashboard/_index.scss`. Three commits:

1. `lib/` and `types/`
2. `layouts/` and `components/` (including `styles/`)
3. `pages/`

### 2. Shared helpers

Add `lib/request.ts`, `lib/dates.ts` and `lib/renders/publish.ts`, and replace the copies. Switch hard-coded paths to `paths`. Add specs for `requestError` and `publishDateProblem`.

### 3. Split `api/renders.ts`

Into the folder above.

### 4. Dashboard layout

Extract `PageRibbon`, split `NavShelf` into `NavShelf`, `NavLink` and `NavGroup`, and move the nav config to `lib/dashboard/navigation.ts` and its types to `types/navigation.ts`.

### 5. Login

Extract the step components.

### 6. Render list

Extract `HistoryGraph`, then split `RenderListItem` into its menu and dialogs using `createRequest`. The switch must keep today's behaviour:

- **Error text** keeps `renderErrorMessage`, which shows the API's own refusal text. Use `requestError(request, renderErrorMessage)`.
- **Double submits** are still ignored. `createRequest` treats a second run as replacing the first and would send a second request, so each submit handler returns early while `pending()` is true, as `if (deleting()) return` does today.
- **Cancelling step-up** still leaves the delete dialog open with no error. `createRequest` stores rejections in `error()` instead of throwing, so the delete dialog's error accessor returns `undefined` when `isStepUpCancelled(error())`.

### 7. Render editor

Two commits:

1. **Primitives:** `editable`, `image-picker`, `save`, `regenerate`, `files`, with specs for `createEditable` and `createImagePicker` (pick, replace by a later pick, refused type, unreadable file, clear, drop refused while disabled).
2. **Components:** the editor components, with the props fallback above if needed.

### 8. Docs

Update the README's project layout, routes table and paths, and the `app.scss` header comment.

Phases 2–8 depend on phase 1. Phases 6 and 7 also depend on phase 2. The others are independent of each other.

## Testing

- Existing specs move with their sources and keep passing. Only their import paths change; their assertions are not edited to make a phase pass.
- New specs: `requestError`, `publishDateProblem`, `createEditable`, `createImagePicker`.

## Out of scope

Found during planning and left for after the refactor, so that moves stay behaviour-neutral:

- `RenderListItem` reads `props.data` directly since [follow-up step 1](admin-refactor-followups.md), but still works out `scheduledForDeletion`, `restorable` and `unpublished` once when the row is created, so they and the menu options won't follow a changed `data` prop. Lint reports them as `solid(reactivity)` warnings.
- After phases 4–7, a manual pass in the dev server:
    - sign in through each step (password, reset, enroll, passkey) and start over from each;
    - open and close the nav shelf; check breadcrumbs and the elevation badge;
    - filter the render list, and publish, delete (with step-up, including cancelling it) and restore from it;
    - create a render, edit one, change and reset its image, regenerate its variants, and publish it.

## Decisions

Settled on 2026-11-28.

1. **`styles/`** is the one non-TypeScript root folder, using the same area folders as `components/`, with `app.scss` as the single entry.
2. **`components/shared/`** holds components used by more than one area. `ProgressBar` is the first.
3. **Area folders below the root.** `lib/` and `components/` are organised by area (`session/`, `renders/`, `dashboard/`), not split into `layouts/` and `pages/` first. Areas belong to a page (`login/`, `renders/`) or the dashboard layout (`dashboard/`, `session/`, `step-up/`). Only `pages/` is split by access, into `public/` and `private/`.
4. **Behaviour stays the same through the request-pattern switch.** Phase 6 keeps the API's own error text, ignores double submits, and keeps step-up cancellation silent.
