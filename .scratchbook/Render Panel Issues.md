# Render Panel: Issues to Fix

State as of 2026-11-30 (`feat/admin-panel-v1`, after `3ef8c74`). Every open item below was checked against the code on that date. The admin panel isn't deployed yet, so these are all work toward V1, not fixes to a live system. The full write-up, with fixes in more detail, is in `docs/plans/render-panel-issues.md`. Release steps (first deploy, bucket check) are in `Render Creation Pipeline.md`.

## Code and tests

20. **No save → publish → reload test.** There are specs for the picker, editable, tags, publish, filters and variants, but none for `lib/renders/editor/save.ts` or the whole flow.
21. **Variant generation in real browsers.** It has only been run in headless Chromium. Try picking, generating and Regenerate in the real editor in Chrome, Firefox and Safari.

## Not re-checked

- An expired session (401) can briefly show the page error before the redirect to login.
- The abandoned-create cron ignores renders that have an image but no variants.
- A damaged image with a valid header passes the upload check.

## Resolved

- ~~`position-anchor` lint warning.~~ `RenderActionsMenu.tsx` disables `solid/style-prop` for the menu's `style` line, saying why: `position-anchor` is valid CSS and the rule's property list predates anchor positioning.
- ~~An upload can race a publish.~~ After the `put`, `storeUpload` reads the render again. If it was published, moved by a reschedule or unschedule, or purged while the body streamed, the file is deleted from the folder it left (its CDN URL purged when it was a CDN key), the attempt is audited as `moved` (with `strayLeft` when the delete failed) and the answer is 409. A render deleted meanwhile keeps its folder, so the upload stands. A publish whose copy ran before the `put` and whose row save came after can still drop the new file with the rest of staging; the editor then shows the variant from before.
- ~~Failing renders can block the purge.~~ A failed removal sets `purge_failed_at` (in `016_admin_panel.sql`, left out of the `updated_at` trigger), and `listDueRenders` orders by `purge_failed_at NULLS FIRST, delete_after`: renders that never failed go first, then failed ones, longest since their last failure first, so 25 failing renders can't fill every batch.
- ~~Upload failures aren't audited.~~ `storeUpload` catches an R2 failure, audits `r2_error` with the key, variant and message, and answers 502. A throw from the database update after the file is stored (`markVariantsUpdated`) is audited as `db_error` and answers 500, after purging a published variant's URL. Any other throw in a render route that set up its audit goes through the router's `onError`, which records `failure` with `reason: 'internal'` and the message, then answers the usual 500.
- ~~The public catalog cache isn't purged.~~ `/v2/creations/*` carries `Cache-Tag: catalog-renders` (`publicCacheHeaders({ tag })`). `lib/cache-purge.ts` purges it through the zone's `purge_cache` API after a publish, either kind of reschedule, an unschedule, and an edit, delete, delete now or restore of a published or scheduled render. The cron purges it once a run, when a published render's files went. `/v1/creations` reads the legacy table, which the panel doesn't touch, so it isn't tagged. Needs `CF_ZONE_ID` and `CF_CACHE_PURGE_TOKEN` (Zone → Cache Purge on `sedaia-designs.org`) set as Worker secrets; without them nothing is purged and a warning is logged. After the first deploy, check `CF-Cache-Status` on a catalog response: a Worker's own response isn't stored in the zone cache unless something in front of it caches, in which case the tag purge is harmless and only the browser's 60 seconds remain.
- ~~Removed or replaced CDN images stay cached.~~ The same purge drops the CDN URL of each `creations/` key removed or overwritten: a delete now, a cron purge, a regenerated published variant, and the old folder of a cross-year reschedule or an unschedule. Staging keys are skipped. A failed purge never fails the change; it's audited as `catalog.cache.purge` (under `cron` for the cron) with the tags, keys and Cloudflare's error. There's no "Purge again" button yet.

