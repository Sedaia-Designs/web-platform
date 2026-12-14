import type { Audit } from '~/v2/admin/lib';
import type { Refusal } from '../request';
import type { Refused } from './outcome';

/** {@link Refused} 400 `invalid_request`, recorded as a `failure`. */
export async function badRequest(
    audit: Audit,
    message: string,
    details: Record<string, unknown> = {},
): Promise<Refused> {
    await audit.record('failure', {
        reason: 'invalid_request',
        message,
        ...details,
    });
    return { ok: false, status: 400, code: 'invalid_request', message };
}

/** {@link Refused} 409 `conflict`, recorded as a `failure` with `reason`. */
export async function conflict(
    audit: Audit,
    reason: string,
    message: string,
    details: Record<string, unknown>,
): Promise<Refused> {
    await audit.record('failure', { reason, message, ...details });
    return { ok: false, status: 409, code: 'conflict', message };
}

/** {@link Refused} for a request's {@link Refusal}: 400 `invalid_request` or 409 `conflict`. */
export function refuse(
    audit: Audit,
    refusal: Refusal,
    details: Record<string, unknown>,
): Promise<Refused> {
    return refusal.status === 400
        ? badRequest(audit, refusal.message, details)
        : conflict(audit, refusal.reason, refusal.message, details);
}

/** {@link Refused} 502 `r2_error` for a failed R2 call, recorded as a `failure` with its message. */
export async function r2Failure(
    audit: Audit,
    error: unknown,
    details: Record<string, unknown>,
): Promise<Refused> {
    const message = error instanceof Error ? error.message : String(error);
    await audit.record('failure', { reason: 'r2_error', message, ...details });
    return {
        ok: false,
        status: 502,
        code: 'r2_error',
        message: 'The file storage could not be reached. Try again.',
    };
}

/** {@link Refused} 409 `stale_row` for a row changed since it was loaded, recorded as a `failure`. */
export async function staleRow(
    audit: Audit,
    details: Record<string, unknown>,
    what: 'project' | 'release' | 'build' | 'listing',
): Promise<Refused> {
    await audit.record('failure', { reason: 'stale_row', ...details });
    return {
        ok: false,
        status: 409,
        code: 'stale_row',
        message: `This ${what} was changed since you opened it. Reload it to see the changes, then edit again.`,
    };
}
