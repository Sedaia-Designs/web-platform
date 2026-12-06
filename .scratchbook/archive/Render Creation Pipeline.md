# Render Creation Pipeline: What's Left

> **Archived 2026-12-05.** Superseded by `Render Panel Issues.md` in the scratchbook root, which carries its open deploy steps, cutover plan and local dev notes. Sections 4 and 7 are out of date: reschedule and unschedule exist, publish dates use `catalog_today()`, and the upload race, unaudited failures and purge blocking are fixed (see `Render Panel Resolved.md`).

State as of 2026-11-28. The admin panel isn't deployed to production yet; everything here runs locally. Done so far: creating a render from the editor (`POST /v2/admin/renders`), streaming its one image into R2 staging (`PUT /renders/{id}/image`), making and staging its preview and thumbnail in the browser (`PUT /renders/{id}/image/{preview|thumbnail}`), showing any staged file (`GET /renders/{id}/image` and `GET /renders/{id}/image/{preview|thumbnail}`), and publishing on demand, either today or on a scheduled date (`POST /renders/{id}/publish`). Saving never publishes.

The render list now shows unpublished renders too: their thumbnail comes from staging through the admin API instead of the CDN, and their row has an orange background (`data-unfinished`). A full create → upload → publish run in the real editor is being verified as of 2026-11-28.

Each row's options menu depends on the render's state:

| State                                      | Options                     |
| ------------------------------------------ | --------------------------- |
| Unpublished                                | Edit · Publish · Delete     |
| Published or scheduled                     | Edit · Delete               |
| Scheduled for deletion                     | Edit · Restore · Delete now |
| Deletion time passed, waiting for the cron | Edit · Delete now           |

Publish from the list opens a date dialog (today publishes now, a later date schedules), using the same `POST /renders/{id}/publish` as the editor.

## 1. Preview and thumbnail generation

Done in the browser, not by Cloudflare: Images can't read AVIF below Enterprise, and most renders are AVIF.

- Picking an image in the editor starts a Web Worker (`apps/sedaia-admin/src/images/`) that makes `preview.webp` (fits 1920 × 1080, q82) and `thumbnail.webp` (fits 320 × 320, q72) with jSquash. It uses Lanczos resizing, WebP effort 6 and Pillow's rounding, so the files match the legacy `web-optimizer` script's. A progress bar under the picker shows each step.
- Save waits for them, creates the render, then uploads all three with a byte-level progress bar. `PUT /renders/{id}/image/{preview|thumbnail}` stages them beside the image.
- Publish refuses (409) until the image, preview and thumbnail are all staged, so nothing can be stranded in staging.
- Checked in headless Chromium against a 4K AVIF and PNG: about 0.8 s, output sizes within a few bytes of Pillow's. Not yet tried in the real editor, or in Safari or Firefox.
- Staged previews and thumbnails can be read back with `GET /renders/{id}/image/{preview|thumbnail}` (404 once published or before upload). The render list uses the staged thumbnail for unpublished renders.
- Every render must have a preview and thumbnail (decided 2026-11-28). Generic website images don't need them; this rule is only for renders.
- The edit page checks a saved render's files with `GET /renders/{id}/files` (staging while unpublished, the CDN folder once published). When the preview or thumbnail is missing, an orange warning says which. **Regenerate Preview & Thumbnail** downloads the saved image, runs the same Web Worker, and uploads both over the old ones or in place of missing ones, with one progress bar. It's off while a picked image is unsaved (saving makes them anyway), while saving, and while the render is scheduled for deletion.
- Unlike the image, a published render's preview and thumbnail can be replaced: `PUT /renders/{id}/image/{variant}` writes them straight into its CDN folder, audited with `published: true`, and its CDN URL is purged from Cloudflare's cache.
- See Hidden Metadata lists the image, preview and thumbnail: each one's R2 key, and its pixel size (read from its header), format, byte size and upload time, or "Missing".

## 2. Deleting and cleaning up

Built, not yet deployed. Needs `016_admin_panel.sql` (the unreleased 016–024 migrations, combined) applied before the Worker that reads `delete_after` goes out.

- Deleting a render (`DELETE /renders/{id}`) no longer removes it. It sets `delete_after` to a day from now while unpublished, or 7 days once published (`RENDER_DELETE_GRACE`). The public catalog view hides it at once.
- Until then `POST /renders/{id}/restore` clears the flag. While it's set, edits, uploads and publishing answer 409.
- Deleting a render that's already scheduled ("Delete now" in the list, same slug and password confirmation) makes it due at once and removes its files and row in the request, answering 204. If R2 fails it answers 502, and the row stays due for the cron trigger; it can't be restored either way. Audited as `render.delete` with `immediate: true`.
- An hourly cron trigger (`0 * * * *`, `src/v2/admin/renders/cleanup.ts`) removes each due render's staging folder and CDN folder from R2, then its row. If R2 fails, the row stays and the next run tries again. Each run is audited as `render.purge` under the username `cron`.
- The same run schedules abandoned creates for deletion: unpublished renders unchanged for a day with no image in staging. They get the usual one-day grace, so they show red and can be restored first. Restoring one gives it another day before it's rescheduled.
- In the admin list, deleted renders have a red background (orange is unpublished) and a hover title with the removal time.
- Removing a published render's files, by delete now or the cron, purges their CDN URLs and the catalog's cache tag (`src/lib/cache-purge.ts`).
- Try it locally with `wrangler dev --test-scheduled`, then open `/__scheduled?cron=0+*+*+*+*`.

