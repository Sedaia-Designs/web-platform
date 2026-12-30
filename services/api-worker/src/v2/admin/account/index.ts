// region Imports
import type {
    AccountResponse,
    EmailChangeResponse,
} from '@sedaia/types/api/v2/responses';
import { createRouter } from '~/lib/router.ts';
import {
    adminAuthRateLimit,
    changePassword,
    checkPassword,
    cancelEmailChange,
    emailChangeRequestedEmail,
    emailConfirmEmail,
    emailConfirmLink,
    emailTaken,
    getAccount,
    getNoticeRecipient,
    getUser,
    hashPassword,
    InvalidAttempt,
    lockNoticeRecipient,
    newSessionToken,
    passwordChangedEmail,
    requireSession,
    requireDangerConfirmed,
    resetFailedLogins,
    revokeOtherSessions,
    rotateSessionToken,
    sendAccountEmail,
    sessionPublicId,
    setSessionCookie,
    startEmailChange,
    transaction,
    updateDisplayName,
    useAdminDatabase,
    verifyPassword,
} from '~/v2/admin/lib';
import {
    ACCOUNT_BODY_MAX_BYTES,
    DISPLAY_NAME_MAX_LENGTH,
    EMAIL_CHANGE_LIFETIME_MINUTES,
    PASSWORD_MAX_LENGTH,
} from '~/v2/admin/constants.ts';
import { passkeys } from './passkeys';
import { sessions } from './sessions';
import {
    auditAccount,
    limitBody,
    notifyAccount,
    readEmail,
    readFields,
    readName,
    refuse,
    toAccount,
} from './shared';
// endregion

/**
 * The signed-in user's own account, under `/v2/admin/account`. Every route acts on the session's
 * user only; none takes a user id.
 *
 * - `GET /`: the profile, as {@link AccountResponse}
 * - `PATCH /`: `{ displayName }`; answers the updated profile
 * - `POST /email`: `{ email }`, behind a password confirmation. Stores the address as pending
 *   and emails it a link to `/confirm-email` (confirmed by `POST /login/email`); the account
 *   keeps its old address until then. Answers {@link EmailChangeResponse}. 400 for an invalid
 *   or unchanged address, 409 for one another account has
 * - `DELETE /email`: drops the pending address; answers the profile, 404 when there is none
 * - `POST /password`: `{ currentPassword, newPassword }`; answers 204, signs out every other
 *   session and moves this one to a new token
 * - `/passkeys`: list, register, rename and remove passkeys
 * - `/sessions`: list the signed-in sessions and sign them out
 *
 * Changing the password or email address, adding or removing a passkey and signing out the other
 * sessions each email the user a notice ({@link notifyAccount}). Entering a new email address
 * tells the current one, and confirming it tells the old one again.
 */
export const account = createRouter();

// The per-IP limit counts writes only; the password check and passkey registration need it
account.use('*', adminAuthRateLimit, requireSession());

account.route('/passkeys', passkeys);
account.route('/sessions', sessions);

// region Profile
account.get('/', async (c) => {
    const { session } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const row = await getAccount(db, session.user_id);
    if (row === null) return new InvalidAttempt(c).respond();
    return c.json<AccountResponse>(toAccount(row, c.env.ASSETS_ORIGIN));
});

account.patch('/', limitBody(ACCOUNT_BODY_MAX_BYTES), async (c) => {
    const { session } = c.get('adminSession')!;
    const fields = await readFields(c);
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'account.profile.update');

    const displayName = readName(fields.displayName, DISPLAY_NAME_MAX_LENGTH);
    if (displayName === undefined || displayName === '') {
        await audit.record('failure', { reason: 'invalid_display_name' });
        return refuse(
            c,
            `The display name takes 1 to ${DISPLAY_NAME_MAX_LENGTH} characters`,
            400,
        );
    }

    const row = await transaction(db, async () => {
        const updated = await updateDisplayName(
            db,
            session.user_id,
            displayName,
        );
        if (updated !== null) {
            await audit.success({
                from: session.display_name,
                to: displayName,
            });
        }
        return updated;
    });
    if (row === null) return new InvalidAttempt(c).respond();
    return c.json<AccountResponse>(toAccount(row, c.env.ASSETS_ORIGIN));
});
// endregion

