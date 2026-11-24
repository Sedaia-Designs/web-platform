---
name: add-project-icon
description: Add SVG icons or brand logos to the @sedaia/icons package used by the Svelte and Solid IconBundle components. Use when adding, downloading, registering, or normalizing icons in packages/icons/src/assets/<category>/ or packages/icons/src/registry.ts.
---

# Add a project icon

## Inspect the integration

1. Follow the repository's AGENTS.md instructions and load the `nx-workspace` skill (or query the workspace with `npx nx show`) before exploring it.
2. Inspect git status and preserve existing user changes.
3. Read `packages/icons/src/registry.ts` and comparable SVGs in `packages/icons/src/assets/` before editing.
4. Pick the category folder in `packages/icons/src/assets/`: `logos/` for platform and social brand logos, `software/` for software and tool logos, `ui/` for interface glyphs, and `features/` for Sedaia product and tool-feature icons. If none fits, create a new lowercase category folder, add a matching comment group in `registry.ts`, and list it in the package README. Do not put SVGs directly in `src/assets/`, since the registry only reads one folder level down.
5. `packages/icons` is the only icon source: `@sedaia/ui` and every app import `IconBundle` from it, so do not add SVGs to `packages/ui` or an app.

## Source and prepare the SVG

- Obtain the actual logo from an official brand asset or a reputable icon collection such as Simple Icons. Report the source URL when delivering the change and preserve any required attribution or license notices.
- Use a lowercase, hyphen-separated filename that is unique across categories, for example `logos/artstation.svg`.
- Use a root like `<svg id="artstation" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">`.
- Keep monochrome geometry and inherit `currentColor`; remove fixed width/height, hard-coded brand colors, unnecessary metadata, and editor markup. Retain geometry-affecting attributes such as `fill-rule` and `clip-rule`.
- Do not include scripts, event handlers, external references, or embedded raster images. The bundle injects the SVG contents as raw markup.
- The registry strips the source root SVG and the components supply their own 24×24 SVG. Put required transforms on an inner `<g>`, not the source root. Keep the file starting with `<svg` without an XML declaration or leading comment, since the current stripping expression expects that.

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

1. Add a matching entry to `iconFiles` in `packages/icons/src/registry.ts`, under the matching category comment and in alphabetical order, for example `artstation: 'logos/artstation'`. The key is the public icon name and the value is the SVG's path inside `src/assets/` without its extension.
2. The eager SVG glob automatically includes the asset, and `IconName` derives from the registry. No manual SVG import or separate type declaration is needed.
3. Verify valid SVG markup, filename/registry agreement, `currentColor` inheritance, and centered, unclipped artwork bounds. For sizing changes, inspect a same-size rendering alongside comparable icons when a renderer is available; distinguish numerical checks from visual checks in the report.
4. Run `git diff --check` and review the intended changes. If TypeScript or component behavior changes, run `npx nx run @sedaia/icons:typecheck` and `npx nx run @sedaia/icons:test`. The registry test already covers every registered name, so an asset and registry-only addition needs no new unit test.
5. Report the asset path, public name, source, sizing verification, and usage:

    ```svelte
    <!-- import { IconBundle } from '@sedaia/icons/svelte'; -->
    <IconBundle name="artstation" />
    ```

    ```tsx
    // import { IconBundle } from '@sedaia/icons/solid';
    <IconBundle name="artstation" class="your-icon-class" />
    ```
