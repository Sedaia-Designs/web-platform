import type { ListingState } from '@sedaia/types/api/v2/responses';
import type { z } from 'zod';
import {
    LISTING_SYNC_TIMEOUT_MS,
    LISTING_SYNC_USER_AGENT,
} from '~/v2/admin/constants.ts';

/**
 * Why a listing's sync failed. `not_found` means the listing is gone from its platform, which
 * makes a synced listing `unavailable`; every other reason keeps its state.
 */
export type ListingSyncReason =
    | 'not_found'
    | 'http_error'
    | 'network_error'
    | 'invalid_response'
    | 'unknown_channels'
    | 'xml_id_mismatch'
    | 'unknown_platform'
    | 'invalid_fields';

/** A sync failure with the reason the audit and `sync_error` record. */
export class ListingSyncError extends Error {
    constructor(
        readonly reason: ListingSyncReason,
        message: string,
    ) {
        super(message);
        this.name = 'ListingSyncError';
    }
}

/** What syncing one listing came to. */
export type ListingSyncResult =
    | {
          ok: true;
          snapshot: Record<string, unknown>;
          pageUrl: string;
          state: ListingState;
      }
    | { ok: false; reason: ListingSyncReason; message: string };

/** Turns anything a sync threw into its failed result. */
export function syncFailure(error: unknown): ListingSyncResult {
    if (error instanceof ListingSyncError) {
        return { ok: false, reason: error.reason, message: error.message };
    }
    return {
        ok: false,
        reason: 'invalid_response',
        message: error instanceof Error ? error.message : String(error),
    };
}

/**
 * Fetches a platform's JSON and parses it with `schema`, sending the generic `User-Agent`.
 *
 * @throws ListingSyncError `not_found` on a 404, `http_error` on another failed status,
 *   `network_error` when the request fails or times out, `invalid_response` when the body isn't
 *   what `schema` expects.
 */
export async function fetchPlatformJson<Schema extends z.ZodType>(
    url: string,
    schema: Schema,
): Promise<z.output<Schema>> {
    let response: Response;
    try {
        response = await fetch(url, {
            headers: {
                Accept: 'application/json',
                'User-Agent': LISTING_SYNC_USER_AGENT,
            },
            signal: AbortSignal.timeout(LISTING_SYNC_TIMEOUT_MS),
        });
    } catch (error) {
        throw new ListingSyncError(
            'network_error',
            `${url}: ${error instanceof Error ? error.message : String(error)}`,
        );
    }
    if (response.status === 404) {
        await response.body?.cancel();
        throw new ListingSyncError('not_found', `${url} answered 404`);
    }
    if (!response.ok) {
        await response.body?.cancel();
        throw new ListingSyncError(
            'http_error',
            `${url} answered ${response.status}`,
        );
    }

    let body: unknown;
    try {
        body = await response.json();
    } catch {
        throw new ListingSyncError(
            'invalid_response',
            `${url} didn't answer JSON`,
        );
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new ListingSyncError(
            'invalid_response',
            `${url} answered an unexpected shape (${issue?.path.join('.') || 'body'}: ${issue?.message})`,
        );
    }
    return parsed.data;
}
