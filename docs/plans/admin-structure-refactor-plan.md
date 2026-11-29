# Admin app structure refactor

Plan for reorganising `apps/sedaia-admin/src` before V1 development continues. The goal is readability: anyone opening the app can tell where a file belongs from what it does. Behaviour does not change. Every phase passes `typecheck`, `test`, `lint` and `build` before it is committed.

## Target layout

```
src/
├── App.tsx, Document.tsx, router.ts, app.scss, vite-env.d.ts   (stay at the root: entry points and plugin conventions)
├── api/          API translation and communication
├── lib/          helpers pulled out of pages, layouts and components
│   ├── layouts/<layout>/   helpers shared by several parts of one layout
│   └── pages/<page>/       helpers shared by several parts of one page
├── pages/
│   ├── public/   routes anyone can reach
│   └── private/  routes behind the dashboard session
├── components/
│   ├── layouts/<layout>/
│   └── pages/<page>/
├── layouts/      route-group layouts (only Dashboard for now)
├── types/        types shared between a route, its components and its helpers
└── styles/       Sass partials (see open question 1)
```

### Rules

1. **Pages orchestrate.** A page loads data, owns the state its children share, and wires handlers to components. Markup sections and reusable logic move out.
2. **At most three components per file**, unless the file is a deliberate collection of tiny components (for example icon wrappers).
3. **500 lines of page logic is the ceiling.** Before a page reaches it, repeated patterns move into `lib/` primitives (`createX` functions) and markup sections into components.
4. **Placement is decided by who uses it:**
   - one component → stays in that component's file;
   - several parts of one page or layout → `lib/pages/<page>/` or `lib/layouts/<layout>/`;
   - more than one page or layout → `lib/` root.
   - The same rule decides `components/pages/<page>/` versus `components/layouts/<layout>/`. A component used across areas goes in `components/shared/`.
5. **Naming:** components are `PascalCase.tsx`; helpers and primitives are `kebab-case.ts`; tests sit beside their source as `<name>.spec.ts(x)`. Folders are kebab-case. This settles the current mix (`NavShelf.tsx` next to `progress-bar.tsx`, `tag-picker.tsx`, `metadata-modal.tsx`).
6. **`types/` holds shared types only.** Constants (`PASSWORD_MIN_LENGTH`, `MAX_HISTORY_LENGTH`) move to `lib/`. Types used by a single file stay in that file. Cross-app types stay in `@sedaia/types`.
7. **Routes come from `paths`.** Hard-coded `'/dashboard/...'` strings (in `NavShelf`, `Renders`, `ModifyRender`, `render-list-item`) use `paths` from `router.ts`.

Component folders are named after the page or layout, without `public/` or `private/`. Page names are unique, so `components/pages/renders/` is enough and imports stay short. Only `pages/` is split by access.

## File mapping

### Root

| Current                        | New                                               | Notes                                                    |
| ------------------------------ | ------------------------------------------------- | -------------------------------------------------------- |
| `dialog.ts` (+spec)            | `lib/dialog.ts`                                   |                                                          |
| `time/format.ts`, `time/get.ts`, `time/index.ts` | `lib/dates.ts`                  | Also takes `localDate` / `localDateTime` / its duplicate `localToday` from `render-list-item.tsx` |
| `session/redirect.ts` (+spec)  | `lib/redirect.ts`                                 | Used by the router, Login and the layout, so it's shared |
| `images/*`                     | `lib/pages/renders/variants/*`                    | Only the render editor makes variants                    |
| `types/password.ts`            | `lib/password.ts`                                 | Constants, not types                                     |
| `types/renders.ts`             | deleted                                           | `RenderImage` is unused and imports `@neondatabase/serverless`, which isn't a dependency |
| `types/tool-history.ts`        | `types/tool-history.ts` (type) + `lib/layouts/dashboard/tool-history/history.ts` (`MAX_HISTORY_LENGTH`) | |
| `types/route-info.ts`          | unchanged                                         |                                                          |

### `api/`

The folder already fits. One change: `api/renders.ts` (453 lines, 18 exports) becomes a folder like `auth/` and `login/`:

| New file                 | Holds                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `api/renders/queries.ts` | `listRenders`, `listRenderTags`, `getRender`, `getRenderFiles`                            |
| `api/renders/mutations.ts` | `patchRender`, `createRender`, `changeRenderImage`, `publishRender`, `deleteRender`, `restoreRender`, `RenderEdit`, `RenderCreate` |
| `api/renders/files.ts`   | `uploadRenderImage`, `uploadRenderVariant`, the private `upload`, `UploadProgress`, `downloadRenderImage`, `RENDER_IMAGE_TYPES` |
| `api/renders/urls.ts`    | `renderImageUrl`, `stagedVariantUrl` and their private helpers                            |
| `api/renders/error.ts`   | `renderErrorMessage` and its helpers (matches `auth/error.ts`, `login/error.ts`)          |
| `api/renders/index.ts`   | re-exports                                                                                |

`~/api` imports don't change.

### `layouts/`

