import { createRouter } from '~/lib/router.ts';
import {
    adminAuthRateLimit,
    Audit,
    InvalidAttempt,
    requestMeta,
    requireSession,
    Role,
    touchSession,
    useAdminDatabase,
} from '~/v2/admin/lib';
import { IDLE_TIMEOUT_MINUTES } from '~/v2/admin/constants.ts';

export const session = createRouter();

// AI-written: per-IP limit on every auth write, before any body or database work
session.use('*', requireSession(), adminAuthRateLimit);

interface SessionResponse {
    username: string;
    displayName: string;
    role: Role;
    idleExpiresAt: string;
    absoluteExpiresAt: string;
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

session.post('/keepalive', async (c) => {
    const adminSession = c.get('adminSession')!;
    const { session, hash } = adminSession;
    const { ip, userAgent } = requestMeta(c);
    const db = await useAdminDatabase(c);

    const audit = new Audit({
        db,
        userId: session.user_id,
        username: session.username,
        action: 'auth.password.reset',
        ip: ip,
        userAgent: userAgent,
    });

    if (session.expired || session.idle || session.revoked) {
        return audit.reject('denied', new InvalidAttempt(c), {
            reason: 'invalid_session',
        });
    }

    const touch = await touchSession(db, hash, IDLE_TIMEOUT_MINUTES);
    return c.json({ idleExpiresAt: touch?.toISOString() ?? null });
});
