/**
 * The sites that may send analytics events, and the hosts whose page traffic is rolled up.
 * An event's site comes from its request's `Origin`, never from the body.
 */
export interface AnalyticsSiteConfig {
    /** Stored with each event; lowercase, as `admin.analytics_events_daily.site` requires. */
    id: string;
    /** Production hosts, over HTTPS. Their page traffic is rolled up too. */
    hosts: readonly string[];
    /** Preview deployments, over HTTPS. Their events are kept apart and never rolled up. */
    previewHosts: readonly string[];
    /** Local dev servers, over HTTP on `localhost` and `127.0.0.1`. */
    localPorts: readonly number[];
}

export const ANALYTICS_SITES: readonly AnalyticsSiteConfig[] = [
    {
        id: 'business',
        // www is the canonical host; the apex only redirects to it
        hosts: ['www.sedaia-designs.org', 'sedaia-designs.org'],
        previewHosts: ['dev.sedaia-designs.org'],
        localPorts: [3002],
    },
    {
        id: 'portfolio',
        hosts: ['sakura-sedaia.com'],
        previewHosts: ['dev.sakura-sedaia.com'],
        localPorts: [3003],
    },
    {
        id: 'admin',
        hosts: ['admin.sedaia-designs.org'],
        previewHosts: [],
        localPorts: [3004],
    },
    {
        id: 'docs',
        hosts: ['docs.sedaia-designs.org'],
        previewHosts: [],
        localPorts: [4321],
    },
];

/** Where an event came from: `production` events are the only ones rolled up. */
export type AnalyticsEnvironment = 'production' | 'preview' | 'development';

export interface EventSource {
    site: string;
    environment: AnalyticsEnvironment;
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1']);

/** The site and environment an `Origin` header belongs to, or `null` for any other origin. */
export function eventSource(origin: string | undefined): EventSource | null {
    if (!origin) return null;
    let url: URL;
    try {
        url = new URL(origin);
    } catch {
        return null;
    }
    // An Origin is only a scheme, host and port
    if (url.origin !== origin) return null;

    for (const site of ANALYTICS_SITES) {
        if (url.protocol === 'https:' && url.port === '') {
            if (site.hosts.includes(url.hostname))
                return { site: site.id, environment: 'production' };
            if (site.previewHosts.includes(url.hostname))
                return { site: site.id, environment: 'preview' };
        }
        if (
            url.protocol === 'http:' &&
            LOCAL_HOSTNAMES.has(url.hostname) &&
            site.localPorts.includes(Number(url.port))
        )
            return { site: site.id, environment: 'development' };
    }
    return null;
}

/** Every production host, for the page traffic rollup. */
export function productionHosts(): string[] {
    return ANALYTICS_SITES.flatMap((site) => site.hosts);
}
