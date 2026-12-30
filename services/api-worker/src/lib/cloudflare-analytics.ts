/**
 * Read access to Cloudflare's analytics: the Workers Analytics Engine SQL API and the GraphQL
 * Analytics API (zone traffic, R2 storage). Used by the hourly rollup, never by a request.
 */

const API_ORIGIN = 'https://api.cloudflare.com/client/v4';

/** How long one analytics query may take. */
const QUERY_TIMEOUT_MS = 15_000;

/** What the analytics queries read from the Worker's bindings; see `AppEnv`. */
export interface CloudflareAnalyticsEnv {
    /** The Cloudflare account's ID. */
    R2_ACCOUNT_ID?: string;
    /** Account Analytics Read, plus Zone Analytics Read on the zones queried. */
    CF_ANALYTICS_TOKEN?: string;
}

/** The account and token, once both are set. */
export interface CloudflareAnalyticsCredentials {
    accountId: string;
    token: string;
}

export class CloudflareAnalyticsError extends Error {
    override name = 'CloudflareAnalyticsError';
}

/** The credentials from `env`, or `null` while either is unset (as in local dev). */
export function analyticsCredentials(
    env: CloudflareAnalyticsEnv,
): CloudflareAnalyticsCredentials | null {
    const accountId = env.R2_ACCOUNT_ID;
    const token = env.CF_ANALYTICS_TOKEN;
    return accountId && token ? { accountId, token } : null;
}

async function post(
    url: string,
    token: string,
    body: string,
    contentType: string,
): Promise<unknown> {
    const response = await fetch(url, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': contentType,
            Accept: 'application/json',
        },
        body,
        signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
    });
    if (!response.ok) {
        const detail = (await response.text().catch(() => '')).slice(0, 300);
        throw new CloudflareAnalyticsError(
            `${url} answered ${response.status}: ${detail}`,
        );
    }
    return response.json();
}

/**
 * Runs `sql` against Analytics Engine and answers its rows. `FORMAT JSON` is added here, so leave
 * it out of `sql`. Numbers can come back as strings (64-bit integers do), so convert what you
 * read with `Number()`. The SQL API takes no parameters: build `sql` only from trusted values.
 */
export async function queryAnalyticsEngine<Row>(
    { accountId, token }: CloudflareAnalyticsCredentials,
    sql: string,
): Promise<Row[]> {
    const json = (await post(
        `${API_ORIGIN}/accounts/${accountId}/analytics_engine/sql`,
        token,
        `${sql.trim()} FORMAT JSON`,
        'text/plain',
    )) as { data?: Row[] };
    if (!Array.isArray(json.data))
        throw new CloudflareAnalyticsError(
            'Analytics Engine answered without a data array',
        );
    return json.data;
}

/** Runs a GraphQL Analytics API query and answers its `data`, throwing on any `errors`. */
export async function queryGraphql<Data>(
    { token }: CloudflareAnalyticsCredentials,
    query: string,
    variables: Record<string, unknown>,
): Promise<Data> {
    const json = (await post(
        `${API_ORIGIN}/graphql`,
        token,
        JSON.stringify({ query, variables }),
        'application/json',
    )) as { data?: Data | null; errors?: { message?: string }[] | null };
    if (json.errors && json.errors.length > 0)
        throw new CloudflareAnalyticsError(
            `GraphQL: ${json.errors.map((error) => error.message).join('; ')}`,
        );
    if (json.data === undefined || json.data === null)
        throw new CloudflareAnalyticsError('GraphQL answered without data');
    return json.data;
}