| Current                | New                     | Notes |
| ---------------------- | ----------------------- | ----- |
| `layouts/Protected.tsx` | `layouts/Dashboard.tsx` | Named after its route group. The page ribbon markup moves to `components/layouts/dashboard/PageRibbon.tsx`; the layout keeps the session, tool history, sign-out and the providers |

### `lib/layouts/dashboard/`

| Current                       | New                                        |
| ----------------------------- | ------------------------------------------ |
| `session/activity.ts`, `channel.ts`, `context.ts`, `timing.ts` (+specs) | `lib/layouts/dashboard/session/` |
| `step-up/cancelled.ts`, `context.ts`, `gate.ts`, `retry.ts`, `index.ts` (+specs) | `lib/layouts/dashboard/step-up/` |
| `tool-history/context.ts`, `history.ts`, `index.ts` (+specs) | `lib/layouts/dashboard/tool-history/` |
| `components/crumbs.ts` (+spec) | `lib/layouts/dashboard/crumbs.ts`         |
| `NavShelf.tsx`: `sections`, `home`, `asGroup`, `isWithin`, nav types | `lib/layouts/dashboard/navigation.ts` (types to `types/navigation.ts` if `NavLink`/`NavGroup` share them) |

Pages under the dashboard may import from `lib/layouts/dashboard/` (the render list uses `StepUpContext`, pages use `useRecordTool`). That is a page depending on its own layout, which is expected.

### `components/layouts/dashboard/`

| Current                    | New                         | Notes |
| -------------------------- | --------------------------- | ----- |
| `components/Breadcrumbs.tsx` | `Breadcrumbs.tsx`         |       |
| `components/NavShelf.tsx` (4 components) | `NavShelf.tsx`, `NavLink.tsx` (with `ItemIcon`), `NavGroup.tsx` | Brings each file under the limit |
| new                        | `PageRibbon.tsx`            | From `Protected.tsx` |
| `session/SessionTimeout.tsx` | `SessionTimeout.tsx`      | Timer logic stays; its two dialogs can move to `SessionDialogs.tsx` if it grows |
| `step-up/StepUp.tsx`       | `StepUp.tsx`                |       |

### `pages/`

| Current                                  | New                                   | Route |
| ---------------------------------------- | ------------------------------------- | ----- |
| `pages/Index.tsx`                        | `pages/public/Index.tsx`              | `/` |
| `pages/Login.tsx`                        | `pages/public/Login.tsx`              | `/login` |
| `pages/NotFound.tsx`                     | `pages/public/NotFound.tsx`           | `*404` |
| `pages/dashboard/Home.tsx`               | `pages/private/Home.tsx`              | `/dashboard` |
| `pages/dashboard/NotFound.tsx`           | `pages/private/NotFound.tsx`          | `/dashboard/*404` |
| `pages/dashboard/Renders.tsx`            | `pages/private/renders/RenderList.tsx` | `/dashboard/renders` |
| `pages/dashboard/renders/ModifyRender.tsx` | `pages/private/renders/RenderEditor.tsx` | `/dashboard/renders/edit/:id`, `/create` |

`Index` is listed as public because it is reachable without a session and only redirects.

### Login: `components/pages/login/`

`Login.tsx` (359 lines) has four steps inlined in one `<Switch>`. Each step becomes a component taking its value signals, pending state, error text and submit handler as props:

- `PasswordStep.tsx`
- `PasswordResetStep.tsx`
- `PasskeyStep.tsx` (check and enroll differ only in text and labels, so one component with a `mode` prop; split if they diverge)
- `LoginNotice.tsx` (the restricted-area notice) with the shared `StartOver` form in the same file

The page keeps the step state, the four `createRequest`s, `signedIn` and the redirect. Expected size: about 130 lines.

### Render list: `components/pages/renders/list/`

| Current                                    | New |
| ------------------------------------------ | --- |
| `components/renders/filter-pane.tsx`       | `FilterPane.tsx` |
| `pages/dashboard/Renders.tsx`: `HistoryGraph`, `Polyline` | `HistoryGraph.tsx` (two components) |
| `components/renders/render-list-item.tsx` (400 lines) | `RenderListItem.tsx`, `RenderActionsMenu.tsx` (the popover), `PublishRenderDialog.tsx`, `DeleteRenderDialog.tsx` |
| `components/renders/render-filters.ts` (+spec) | `lib/pages/renders/filters.ts` |

Each dialog owns its own form state and calls back `onDone` so the row revalidates. `RenderListItem` keeps the row markup and decides which options to show.

### Render editor: `components/pages/renders/editor/`

`ModifyRender.tsx` is 1127 lines with five components. `RenderEditor` alone has about 380 lines of state and handlers and 490 of markup.

**Components**

| New file                    | From |
| --------------------------- | ---- |
| `ImagePreview.tsx`          | The `<figure>`: preview, drop overlay, file picker buttons, variant progress |
| `DetailsFieldset.tsx`       | The details fieldset: name, description, alt text, tags, mature/hidden |
| `PublishingFieldset.tsx`    | The publishing fieldset: schedule toggle, date, publish button |
| `PublishRenderDialog.tsx`   | The publish confirmation dialog |
| `VariantStatus.tsx`         | `VariantStatus` and `missingMessage` |
| `ResetButton.tsx`           | `ResetButton` |
| `TagPicker.tsx` (+spec)     | `components/renders/tag-picker.tsx` |
| `RenderMetadataDialog.tsx`  | `components/renders/edit/metadata-modal.tsx` (with `RenderFileDetails`; two components) |
| `components/shared/ProgressBar.tsx` | `components/progress-bar.tsx`. Generic, so `shared/` rather than `editor/` |

