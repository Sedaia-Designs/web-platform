// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import { createRouter } from '~/lib/router.ts';
import { InvalidAttempt, requireElevated } from '~/v2/admin/lib';
import { checkAccess } from './access';
import { storageAudit } from './audit';
import {
    badRequest,
    notFound,
    notImplemented,
    openStorageRequest,
    parse,
    readJson,
    refuse,
    storageBodyLimit,
} from './request';
import { grantBody, grantsQuery, idParam } from './schemas';
import { getGrant, getStorageUser } from './sql';
// endregion

/**
 * The permissions allotted to users, under `/v2/admin/storage/grants`.
 *
 * A grant gives one user one level (`read` < `write` < `delete` < `manage`) on one
 * folder in one bucket, and covers everything below it. Grants only add access; a
 * user's level on a key is the highest among the grants whose folder contains it.
 * Root holds `manage` on the whole bucket without any grant rows.
 *
 * Nobody can grant a level higher than they hold on that folder, or grant on a folder
 * outside the ones they manage. Grants are read only through `resolveGrants` in
 * `access.ts`, which is what changes when groups are added.
 */
export const grants = createRouter();

// region GET /grants
/**
 * `GET /grants?bucket=&prefix=`: the grants on a folder and its subfolders.
 *
 * Needs: `manage` on the folder; 404 for a folder the user can't `read`, 403 for one
 * they can read but not manage.
 *
 * Answers each grant's `id`, `prefix`, `level`, the grantee's username and display name,
 * who granted it, and when.
 *
 * Audit: `storage.list_grants`, `denied` only (with bucket and prefix).
 */
grants.get('/', async (c) => {
    // region Request
    const query = parse(grantsQuery, c.req.query());
    if (!query.ok) return badRequest(c, query.message);
    const { bucket, prefix } = query.data;

    const { grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.list_grants');
    // endregion

    // region Access
    const access = checkAccess(grants, bucket, prefix, 'manage');
    if (!access.ok) return refuse(c, audit, access, { bucket, prefix });
    // endregion

    // TODO: list the grants on prefix and its subfolders, with grantee and granter
    return notImplemented(c);
});
// endregion

// region PUT /grants
/**
 * `PUT /grants`: create a grant, or change the level of an existing one.
 *
 * Body: `{ bucket, prefix, username, level }`. One grant per (bucket, prefix, user):
 * an existing grant has its level replaced.
 *
 * Needs: `manage` on the folder, a passkey step-up (`requireElevated`), and `level` no
 * higher than the caller's own level there. The prefix must be `''` or a folder ending
 * in `/`, matching the database CHECK.
 *
 * Upserts the `admin.storage_grants` row with `granted_by` set to the caller, and writes
 * the audit entry (`storage.grant`, with bucket, prefix, grantee, and old and new
 * level). Answers the grant as stored. An unknown or disabled grantee answers 404.
 *
 * Audit: `storage.grant`: `success` in the transaction, `failure` for an unknown grantee
 * or an invalid prefix, `denied` for missing `manage` or a level above the caller's.
 */
grants.put('/', requireElevated(), storageBodyLimit, async (c) => {
    // region Request
    const { db, grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.grant');

    const body = parse(grantBody, await readJson(c));
    if (!body.ok) return badRequest(c, body.message, audit);
    const { bucket, prefix, username, level } = body.data;
    const target = { bucket, prefix, grantee: username, level };
    // endregion

    // region Access
    // manage is the highest level, so holding it also covers "no higher than your own"
    const access = checkAccess(grants, bucket, prefix, 'manage');
    if (!access.ok) return refuse(c, audit, access, target);
    // endregion

    // region Load Grantee
    const grantee = await getStorageUser(db, username);
    if (!grantee || grantee.disabled) {
        return audit.fail(
            'failure',
            new InvalidAttempt(c, 'Unknown user', 404),
            {
                reason: grantee ? 'grantee_disabled' : 'unknown_grantee',
                ...target,
            },
        );
    }
    // Root already holds manage on everything; a row would add nothing
    if (grantee.role === 'root') {
        return audit.fail(
            'failure',
            new InvalidAttempt(c, 'Root already has full access', 400),
            { reason: 'grantee_is_root', ...target },
        );
    }
    // endregion

    // TODO: upsert the grant for grantee.id with granted_by the caller, and
    //       audit.success() with the old and new level in the same transaction
    return notImplemented(c);
});
// endregion

// region DELETE /grants/{id}
/**
 * `DELETE /grants/{id}`: revoke a grant.
 *
 * Needs: `manage` on the grant's folder and a passkey step-up (`requireElevated`).
 * Revoking someone's home folder grant is allowed; it's a normal grant row.
 *
 * Deletes the row and writes the audit entry (`storage.revoke`, with bucket, prefix,
 * grantee and level). Answers 204, or 404 for a grant that doesn't exist or sits on a
 * folder the caller can't `read`.
 *
 * Audit: `storage.revoke`: `success` in the transaction, `denied` for missing `manage`
 * or a grant the caller can't see.
 */
grants.delete('/:id', requireElevated(), async (c) => {
    // region Request
    const { db, grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.revoke');

    const params = parse(idParam, c.req.param());
    if (!params.ok) return notFound(c, audit, { reason: 'unknown_grant' });
    const { id } = params.data;
    // endregion

    // region Load Grant
    const grant = await getGrant(db, id);
    if (!grant)
        return notFound(c, audit, { reason: 'unknown_grant', grantId: id });
    const target = {
        grantId: id,
        bucket: grant.bucket,
        prefix: grant.prefix,
        grantee: grant.username,
        level: grant.level,
    };
    // endregion

    // region Access
    const access = checkAccess(grants, grant.bucket, grant.prefix, 'manage');
    if (!access.ok) return refuse(c, audit, access, target);
    // endregion

    // TODO: delete the row and audit.success(target) in one transaction; answer 204
    return notImplemented(c);
});
// endregion
