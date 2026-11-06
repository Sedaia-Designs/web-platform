import { redirectToCdn } from '~/lib/cdn-redirect.ts';

export const prerender = false;
export const GET = redirectToCdn(307);
