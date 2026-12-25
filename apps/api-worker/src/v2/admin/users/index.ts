// region Imports
import type { Context } from 'hono';
import { z } from 'zod';
import type {
    AdminInviteResponse,
    AdminUser,
} from '@sedaia/types/api/v2/responses';
import type { AppEnv } from '~/env';
import { createRouter } from '~/lib/router.ts';
import {
    adminAuthRateLimit,
    avatarUrl,
    createUser,
    hashPassword,
    InvalidAttempt,
    inviteEmail,
    inviteLink,
    newSessionToken,
    requireElevated,
    requireRole,
    requireSession,
    sendAccountEmail,
    transaction,
    useAdminDatabase,
} from '~/v2/admin/lib';
import {
    DISPLAY_NAME_MAX_LENGTH,
    USERS_BODY_MAX_BYTES,
} from '~/v2/admin/constants.ts';
import {
    auditAccount,
    limitBody,
    readFields,
    readName,
    refuse,
} from '../account/shared';
import {
    extendTemporaryPassword,
    insertInvite,
    listUsers,
    lockTargetUser,
    revokeOpenInvite,
    revokeUserSessions,
    setUserDisabled,
    type AdminUserRow,
    type TargetUserRow,
} from './sql';
// endregion

/**
 * User management under `/v2/admin/users`, for sudoers and root. Every write also needs a
 * passkey step-up.
 *
 * - `GET /`: every account as {@link AdminUser}, by username
 * - `POST /`: `{ username, displayName, email, role }`; creates an account with no usable
 *   password and emails its invite. 201 with {@link AdminInviteResponse}; 409 for a taken
 *   username or email
 * - `POST /{id}/invite`: replaces the invite of an account that isn't set up yet and emails
 *   it. 201 with {@link AdminInviteResponse}; 409 when the account is set up, disabled or
 *   has no email
 * - `DELETE /{id}/invite`: revokes the open invite; 204. 404 when there is none, 409 when
 *   the account is set up
 * - `POST /{id}/disable` and `/enable`: 204. Disabling also signs the account out and
 *   revokes its invite. 403 for root and for your own account
 *
 * 404 for an id no account has. A failed email keeps the account and invite
 * (`emailSent: false`). The invite token goes only into the emailed link.
 */
export const users = createRouter();

// The per-IP limit counts writes only
users.use('*', adminAuthRateLimit, requireSession(), requireRole('sudoer'));

// region Helpers
const userId = z.uuid();

/** Control characters and lone surrogates, which no display name or address may have. */
const UNPRINTABLE = /[\p{Cc}\p{Cs}]/u;
const USERNAME_MAX_LENGTH = 64;
/** No dots, so a username in a security notice can't look like a domain and get linked. */
const USERNAME_PATTERN = /^[a-z0-9_-]+$/;
const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+$/;

/**
 * A row of `listUsers` as the API answers it.
 *
 * @param origin The asset CDN's origin, `c.env.ASSETS_ORIGIN`, for the avatar's URL.
 */
function toAdminUser(row: AdminUserRow, origin: string): AdminUser {
    return {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        email: row.email,
        role: row.role,
        avatarUrl: avatarUrl(origin, row.avatar_key),
        disabled: row.disabled,
        createdAt: row.created_at.toISOString(),
        hasPasskey: row.has_passkey,
        invite: {
            state: row.invite_state,
            expiresAt: row.invite_expires_at?.toISOString() ?? null,
        },
    };
}

/** An invite request's fields. */
interface InviteFields {
    username: string;
    displayName: string;
    email: string;
    role: 'user' | 'sudoer';
}

/** Why an invite request was refused: `reason` for the audit log, `error` for the client. */
interface InvalidField {
    reason: string;
    error: string;
}

/** The fields of an invite request, or the first one that is wrong. */
function readInvite(
    fields: Record<string, unknown>,
): InviteFields | InvalidField {
    const username = readName(fields.username, USERNAME_MAX_LENGTH);
    if (!username || !USERNAME_PATTERN.test(username)) {
        return {
            reason: 'invalid_username',
            error: `The username takes 1 to ${USERNAME_MAX_LENGTH} lowercase letters, digits, - and _`,
        };
    }

    const displayName = readName(fields.displayName, DISPLAY_NAME_MAX_LENGTH);
    if (!displayName || UNPRINTABLE.test(displayName)) {
        return {
            reason: 'invalid_display_name',
            error: `The display name takes 1 to ${DISPLAY_NAME_MAX_LENGTH} characters`,
        };
    }

    const email =
        typeof fields.email === 'string'
            ? fields.email.trim().toLowerCase()
            : '';
    const emailLength = [...email].length;
    if (
        emailLength < 3 ||
        emailLength > 254 ||
        !EMAIL_PATTERN.test(email) ||
        UNPRINTABLE.test(email)
    ) {
        return {
            reason: 'invalid_email',
            error: 'Enter a valid email address',
        };
    }

    const { role } = fields;
    if (role !== 'user' && role !== 'sudoer') {
        return {
            reason: 'invalid_role',
            error: "The role is 'user' or 'sudoer'",
        };
    }

    return { username, displayName, email, role };
}