## 3. Editing after the first save

- Until a render is published, the editor takes an image by drag and drop or the file picker, and can change or reset it. Publish waits while a picked image is unsaved.
- Saving a changed image calls `PATCH /renders/{id}/image` first: it deletes everything in the render's staging folder (image, preview, thumbnail), then renames `original_image` for the new type and stores the new size. The new files upload after. A failed upload leaves the render with no staged files, so Publish refuses until a save succeeds.
- A render left without variants (section 7, Stuck renders) is finished with Regenerate Preview & Thumbnail (section 1), or by re-picking the image.
- The slug comes from the display name at creation and doesn't follow later renames before publishing.

## 4. After publishing

- There's no unpublish route, and no way to change a scheduled date. Fixing a mistake means deleting the render (restorable for 7 days).
- Scheduled renders' files are reachable on the CDN by URL before their date, because the move happens when you schedule (the schema requires `base_path` whenever there's a `publish_date`). The public catalog view still hides them until the date.
- "Today" is Postgres' `CURRENT_DATE`, probably UTC. On a US evening, scheduling for your local today can be refused as being in the past, and an immediate publish may be stamped with tomorrow's date.

## 5. The public side

Migration Plan steps 3–4 in `Render Editor.md`.

- `GET /v2/creations/renders` and `GET /v2/creations/renders/latest/{n}` serve `creation_render_catalog` (published, not hidden, not deleted, date reached), newest first (`src/v2/creations/`). They reuse the `/v1` catalog code: the same view reader, cache headers, public CORS and `n` parsing. Each entry adds `id`, `imageWidth`, `imageHeight`, `imageAlt` (the display name when empty) and `mature`, and drops `contentHash`. Like the rest of `/v2`, they aren't in the public OpenAPI document. They need `016_admin_panel.sql` applied.
- The business and portfolio sites stay on `/v1` until after the admin panel is published. Moving them is a separate step: point `@sedaia/ui`'s render helpers at `/v2`, add the new fields, and add `/v2/creations` to both sites' `vercel.json` rewrites and Vite proxies. Renders published through the editor won't appear on the sites until then.
- `project_renders` isn't kept in sync (decided 2026-11-28). Mirroring would need the `content_hash` the new table drops, and every hide, edit, delete and restore copied across too. Renders published before the cutover appear on the sites once they move to `/v2`. One that can't wait gets a one-off row added to `project_renders` by hand. Once nothing calls `/v1/creations/renders`, it's retired with `render_catalog`, `project_renders` and `database/render-catalog.md` (Migration Plan step 4 in `Render Editor.md`).
- Check whether the output of `database/dev/creation_renders_seed.py` has been applied, so the existing renders are in `creation_renders`.

## 6. Infrastructure

- `ASSETS_BUCKET` → `sedaia-web-platform-storage` is in `wrangler.jsonc`. Check that this is really the bucket behind `assets.sedaia-designs.org`. If it is, objects stored as `creations/<year>/renders/<slug>/…` appear at `/creations/<year>/renders/<slug>/…`.
- Cache purges need `CF_ZONE_ID` (the `sedaia-designs.org` zone) and `CF_CACHE_PURGE_TOKEN` (an API token limited to Zone → Cache Purge on it), both set with `wrangler secret put`. Without them, nothing is purged and the Worker logs a warning. Local dev leaves them unset.
- Local `wrangler dev` uses a simulated R2, so images published locally never reach the CDN. With `LOCAL_ASSETS=true` in `apps/api-worker/.env`, the local Worker serves `/creations/*` from the simulated bucket and falls back to the CDN for anything it lacks (`src/lib/local-assets.ts`); the admin's Vite `/creations/` proxy points at it. Production is unchanged: `vercel.json` still rewrites `/creations/` to the CDN, and without the flag the route doesn't exist.

## 7. Issues found reading the code (2026-11-28)

These come from `src/v2/admin/renders/` and the editor, and aren't covered above.

### Publishing

