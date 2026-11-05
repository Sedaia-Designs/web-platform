---
name: add-project-font
description: "Add or update fonts, including Google Fonts, as project-local assets with licenses and font-face declarations. Use when installing a font, changing font files, or replacing an external font CDN."
---

# Add Project Font

## Asset policy

All fonts, images, and other public assets must be stored in the project that uses them or served from a CDN on `sedaia-designs.org`, `sakura-sedaia.com`, or their subdomains. Check the actual URL hostname: lookalike domains and domains that merely contain these names are not allowed.

Download upstream font files into the project rather than adding runtime dependencies on Google Fonts stylesheets, `fonts.gstatic.com`, or another third-party CDN. Keep required license and attribution files alongside the assets.

## Workflow

1. Identify the target project and requested family, styles, and weights. Inspect its guidelines, existing font declarations, public directory, and relevant diffs. If the font is unspecified, ask for its name, source link, or files.
2. Use the project's existing font storage and stylesheet conventions. In the business app:
   - Font entrypoint: `apps/business/src/styles/foundation/_fonts.scss`.
   - Local font directory: `apps/business/public/fonts/google/` for Google Fonts.
   - Public URLs: `/fonts/google/<filename>`; never include `public` in the URL.

   In the SvelteKit apps (`apps/business-svelte` and `apps/portfolio-svelte`), the fonts are shared through `packages/ui-svelte`:
   - Font entrypoint: `packages/ui-svelte/src/lib/styles/_fonts.scss`.
   - Local font directory: `packages/ui-svelte/src/lib/assets/fonts/google/` for Google Fonts, not an app's `static/`.
   - URLs: relative to the entrypoint, `url('../assets/fonts/google/<filename>')`, so Vite bundles each file with a hashed name under `_app/immutable/` and it is cached as immutable.
3. Obtain actual font binaries and their license from the authoritative upstream source. For Google Fonts, inspect the family's `METADATA.pb` in the `google/fonts` repository to identify filenames, styles, and supported variable axes. Use URL-encoded filenames when upstream names contain brackets. Do not save a specimen page or CSS response as a font file.
4. Download only the required styles and weight coverage. Variable fonts can cover an entire supported weight range in one file per style. Preserve the actual upstream format, use descriptive filenames, and retain a family-specific license file so existing licenses are not overwritten.
5. Register each style with `@font-face` in the font entrypoint. Match the font family, style, weight or variable weight range, source URL, and format to the binary. Follow the existing `font-display: swap` convention. For example:

   ```scss
   @font-face {
     font-family: "Montserrat";
     font-style: normal;
     font-weight: 100 900;
     font-display: swap;
     src: url("/fonts/google/montserrat-variable-normal.ttf") format("truetype");
   }
   ```

   Add a separate declaration and file for italic when requested. Do not declare unsupported weights or styles.
6. Confirm the font entrypoint is included by the app stylesheet. Apply the family to tokens or selectors when requested; adding a font alone does not imply replacing the app's existing typography.
7. Verify downloaded files are valid font binaries, every declared local URL resolves to a project file, and the license is present. Review the diff and run `git diff --check`. For changes to bundling or stylesheet integration, run the relevant checks through `npx nx` using the workspace skills.
8. Report the family, supported styles and weights, storage and stylesheet paths, and verification performed. Explain how to use the family if it was only registered.

## Guardrails

- Keep font files in the consuming project; do not rely on another app's public directory.
- Preserve existing fonts, licenses, and unrelated user changes.
- Do not add third-party runtime imports, stylesheet links, preconnects, or remote font URLs.
- Do not change the global font family unless the user requests it.
