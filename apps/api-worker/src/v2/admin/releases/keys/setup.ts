import {
    CI_API_URL_VARIABLE,
    CI_PROJECT_VARIABLE,
    CI_SECRET_NAME,
} from '~/v2/ci/lib/constants';
import type { ApiKeySetup, CiTarget } from '../types';

/**
 * The repository setup for a key: the secret and variables to add in Forgejo, the target the
 * builds go to and a manifest template to start the workflow's `POST /releases` from. It never
 * holds the token.
 *
 * @param apiOrigin The Worker's public origin (`PUBLIC_API_ORIGIN`).
 * @param target The key's {@link CiTarget}.
 */
export function apiKeySetup(apiOrigin: string, target: CiTarget): ApiKeySetup {
    return {
        secret: { name: CI_SECRET_NAME },
        variables: {
            [CI_API_URL_VARIABLE]: apiOrigin.replace(/\/+$/, ''),
            [CI_PROJECT_VARIABLE]: target.project,
        } as ApiKeySetup['variables'],
        target,
        manifest: {
            branch: target.branches[0]?.key ?? '',
            version: '',
            changelog: '',
            builds: target.builds.map((build) => ({
                name: build.name,
                fileName: build.fileName,
                size: 0,
                contentType: '',
                sha256: '',
            })),
        },
    };
}
