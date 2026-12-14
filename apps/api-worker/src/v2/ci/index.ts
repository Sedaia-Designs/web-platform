import { HTTPException } from 'hono/http-exception';
import { errorHandler } from '~/lib/error-handler.ts';
import { ApiException } from '~/lib/errors.ts';
import { createRouter } from '~/lib/router.ts';
import { closeAdminDatabase } from '~/v2/admin/lib';
import { requestAudits } from '~/v2/admin/releases/audit';
import { releaseBodyLimit } from '~/v2/admin/releases/request';
import { publish } from './publish';
import { releases } from './releases';
import { uploads } from './uploads';
import { whoami } from './whoami';

/**
 * The routes a CI workflow calls with an API key, under `/v2/ci`. See
 * .scratchbook/ci-keys-plan.md.
 *
 * - `GET /whoami`: the key and its publish target (whoami.ts)
 * - `POST /releases`, `PUT /releases/{id}` and `GET /releases/{id}`: the key's own release
 *   (releases.ts)
 * - `POST /releases/{id}/builds/{buildId}/upload/finish`: verifies a build's file (uploads.ts)
 * - `POST /releases/{id}/publish`: publishes the draft, with a `publish` key (publish.ts)
 *
 * Every route needs a key (`Authorization: Bearer sedaia_ci_…`; see `requireApiKey`). There are
 * no cookies, no session and no CORS: CI calls aren't made from browsers. Bodies over
 * `RELEASE_BODY_MAX_BYTES` are answered 413, and refusals take the release routes'
 * `{ code, message }` shape. Every write is audited under the key (`api_key_id`, username
 * `ci:<project>/<key name>`); neither the token nor the `Authorization` header reaches an audit
 * entry or the logs.
 */
export const ci = createRouter();

ci.use('*', closeAdminDatabase);
ci.use('*', releaseBodyLimit);

ci.onError(async (error, c) => {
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
            console.error('Could not audit a CI route failure', auditError);
        }
    }
    return errorHandler(error, c);
});

ci.route('/', whoami);
ci.route('/', releases);
ci.route('/', uploads);
ci.route('/', publish);
