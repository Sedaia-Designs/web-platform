// Helpers the account routers share: reading a body, auditing under the session's user, and the
// rows as the API answers them.
// region Imports
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type {
    AccountPasskey,
    AccountResponse,
    AccountSession,
    ErrorResponse,
} from '@sedaia/types/api/v2/responses';
import type { AppEnv } from '~/env';
import {
    Audit,
    requestMeta,
    useAdminDatabase,
    type AccountRow,
    type AccountSessionRow,
    type PasskeySummaryRow,
} from '~/v2/admin/lib';
// endregion

/** Answers 413 to a body over `maxSize` bytes, before it is parsed. */
export function limitBody(maxSize: number) {
    return bodyLimit({
        maxSize,
        onError: (c) =>
            c.json<ErrorResponse>({ error: 'Request too large' }, 413),
    });
}

/** The request's JSON body as an object of unknown fields. A body that isn't a JSON object has none. */
export async function readFields(
    c: Context<AppEnv>,
): Promise<Record<string, unknown>> {
    const body: unknown = await c.req.json().catch(() => null);
    return typeof body === 'object' && body !== null && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {};
}

/** An {@link Audit} of `action` under the session's user, with the request's IP and user agent. */
export async function auditAccount(c: Context<AppEnv>, action: string) {
    const { session } = c.get('adminSession')!;
    const { ip, userAgent } = requestMeta(c);
    const db = await useAdminDatabase(c);
    return new Audit({
        db,
        userId: session.user_id,
        username: session.username,
        action,
        ip,
        userAgent,
    });
}

/** Answers `status` with `{ error }`. */
export function refuse(
    c: Context<AppEnv>,
    error: string,
    status: 400 | 404 | 409,
) {
    return c.json<ErrorResponse>({ error }, status);
}

/**
 * A name typed by the user, trimmed. `undefined` when it isn't a string or is longer than
 * `maxLength` once trimmed; `''` when it was only spaces.
 */
export function readName(
    value: unknown,
    maxLength: number,
): string | undefined {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    return [...trimmed].length > maxLength ? undefined : trimmed;
}

/** An `admin.users` row as the account routes answer it. */
export function toAccount(row: AccountRow): AccountResponse {
    return {
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        createdAt: row.created_at.toISOString(),
    };
}

/** An `admin.passkeys` row as the account routes answer it. */
export function toPasskey(row: PasskeySummaryRow): AccountPasskey {
    return {
        id: row.credential_id,
        nickname: row.nickname,
        deviceBound: !row.backup_eligible,
        transports: row.transports,
        createdAt: row.created_at.toISOString(),
        lastUsedAt: row.last_used_at?.toISOString() ?? null,
    };
}

/** An `admin.sessions` row as the account routes answer it. */
export function toSession(row: AccountSessionRow): AccountSession {
    return {
        id: row.id,
        current: row.current,
        createdAt: row.created_at.toISOString(),
        lastActivityAt: row.last_activity_at.toISOString(),
        ip: row.ip,
        userAgent: row.user_agent,
    };
}
