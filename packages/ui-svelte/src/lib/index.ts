// Code shared by the Sedaia SvelteKit sites (apps/business-svelte and apps/portfolio-svelte).
// Site-specific components stay in their app. Global styles are imported separately, from
// `@sedaia/ui-svelte/styles/app.scss`, and vite.config.ts values from `@sedaia/ui-svelte/config`.

export {
    default as Anchor,
    isExternalHref,
} from './components/routing/Anchor.svelte';
export { default as Navbar } from './components/routing/navbar/Navbar.svelte';
export { default as RenderModal } from './components/creations/RenderModal.svelte';
export { default as PageMeta } from './components/layout/PageMeta.svelte';
export { default as sedaiaLogo } from './assets/sedaia-logo.svg';

export { CDN_ORIGIN, cdnUrl } from './cdn.ts';
export * from './api/renders.ts';
export * from './content/links.ts';
export * from './sites.ts';
