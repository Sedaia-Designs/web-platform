# Render catalog

Renders are stored in the `project_renders` table (`008_render_catalog.sql`)
and served by the API at `/v1/creations/renders` from the `render_catalog`
view (`014_render_catalog_view.sql`). This document defines their fields and
the matching CDN layout.

## Naming and storage

- Render slugs and generated filenames are lowercase and hyphen-separated. Replace
  spaces and underscores with hyphens. This naming rule applies to stored path
  values, not to display names or database column identifiers.
- The extensionless render slug names its directory. The original image is
  renamed to `<render-slug>.<original-extension>` without changing its bytes.
  For example, `hylian_sakura_in_rito.avif` becomes
  `hylian-sakura-in-rito.avif` under the `hylian-sakura-in-rito` directory.
- Each render directory contains exactly one original image and the generated
  `preview.webp` and `thumbnail.webp`. Those two variant filenames and their
  WebP format are fixed. The original may retain its image format,
  including AVIF, PNG, or JPEG.
- The stored base path always begins and ends with `/`. It is relative to
  `https://assets.sedaia-designs.org/creations`, which the website prepends
  when constructing a CDN URL. For example:

    ```text
    Base path: /2026/renders/hylian-sakura-in-rito/
    Original:  hylian-sakura-in-rito.avif
    Preview:   preview.webp
    Thumbnail: thumbnail.webp
    ```

- The full base path identifies a render. The year directory distinguishes matching
  slugs from different years; a slug alone is not globally unique. If two
  different renders would otherwise have the same full base path, append a short
  prefix of the original image SHA-256 hash to the new render's slug and directory
  name, extending the prefix as needed. If the originals have the same hash,
  a hash suffix cannot distinguish them; resolve that case with an explicit
  distinct slug or treat it as a duplicate. Existing manually numbered slugs
  remain valid.
- A published render is immutable. Replacing its files at the same URL is not
  part of the workflow, so publishing does not require a CDN cache purge.

Construct CDN image URLs by appending the original image filename,
`preview.webp`, or `thumbnail.webp` to the base path, then prepending
`https://assets.sedaia-designs.org/creations`. Store the base path and
original filename separately; the two generated filenames are fixed.
`renderAssetUrl` and `renderImageUrl` in
[`packages/ui/src/api/renders.ts`](../packages/ui/src/api/renders.ts)
build these URLs for the site.

## Fields

| Field            | Column (PostgreSQL)            | API field (JSON)          | Meaning                                                                                                                                                                                                                                                                                                                                                  |
| ---------------- | ------------------------------ | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slug             | `slug text`                    | `slug: string`            | Extensionless, lowercase, hyphen-separated render name, such as `hylian-sakura-in-rito`.                                                                                                                                                                                                                                                                 |
| Display Name     | `display_name text`            | `displayName: string`     | Human-readable title; also used as the image alt text.                                                                                                                                                                                                                                                                                                   |
| Publish Date     | `publish_date date`            | `publishDate: string`     | `YYYY-MM-DD`. The year determines the year directory. Keep the day for sorting, although the UI does not show it. If a day is unknown, assign day numbers in processing order within the known year and month, then persist the assigned dates. Existing renders are expected to have publish dates. Sort by slug as a tie-breaker when dates are equal. |
| Base Path        | `base_path text`               | `basePath: string`        | CDN path beginning and ending with `/`, such as `/2026/renders/hylian-sakura-in-rito/`.                                                                                                                                                                                                                                                                  |
| Original Image   | `original_image text`          | `originalImage: string`   | Renamed original filename, including its original extension, such as `hylian-sakura-in-rito.avif`. The view also returns `imagePath`, the base path joined with this filename.                                                                                                                                                                           |
| Description      | `description text`             | `description: string`     | Multiline text. See the description rules below.                                                                                                                                                                                                                                                                                                         |
| Tags             | `tags jsonb`                   | `tags: string[]`          | JSON array of lowercase render tags.                                                                                                                                                                                                                                                                                                                     |
| Upload Timestamp | `upload_timestamp timestamptz` | `uploadTimestamp: string` | Backend sorting and record-keeping timestamp at minute precision. Input uses a fixed UTC−05:00 offset year-round, for example `2026-10-06T14:30-05:00`. The database normalizes the offset; it is not displayed in the UI.                                                                                                                               |
| Content Hash     | `content_hash character(64)`   | `contentHash: string`     | Lowercase hexadecimal SHA-256 hash of the original image's bytes.                                                                                                                                                                                                                                                                                        |

The view returns renders newest first, ordered by `publish_date` and then `slug`.

## Description rules

Write descriptions as plain text that also reads correctly as Markdown. The
Svelte site's render dialog currently displays the description as plain text,
so Markdown syntax appears literally. The shared Markdown parser used by the
archived SolidJS site was not ported. Raw HTML is not part of the description
format and is never interpreted as markup.

Links may use a complete URL for an external destination or a root-relative
site route such as `/projects` for an internal destination.

**Website follow-up:** if Markdown rendering is added back, validate link
destinations before rendering, allowing full web URLs and root-relative site
routes only. This is not a database field or an entry blocker.

## Entering data

New rows are added with SQL against the database. The same rules apply to any
CSV used to prepare them:

- Preserve description line breaks.
- Store tags as a JSON array of lowercase strings, for example
  `["minecraft","voxel art"]`. In CSV, quote and escape the cell according to
  CSV rules and do not split it on commas. Nothing downstream lowercases tags,
  so normalize them before inserting.
- Write upload timestamps as ISO 8601 values with the explicit fixed `-05:00`
  offset, such as `2026-10-06T14:30-05:00`, at minute precision. This fixed
  offset does not switch with daylight-saving time.

## Rights and publication

The business site's [Render Use Terms](../frontends/business-svelte/src/routes/legal/terms/+page.svelte)
allow noncommercial reposting and redistribution with credit to Sedaia Designs,
a link to the original page when sharing online, and retention of existing
notices. Commercial use requires permission. Sedaia Designs does not authorize
AI training or dataset use of the rights it controls. Minecraft assets remain
the property of Mojang and Microsoft, and the renders are not official
Minecraft products. Commissioned renders may have separate written terms.
These terms are site-level publication rules; this field list does not define
a per-render license column.
