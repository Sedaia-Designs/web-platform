# Render Panel: What's Left Before V1

Checked against the code on 2026-12-05 (`feat/admin-panel-v1`). The admin panel isn't deployed yet, so everything here is work toward V1, not fixes to a live system.

Earlier documents, now archived:

- `archive/Render Panel Resolved.md`: every issue fixed up to 2026-12-05, with how it was fixed.
- `archive/Render Creation Pipeline.md`: how the create, upload, publish and delete pipeline works (as of 2026-11-28; parts of its sections 4 and 7 have since changed).
- `archive/Render Editor.md`: the original schema design and migration plan.
- `archive/docs/plans/render-panel-issues.md`: the full 2026-11-30 write-up, with fixes in more detail.

## Before the first deploy

1. **Apply `016_admin_panel.sql`** before the Worker that reads `delete_after` goes out. You apply it yourself.
2. **Check the seed.** Confirm the output of `database/dev/creation_renders_seed.py` has been applied, so the existing renders are in `creation_renders`.
3. **Confirm the assets bucket.** `ASSETS_BUCKET` → `sedaia-web-platform-storage` in `apps/api-worker/wrangler.jsonc`. Check that it's really the bucket behind `assets.sedaia-designs.org`. If it is, objects stored as `creations/<year>/renders/<slug>/…` appear at `/creations/<year>/renders/<slug>/…`.
4. **Set the cache purge secrets** with `wrangler secret put`: `CF_ZONE_ID` (the `sedaia-designs.org` zone) and `CF_CACHE_PURGE_TOKEN` (an API token limited to Zone → Cache Purge on it). Without them nothing is purged and the Worker logs a warning.
5. **Deploy the admin panel and Worker**, then run create → upload → publish, and delete → restore → delete now, in the real panel.

## After the first deploy

- **Check `CF-Cache-Status` on a catalog response.** A Worker's own response isn't stored in the zone cache unless something in front of it caches. If nothing does, the `catalog-renders` tag purge is harmless and only the browser's 60 seconds remain.
- **Try the publish locks through Hyperdrive.** The advisory locks (`lockRender`, `lockBasePath`) were checked only against a local Postgres.

## Code and tests

- **Variant generation in real browsers.** It has only been run in headless Chromium. Try picking, generating and Regenerate Preview & Thumbnail in the real editor in Chrome, Firefox and Safari.
- **The editor component isn't rendered in tests.** `lib/renders/editor/save.spec.ts` covers save and publish flows, but not the publish dialog or `revalidate`.

## Not re-checked

- An expired session (401) can briefly show the page error before the redirect to login.

## Known limits

These are accepted for V1 unless they become a problem.

- The abandoned-create cron (`cleanup.ts`) only checks for the original image, so a render with an image but no preview or thumbnail is never cleaned up automatically. It waits for someone to regenerate or delete it.
- A damaged image with a valid header passes the upload check (`image-header.ts` reads only the header). A truncated upload is caught by its `Content-Length`.
- A publish whose copy ran before an upload's `put`, and whose row save came after it, can drop the new file along with the rest of staging. The editor then shows the variant from before.
- A failed cache purge is audited as `catalog.cache.purge`, but there's no "Purge again" button.
- The render list's empty state is one generic message, with no create link or Clear button.
- Scheduled renders' files can be reached on the CDN by URL before their date, because the move happens when the render is scheduled. The public catalog view still hides them until the date.

## After the admin panel is published

- **Move the sites to `/v2`.** The business and portfolio sites stay on `/v1` until then. Point `@sedaia/ui`'s render helpers at `/v2/creations/renders`, add the new fields (`id`, image size, `imageAlt`, `mature`), and route `/v2/creations` in both sites (rewrites and Vite proxies). Renders published through the panel don't appear on the sites until this is done.
- **`project_renders` isn't kept in sync** (decided 2026-11-28). Renders published before the cutover appear on the sites once they move to `/v2`. One that can't wait gets a one-off row added to `project_renders` by hand.
- **Retire `/v1/creations/renders`** once nothing calls it, along with `render_catalog`, `project_renders` and `database/render-catalog.md`.

## Local development

- `wrangler dev` uses a simulated R2, so images published locally never reach the CDN. With `LOCAL_ASSETS=true` in `apps/api-worker/.env`, the local Worker serves `/creations/*` from the simulated bucket and falls back to the CDN for anything it lacks (`src/lib/local-assets.ts`). The admin's Vite `/creations/` proxy points at it.
- Try the cleanup cron with `wrangler dev --test-scheduled`, then open `/__scheduled?cron=0+*+*+*+*`.
