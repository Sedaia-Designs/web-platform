import { createRouter } from '~/lib/router.ts';
import {
    adminAuthRateLimit,
    Audit,
    requestMeta,
    requireSession,
    AccountRole,
    useAdminDatabase,
} from '~/v2/admin/lib';

/**
 * The signed-in session, under `/v2/admin/session`.
 *
 * - `GET /`: the session's user and expiry times, as {@link SessionResponse}.
 *   Doesn't count as activity.
 * - `POST /keepalive`: resets the idle timer and answers `{ idleExpiresAt }`.
 */
export const session = createRouter();

session.use('*', adminAuthRateLimit, requireSession());

/** Body of `GET /v2/admin/session`. */
interface SessionResponse {
    username: string;
    displayName: string;
    role: AccountRole;
    /** ISO time the session signs out without activity. */
    idleExpiresAt: string;
    /** ISO time the session ends however active it is. */
    absoluteExpiresAt: string;
    /** ISO time the latest sudo elevation ends (or ended), or `null` if the session never elevated. */
    elevatedUntil: string | null;
}

session.get('/', async (c) => {
    const adminSession = c.get('adminSession')!;
    const { session } = adminSession;

    return c.json<SessionResponse>({
        username: session.username,
        displayName: session.display_name,
        role: session.role,
        idleExpiresAt: session.idle_expires_at.toISOString(),
        absoluteExpiresAt: session.absolute_expires_at.toISOString(),
        elevatedUntil: session.elevated_until?.toISOString() ?? null,
    });
});

// requireSession() already reset the idle timer, as it does for every POST
session.post('/keepalive', async (c) => {
    const { session } = c.get('adminSession')!;
    const { ip, userAgent } = requestMeta(c);
    const db = await useAdminDatabase(c);

    await new Audit({
        db,
        userId: session.user_id,
        username: session.username,
        action: 'session.keepalive',
        ip,
        userAgent,
    }).success();

    return c.json({ idleExpiresAt: session.idle_expires_at.toISOString() });
});
