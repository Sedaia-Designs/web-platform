5. ~~A scheduled render can't be rescheduled or unscheduled.~~ Resolved in 8778b94 (API) and 39e103a (editor). Until its date comes, a scheduled render can be rescheduled (`PATCH /renders/{id}/publish`; files move only when the year changes), published now, or unscheduled back to staging (`DELETE /renders/{id}/publish`). Once its date has come, its date and path stay fixed. Left over: after a move or unschedule, the CDN may keep serving cached copies of the old URLs for a while.
6. Small UX details:
   - On a new render, Save is enabled with no image and only says "Choose an image first." after you click. Disabling it, or hinting at the drop zone, would be clearer.
   - ~~A published render still shows a disabled, checked "Schedule Publish" checkbox. Hiding it there would read better.~~ Resolved: PublishingFieldset hides it once the render is live.
   - The publish dialog says "It goes public today" even when Hidden is ticked.
   - The alt text placeholder shows the saved name, not the name currently being typed.
   - The publish dialog borrows the session-dialog step-up-dialog classes from the sign-in dialogs, and its error line keeps the previous attempt's message. Unschedule now shares that dialog and its request, so a failed reschedule's message can show when Unschedule opens.
7. Code nits:
   - import PublishConfirmDialog from '…/PublishConfirmDialog.tsx' has an extension, unlike the other imports. router.ts's lazy imports of RenderEditor.tsx have one too.
   - RenderMetadataDialog.tsx imports RenderFile and RenderResponse without import type, and takes errorMessage from @sedaia/api where the rest of the editor uses @sedaia/api/solid.
   - The pieces have tests (picker, editable, tags, publish rules), but nothing tests the whole save → publish → reload flow, which is exactly where item 1 lives.
8. ~~No error boundary for the render pages.~~ Resolved in 52bbaca. The Dashboard layout wraps its pages in `<Errored>` with PageError: a 404 from the API reads as not found, anything else offers Try again, and opening another page clears it. The editor's tag suggestions fall back to none when they can't load. Left over: an expired session (401) can flash the error page before the redirect to login.
9. The editor doesn't notice a deleted render (being handled by Sakura). Only Regenerate checks `deleteAfter`; Save, Publish and Unschedule stay enabled and the API refuses them (`delete_after IS NULL` in sql.ts; the `deleteAfter !== null` checks in renders/index.ts). The list also still offers Edit on deleted renders.
10. Scheduling for today: with Schedule Publish ticked and today's date, `openPublish` picks `'schedule'`, so the dialog says "its schedule can change until then", but a render dated today is live at once and its date is fixed. QuickPublishDialog already treats today as a plain publish (`publishDate() > localToday()`).
11. `publishProblem` is only set when Publish is pressed, so "Choose a date to schedule the publish for." stays under the buttons after a date is picked or the box is unticked. Clear it when the schedule or date changes.
12. The render list has no empty state: with no renders, or none matching the filters, it shows only the header row. A "No renders match these filters" line with Clear would help.
13. Smaller points:
   - The Statistics card's HistoryGraph is a placeholder (`value={42}`, hard-coded history) in RenderList.tsx.
   - RenderListItem builds the CDN thumbnail URL inline (`/creations${basePath}thumbnail.webp`) instead of using a helper beside renderImageUrl/stagedVariantUrl, and with no version query a regenerated published thumbnail shows the cached copy.
   - `restorable()` and `scheduledForPublish()` read `Date.now()`/`localToday()` without tracking, so a row can keep offering Restore past its window until the list reloads (the API refuses it).
   - Accessibility: the `+` create link has no aria-label; the "Search" button opens filters; the options menu is `role="menu"` without arrow-key navigation; the list is a div grid with no table semantics, so its column headers aren't announced.
   - UnsavedWarningDialog reads "You have unsaved Changes" (stray capital, no full stop).
   - oxlint warns that `position-anchor` isn't a valid CSS property in RenderActionsMenu.tsx (it is; the rule is out of date).