**Logic, in `lib/pages/renders/editor/`**

| New file              | Holds |
| --------------------- | ----- |
| `editable.ts`         | `createEditable` and `Editable` |
| `image-picker.ts`     | `createImagePicker()`: `image`, `imageError`, `dragging`, preview URL, pick counter, the variant job and its progress, `pickImage`, `clearImage`, the drag handlers and cleanup |
| `save.ts`             | `saveRender` as a plain function over its inputs, with `sendFiles`, `variantUploads`, `imageInfo` |
| `regenerate.ts`       | `regenerateVariants` and its progress weighting |
| `tags.ts` (+spec)     | `components/renders/tags.ts` |

**Shared with the render list, in `lib/pages/renders/`**

| New file      | Holds |
| ------------- | ----- |
| `publish.ts`  | `publishDateProblem(scheduled, date)`: the "no date" and "in the past" checks that the editor's `openPublish` and the list's `onPublishSubmit` each write separately |

`RenderEditor.tsx` then holds the route switch (`ModifyRender` → `EditRender` → editor body: three components), the field state, `submitChanges`, `openPublish` / `confirmPublish`, and the layout. Expected size: about 300 lines.

**Types, in `types/renders.ts`**: `PickedImage`, `RenderFields` (used by the page, `image-picker.ts` and `save.ts`).

## Repeated patterns to extract

| Pattern | Where | Replacement |
| ------- | ----- | ----------- |
| `const x = () => { const cause = r.error(); return cause === undefined ? undefined : errorMessage(cause); }` | 7 copies across `Login.tsx` and `ModifyRender.tsx` | `lib/request.ts`: `requestError(request)` returning the accessor |
| Manual `pending` / `error` signals with try/finally | `render-list-item.tsx` publish, restore and delete | `createRequest`, matching the rest of the app, inside the new dialog components |
| `localToday` / date formatting | `time/get.ts`, `render-list-item.tsx` (duplicate) | `lib/dates.ts` |
| Publish date validation | editor and list | `lib/pages/renders/publish.ts` |
| Hard-coded dashboard paths | 6 places | `paths` |

## Phases and commits

One commit per phase. Each must pass `npx nx run-many -t typecheck test lint build -p @sedaia/sedaia-admin` before it is committed.

1. **Move files only.** Use `git mv` so history follows the files, then update imports. No code changes besides imports, the `Protected` → `Dashboard` rename and the router's `lazy()` paths. Split into commits by area: `lib` + `types`, layouts and their components, pages and their components.
2. **Shared helpers:** `lib/request.ts`, `lib/dates.ts`, `lib/pages/renders/publish.ts`; replace the copies. Add specs for `requestError` and `publishDateProblem`.
3. **Split `api/renders.ts`** into its folder.
4. **Dashboard layout:** extract `PageRibbon`, split `NavShelf`, move nav config to `lib/layouts/dashboard/navigation.ts`, use `paths`.
5. **Login:** extract the step components.
6. **Render list:** extract `HistoryGraph`, split `RenderListItem` into menu and dialogs, move them to `createRequest`.
7. **Render editor:** extract the `lib` primitives first (`editable`, `image-picker`, `save`, `regenerate`), then the components. This phase is the largest and could be two commits, logic then markup.
8. **Docs:** update the README's project layout, routes table and component paths; update `styles/` if open question 1 says so.

Phases 2–8 depend on phase 1 but not on each other, except that 6 and 7 both use the phase 2 helpers.

## Testing

- The existing specs move with their sources and must keep passing unchanged (see the API tests policy: no edits to make them pass).
- New `lib` primitives get specs: `requestError`, `publishDateProblem`, `createEditable`, and `createImagePicker`'s pick, replace and clear behaviour, using the existing `@solidjs/testing-library` setup.
- After phases 4–7, a manual pass in the dev server: sign in through each step, open and close the nav shelf, filter and publish/delete/restore from the list, create a render, edit one, regenerate variants, publish.

## Open questions

1. **`styles/`** is not in your root list. Recommendation: keep it as the one non-TypeScript root folder, reorganised to mirror `components/` (`styles/layouts/dashboard/`, `styles/pages/renders/`, `styles/pages/login/`), with `app.scss` still the single entry. The alternative, a `.scss` beside each component, would mean many small imports and change how `app.scss` loads them.
2. **`components/shared/`** isn't in your description. It holds `ProgressBar` today. If you'd rather not have it, `ProgressBar` goes in `components/pages/renders/editor/` until something else uses it.
3. **Component folder depth:** this plan uses `components/pages/renders/editor/` without `private/`. If you want `components/` to mirror `pages/` exactly, it becomes `components/pages/private/renders/editor/`.
