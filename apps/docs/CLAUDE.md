# Sedaia Docs (`apps/docs`)

Astro 7 + Starlight product documentation for docs.sedaia-designs.org, deployed as a Cloudflare Worker. The root `CLAUDE.md` applies here too; this file adds what is specific to the docs app. See `README.md` for commands, routing, and authoring conventions.

## Scope

- Document products from the business site's products category (SACR, Blender Dev, Sakura Rig Utilities). Do not add Business or Portfolio site documentation here.
- Pages marked **Content needed** are unverified placeholders. Replace them only with confirmed facts.

## Frameworks

- Use Astro components for static UI. For interactive islands, use Svelte 5 (runes) through `@astrojs/svelte`; do not add React, Vue, SolidJS, or another UI framework.
- For Svelte work, use the `svelte-docs` skill and run components through the Svelte MCP autofixer. Consult https://docs.astro.build and https://starlight.astro.build for Astro and Starlight.
- Prefer Markdown pages; use MDX only when a page imports a component. Keep the MDX build settings described in `README.md` (`supportedArchitectures` wasm32 and `prerenderEnvironment: 'node'`).

## Checks

Run `build`, `typecheck`, and `eslint:lint` for `@sedaia/docs` through Nx (`typecheck` waits for `build`, since both regenerate `.astro/`). Test search and the `/v1`, `/images`, `/downloads`, and `/creations` routes against the built Worker, not the dev server.
