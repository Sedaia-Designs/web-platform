import { createRouter } from '~/lib/router.ts';
import { Audit, requireSession } from '~/v2/admin/lib';
import { AppEnv } from '~/env.ts';
import { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ApiException } from '~/lib/errors.ts';
import { errorHandler } from '~/lib/error-handler.ts';

export const releases = createRouter();

releases.use('*', requireSession());

const requestAudits = new WeakMap<Context<AppEnv>, Audit>();

releases.onError(async (error, c) => {
    const audit = requestAudits.get(c);
    if (
        audit &&
        !(error instanceof HTTPException) &&
        !(error instanceof ApiException)
    ) {
        try {
            await audit.record('failure', {
                reason: 'internal',
                id: c.req.param('id'),
                message: error instanceof Error ? error.message : String(error),
            });
        } catch (auditError) {
            console.error(
                'Could not audit a releases route failure',
                auditError,
            );
        }
    }
    return errorHandler(error, c);
});
