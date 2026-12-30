// region Imports
import type { ErrorResponse } from '@sedaia/types/api/v2/responses';
import { bodyLimit } from 'hono/body-limit';
import { PASSWORD_BODY_MAX_BYTES } from '~/v2/admin/constants.ts';
import {
    Audit,
    emailChangedEmail,
    finishEmailChange,
    hashToken,
    InvalidAttempt,
    lockEmailChange,
    requestMeta,
    TOKEN_PATTERN,
    transaction,
    useAdminDatabase,
} from '~/v2/admin/lib';
import type { LockedEmailChange } from '~/v2/admin/lib';
import { createRouter } from '~/lib/router.ts';
import { notifyAccount, takenField } from '../account/shared.ts';
// endregion

/**
 * Confirming a new email address, under `/v2/admin/login/email`.
 *
 * - `POST /`: body `{ token }`, the token from the link `POST /account/email` sent to the new
 *   address. Switches the account to it, drops the pending change and answers 204. The old
 *   address gets a notice. 409 when another account took the address meanwhile.
 *
 * It needs no session: the token shows the address is the user's, and asking for the change
 * already took their password. Every other refused token answers the same 401; the audit log
 * records the reason.
 */
export const email = createRouter();

/** Why the change can't be confirmed, or `null` when it can. */
function refusal(found: LockedEmailChange): string | null {
    if (found.expired) return 'expired';
    if (found.disabled) return 'disabled';
    return null;
}

email.post(
    '/',
    bodyLimit({
        maxSize: PASSWORD_BODY_MAX_BYTES,
        onError: (c) =>
            c.json<ErrorResponse>({ error: 'Request too large' }, 413),
    }),
    async (c) => {
        const body: unknown = await c.req.json().catch(() => null);
        const { token } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { token?: unknown };
        const metadata = requestMeta(c);
        const db = await useAdminDatabase(c);
        // Under the account once found. The token, its hash and both addresses are never recorded
        const audit = new Audit({
            db,
            action: 'account.email.change',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
        });

        if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'malformed_request',
            });
        }

        const tokenHash = await hashToken(token);
        type Outcome =
            { reason: string } | { username: string; oldEmail: string | null };
        let outcome: Outcome;
        try {
            outcome = await transaction(db, async (): Promise<Outcome> => {
                const found = await lockEmailChange(db, tokenHash);
                if (!found) return { reason: 'unknown_token' };
                audit.setUserId(found.user_id).setUsername(found.username);

                const reason = refusal(found);
                if (reason) return { reason };

                await finishEmailChange(db, found.user_id, found.email);
                await audit.success({ hadEmail: found.old_email !== null });
                return { username: found.username, oldEmail: found.old_email };
            });
        } catch (error) {
            if (takenField(error) !== 'email') throw error;
            await audit.record('failure', { reason: 'email_taken' });
            return c.json<ErrorResponse>(
                {
                    error: 'Another account has this address now. Enter a different one on your account page.',
                },
                409,
            );
        }

        if ('reason' in outcome) {
            return audit.fail(
                outcome.reason === 'unknown_token' ? 'failure' : 'denied',
                new InvalidAttempt(c),
                { reason: outcome.reason },
            );
        }

        notifyAccount(
            c,
            { username: outcome.username, email: outcome.oldEmail },
            'email-changed',
            (username) => emailChangedEmail({ username, at: new Date() }),
        );
        return c.body(null, 204);
    },
);