- ~~A database error after the publish copy strands CDN files.~~ Publish, cross-year reschedule and unschedule catch a throw from the row save, remove the copies, audit `db_error` and answer 500.
- ~~"Today" is Postgres' `CURRENT_DATE`.~~ `catalog_today()` (in `016_admin_panel.sql`) gives today in `America/Chicago`. The public view, `reschedulePublish`'s guard, `currentDate()` and the catalog check in `migrations.mjs` use it. The admin panel's `today()` counts in the same zone (`PUBLISH_TIME_ZONE` in `lib/dates.ts`), whatever the browser's zone is.
- ~~Import nits.~~ The `.tsx` extensions are gone from the `PublishConfirmDialog` import and the `RenderEditor` lazy imports, and `RenderMetadataDialog` uses `import type`. `errorMessage` now comes from `@sedaia/api` everywhere, since it is framework-agnostic; `@sedaia/api/solid` is kept for `createRequest`.
- ~~Edit is offered on deleted renders.~~ The options menu says "View" for a deleted render, since the editor opens read-only for it.
- ~~Render list accessibility.~~ The `+` link is labelled "Create render", and the filter button reads "Filters". The options menu moves focus to its first item on opening, takes the arrow keys, Home and End, and closes on Tab; Escape and returning focus come from the native popover. The list carries ARIA table roles, with `aria-sort` on the sorted column's header.
- ~~Time-based state doesn't update.~~ `lib/clock.ts` has `now()` and `today()`, which re-run their computations each minute and when the tab becomes visible again. The list's `restorable()` and `scheduledForPublish()`, the editor's `restorable` and `pendingSchedule`, `publishState` and the date inputs' `min` read them.
- ~~The published thumbnail URL is built inline, with no version.~~ The list uses `publishedVariantUrl(basePath, variant, variantsUpdatedAt)`. `variants_updated_at` (in `016_admin_panel.sql`) is set by each variant upload and left out of the `updated_at` trigger, so a regenerate changes the URL without breaking an open editor's save.
- ~~**Unsaved-changes wording.** `UnsavedWarningDialog.tsx:20` reads "You have unsaved Changes", with a stray capital and no full stop.~~ Corrected the grammer
- ~~A scheduled render can't be rescheduled or unscheduled.~~ 8778b94 (API), 39e103a (editor). The CDN cache after a move is item 15.
- ~~A published render shows a disabled Schedule Publish checkbox.~~ `PublishingFieldset` hides it once the render is live.
- ~~No error boundary for the render pages.~~ 52bbaca. The 401 flash is under "Not re-checked".
- ~~The editor doesn't notice a deleted render.~~ 311d73d and 3ef8c74: Save, Publish, Unschedule, image changes and Regenerate are off while a render is deleted. The list's entry for them now says View.
- ~~Scheduling for today is treated as a schedule.~~ d1771da: a date of today publishes at once, and the button, note and dialog say so.
- ~~`publishProblem` doesn't clear.~~ 68f66a4: changing the schedule or date clears it.
- ~~The publish dialog keeps the previous error.~~ `createRequest` has a `reset()`, which the editor calls as the dialog opens.
- ~~No empty state in the render list.~~ f4b8443: the list filters before rendering, and `<For>`'s fallback shows a placeholder when nothing is left. It is one generic message for now, with no create link or Clear button.
- ~~The publish dialog ignores Hidden.~~ `PublishConfirmDialog` reads the saved `hidden` flag: for a hidden render, Publish, Schedule and Reschedule say its files go to the CDN but it stays out of the gallery.
- ~~Save is enabled on a new render with no image.~~ Save, Save & Exit and the unsaved-changes dialog's Save are off until a new render has an image, and its drop zone says one is needed before saving.
- ~~The alt text placeholder shows the saved name.~~ It now follows the typed name, as the API's fallback does.
- ~~The publish dialog borrows the sign-in dialog's styles.~~ The four render dialogs (the list's delete and publish, the editor's publish and unsaved-changes) use `confirm-dialog` from `styles/shared/_confirm-dialog.scss`. It and the session dialogs build on mixins in `styles/shared/_dialog.scss`.
- ~~`RenderList.tsx:45` has `value={42}` and a hard-coded history. Fix: derive it from the renders, or hide the card for now It is hidden.~~ Wrapped teh section in a `<Show>` Element, hiding it from the DOM while keeping the placeholder.