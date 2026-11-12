# Render organization

This document defines the planned render database fields and the matching CDN
layout. Kotlin types indicate the intended application representation.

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
  `https://assets.sedaia-designs.org/images/creations`, which the website
  prepends when constructing a CDN URL. For example:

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
`https://assets.sedaia-designs.org/images/creations`. Store the base path and
original filename separately; the two generated filenames are fixed.

## Fields

| Field            | Kotlin type      | Meaning                                                                                                                                                                                                                                                                                                                                                  |
| ---------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slug             | `String`         | Extensionless, lowercase, hyphen-separated render name, such as `hylian-sakura-in-rito`.                                                                                                                                                                                                                                                                 |
| Display Name     | `String`         | Human-readable title; also used as the image alt text.                                                                                                                                                                                                                                                                                                   |
| Publish Date     | `LocalDate`      | `YYYY-MM-DD`. The year determines the year directory. Keep the day for sorting, although the UI does not show it. If a day is unknown, assign day numbers in processing order within the known year and month, then persist the assigned dates. Existing renders are expected to have publish dates. Sort by slug as a tie-breaker when dates are equal. |
| Base Path        | `String`         | CDN path beginning and ending with `/`, such as `/2026/renders/hylian-sakura-in-rito/`.                                                                                                                                                                                                                                                                  |
| Original Image   | `String`         | Renamed original filename, including its original extension, such as `hylian-sakura-in-rito.avif`.                                                                                                                                                                                                                                                       |
| Description      | `String`         | Multiline Markdown rendered by the website parser. See the description rules below.                                                                                                                                                                                                                                                                      |
| Tags             | `List<String>`   | Render tags, normalized to lowercase.                                                                                                                                                                                                                                                                                                                    |
| Upload Timestamp | `OffsetDateTime` | Backend sorting and record-keeping timestamp at minute precision. Input uses a fixed UTC−05:00 offset year-round, for example `2026-10-06T14:30-05:00`. The database may normalize the offset; it is not displayed in the UI.                                                                                                                            |
| Content Hash     | `String`         | Lowercase hexadecimal SHA-256 hash of the original image's bytes.                                                                                                                                                                                                                                                                                        |

## Description rules

Descriptions use Markdown supported by the shared parser in
[`markdown-parser.ts`](../../packages/ui/src/lib/parsers/markdown-parser.ts)
and renderer in
[`markdown.tsx`](../../packages/ui/src/lib/parsers/markdown.tsx).
No separate description-specific Markdown subset or validation is required.
Raw HTML is not part of the description format and is not interpreted as markup.

Links may use a complete URL for an external destination or a root-relative
site route such as `/projects` for an internal destination. The website should
resolve root-relative routes for the site displaying the description. The
current parser and renderer pass link destinations through; any site-specific
URL transformation belongs to the website implementation.

**Non-critical for this database phase:** The website should validate Markdown
link destinations before rendering descriptions, allowing the intended full web
URLs and root-relative site routes. This is a website implementation follow-up,
not a database field or an import blocker.

## Import representation

- Preserve description line breaks and Markdown text when importing CSV data.
- Store tags in each CSV cell as a JSON array of lowercase strings, for example
  `["minecraft","voxel art"]`. Quote and escape the cell according to CSV
  rules. Parse the JSON array into `List<String>` for the application and
  database; do not split the cell on commas. Normalize tags to lowercase when
  importing. The SolidJS receiver also lowercases any incoming tags.
- Parse upload timestamps as ISO 8601 values with the explicit fixed `-05:00`
  offset, such as `2026-10-06T14:30-05:00`, at minute precision. This fixed
  offset does not switch with daylight-saving time. The database may store the
  equivalent instant with a normalized offset; preserving the input offset is
  not required.

## Rights and publication

The business site's [Render Use Terms](../../apps/business-svelte/src/routes/legal/terms/+page.svelte)
allow noncommercial reposting and redistribution with credit to Sedaia Designs,
a link to the original page when sharing online, and retention of existing
notices. Commercial use requires permission. Sedaia Designs does not authorize
AI training or dataset use of the rights it controls. Minecraft assets remain
the property of Mojang and Microsoft, and the renders are not official
Minecraft products. Commissioned renders may have separate written terms.
These terms are site-level publication rules; this field list does not define
a per-render license column.