- ~~A failed copy leaves files on the CDN.~~ Resolved 2026-11-28. If a copy fails partway, `POST /renders/{id}/publish` removes the copies already made (the failing one included), audits `r2_error` with the folder and message, and answers 502. If that removal fails too, it's only logged, and the files stay orphaned under `creations/<year>/renders/<slug>/`.
- ~~A staging cleanup failure after a successful publish looks like a failed publish.~~ Resolved 2026-11-28. Once the row is saved, a failed staging delete is logged and the publish answers 200, audited as a success with `stagingLeft: true`. The leftover staged files are removed when the render is deleted.
- **An upload can race a publish.** `storeUpload` checks `basePath` from a read made before its `put`. An upload that lands after publish has listed and deleted the staging folder leaves a stray file in staging for a published render. It's unlikely with one admin, but the panel is built for several.
- **Publish errors outside the known checks aren't audited.** R2 failures in `copyObject` are now (`r2_error`), but `storeUpload`'s `put` and database errors still aren't. Only the refusals the route expects record a `failure`.

### Trusting the browser

Resolved 2026-11-28. Each upload's format and pixel size are now read from its own header before anything is stored (`src/v2/admin/renders/image-header.ts`, reading at most the first 4 MB).

- The image must really be the type it was named for (415 otherwise) and the `imageWidth` × `imageHeight` it was created with (422). AVIF crop (`clap`) and rotation (`irot`) are applied. A JPEG, PNG or WebP with an EXIF orientation that turns it a quarter is taken either way round, since browsers differ on which formats' EXIF they apply.
- `preview.webp` and `thumbnail.webp` must be WebP, at exactly the image's size fit within 1920 × 1080 or 320 × 320. The server's `fitWithin` and `RENDER_VARIANT_BOXES` copy the editor's, so the two must change together.
- Refusals are audited as `wrong_format`, `no_header` or `wrong_size`, and the editor shows the API's message.
- Still not checked: whether the pixel data after the header decodes. A truncated upload is caught by its `Content-Length`, but a damaged file with a good header would go live.

### Stuck renders

- ~~A render with an image but no variants can't be finished.~~ Resolved 2026-11-28: the edit page warns about the missing files and can regenerate them (section 1). The abandoned-create cron still checks only for the original image, so such a render is never cleaned up automatically; it waits for someone to regenerate or delete it.
- **Failing renders can block the purge.** `listDueRenders` takes the 25 oldest due renders. If 25 renders keep failing in R2, every run retries those same 25 and never reaches the rest.

### Caching

- ~~**The public catalog isn't purged on change.**~~ Done: `/v2/creations/*` carries `Cache-Tag: catalog-renders`, purged after each change to a published or scheduled render, together with the CDN URLs it removed or replaced. See `Render Panel Issues.md`.

### Untested paths

- ~~Missing tests.~~ `renders.test.ts` now covers a copy that fails partway, a removal of the copies that fails as well, and a staging delete that fails after the row is saved.
- **Unverified environments.** Variant generation hasn't been tried in the real editor, Safari or Firefox (section 1).

## Before this version is complete

The admin panel isn't a published, deployed production service yet, and V1 has no management service programmed into it. Nothing in production creates, publishes or deletes renders through the panel today, so every item below is work toward the first deployment, not a fix to a live system.

Blocking:

1. Apply `016_admin_panel.sql`, deploy the admin panel and Worker for the first time, and run create → upload → publish and delete → restore → delete now in the real panel (sections 1–2).
2. Confirm `ASSETS_BUCKET` is the bucket behind `assets.sedaia-designs.org` (section 6).
3. ~~Build the public `/v2/creations/renders` route~~ Done (section 5). The sites move to it after the admin panel is published, not as part of this version. Decided: `project_renders` isn't synced. Renders published before the cutover wait for `/v2`, with a one-off manual row for any that can't wait, and `/v1/creations/renders` is retired after the cutover.
4. ~~Make a failed publish clean up its partial copies, and stop a staging-delete failure from turning a successful publish into a 500~~ Done (section 7, Publishing).
5. ~~Give renders without variants a way forward~~ Done: the edit page warns when the preview or thumbnail is missing and regenerates them from the saved image, published or not (section 1). The cron still leaves these renders alone.
6. ~~Purge the public catalog cache on publish, edit, hide and delete~~ Done (section 7, Caching). Set the `CF_ZONE_ID` and `CF_CACHE_PURGE_TOKEN` secrets before the first deploy (section 6).

Should do:

7. Unpublish, and changing a scheduled date (section 4). Image replacement before publishing is done (section 3).
8. Publish dates in the admin's time zone instead of Postgres' `CURRENT_DATE` (section 4).
9. ~~Check the uploaded image's dimensions and the variants' format on the server~~ Done: uploads are checked against their headers (section 7, Trusting the browser).
10. ~~Purge deleted published images from the CDN cache~~ Done (section 2).
11. Audit unexpected publish and upload failures. Let failing purges stop blocking the rest of the batch (section 7).
12. Test variant generation, and Regenerate Preview & Thumbnail, in Safari and Firefox.
