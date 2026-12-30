// region Imports
import { changelogSections } from '@sedaia/lib';
import type { Context } from 'hono';
import type { AppEnv } from '~/env.ts';
import {
    Audit,
    requestMeta,
    sessionPublicId,
    useAdminDatabase,
} from '~/v2/admin/lib';
import type { VerifiedApiKey } from '~/v2/ci/lib';
// endregion

/**
 * The `admin.audit_log` actions the release routes record. Every write records its outcome:
 * `success` inside the transaction that makes the change, `failure` otherwise.
 */
export type ReleaseAction =
    | 'release_project.create'
    | 'release_project.update'
    | 'release_project.manager_add'
    | 'release_project.manager_remove'
    | 'api_key.create'
    | 'api_key.revoke'
    | 'release.create'
    | 'release.update'
    | 'release_label.set'
    | 'release.publish'
    | 'release.schedule'
    | 'release.unschedule'
    | 'release_build.publish'
    | 'release.delete'
    | 'release.restore'
    | 'release_build.delete'
    | 'release_build.restore'
    | 'release_build.create'
    | 'release_build.update'
    | 'release_build.upload'
    | 'release_listing.create'
    | 'release_listing.update'
    | 'release_listing.delete'
    | 'release_listing.sync'
    | 'catalog.cache.purge';

/** Each request's release audit, so the router's error handler can record a throw. */
export const requestAudits = new WeakMap<Context<AppEnv>, Audit>();

/**
 * Sets up a release audit under the signed-in session's user. Call it after `requireSession()`,
 * which every release route has.
 */
export async function releaseAudit(
    c: Context<AppEnv>,
    action: ReleaseAction,
): Promise<Audit> {
    const { session, hash } = c.get('adminSession')!;
    const audit = new Audit({
        db: await useAdminDatabase(c),
        userId: session.user_id,
        username: session.username,
        action,
        ...requestMeta(c),
        sessionId: await sessionPublicId(hash),
    });
    requestAudits.set(c, audit);
    return audit;
}

/**
 * Sets up a release audit under a verified CI API key: no user, the key's id, and the username
 * `ci:<project slug>/<key name>`.
 */
export async function keyReleaseAudit(
    c: Context<AppEnv>,
    action: ReleaseAction,
    key: VerifiedApiKey,
    projectSlug: string,
): Promise<Audit> {
    const audit = new Audit({
        db: await useAdminDatabase(c),
        userId: null,
        apiKeyId: key.id,
        username: `ci:${projectSlug}/${key.name}`,
        action,
        ...requestMeta(c),
    });
    requestAudits.set(c, audit);
    return audit;
}

/**
 * How a changelog or notes edit is recorded, rather than both whole texts: their lengths, and
 * the section headings added and removed.
 */
export function textChange(before: string, after: string) {
    const headings = (text: string) =>
        changelogSections(text).sections.map((section) => section.title);
    const old = headings(before);
    const next = headings(after);
    return {
        oldLength: before.length,
        newLength: after.length,
        headingsAdded: next.filter((title) => !old.includes(title)),
        headingsRemoved: old.filter((title) => !next.includes(title)),
    };
}

/**
 * The fields that differ between two versions of a row, each as `{ old, new }`. Fields in
 * `texts` are recorded with {@link textChange} instead.
 */
export function changedFields<T extends object>(
    before: T,
    after: T,
    texts: readonly (keyof T)[] = [],
): Record<string, unknown> {
    const changed: Record<string, unknown> = {};
    for (const key of Object.keys(after) as (keyof T)[]) {
        const old = before[key];
        const next = after[key];
        if (JSON.stringify(old) === JSON.stringify(next)) continue;
        changed[key as string] =
            texts.includes(key) &&
            typeof old === 'string' &&
            typeof next === 'string'
                ? textChange(old, next)
                : { old, new: next };
    }
    return changed;
}
