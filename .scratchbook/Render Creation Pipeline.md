# Render Creation Pipeline: What's Left

State as of 2026-11-28. Done so far: creating a render from the editor (`POST /v2/admin/renders`), streaming its one image into R2 staging (`PUT /renders/{id}/image`), making and staging its preview and thumbnail in the browser (`PUT /renders/{id}/image/{preview|thumbnail}`), showing any staged file (`GET /renders/{id}/image` and `GET /renders/{id}/image/{preview|thumbnail}`), and publishing on demand, either today or on a scheduled date (`POST /renders/{id}/publish`). Saving never publishes.

The render list now shows unpublished renders too: their thumbnail comes from staging through the admin API instead of the CDN, and their row has an orange background (`data-unfinished`). A full create → upload → publish run in the real editor is being verified as of 2026-11-28.

Each row's options menu depends on the render's state:

| State | Options |
|---|---|
| Unpublished | Edit · Publish · Delete |
| Published or scheduled | Edit · Delete |
| Scheduled for deletion | Edit · Restore · Delete now |
| Deletion time passed, waiting for the cron | Edit · Delete now |

Publish from the list opens a date dialog (today publishes now, a later date schedules), using the same `POST /renders/{id}/publish` as the editor.

## 1. Preview and thumbnail generation

Done in the browser, not by Cloudflare: Images can't read AVIF below Enterprise, and most renders are AVIF.

- Picking an image in the editor starts a Web Worker (`apps/sedaia-admin/src/images/`) that makes `preview.webp` (fits 1920 × 1080, q82) and `thumbnail.webp` (fits 320 × 320, q72) with jSquash. It uses Lanczos resizing, WebP effort 6 and Pillow's rounding, so the files match the legacy `web-optimizer` script's. A progress bar under the picker shows each step.
- Save waits for them, creates the render, then uploads all three with a byte-level progress bar. `PUT /renders/{id}/image/{preview|thumbnail}` stages them beside the image.
- Publish refuses (409) until the image, preview and thumbnail are all staged, so nothing can be stranded in staging.
- Checked in headless Chromium against a 4K AVIF and PNG: about 0.8 s, output sizes within a few bytes of Pillow's. Not yet tried in the real editor, or in Safari or Firefox.
- Staged previews and thumbnails can be read back with `GET /renders/{id}/image/{preview|thumbnail}` (404 once published or before upload). The render list uses the staged thumbnail for unpublished renders.
- If the preview and thumbnail fail to upload and you leave the page, the render can't get them, because the edit page has no image picker (section 3).

## 2. Deleting and cleaning up

Built, not yet deployed. Needs `016_admin_panel.sql` (the unreleased 016–024 migrations, combined) applied before the Worker that reads `delete_after` goes out.

- Deleting a render (`DELETE /renders/{id}`) no longer removes it. It sets `delete_after` to a day from now while unpublished, or 7 days once published (`RENDER_DELETE_GRACE`). The public catalog view hides it at once.
- Until then `POST /renders/{id}/restore` clears the flag. While it's set, edits, uploads and publishing answer 409.
- Deleting a render that's already scheduled ("Delete now" in the list, same slug and password confirmation) makes it due at once and removes its files and row in the request, answering 204. If R2 fails it answers 502, and the row stays due for the cron trigger; it can't be restored either way. Audited as `render.delete` with `immediate: true`.
- An hourly cron trigger (`0 * * * *`, `src/v2/admin/renders/cleanup.ts`) removes each due render's staging folder and CDN folder from R2, then its row. If R2 fails, the row stays and the next run tries again. Each run is audited as `render.purge` under the username `cron`.
- The same run schedules abandoned creates for deletion: unpublished renders unchanged for a day with no image in staging. They get the usual one-day grace, so they show red and can be restored first. Restoring one gives it another day before it's rescheduled.
- In the admin list, deleted renders have a red background (orange is unpublished) and a hover title with the removal time.
- Deleting from R2 doesn't purge Cloudflare's cache, so a removed published image can stay reachable at its CDN URL until the cache expires.
- Try it locally with `wrangler dev --test-scheduled`, then open `/__scheduled?cron=0+*+*+*+*`.

## 3. Editing after the first save

- Once a render is saved, the edit page has no image picker. That holds even while it's unpublished, though the API accepts a new upload then.
- The image type and dimensions are fixed by the first image picked: `original_image` is named for its type, and its width and height are stored at create.
- The slug comes from the display name at creation and doesn't follow later renames before publishing.

## 4. After publishing

- There's no unpublish route, and no way to change a scheduled date. Fixing a mistake means deleting the render (restorable for 7 days).
- Scheduled renders' files are reachable on the CDN by URL before their date, because the move happens when you schedule (the schema requires `base_path` whenever there's a `publish_date`). The public catalog view still hides them until the date.
- "Today" is Postgres' `CURRENT_DATE`, probably UTC. On a US evening, scheduling for your local today can be refused as being in the past, and an immediate publish may be stamped with tomorrow's date.

## 5. The public side

Migration Plan steps 3–4 in `Render Editor.md`.

- There's no `GET /v2/creations/renders` reading `creation_render_catalog` yet.
- The business site still reads `/v1`, so renders published through the editor won't appear on the site until it moves over.
- Until that cutover, new renders would have to be added to the legacy `project_renders` table as well, or that stops once the seed is applied. Check whether the output of `database/dev/creation_renders_seed.py` has been applied.

## 6. Infrastructure

- `ASSETS_BUCKET` → `sedaia-web-platform-storage` is in `wrangler.jsonc`. Check that this is really the bucket behind `assets.sedaia-designs.org`. If it is, objects stored as `creations/<year>/renders/<slug>/…` appear at `/creations/<year>/renders/<slug>/…`.
- Local `wrangler dev` uses a simulated R2, so images published locally never reach the CDN. With `LOCAL_ASSETS=true` in `apps/api-worker/.env`, the local Worker serves `/creations/*` from the simulated bucket and falls back to the CDN for anything it lacks (`src/lib/local-assets.ts`); the admin's Vite `/creations/` proxy points at it. Production is unchanged: `vercel.json` still rewrites `/creations/` to the CDN, and without the flag the route doesn't exist.

## Suggested order

1. ~~Preview and thumbnail generation~~ (done, section 1). Try create → upload → publish in the real editor.
2. The public `/v2` route and the business site cutover (section 5). This decides when any of this reaches the public site.
3. ~~Staging cleanup and abandoned creates~~ (built, section 2). Apply migration 016, deploy, and try a delete → restore → delete now in the real panel.
4. Image replacement before publishing, unpublish and rescheduling (sections 3–4).
