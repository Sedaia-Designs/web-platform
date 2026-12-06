# Render Management Panel: Issues to Fix

State as of 2026-11-30, on `feat/admin-panel-v1` at `3ef8c74`. This brings together the open items from `.scratchbook/archive/Render Creation Pipeline.md` ("Before this version is complete") and `.scratchbook/Render Panel Issues.md` (formerly `Issues to fix.md`). Each one was checked against the code on that date. Items already resolved there, and pipeline items 3–5 and 9, aren't repeated.

The admin panel isn't deployed yet (V1), so none of these affect production. They are work toward the first release.

**Verified** means the code still behaves as described. **Unverifiable** means the code can't settle it, and it needs a manual check.

## Summary

| #   | Issue                                                           | Area   | Priority | Verified                  |
| --- | --------------------------------------------------------------- | ------ | -------- | ------------------------- |
| 1   | First deploy and real-panel run                                 | Ops    | Blocking | n/a                       |
| 2   | Confirm `ASSETS_BUCKET` is behind `assets.sedaia-designs.org`   | Ops    | Blocking | Unverifiable              |
| 3   | Public catalog cache isn't purged on change                     | API    | Blocking | Yes                       |
| 4   | Publish dates use Postgres' `CURRENT_DATE`                      | API    | High     | Yes (DB zone not queried) |
| 5   | Scheduling for today is treated as a schedule                   | Editor | High     | Yes                       |
| 6   | A database error after the publish copy strands CDN files       | API    | High     | Yes (new)                 |
| 7   | Removed or replaced CDN images stay cached                      | API    | Medium   | Yes                       |
| 8   | Upload and database failures aren't audited                     | API    | Medium   | Yes                       |
| 9   | Failing renders can block the purge                             | API    | Medium   | Yes                       |
| 10  | An upload can race a publish                                    | API    | Low      | Yes                       |
| 11  | `publishProblem` doesn't clear                                  | Editor | Medium   | Yes                       |
| 12  | Publish dialog keeps the previous error                         | Editor | Medium   | Yes                       |
| 13  | Publish dialog ignores Hidden                                   | Editor | Medium   | Yes                       |
| 14  | Save enabled on a new render with no image                      | Editor | Low      | Yes                       |
| 15  | Alt text placeholder shows the saved name                       | Editor | Low      | Yes                       |
| 16  | Publish dialog borrows the step-up classes                      | Editor | Low      | Yes                       |
| 17  | Render list has no empty state                                  | List   | Medium   | Yes                       |
| 18  | Statistics graph is a placeholder                               | List   | Medium   | Yes                       |
| 19  | Published thumbnail URL built inline, no version                | List   | Low      | Yes                       |
| 20  | Time-based row state doesn't update                             | List   | Low      | Yes                       |
| 21  | Accessibility gaps in the list                                  | List   | Medium   | Yes                       |
| 22  | Edit offered on deleted renders                                 | List   | Decide   | Yes                       |
| 23  | Code nits: import extensions, `import type`, `errorMessage`     | Code   | Low      | Yes                       |
| 24  | Unsaved-changes dialog wording                                  | Editor | Low      | Yes                       |
| 25  | `position-anchor` lint warning                                  | Code   | Low      | Yes                       |
| 26  | No end-to-end save → publish → reload test                      | Tests  | Medium   | Yes                       |
| 27  | Variant generation untested in the real editor, Safari, Firefox | Tests  | Medium   | Unverifiable              |

Suggested order: 5, 11, 12, 13 and 17 (small and visible), then 4 and 6, then 3 and 7 together, then 8–10, then the rest. Finish with 1, 2 and 27 at deployment.

## Blocking the first release

### 1. First deploy and real-panel run

Apply `database/016_admin_panel.sql` (the unreleased 016–024 migrations, combined) before the Worker that reads `delete_after` goes out. Deploy the admin app and the Worker. In the real panel, run create → upload → publish, then delete → restore → delete now. Locally, `wrangler dev` uses a simulated R2, so none of this has touched the real bucket yet.

### 2. Confirm the assets bucket

`wrangler.jsonc` binds `ASSETS_BUCKET` to `sedaia-web-platform-storage`. Confirm in the Cloudflare dashboard that this bucket serves `assets.sedaia-designs.org`, so `creations/<year>/renders/<slug>/…` appears at `/creations/<year>/renders/<slug>/…`.

### 3. The public catalog cache isn't purged on change