/** Which field a failed insert found taken, or `null` for any other error. */
function takenField(error: unknown): 'username' | 'email' | null {
    const { code, constraint } = error as {
        code?: unknown;
        constraint?: unknown;
    };
    if (code !== '23505') return null;
    if (constraint === 'users_username_key') return 'username';
    if (constraint === 'users_email_key') return 'email';
    return null;
}

/**
 * Emails a committed invite and answers 201 with the account. A send that fails is
 * audited with its error code and answered with `emailSent: false`.
 */
async function sendInvite(
    c: Context<AppEnv>,
    target: { id: string; username: string; email: string },
    link: string,
    expiresAt: Date,
) {
    const { session } = c.get('adminSession')!;
    const message = inviteEmail({
        username: target.username,
        inviter: session.username,
        link,
        expiresAt,
    });
    const sent = await sendAccountEmail(c.env, target.email, 'invite', message);

    const db = await useAdminDatabase(c);
    if (!sent.sent) {
        const audit = await auditAccount(c, 'users.invite.email');
        await audit.record('failure', {
            userId: target.id,
            username: target.username,
            code: sent.code,
        });
    }

    const [row] = await listUsers(db, target.id);
    if (!row) throw new Error('The invited account is missing');
    return c.json<AdminInviteResponse>(
        { ...toAdminUser(row, c.env.ASSETS_ORIGIN), emailSent: sent.sent },
        201,
    );
}

/** Why an invite can't be resent, as the client is told. */
const RESEND_REFUSALS = {
    unknown_user: 'Unknown user',
    user_disabled: 'This account is disabled',
    already_set_up: 'This account is already set up',
    no_email: 'This account has no email address',
};

/** What a resend's transaction did. */
type ResendOutcome =
    | { refused: keyof typeof RESEND_REFUSALS }
    | {
          refused: null;
          target: { id: string; username: string; email: string };
          expiresAt: Date;
      };

/** Whether the account has never been set up, so an invite still applies to it. */
function isUnset(target: TargetUserRow): boolean {
    return target.password_reset_required && !target.has_passkey;
}
// endregion

// region List
users.get('/', async (c) => {
    const db = await useAdminDatabase(c);
    return c.json<AdminUser[]>(
        (await listUsers(db)).map((row) =>
            toAdminUser(row, c.env.ASSETS_ORIGIN),
        ),
    );
});
// endregion

// region Invite
users.post(
    '/',
    requireElevated(),
    limitBody(USERS_BODY_MAX_BYTES),
    async (c) => {
        const { session } = c.get('adminSession')!;
        const invite = readInvite(await readFields(c));
        const db = await useAdminDatabase(c);
        const audit = await auditAccount(c, 'users.invite');

        if ('error' in invite) {
            await audit.record('failure', { reason: invite.reason });
            return refuse(c, invite.error, 400);
        }
        const { username, displayName, email, role } = invite;

        // The link can throw, so it is built before anything is written
        const { token, hash } = await newSessionToken();
        const link = inviteLink(c.env, token);
        // A password nobody knows. A real hash, so signing in takes as long as for any user
        const secret = await newSessionToken();
        const passwordHash = await hashPassword(secret.token);

        let created: { id: string; expiresAt: Date };
        try {
            created = await transaction(db, async () => {
                const id = await createUser(db, {
                    username,
                    displayName,
                    email,
                    role,
                    temporaryPasswordHash: passwordHash,
                    webauthnUserHandle: crypto.getRandomValues(
                        new Uint8Array(64),
                    ),
                });
                const expiresAt = await insertInvite(
                    db,
                    hash,
                    id,
                    session.user_id,
                );
                await audit.success({ userId: id, username, role });
                return { id, expiresAt };
            });
        } catch (error) {
            const field = takenField(error);
            if (field === null) throw error;
            await audit.record('failure', { reason: `${field}_taken` });
            return refuse(c, `That ${field} is already taken`, 409);
        }

        return sendInvite(
            c,
            { id: created.id, username, email },
            link,
            created.expiresAt,
        );
    },
);
// endregion

