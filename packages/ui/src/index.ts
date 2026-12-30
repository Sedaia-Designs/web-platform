// Framework-neutral UI helpers shared by every Sedaia frontend: the SvelteKit sites
// (frontends/business-svelte and frontends/portfolio-svelte) and the SolidJS admin panel (frontends/sedaia-admin).
// Components live in the framework entry points, `@sedaia/ui/svelte` and `@sedaia/ui/solid`. Global
// styles come from `@sedaia/ui/styles/*`, and vite.config.ts values from `@sedaia/ui/config`.

export { default as sedaiaLogo } from './assets/sedaia-logo.svg';

export { CDN_ORIGIN, cdnUrl } from './cdn.ts';
export * from './href.ts';
export * from './api/renders.ts';
export * from './content/links.ts';
export * from './sites.ts';