// region Email
// Behind a password confirmation: the address receives the security notices, so a stolen session
// alone mustn't be able to redirect them. The new address only takes over once the link emailed
// to it is opened, so a typo can't either. The body limit runs first, so an oversized body
// doesn't use the confirmation up
account.post(
    '/email',
    limitBody(ACCOUNT_BODY_MAX_BYTES),
    requireDangerConfirmed(),
    async (c) => {
        const { session } = c.get('adminSession')!;
        const fields = await readFields(c);
        const db = await useAdminDatabase(c);
        const audit = await auditAccount(c, 'account.email.request');

        const email = readEmail(fields.email);
        if (email === undefined) {
            await audit.record('failure', { reason: 'invalid_email' });
            return refuse(c, 'Enter a valid email address', 400);
        }

        // Neither address, nor the token, goes in the audit log
        const { token, hash } = await newSessionToken();
        type Outcome =
            | { refused: 'unknown_user' | 'same_email' | 'email_taken' }
            | {
                  refused: null;
                  current: { username: string; email: string | null };
                  expiresAt: Date;
              };
        const outcome = await transaction(db, async (): Promise<Outcome> => {
            const current = await lockNoticeRecipient(db, session.user_id);
            if (current === null) return { refused: 'unknown_user' };
            if (current.email === email) return { refused: 'same_email' };
            if (await emailTaken(db, email, session.user_id)) {
                return { refused: 'email_taken' };
            }

            const expiresAt = await startEmailChange(
                db,
                session.user_id,
                email,
                hash,
                EMAIL_CHANGE_LIFETIME_MINUTES,
            );
            await audit.success({ hadEmail: current.email !== null });
            return { refused: null, current, expiresAt };
        });

        if (outcome.refused === 'unknown_user') {
            return new InvalidAttempt(c).respond();
        }
        if (outcome.refused === 'email_taken') {
            await audit.record('failure', { reason: 'email_taken' });
            return refuse(c, 'That email is already taken', 409);
        }
        if (outcome.refused !== null) {
            await audit.record('failure', { reason: outcome.refused });
            return refuse(c, 'That is already your email address', 400);
        }

        const { current, expiresAt } = outcome;
        // Awaited, unlike a notice, so the page can say whether the link went out
        const sent = await sendAccountEmail(
            c.env,
            email,
            'email-confirm',
            emailConfirmEmail({
                username: current.username,
                link: emailConfirmLink(c.env, token),
                expiresAt,
            }),
        );
        if (!sent.sent) {
            await audit.record('failure', {
                reason: 'email_not_sent',
                code: sent.code,
            });
        }
        notifyAccount(c, current, 'email-change-requested', (username) =>
            emailChangeRequestedEmail({ username, at: new Date() }),
        );

        const row = await getAccount(db, session.user_id);
        if (row === null) return new InvalidAttempt(c).respond();
        return c.json<EmailChangeResponse>({
            ...toAccount(row, c.env.ASSETS_ORIGIN),
            emailSent: sent.sent,
        });
    },
);

account.delete('/email', async (c) => {
    const { session } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'account.email.cancel');

    if (!(await cancelEmailChange(db, session.user_id))) {
        await audit.record('failure', { reason: 'nothing_pending' });
        return refuse(c, 'No email change is waiting', 404);
    }
    await audit.success();

    const row = await getAccount(db, session.user_id);
    if (row === null) return new InvalidAttempt(c).respond();
    return c.json<AccountResponse>(toAccount(row, c.env.ASSETS_ORIGIN));
});
// endregion

// region Password
/** Thrown inside the password transaction to roll it back; `reason` goes to the audit log. */
class PasswordRollback extends Error {
    constructor(readonly reason: string) {
        super(reason);
    }
}

account.post('/password', limitBody(ACCOUNT_BODY_MAX_BYTES), async (c) => {
    // region Request Info
    const { session, hash } = c.get('adminSession')!;
    const { currentPassword, newPassword } = await readFields(c);
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'account.password.change');
    // endregion
    // region Validate Request
    if (
        typeof currentPassword !== 'string' ||
        typeof newPassword !== 'string' ||
        [...currentPassword].length > PASSWORD_MAX_LENGTH
    ) {
        return audit.fail(
            'failure',
            new InvalidAttempt(c, 'Malformed request', 400),
            { reason: 'malformed_request' },
        );
    }
    // endregion
    // region Load User
    const user = await getUser(db, session.username);
    if (user === null) return new InvalidAttempt(c).respond();
    // Checked before the password, as at sign-in, so a locked account can't keep guessing
    if (user.locked) {
        return audit.fail(
            'denied',
            new InvalidAttempt(
                c,
                'Too many wrong passwords. Try again later',
                403,
            ),
            { reason: 'locked' },
        );
    }
    // endregion
    // region Check Passwords
    // A wrong current password counts toward the lockout, as at sign-in. 400, not 401: the
    // session is still good, and the panel signs out on a 401
    if (!(await verifyPassword(currentPassword, user.password_hash))) {
        return audit.fail(
            'failure',
            new InvalidAttempt(
                c,
                'The current password is incorrect',
                400,
            ).withProfile(db, user.id),
            { reason: 'wrong_password' },
        );
    }
    if (!checkPassword(newPassword)) {
        return audit.fail(
            'failure',
            new InvalidAttempt(c, 'Password must be 8 to 64 characters', 400),
            { reason: 'password_rejected' },
        );
    }
    if (await verifyPassword(newPassword, user.password_hash)) {
        return audit.fail(
            'failure',
            new InvalidAttempt(c, 'Choose a different password', 400),
            { reason: 'same_password' },
        );
    }
    // endregion
    // region Replace Password
    const passwordHash = await hashPassword(newPassword);
    const newToken = await newSessionToken();
    // Read before the change, so a failed read can't fail a request that changed something
    const recipient = await getNoticeRecipient(db, user.id);

    // The password, this session's new token, the other sessions and the audit entry change
    // together or not at all
    let expiresAt: Date;
    try {
        expiresAt = await transaction(db, async () => {
            if (!(await changePassword(db, user.id, passwordHash))) {
                throw new PasswordRollback('reset_required');
            }
            const expires = await rotateSessionToken(db, hash, newToken.hash);
            if (expires === null) throw new PasswordRollback('session_invalid');
            // The session continues under the new token
            audit.setSessionId(await sessionPublicId(newToken.hash));

            const revoked = await revokeOtherSessions(
                db,
                user.id,
                newToken.hash,
            );
            await resetFailedLogins(db, user.id);
            await audit.success({ revokedSessions: revoked });
            return expires;
        });
    } catch (error) {
        if (!(error instanceof PasswordRollback)) throw error;
        return audit.fail('denied', new InvalidAttempt(c), {
            reason: error.reason,
        });
    }

    notifyAccount(c, recipient, 'password-changed', (username) =>
        passwordChangedEmail({ username, at: new Date() }),
    );
    setSessionCookie(c, newToken.token, expiresAt);
    return c.body(null, 204);
    // endregion
});
// endregion
