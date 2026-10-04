---
name: add-project-icon
description: Add SVG icons or brand logos to this project's IconBundle. Use when adding, downloading, registering, or normalizing icons in packages/ui/src/assets/vectors or packages/ui/src/lib/media/icon-bundle.tsx.
---

# Add a project icon

## Inspect the integration

1. Follow the repository's AGENTS.md instructions and load the nx-workspace skill before exploring the workspace.
2. Inspect git status and preserve existing user changes.
3. Read `packages/ui/src/lib/media/icon-bundle.tsx` and comparable SVGs in `packages/ui/src/assets/vectors/` before editing.

## Source and prepare the SVG

- Obtain the actual logo from an official brand asset or a reputable icon collection such as Simple Icons. Report the source URL when delivering the change and preserve any required attribution or license notices.
- Use a lowercase, hyphen-separated filename, for example `artstation.svg`.
- Use a root like `<svg id="artstation" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">`.
- Keep monochrome geometry and inherit `currentColor`; remove fixed width/height, hard-coded brand colors, unnecessary metadata, and editor markup. Retain geometry-affecting attributes such as `fill-rule` and `clip-rule`.
- Do not include scripts, event handlers, external references, or embedded raster images. The bundle injects the SVG contents as raw markup.
- The bundle strips the source root SVG and supplies its own 24×24 SVG. Put required transforms on an inner `<g>`, not the source root. Keep the file starting with `<svg` without an XML declaration or leading comment, since the current stripping expression expects that.

## Normalize artwork sizing

Match the **visible artwork bounds**, not just the source viewBox. Existing brand icons such as GitHub, Instagram, DeviantArt, and YouTube expand their longest artwork dimension to approximately 24 units while preserving aspect ratio and centering the shorter dimension.

1. Determine the artwork's actual bounding box, including curves, strokes, and existing transforms. Prefer an SVG-capable renderer's bounding-box measurement; do not infer bounds solely from path endpoints or the source viewBox.
2. For bounds `(xmin, ymin, xmax, ymax)`, compute:
   - `width = xmax - xmin`, `height = ymax - ymin`
   - `scale = 24 / max(width, height)`
   - `tx = (24 - scale * width) / 2 - scale * xmin`
   - `ty = (24 - scale * height) / 2 - scale * ymin`
3. If normalization is needed, wrap the artwork in `<g transform="translate(tx, ty) scale(scale)">`, substituting numeric values. Include existing transforms in the measurement and preserve them inside the new wrapper.
4. Preserve proportions; do not stretch both dimensions to 24 or add arbitrary padding. Check that no artwork or strokes are clipped. Compare at the same rendered size with similar existing icons and adjust optically only if justified.
5. Leave already-normalized geometry intact. For example, ArtStation spans x=0–24 and y=1.439–22.561, so it already has a 24-unit longest dimension and is centered at (12, 12).

## Register and verify

1. Add a matching entry to `IconNamesList` in `packages/ui/src/lib/media/icon-bundle.tsx`, for example `artstation: 'artstation'`. The key is the public icon name and the value must match the SVG filename without its extension.
2. The eager SVG glob automatically includes the asset, and `IconNames` derives from the registry. No manual SVG import or separate type declaration is needed.
3. Verify valid SVG markup, filename/registry agreement, `currentColor` inheritance, and centered, unclipped artwork bounds. For sizing changes, inspect a same-size rendering alongside comparable icons when a renderer is available; distinguish numerical checks from visual checks in the report.
4. Run `git diff --check` and review the intended changes. If TypeScript or component behavior changes, load nx-run-tasks, discover the UI project's available targets, and run the relevant checks with `npx nx`. An asset and registry-only addition normally needs no new unit test.
5. Report the asset path, public name, source, sizing verification, and usage:

   ```tsx
   <IconBundle name="artstation" class="your-icon-class" />
   ```

When this skill is newly created or updated, remind the user to quit and restart OpenCode so its skill discovery picks up the change.
