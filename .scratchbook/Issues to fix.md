5. ~~A scheduled render can't be rescheduled or unscheduled.~~ Resolved in 8778b94 (API) and 39e103a (editor). Until its date comes, a scheduled render can be rescheduled (`PATCH /renders/{id}/publish`; files move only when the year changes), published now, or unscheduled back to staging (`DELETE /renders/{id}/publish`). Once its date has come, its date and path stay fixed. Left over: after a move or unschedule, the CDN may keep serving cached copies of the old URLs for a while.
6. Small UX details:
   - On a new render, Save is enabled with no image and only says "Choose an image first." after you click. Disabling it, or hinting at the drop zone, would be clearer.
   - A published render still shows a disabled, checked "Schedule Publish" checkbox. Hiding it there would read better.
   - The publish dialog says "It goes public today" even when Hidden is ticked.
   - The alt text placeholder shows the saved name, not the name currently being typed.
   - The publish dialog borrows the session-dialog step-up-dialog classes from the sign-in dialogs, and its error line keeps the previous attempt's message. Unschedule now shares that dialog and its request, so a failed reschedule's message can show when Unschedule opens.
7. Code nits:
   - import PublishConfirmDialog from '…/PublishConfirmDialog.tsx' has an extension, unlike the other imports.
   - RenderMetadataDialog.tsx imports RenderFile and RenderResponse without import type, and takes errorMessage from @sedaia/api where the rest of the editor uses @sedaia/api/solid.
   - The pieces have tests (picker, editable, tags, publish rules), but nothing tests the whole save → publish → reload flow, which is exactly where item 1 lives.