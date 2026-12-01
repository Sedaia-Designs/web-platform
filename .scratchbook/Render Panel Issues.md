# Render Panel: Issues to Fix

State as of 2026-11-30 (`feat/admin-panel-v1`, after `3ef8c74`). Every open item below was checked against the code on that date. The admin panel isn't deployed yet, so these are all work toward V1, not fixes to a live system. The full write-up, with fixes in more detail, is in `docs/plans/render-panel-issues.md`. Release steps (first deploy, bucket check) are in `Render Creation Pipeline.md`.

## Editor

1. **`publishProblem` doesn't clear.** It's set in `openPublish` and cleared only in `openUnschedule`, so "Choose a date to schedule the publish for." stays after a date is picked or the box is unticked. Fix: clear it when the schedule or date changes.
2. **The publish dialog keeps the previous error.** `createRequest` (`packages/api/src/solid/request.ts`) clears `error` only when a new run starts. A failed reschedule's message shows when Unschedule opens. Fix: give `createRequest` a `reset()` and call it when the dialog opens.
3. **The publish dialog ignores Hidden.** `PublishConfirmDialog` has no `hidden` prop, and always says the render goes public. Fix: when Hidden is ticked, say that its files go to the CDN but it stays out of the gallery.
4. **Save is enabled on a new render with no image.** `saveDisabled` checks only pending and deleted, and the click fails with "Choose an image first." (`save.ts:60`). Fix: disable Save until an image is picked, with a hint at the drop zone.
5. **The alt text placeholder shows the saved name.** `props.render?.displayName ?? name.value()` (`RenderEditor.tsx:390`). The API falls back to the name as saved, which will be the typed one. Fix: always use `name.value()`.
6. **The publish dialog borrows the sign-in dialog's styles.** It uses `session-dialog step-up-dialog`, `step-up-error` and `step-up-actions` from `styles/session/_index.scss`, as the list's delete dialog does. Fix: a shared confirmation-dialog class for all three.
7. **Unsaved-changes wording.** `UnsavedWarningDialog.tsx:20` reads "You have unsaved Changes", with a stray capital and no full stop.

## Render list

8. **No empty state.** With no renders, or none matching the filters, only the header row shows. Fix: "No renders yet" with a create link, or "No renders match these filters" with Clear.
9. **The Statistics graph is a placeholder.** `RenderList.tsx:45` has `value={42}` and a hard-coded history. Fix: derive it from the renders, or hide the card for now.
10. **The published thumbnail URL is built inline, with no version.** `RenderListItem.tsx:99` builds `/creations${basePath}thumbnail.webp`, so a regenerated published thumbnail shows the cached copy. Fix: a `publishedVariantUrl` helper beside `stagedVariantUrl`, versioned by something that changes on regenerate (`uploadTimestamp` may not).
11. **Time-based state doesn't update.** `restorable()` and `scheduledForPublish()` in `RenderListItem.tsx`, and `restorable` and `pendingSchedule` in the editor, read `Date.now()` or `localToday()` with nothing making them re-run. A row keeps offering Restore past its window until the list reloads, and the API refuses it. Fix: a shared `now` signal that ticks each minute.
12. **Accessibility:**
    - The `+` create link has no `aria-label`.
    - The "Search" button opens the filters; call it "Filters".
    - The options menu is `role="menu"` with no arrow-key, Escape or focus handling. Either add the keyboard pattern or drop the roles.
    - The list is a `div` grid with no table semantics, so its column headers aren't announced.
13. **Edit is offered on deleted renders.** Since 311d73d the editor blocks changes on them, so Edit now opens a read-only view. Decide whether to keep it, relabel it "View", or drop it.

## API

