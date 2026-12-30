// Mounted by account/index.ts, which applies requireSession() and the rate limit.
// region Imports
import type {
    AccountSession,
    RevokeSessionsResponse,
} from '@sedaia/types/api/v2/responses';
import { createRouter } from '~/lib/router.ts';
import {
    getNoticeRecipient,
    listAccountSessions,
    revokeAccountSession,
    revokeOtherSessions,
    sessionsSignedOutEmail,
    transaction,
    useAdminDatabase,
} from '~/v2/admin/lib';
import { IDLE_TIMEOUT_MINUTES } from '~/v2/admin/constants.ts';
import { auditAccount, notifyAccount, refuse, toSession } from './shared';
// endregion

/**
 * The signed-in user's live sessions, under `/v2/admin/account/sessions`. Signing out another
 * session needs no step-up: it can only take access away. The current session ends through
 * `/logout` instead.
 *
 * - `GET /`: every live session, most recently active first, as {@link AccountSession}s
 * - `DELETE /{id}`: signs out one other session; answers 204
 * - `POST /revoke-others`: signs out every other session; answers {@link RevokeSessionsResponse}
 */
export const sessions = createRouter();

sessions.get('/', async (c) => {
    const { session, hash } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const rows = await listAccountSessions(
        db,
        session.user_id,
        hash,
        IDLE_TIMEOUT_MINUTES,
    );
    return c.json<AccountSession[]>(rows.map(toSession));
});

sessions.post('/revoke-others', async (c) => {
    const { session, hash } = c.get('adminSession')!;
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'account.session.revoke_others');
    const recipient = await getNoticeRecipient(db, session.user_id);

    const revoked = await transaction(db, async () => {
        const count = await revokeOtherSessions(db, session.user_id, hash);
        await audit.success({ revokedSessions: count });
        return count;
    });
    if (revoked > 0) {
        notifyAccount(c, recipient, 'sessions-signed-out', (username) =>
            sessionsSignedOutEmail({ username, at: new Date() }),
        );
    }
    return c.json<RevokeSessionsResponse>({ revoked });
});

sessions.delete('/:id', async (c) => {
    const { session, hash } = c.get('adminSession')!;
    const id = c.req.param('id');
    const db = await useAdminDatabase(c);
    const audit = await auditAccount(c, 'account.session.revoke');

    const revoked = await transaction(db, async () => {
        const done = await revokeAccountSession(db, session.user_id, id, hash);
        if (done) await audit.success({ sessionId: id });
        return done;
    });
    if (!revoked) {
        await audit.record('failure', {
            reason: 'unknown_session',
            sessionId: id,
        });
        return refuse(c, 'No such session, or it is this one', 404);
    }
    return c.body(null, 204);
});