**Verified.** No admin route purges anything. There's no `Cache-Tag`, purge call or zone API use anywhere in `apps/api-worker/src`. `lib/cache-headers.ts` gives `/v1/creations/*` and `/v2/creations/*` a `CDN-Cache-Control` of 5 minutes with a 24-hour `stale-while-revalidate`. A render that is published, hidden, edited or deleted can be served stale on the public site for up to a day.

**Fix:** set `Cache-Tag: catalog-renders` on the catalog responses. Purge that tag after every successful render publish, reschedule, unschedule, edit (hidden, mature, name, alt, tags), delete, restore and cron purge. `catalog-admin-plan.md` already plans this. A purge failure should be logged and audited, but shouldn't fail the change that triggered it.

## API

### 4. Publish dates use Postgres' `CURRENT_DATE`

**Verified in code.** `currentDate()` (`apps/api-worker/src/v2/admin/renders/sql.ts:325`) answers `SELECT CURRENT_DATE`. The publish and reschedule routes compare against it (`index.ts:941`, `:1093`, `:1188`). So do `reschedulePublish` (`sql.ts:405`) and the public view (`database/016_admin_panel.sql:294`). Nothing sets a session time zone, so it's the database default, most likely UTC on Neon (not queried).

The editor checks dates against the browser's `localToday()` (`lib/dates.ts:13`), and the list does too (`RenderListItem.tsx:40`). On a US evening the two disagree:

- Scheduling for the local "today" passes the editor's check, then the API refuses it with "Choose a publish date on or after <tomorrow>".
- A plain publish is stamped with tomorrow's date. It still goes live at once, because the view compares in the same zone.
- The editor treats a render dated "tomorrow UTC" as still pending, so it offers Reschedule and Unschedule. The API refuses both once the UTC date arrives.

