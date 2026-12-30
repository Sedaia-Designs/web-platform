/** The `Cache-Tag` on every public render catalog response, purged when a render changes. */
export const CATALOG_RENDERS_TAG = 'catalog-renders';

/**
 * The `Cache-Tag` on a project's public release catalog (`/v2/products/{project}`), purged when
 * one of its published or scheduled releases changes.
 */
export function catalogReleasesTag(projectSlug: string): string {
    return `catalog-releases-${projectSlug}`;
}

/** Most URLs one purge request takes on plans below Enterprise. */
const PURGE_FILES_PER_REQUEST = 30;

/**
 * What a purge reads from the Worker's bindings. The zone and token are unset in local dev,
 * where nothing sits in front of the Worker to purge.
 */
export interface PurgeEnv {
    /** Origin of the asset CDN, such as `https://assets.sedaia-designs.org`. */
    ASSETS_ORIGIN?: string;
    /** The `sedaia-designs.org` zone's ID. */
    CF_ZONE_ID?: string;
    /** A Cloudflare API token limited to Zone → Cache Purge on that zone; a Worker secret. */
    CF_CACHE_PURGE_TOKEN?: string;
}

/** What to purge: cache tags, and R2 keys whose CDN URLs are dropped. */
export interface PurgeTargets {
    tags?: string[];
    /** R2 keys such as `creations/2026/renders/<slug>/preview.webp`. */
    keys?: string[];
}

export type PurgeResult =
    | { status: 'purged' }
    | { status: 'skipped' }
    | { status: 'failed'; message: string };

/**
 * Purges `targets` from Cloudflare's cache through the zone's `purge_cache` API: the tags in one
 * request, then the keys' URLs on the asset CDN in batches. Answers `skipped` when there's
 * nothing to purge or the zone and token aren't set, and `failed` with the first error instead of
 * throwing, since a purge never undoes the change that called for it.
 */
export async function purgeCache(
    env: PurgeEnv,
    { tags = [], keys = [] }: PurgeTargets,
): Promise<PurgeResult> {
    const files = env.ASSETS_ORIGIN
        ? keys.map((key) => `${env.ASSETS_ORIGIN}/${key}`)
        : [];
    if (tags.length === 0 && files.length === 0) return { status: 'skipped' };

    const zone = env.CF_ZONE_ID;
    const token = env.CF_CACHE_PURGE_TOKEN;
    if (!zone || !token) {
        console.warn(
            'Cache not purged: CF_ZONE_ID or CF_CACHE_PURGE_TOKEN is unset',
        );
        return { status: 'skipped' };
    }

    // The API takes tags and files in separate requests
    const bodies: Record<string, string[]>[] = [];
    if (tags.length > 0) bodies.push({ tags });
    for (let i = 0; i < files.length; i += PURGE_FILES_PER_REQUEST) {
        bodies.push({ files: files.slice(i, i + PURGE_FILES_PER_REQUEST) });
    }

    let message: string | undefined;
    for (const body of bodies) {
        const failure = await purgeRequest(zone, token, body);
        if (failure) {
            console.error(`Could not purge the cache: ${failure}`);
            message ??= failure;
        }
    }
    return message === undefined
        ? { status: 'purged' }
        : { status: 'failed', message };
}

/** Sends one purge request. Answers why it failed, or `undefined` once Cloudflare accepted it. */
async function purgeRequest(
    zone: string,
    token: string,
    body: Record<string, string[]>,
): Promise<string | undefined> {
    try {
        const response = await fetch(
            `https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(body),
            },
        );
        const result = (await response.json().catch(() => null)) as {
            success?: boolean;
            errors?: { message?: string }[];
        } | null;
        if (response.ok && result?.success) return undefined;
        return (
            result?.errors?.[0]?.message ??
            `Cloudflare answered ${response.status}`
        );
    } catch (error) {
        return error instanceof Error ? error.message : String(error);
    }
}
