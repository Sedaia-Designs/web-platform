import { createRouter } from '~/lib/router.ts';
import { useAdminDatabase } from '~/v2/admin/lib';
import { notFound } from '~/v2/admin/releases/request';
import { ciTarget, requireApiKey } from './lib';
import type { CiWhoamiResponse } from './types';

/**
 * `GET /v2/ci/whoami`: the key's name, scope and expiry, and where its builds go (project,
 * allowed branches, the latest release's build names and the file-name template), so a workflow
 * can fail fast. Any scope.
 */
export const whoami = createRouter();

whoami.get('/whoami', requireApiKey('draft'), async (c) => {
    const key = c.get('apiKey')!;
    const target = await ciTarget(
        await useAdminDatabase(c),
        key.projectId,
        key.branches,
    );
    if (!target) return notFound(c);
    return c.json<CiWhoamiResponse>({
        name: key.name,
        scope: key.scope,
        expiresAt: key.expiresAt.toISOString(),
        target,
    });
});
