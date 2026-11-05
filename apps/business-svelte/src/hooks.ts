import type { Reroute } from '@sveltejs/kit/hooks';
import { portfolioReroute } from '#lib/portfolio-host.ts';

// Runs on the server and in the browser. The address bar and `event.url` keep the original URL.
export const reroute: Reroute = ({ url }) => portfolioReroute(url);
