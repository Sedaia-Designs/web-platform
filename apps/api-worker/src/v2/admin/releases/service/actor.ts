import type { AppEnv } from '~/env.ts';
import type { VerifiedApiKey } from '~/v2/ci/lib';

/** The admin session's row, as `requireSession()` loads it. */
export type SessionRow = NonNullable<
    AppEnv['Variables']['adminSession']
>['session'];

/** Who a release service call acts for: a signed-in admin user or a verified CI API key. */
export type Actor =
    | { kind: 'user'; session: SessionRow }
    | { kind: 'key'; key: VerifiedApiKey };

/**
 * The user id an actor's writes are recorded under, such as a label's setter. A key has none.
 *
 * @throws Error For a key actor.
 */
export function actorUserId(actor: Actor): string {
    if (actor.kind === 'user') return actor.session.user_id;
    throw new Error('API keys have no user id');
}

/** Who owns an upload: the user who started it, or the key that did. */
export type UploadOwner = { userId: string } | { apiKeyId: string };

/** The owner an actor's uploads are recorded under, and the only one that can finish them. */
export function uploadOwner(actor: Actor): UploadOwner {
    return actor.kind === 'user'
        ? { userId: actor.session.user_id }
        : { apiKeyId: actor.key.id };
}
