// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import { createRouter } from '~/lib/router.ts';
import { storageAudit } from './audit';
import { InvalidAttempt, requireElevated } from '~/v2/admin/lib';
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
    const audit = await storageAudit(c, 'storage.list_grants');

    return audit.fail(
        'failure',
        new InvalidAttempt(c, 'Not implemented', 501),
        { reason: 'not_implemented' },
    );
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
grants.put('/', requireElevated(), async (c) => {
    const audit = await storageAudit(c, 'storage.grant');

    return audit.fail(
        'failure',
        new InvalidAttempt(c, 'Not implemented', 501),
        { reason: 'not_implemented' },
    );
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
    const audit = await storageAudit(c, 'storage.revoke');

    return audit.fail(
        'failure',
        new InvalidAttempt(c, 'Not implemented', 501),
        { reason: 'not_implemented' },
    );
});
// endregion