14. **The public catalog cache isn't purged.** Nothing in `apps/api-worker/src` purges, and catalog responses are cached at the CDN for 5 minutes with a 24-hour `stale-while-revalidate`. A hidden, edited or deleted render can stay public for up to a day. Fix: `Cache-Tag: catalog-renders`, purged after each publish, reschedule, unschedule, edit, delete, restore and cron purge. Blocks V1.
15. **"Today" is Postgres' `CURRENT_DATE`.** It's used in `currentDate()` (`sql.ts:325`), `reschedulePublish` (`sql.ts:405`) and the public view (`016_admin_panel.sql:294`), with no session time zone set (probably UTC; not queried). The editor and list use the browser's `localToday()`. On a US evening, scheduling for local today is refused, an immediate publish is stamped tomorrow, and the editor offers Reschedule or Unschedule after the API's date has passed. Fix: one fixed zone for all three places.
16. **A database error after the publish copy strands CDN files.** `publishRender` (`index.ts:1016`) isn't in a `try`. If it throws, the copies stay under `creations/<year>/renders/<slug>/` with no row, and nothing is audited. The same applies to cross-year reschedule and unschedule moves. Fix: catch the error, call `removeCopies`, audit `db_error`.
17. **Removed or replaced CDN images stay cached.** This follows a delete, a cron purge, a regenerated published variant, a cross-year reschedule or an unschedule. Fix: purge by URL alongside 14.
18. **Upload failures aren't audited.** `storeUpload`'s `ASSETS_BUCKET.put` (`index.ts:727`) isn't in a `try`, so an R2 failure is a bare 500 with no audit entry. Database errors elsewhere aren't audited either. Fix: audit `r2_error` and answer 502, or use a shared wrapper for unexpected throws.
19. **Failing renders can block the purge.** `listDueRenders` takes the 25 oldest due renders (`RENDER_PURGE_BATCH`). If 25 keep failing in R2, the rest are never reached. Fix: record attempts and order or skip by them.
20. **An upload can race a publish.** `storeUpload` picks staging or CDN from the render it read before streaming the body. A publish in between leaves a stray staged file for a published render. Fix: re-check `base_path` before or after the `put`.

## Code and tests

21. **Import nits:**
    - `RenderEditor.tsx:42` imports `PublishConfirmDialog.tsx` with its extension, and `router.ts:50` and `:63` lazy-import `RenderEditor.tsx` with one.
    - `RenderMetadataDialog.tsx` imports `RenderFile` and `RenderResponse` without `import type`.
    - `RenderMetadataDialog.tsx` takes `errorMessage` from `@sedaia/api`, where the editor uses `@sedaia/api/solid`. `api/renders/error.ts` and `pages/public/Index.tsx` use `@sedaia/api` too, so settle on one.
22. **`position-anchor` lint warning.** oxlint flags it at `RenderActionsMenu.tsx:40`. The property is valid and the rule is out of date. Fix: disable the rule for that line, with the reason.
23. **No save → publish → reload test.** There are specs for the picker, editable, tags, publish, filters and variants, but none for `lib/renders/editor/save.ts` or the whole flow.
24. **Variant generation in real browsers.** It has only been run in headless Chromium. Try picking, generating and Regenerate in the real editor in Chrome, Firefox and Safari.

## Not re-checked

- An expired session (401) can briefly show the page error before the redirect to login.
- The abandoned-create cron ignores renders that have an image but no variants.
- A damaged image with a valid header passes the upload check.

## Resolved

- ~~A scheduled render can't be rescheduled or unscheduled.~~ 8778b94 (API), 39e103a (editor). The CDN cache after a move is item 17.
- ~~A published render shows a disabled Schedule Publish checkbox.~~ `PublishingFieldset` hides it once the render is live.
- ~~No error boundary for the render pages.~~ 52bbaca. The 401 flash is under "Not re-checked".
- ~~The editor doesn't notice a deleted render.~~ 311d73d and 3ef8c74: Save, Publish, Unschedule, image changes and Regenerate are off while a render is deleted. The list's Edit is item 13.
- ~~Scheduling for today is treated as a schedule.~~ d1771da: a date of today publishes at once, and the button, note and dialog say so.
