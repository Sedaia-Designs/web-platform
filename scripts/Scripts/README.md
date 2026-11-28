# Web optimizer

## General website assets

Use `web-asset-optimizer` for headers, logos, or other raster site assets. It
does not make render folders or metadata. Give one or more image paths followed
by one output folder; each image gets its own named AVIF files by default:

```bash
./web-asset-optimizer /path/to/header.png /path/to/site/assets
# Creates header-preview.avif and header-thumbnail.avif
./web-asset-optimizer /path/to/header.png /path/to/logo.png /path/to/site/assets
./web-asset-optimizer /path/to/header.png /path/to/site/assets --format webp
```

The input stays where it is; no original copy is written. Use `--format webp`
to make WebP instead of AVIF. The preview fits
within 1920 × 1080 pixels and the thumbnail within 320 × 320, preserving
aspect ratio and never enlarging. Use `--no-thumbnail` for a header that needs only one image,
`--lossless --format webp` for lossless graphics, `--name` to choose a base name, or
`--preview-size WIDTHxHEIGHT` and `--thumbnail-size WIDTHxHEIGHT` for different
limits. When `--no-thumbnail` is used, the single output is `name.avif` or `name.webp` with no
`-preview` suffix. `--name` applies to a single image only. Existing files are not
overwritten; duplicate output names are rejected before processing. Run without
arguments to enter image paths one at a time with Tab completion, then leave
the next input blank to choose the shared output folder, format (default AVIF),
and yes/no thumbnail prompt (default yes). Created file paths are printed as
they are written.

## Render gallery images

`web-optimizer` processes one image per invocation. It copies the original bytes unchanged and makes `thumbnail.webp` (within 320 × 320 pixels) and `preview.webp` (within 1920 × 1080 pixels). It never enlarges an image. Supported inputs: AVIF, BMP, JPEG, PNG, TIFF, and WebP.

```bash
uv venv .venv
uv pip install --python .venv/bin/python -r Python/requirements.txt
./web-optimizer /path/to/image.avif /path/to/creations
```

Run `./web-optimizer` without arguments to enter paths with Tab completion. The second path is the creations root. The prompts collect an extensionless slug, display name, publish date, multiline Markdown description (finish with a single `.`), tags, and an upload timestamp at minute precision with fixed `-05:00` offset.

Each render is placed at `<creations>/<publish-year>/renders/<slug>/`. Its four files are `<slug>.<source-extension>`, `preview.webp`, `thumbnail.webp`, and `metadata.csv`. The CSV columns are `slug`, `display_name`, `publish_date`, `base_path`, `original_image`, `description`, `tags`, `upload_timestamp`, and `content_hash`. The base path is `/YEAR/renders/slug/`, relative to `https://assets.sedaia-designs.org/images/creations`. Tags are a JSON array of lowercase strings; the content hash is SHA-256 of the original bytes. CSV quoting preserves Markdown line breaks. A published render folder is immutable; the optimizer refuses to replace it.

## Dated creations directory

`build-creations` is a separate directory wrapper. It reads the legacy 11-column catalog and calls the single-image optimizer once per source image:

```bash
./build-creations /path/to/renders /path/to/creations
```

By default the catalog is `/path/to/creations/RenderMetadata.csv`; use `--csv` to select another. Every source image gets its own render folder and fixed variant filenames. Same-year slug collisions receive a short SHA-256 suffix; identical originals with the same slug require an explicit distinct slug or deduplication. Existing published folders are never replaced. Legacy catalog timestamps are converted to the fixed `-05:00` offset. If a catalog date is a placeholder and its slug names a month and year, unknown days are assigned in catalog processing order within that month. Once created, the output CSV persists the assigned date.
