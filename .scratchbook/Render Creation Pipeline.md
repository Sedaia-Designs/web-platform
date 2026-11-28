# Render Creation Pipeline: What's Left

State as of 2026-11-28. Done so far: creating a render from the editor (`POST /v2/admin/renders`), streaming its one image into R2 staging (`PUT /renders/{id}/image`), showing a staged image (`GET /renders/{id}/image`), and publishing on demand, either today or on a scheduled date (`POST /renders/{id}/publish`). Saving never publishes.

Nothing has been tried in the browser yet. Start with a real run of create → upload → publish.

## 1. Preview and thumbnail generation

The biggest gap.

- Nothing makes them yet. `PUT /renders/{id}/image` records whether it's the first upload (`first` in the audit details), and a `TODO` there marks where to start the workers.
- The render list shows `thumbnail.webp` and the login page uses `preview.webp`, so renders made through the editor have neither.
- Workers can't resize images on their own. Likely route: the Cloudflare Images binding, triggered through a Queue when the first upload lands.
- **Race with Publish:** publishing moves only the files in `staging/renders/<id>/` at that moment. Files the workers write afterwards are stranded in staging. Either:
  - make Publish wait until the preview and thumbnail exist, or
  - have the workers write to wherever the render lives by then.

## 2. Cleaning up leftovers

- Deleting a render leaves its files in R2, whether they're in staging or in the CDN folder.
- A create that saves the row but never uploads its image (and is never retried) leaves a row with no image.
- There's no cron trigger in `wrangler.jsonc` yet to clear out either of these.

## 3. Editing after the first save

- Once a render is saved, the edit page has no image picker. That holds even while it's unpublished, though the API accepts a new upload then.
- The image type and dimensions are fixed by the first image picked: `original_image` is named for its type, and its width and height are stored at create.
- The slug comes from the display name at creation and doesn't follow later renames before publishing.

## 4. After publishing

- There's no unpublish route, and no way to change a scheduled date. Fixing a mistake means deleting the render.
- Scheduled renders' files are reachable on the CDN by URL before their date, because the move happens when you schedule (the schema requires `base_path` whenever there's a `publish_date`). The public catalog view still hides them until the date.
- "Today" is Postgres' `CURRENT_DATE`, probably UTC. On a US evening, scheduling for your local today can be refused as being in the past, and an immediate publish may be stamped with tomorrow's date.

## 5. The public side

Migration Plan steps 3–4 in `Render Editor.md`.

- There's no `GET /v2/creations/renders` reading `creation_render_catalog` yet.
- The business site still reads `/v1`, so renders published through the editor won't appear on the site until it moves over.
- Until that cutover, new renders would have to be added to the legacy `project_renders` table as well, or that stops once the seed is applied. Check whether the output of `database/dev/creation_renders_seed.py` has been applied.

## 6. Infrastructure

- `ASSETS_BUCKET` → `sedaia-web-platform-storage` is in `wrangler.jsonc`. Check that this is really the bucket behind `assets.sedaia-designs.org`. If it is, objects stored as `creations/<year>/renders/<slug>/…` appear at `/creations/<year>/renders/<slug>/…`.
- Local `wrangler dev` uses a simulated R2, while the admin's `/creations` proxy points at the real CDN. Images you publish locally won't show up in local dev.

## Suggested order

1. Preview and thumbnail generation, including holding Publish until both exist (section 1).
2. The public `/v2` route and the business site cutover (section 5). This decides when any of this reaches the public site.
3. Staging cleanup and abandoned creates (section 2).
4. Image replacement before publishing, unpublish and rescheduling (sections 3–4).