**Fix:** choose one zone for "today" (the admin's, for example `America/Chicago`) and use it in all three places: the routes, `reschedulePublish`'s guard and the public view (`CURRENT_DATE AT TIME ZONE …` or `(now() AT TIME ZONE '…')::date`). The editor can keep `localToday()` as a pre-check.

### 6. A database error after the publish copy strands CDN files (new)

**Verified.** In `POST /renders/{id}/publish`, the staged files are copied to the CDN folder, then `publishRender` saves the row (`index.ts:1016`). The copies are removed on a `conflict`, but `publishRender` isn't in a `try`. If the database query throws, the request ends in a 500, the copies stay under `creations/<year>/renders/<slug>/` with no row pointing at them, and nothing is audited. The same applies to the reschedule path that moves files between years.

**Fix:** wrap the row update in a `try`, call `removeCopies` on failure, audit `db_error` with the message, and answer 500. Do the same for the cross-year reschedule and unschedule moves.

### 7. Removed or replaced CDN images stay cached

**Verified.** Nothing purges image URLs. Cloudflare can keep serving the old file after any of these:

- a delete or cron purge
- a regenerated published preview or thumbnail (`PUT /renders/{id}/image/{variant}` on a published render)
- a reschedule that moves the folder to a new year
- an unschedule

**Fix:** purge by URL (`https://assets.sedaia-designs.org/creations<basePath><file>`) for each object removed or overwritten, alongside issue 3. Purge failures should be logged, not fatal.

### 8. Upload and database failures aren't audited

**Verified.** `storeUpload` (`index.ts:593`) audits each refusal it expects, but its `ASSETS_BUCKET.put` (`:727`) isn't in a `try`. An R2 failure there is a bare 500 with no audit entry. Database errors in publish (issue 6) and the other routes aren't audited either.

**Fix:** catch the `put` failure and audit `r2_error` with the key, variant and message, then answer 502. Consider a shared wrapper that records `failure` with `reason: 'internal'` for any unexpected throw in an audited route.

### 9. Failing renders can block the purge

**Verified.** `listDueRenders` (`sql.ts:214`) takes the oldest due renders, `ORDER BY delete_after LIMIT 25` (`RENDER_PURGE_BATCH`, `constants.ts:220`). A render whose R2 removal fails keeps its row and its `delete_after`. If 25 renders keep failing, every hourly run retries the same 25 and never reaches the rest.

**Fix:** record failed attempts (for example a `purge_attempts` count or a `purge_retry_after` column) and order or filter by it. Alternatively, keep going past the batch when an item fails.

### 10. An upload can race a publish

**Verified.** `storeUpload` decides between staging and the CDN from the `render` read at the start of the request (`index.ts:614`). It then streams the body, and only puts at the end (`:727`). If a publish lists and clears staging in that window, the upload lands in staging for a render that's already published. The stray file is only removed when the render is deleted. This is unlikely with one admin, but the panel is built for several.

**Fix:** re-read the render's `base_path` just before the `put`, or after it. If the render was published meanwhile, delete what was written and answer 409.

## Editor

### 5. Scheduling for today is treated as a schedule

**Verified.** In `openPublish` (`apps/sedaia-admin/src/pages/private/renders/RenderEditor.tsx:287–300`), a ticked Schedule Publish always picks `'schedule'` (or `'reschedule'`), whatever the date. The comment above it says "Going out today is a plain publish", but no date check follows. Ticking the box with today's date shows "Its files move to the CDN now, and its schedule can change until then". In fact the render goes live at once and its date is fixed. The button also reads "Schedule Publish".

`QuickPublishDialog` already handles this correctly with `publishDate() > localToday()`.

**Fix:** choose `'publish'` when `!scheduled() || publishDate() <= localToday()`. Match the button label, and send `null` as the date for a today publish.

### 11. `publishProblem` doesn't clear

**Verified.** `publishProblem` is set only in `openPublish` (`RenderEditor.tsx:290`) and cleared only in `openUnschedule` (`:305`). After a refused Publish, "Choose a date to schedule the publish for." stays under the buttons when a date is picked or the box is unticked.

**Fix:** clear it whenever `scheduled()` or `publishDate()` changes, or derive it as a memo that's shown only after the first attempt.

### 12. The publish dialog keeps the previous error

**Verified.** The dialog shows `requestError(publish)` (`RenderEditor.tsx:134`, `:500`). `createRequest` (`packages/api/src/solid/request.ts`) clears `error` only when a new run starts. Neither `openPublish` nor `openUnschedule` resets it. Cancelling a failed reschedule, then opening Unschedule, shows the reschedule's error in the new dialog.

**Fix:** add a `reset()` to `createRequest` (it would be useful elsewhere too) and call it when the dialog opens. Alternatively, keep a per-open error signal in the editor.

### 13. The publish dialog ignores Hidden

**Verified.** `PublishConfirmDialog` (`components/renders/editor/PublishConfirmDialog.tsx`) has no `hidden` prop, and always says "It goes public today" or "It goes public on …". A hidden render gets a base path and CDN files, but the public catalog leaves it out.

**Fix:** pass `hidden`. When it's set, say that the files go to the CDN and the render stays out of the public gallery until Hidden is cleared.

### 14. Save is enabled on a new render with no image

**Verified.** `saveDisabled` (`RenderEditor.tsx:142`) only checks pending and deleted. With no image picked, Save is clickable and only then fails with "Choose an image first." (`lib/renders/editor/save.ts:60`).

**Fix:** disable Save while creating with no picked image, and describe why with `aria-describedby` pointing at a hint by the drop zone. Alternatively, keep it enabled and focus or highlight the drop zone on click.

### 15. The alt text placeholder shows the saved name

**Verified.** `altPlaceholder={props.render?.displayName ?? name.value()}` (`RenderEditor.tsx:390`) uses the typed name only for a new render. After a rename, the placeholder shows the old name, but the API falls back to the name as saved, which will be the new one.

**Fix:** use `name.value()` always.

### 16. The publish dialog borrows the step-up classes

**Verified.** `PublishConfirmDialog` uses `session-dialog step-up-dialog`, `step-up-error` and `step-up-actions`, which are styled for the sign-in step-up in `styles/session/_index.scss:37`. The list's delete dialog does the same, and that file says so (`:64`).

**Fix:** move the shared look into a neutral confirmation-dialog class (for example `confirm-dialog`) used by the step-up, delete and publish dialogs.

### 24. Unsaved-changes dialog wording

**Verified.** `UnsavedWarningDialog.tsx:20` reads "Are you sure you want to leave? You have unsaved Changes". It has a stray capital and no full stop.

**Fix:** "You have unsaved changes. Are you sure you want to leave?"

## Render list

### 17. No empty state

**Verified.** `RenderList.tsx` renders the header row, then `<For>` with a `<Show>` per row. When there are no renders, or none match the filters, only the header shows.

**Fix:** when there are no renders, show "No renders yet" with a link to create one. When filters hide all of them, show "No renders match these filters" with a Clear button (`setFilters(NO_FILTERS)`).

### 18. The Statistics graph is a placeholder

**Verified.** `RenderList.tsx:43–47` passes `value={42}` and a hard-coded `valueHistory`.

**Fix:** derive the total and history from `renders()`, for example published renders counted per month by `publishDate`. Alternatively, hide the card until there's real data for it.

### 19. The published thumbnail URL is built inline, with no version

**Verified.** `RenderListItem.tsx:99` builds `` `/creations${basePath}thumbnail.webp` `` inline. Unpublished rows use `stagedVariantUrl(id, 'thumbnail', uploadTimestamp)` from `api/renders/urls.ts`. The published URL carries no version query, so a regenerated published thumbnail shows the cached copy. `uploadTimestamp` may not change on a regenerate, so check what version value would change.

**Fix:** add a `publishedVariantUrl(render, variant, version?)` beside `renderImageUrl` and `stagedVariantUrl`, versioned by a timestamp that changes when the variant is replaced.

### 20. Time-based row state doesn't update

**Verified.** `restorable()` uses `Date.now()` and `scheduledForPublish()` uses `localToday()` (`RenderListItem.tsx:34–40`). The editor's `restorable` and `pendingSchedule` do the same (`RenderEditor.tsx:84`, `:141`). Nothing makes them re-run, so a row keeps offering Restore past its window, and a scheduled render keeps its flag after its date, until the list reloads. The API refuses the stale actions.

**Fix:** add a shared `now` signal that ticks each minute (or a timer set for the next relevant moment), and read it in these functions.

### 21. Accessibility gaps

**Verified**, all in `RenderList.tsx` and `RenderActionsMenu.tsx`:

- The `+` create link has no `aria-label`, so it's announced as "plus".
- The "Search" button opens the filter pane, not a search. Rename it "Filters".
- The options menu is `role="menu"` with `menuitem`s, but has no arrow-key, Home/End or Escape handling, and doesn't move focus. Either add the keyboard pattern, or drop the menu roles and leave it a plain list of buttons.
- The list is a `div` grid, so its column headers aren't announced. Use `role="table"`, `row`, `columnheader` and `cell`, or a real `<table>` with grid CSS.

### 22. Edit offered on deleted renders

**Verified.** `RenderListItem`'s `options()` always includes Edit. Since 311d73d the editor blocks Save, Publish and image changes for a deleted render, so Edit now works as a read-only view.

**Decide:** keep it as is, relabel it "View" while scheduled for deletion, or drop it.

## Code

### 23. Import nits

**Verified:**

- `RenderEditor.tsx:42` imports `PublishConfirmDialog.tsx` with its extension. `router.ts:50` and `:63` lazy-import `RenderEditor.tsx` with one too. Every other import omits it.
- `RenderMetadataDialog.tsx:4` imports `RenderFile` and `RenderResponse` without `import type`.
- `RenderMetadataDialog.tsx:2` takes `errorMessage` from `@sedaia/api`, where the editor's other files use `@sedaia/api/solid`. `api/renders/error.ts` and `pages/public/Index.tsx` also use `@sedaia/api`, so settle on one entry point for the app.

### 25. `position-anchor` lint warning

**Verified.** `nx run sedaia-admin:lint` reports `solid(style-prop): position-anchor is not a valid CSS property` at `RenderActionsMenu.tsx:40`. The property is valid; the rule's list is out of date.

**Fix:** add an inline `oxlint-disable-next-line solid/style-prop` with a short reason, or set the property through a CSS custom property or a class.

## Tests

### 26. No end-to-end save → publish → reload test

**Verified.** The admin specs cover the pieces: `image-picker`, `editable`, `tags`, `publish`, `filters` and `variants`. Nothing covers `lib/renders/editor/save.ts`, or the whole create → upload → publish → revalidate flow. The API side is well covered (`renders.test.ts`).

**Fix:** add a `save.spec.ts` with the API mocked, covering create with variants, an image change, and a failed upload. Add one flow test that saves, publishes and reloads the editor state.

### 27. Variant generation in real browsers

**Unverifiable from code.** The Web Worker (jSquash) was only checked in headless Chromium. Try image picking, variant generation and Regenerate Preview & Thumbnail in the real editor in Chrome, Firefox and macOS Safari, with a 4K AVIF and a PNG.

## Smaller leftovers (not re-checked)

These come from the scratchbook notes and weren't part of this check:

- An expired session (401) can briefly show the page error before the redirect to login.
- The abandoned-create cron only checks for the original image, so a render with an image but no variants is never cleaned up automatically.
- A damaged image with a valid header passes the upload check and would go live.
- Check whether the `database/dev/creation_renders_seed.py` output has been applied, so the existing renders are in `creation_renders`.
- Moving the business and portfolio sites to `/v2` waits until after the panel is published.
