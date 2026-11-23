import { createRouter } from '~/lib/router.ts';
import { adminAuthRateLimit, requireSession } from '~/v2/admin/lib';
import {
    adminAuthRateLimit,
    requireSession,
    Role,
} from '~/v2/admin/lib';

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
