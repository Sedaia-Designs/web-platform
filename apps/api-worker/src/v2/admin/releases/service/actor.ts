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
 * The user id an actor's writes are recorded under, such as an upload's owner or a label's
 * setter. A key has none: columns like `admin.storage_uploads.user_id` are `NOT NULL`, so
 * key-backed writes of them wait for the schema change.
 *
 * @throws Error For a key actor.
 */
export function actorUserId(actor: Actor): string {
    if (actor.kind === 'user') return actor.session.user_id;
    throw new Error('API keys have no user id yet');
}
