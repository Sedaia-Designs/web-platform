// region Imports
import type {
    ErrorResponse,
    InviteAcceptResponse,
} from '@sedaia/types/api/v2/responses';
import { PASSWORD_BODY_MAX_BYTES } from '~/v2/admin/constants.ts';
import { bodyLimit } from 'hono/body-limit';
import {
    Audit,
    createSession,
    hashToken,
    InvalidAttempt,
    lockInvite,
    markInviteUsed,
    newSessionToken,
    preLoginExpiry,
    readSessionHash,
    requestMeta,
    revokeSession,
    sessionPublicId,
    setSessionCookie,
    TOKEN_PATTERN,
    transaction,
    useAdminDatabase,
} from '~/v2/admin/lib';
import type { LockedInvite } from '~/v2/admin/lib';
import { createRouter } from '~/lib/router.ts';
// endregion

/**
 * Accepting an emailed invite, under `/v2/admin/login/invite`.
 *
 * - `POST /`: body `{ token }`, the token from the invite link. Uses up the invite,
 *   starts a stage 1 session and answers `{ next: 'password-reset', username }`; the
 *   account is then set up through `/password/reset` and `/enroll`.
 *
 * Every refused token answers the same 401; the audit log records the reason. The
 * account lock doesn't apply: it guards password guessing, and the token is a separate
 * credential.
 */
export const invite = createRouter();

/** Why the invite can't be accepted, or `null` when it can. */
function refusal(found: LockedInvite): string | null {
    if (found.used) return 'used';
    if (found.revoked) return 'revoked';
    if (found.expired) return 'expired';
    if (found.disabled) return 'disabled';
    if (!found.password_reset_required || found.has_passkey) {
        return 'account_set_up';
    }
    return null;
}

// region Accept
invite.post(
    // region Params
    '/',
    // Refuse oversized bodies before parsing them
    bodyLimit({
        maxSize: PASSWORD_BODY_MAX_BYTES,
        onError: (c) =>
            c.json<ErrorResponse>({ error: 'Request too large' }, 413),
    }),
    // endregion
    async (c) => {
        // region Request Info
        const body: unknown = await c.req.json().catch(() => null);
        const { token } = (
            typeof body === 'object' && body !== null ? body : {}
        ) as { token?: unknown };
        const metadata = requestMeta(c);

        const db = await useAdminDatabase(c);
        // endregion
        // region Audit Setup
        // Records this attempt as `auth.invite`, under the invited user once found.
        // The token and its hash are never recorded
        const audit = new Audit({
            db,
            action: 'auth.invite',
            ip: metadata.ip,
            userAgent: metadata.userAgent,
        });
        // endregion
        // region Validate Request
        if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
            return audit.fail('failure', new InvalidAttempt(c), {
                reason: 'malformed_request',
            });
        }
        // endregion
        // region Accept Invite
        const inviteHash = await hashToken(token);
        const previousSession = await readSessionHash(c);
        const session = await newSessionToken();

        // The invite is checked and used up, and the session swapped, together or not
        // at all. The row lock makes a second accept wait, then find it used
        const outcome = await transaction(db, async () => {
            const found = await lockInvite(db, inviteHash);
            if (!found) return { reason: 'unknown_token' };

            // Every entry from here on belongs to this user
            audit.setUserId(found.user_id).setUsername(found.username);

            const reason = refusal(found);
            if (reason) return { reason };

            // Revoke the session this browser already holds, if any, so it can't
            // outlive the new one
            if (previousSession) await revokeSession(db, previousSession);

            await markInviteUsed(db, found.id);
            await createSession(
                db,
                session.hash,
                found.user_id,
                metadata.ip,
                metadata.userAgent,
            );
            audit.setSessionId(await sessionPublicId(session.hash));

            await audit.success({
                replacedSession: previousSession !== null,
            });
            return { username: found.username };
        });
        // endregion
        // region Respond
        if ('reason' in outcome) {
            return audit.fail(
                outcome.reason === 'unknown_token' ? 'failure' : 'denied',
                new InvalidAttempt(c),
                { reason: outcome.reason },
            );
        }

        setSessionCookie(c, session.token, preLoginExpiry());
        return c.json<InviteAcceptResponse>({
            next: 'password-reset',
            username: outcome.username,
        });
        // endregion
    },
);
// endregion