// region Resend and Revoke
users.post('/:id/invite', requireElevated(), async (c) => {
    const { session } = c.get('adminSession')!;
    const id = userId.safeParse(c.req.param('id'));
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'users.invite.resend');
    if (!id.success) {
        await audit.record('failure', { reason: 'unknown_user' });
        return refuse(c, 'Unknown user', 404);
    }

    // The link can throw, so it is built before anything is written
    const { token, hash } = await newSessionToken();
    const link = inviteLink(c.env, token);

    const outcome = await transaction(db, async (): Promise<ResendOutcome> => {
        const target = await lockTargetUser(db, id.data);
        if (target === null) return { refused: 'unknown_user' };
        if (target.disabled) return { refused: 'user_disabled' };
        if (!isUnset(target)) return { refused: 'already_set_up' };
        const { email, username, role } = target;
        if (email === null) return { refused: 'no_email' };

        // An account has one open invite, so the old one goes first
        await revokeOpenInvite(db, target.id);
        const expiresAt = await insertInvite(
            db,
            hash,
            target.id,
            session.user_id,
        );
        await extendTemporaryPassword(db, target.id, expiresAt);
        await audit.success({ userId: target.id, username, role });
        return {
            refused: null,
            target: { id: target.id, username, email },
            expiresAt,
        };
    });

    if (outcome.refused !== null) {
        await audit.record('failure', {
            reason: outcome.refused,
            userId: id.data,
        });
        return refuse(
            c,
            RESEND_REFUSALS[outcome.refused],
            outcome.refused === 'unknown_user' ? 404 : 409,
        );
    }

    return sendInvite(c, outcome.target, link, outcome.expiresAt);
});

users.delete('/:id/invite', requireElevated(), async (c) => {
    const id = userId.safeParse(c.req.param('id'));
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'users.invite.revoke');
    if (!id.success) {
        await audit.record('failure', { reason: 'unknown_user' });
        return refuse(c, 'Unknown user', 404);
    }

    const refused = await transaction(db, async () => {
        const target = await lockTargetUser(db, id.data);
        if (target === null) return 'unknown_user';
        if (!isUnset(target)) return 'already_set_up';
        if (!(await revokeOpenInvite(db, target.id))) return 'no_open_invite';

        const { username, role } = target;
        await audit.success({ userId: target.id, username, role });
        return null;
    });

    if (refused !== null) {
        await audit.record('failure', { reason: refused, userId: id.data });
        if (refused === 'already_set_up') {
            return refuse(c, 'This account is already set up', 409);
        }
        return refuse(
            c,
            refused === 'unknown_user' ? 'Unknown user' : 'No open invite',
            404,
        );
    }
    return c.body(null, 204);
});
// endregion

// region Disable and Enable
/**
 * Disables or enables the account in the path. Nobody may do either to root or to
 * their own account.
 */
async function setDisabled(c: Context<AppEnv>, disabled: boolean) {
    const { session } = c.get('adminSession')!;
    const id = userId.safeParse(c.req.param('id'));
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(
        c,
        disabled ? 'users.disable' : 'users.enable',
    );
    if (!id.success) {
        await audit.record('failure', { reason: 'unknown_user' });
        return refuse(c, 'Unknown user', 404);
    }

    const refused = await transaction(db, async () => {
        const target = await lockTargetUser(db, id.data);
        if (target === null) return 'unknown_user';
        if (target.role === 'root') return 'root_target';
        // The row's id, not the path's, which could be in another case
        if (target.id === session.user_id) return 'self_change';

        const { username, role } = target;
        const details = { userId: target.id, username, role };
        await setUserDisabled(db, target.id, disabled);
        if (!disabled) {
            await audit.success(details);
            return null;
        }
        const revokedSessions = await revokeUserSessions(db, target.id);
        const revokedInvite = await revokeOpenInvite(db, target.id);
        await audit.success({ ...details, revokedSessions, revokedInvite });
        return null;
    });

    if (refused === 'unknown_user') {
        await audit.record('failure', { reason: refused, userId: id.data });
        return refuse(c, 'Unknown user', 404);
    }
    if (refused !== null) {
        return audit.fail('denied', new InvalidAttempt(c, 'Forbidden', 403), {
            reason: refused,
            userId: id.data,
        });
    }
    return c.body(null, 204);
}

users.post('/:id/disable', requireElevated(), (c) => setDisabled(c, true));
users.post('/:id/enable', requireElevated(), (c) => setDisabled(c, false));
// endregion
