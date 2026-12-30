// Mounted by storage/index.ts, which applies requireSession().
// region Imports
import { createRouter } from '~/lib/router.ts';
import { InvalidAttempt, requireElevated, transaction } from '~/v2/admin/lib';
import { checkAccess, type StorageLevel } from './access';
import { storageAudit } from './audit';
import {
    badRequest,
    notFound,
    openStorageRequest,
    parse,
    readJson,
    refuse,
    storageBodyLimit,
} from './request';
import { grantBody, grantsQuery, idParam } from './schemas';
import {
    deleteGrant,
    getGrant,
    getStorageUser,
    type GrantListing,
    listGrants,
    upsertGrant,
} from './sql';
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
 * outside the ones they manage. Nobody changes or revokes their own grants, so a
 * manager can't lock themselves out by mistake; someone who manages the folder above
 * does it for them. Grants are read only through `resolveGrants` in `access.ts`, which
 * is what changes when groups are added.
 */
export const grants = createRouter();

// region Responses
// Local until the panel consumes them; then they move to @sedaia/types.
/** One grant, as `GET /grants` lists it and `PUT /grants` answers it. */
interface GrantResponse {
    id: string;
    bucket: string;
    prefix: string;
    level: StorageLevel;
    grantee: { username: string; displayName: string };
    /** The granter's username, or `null` once their account is deleted. */
    grantedBy: string | null;
    grantedAt: string;
}

/** `GET /grants` */
interface GrantsResponse {
    bucket: string;
    prefix: string;
    grants: GrantResponse[];
}

function toResponse(row: GrantListing): GrantResponse {
    return {
        id: row.id,
        bucket: row.bucket,
        prefix: row.prefix,
        level: row.level,
        grantee: { username: row.username, displayName: row.display_name },
        grantedBy: row.granted_by_username,
        grantedAt: row.granted_at.toISOString(),
    };
}
// endregion

// region GET /grants
/**
 * `GET /grants?bucket=&prefix=`: the grants on a folder and its subfolders.
 *
 * Needs: `manage` on the folder; 404 for a folder the user can't `read`, 403 for one
 * they can read but not manage.
 *
 * Answers {@link GrantsResponse}: each grant's `id`, `prefix`, `level`, the grantee's
 * username and display name, who granted it, and when, by folder, then by username.
 * Grants on folders above `prefix` aren't listed, even though they also apply in it.
 *
 * Audit: `storage.list_grants`, `denied` only (with bucket and prefix).
 */
grants.get('/', async (c) => {
    // region Request
    const query = parse(grantsQuery, c.req.query());
    if (!query.ok) return badRequest(c, query.message);
    const { bucket, prefix } = query.data;

    const { db, grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.list_grants');
    // endregion

    // region Access
    const access = checkAccess(grants, bucket, prefix, 'manage');
    if (!access.ok) return refuse(c, audit, access, { bucket, prefix });
    // endregion

    const rows = await listGrants(db, bucket, prefix);
    return c.json<GrantsResponse>({
        bucket,
        prefix,
        grants: rows.map(toResponse),
    });
});
// endregion

// region PUT /grants
/**
 * `PUT /grants`: create a grant, or change the level of an existing one.
 *
 * Body: `{ bucket, prefix, username, level }`. One grant per (bucket, prefix, user):
 * an existing grant has its level replaced, and its granter and time updated.
 *
 * Needs: `manage` on the folder and a passkey step-up (`requireElevated`). `manage` is
 * the highest level, so holding it also means `level` can't be above the caller's. The
 * prefix must be `''` or an ASCII folder ending in `/`, matching the database CHECK.
 *
 * Upserts the `admin.storage_grants` row with `granted_by` set to the caller, and writes
 * the audit entry in the same transaction. Answers the grant as a {@link GrantResponse}:
 * 201 when it's new, 200 when it replaced a level.
 *
 * Refuses an unknown or disabled grantee (404), root (400: root already has full
 * access), and the caller themselves (403).
 *
 * Audit: `storage.grant`: `success` in the transaction (with bucket, prefix, grantee,
 * level and the previous level), `failure` for a malformed body, an unknown or disabled
 * grantee or root, `denied` for missing `manage` or a grant to oneself.
 */
grants.put('/', requireElevated(), storageBodyLimit, async (c) => {
    // region Request
    const { session, db, grants } = await openStorageRequest(c);
    const audit = await storageAudit(c, 'storage.grant');

    const body = parse(grantBody, await readJson(c));
    if (!body.ok) return badRequest(c, body.message, audit);
    const { bucket, prefix, username, level } = body.data;
    const target = { bucket, prefix, grantee: username, level };
    // endregion

    // region Access
    const access = checkAccess(grants, bucket, prefix, 'manage');
    if (!access.ok) return refuse(c, audit, access, target);
    // endregion

    // region Load Grantee
    const grantee = await getStorageUser(db, username);
    if (!grantee || grantee.disabled) {
        if (grantee && grantee.id !== session.user_id) {
            audit.setSubject(grantee.id);
        }
        return audit.fail(
            'failure',
            new InvalidAttempt(c, 'Unknown user', 404),
            {
                reason: grantee ? 'grantee_disabled' : 'unknown_grantee',
                ...target,
            },
        );
    }
    // Every entry from here on is about the grantee, unless that is the caller
    if (grantee.id !== session.user_id) audit.setSubject(grantee.id);
    // Root already holds manage on everything; a row would add nothing
    if (grantee.role === 'root') {
        return audit.fail(
            'failure',
            new InvalidAttempt(c, 'Root already has full access', 400),
            { reason: 'grantee_is_root', ...target },
        );
    }
    if (grantee.id === session.user_id) {
        return audit.fail(
            'denied',
            new InvalidAttempt(c, "You can't change your own access", 403),
            { reason: 'grantee_is_self', ...target },
        );
    }
    // endregion

    // region Store Grant
    const stored = await transaction(db, async () => {
        const stored = await upsertGrant(db, {
            bucket,
            prefix,
            level,
            userId: grantee.id,
            grantedBy: session.user_id,
        });
        await audit.success({
            ...target,
            grantId: stored.id,
            granteeId: grantee.id,
            previousLevel: stored.previous_level,
        });
        return stored;
    });

    return c.json<GrantResponse>(
        toResponse({
            id: stored.id,
            bucket,
            prefix,
            level,
            user_id: grantee.id,
            username: grantee.username,
            display_name: grantee.display_name,
            granted_by_username: session.username,
            granted_at: stored.granted_at,
        }),
        stored.previous_level === null ? 201 : 200,
    );
    // endregion
});
// endregion

// region DELETE /grants/{id}
/**
 * `DELETE /grants/{id}`: revoke a grant.
 *
 * Needs: `manage` on the grant's folder and a passkey step-up (`requireElevated`).
 * Revoking someone's home folder grant is allowed; it's a normal grant row. Revoking
 * one's own grant isn't (403).
 *
 * Deletes the row and writes the audit entry in the same transaction. Answers 204, or
 * 404 for a grant that doesn't exist or sits on a folder the caller can't `read`.
 *
 * Audit: `storage.revoke`: `success` in the transaction (with bucket, prefix, grantee
 * and level), `denied` for missing `manage`, a grant the caller can't see, or their own.
 */
grants.delete('/:id', requireElevated(), async (c) => {
    // region Request
    const { session, db, grants } = await openStorageRequest(c);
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
    // Every entry from here on is about the grant's holder, unless that is the caller
    if (grant.user_id !== session.user_id) audit.setSubject(grant.user_id);
    const access = checkAccess(grants, grant.bucket, grant.prefix, 'manage');
    if (!access.ok) return refuse(c, audit, access, target);

    if (grant.user_id === session.user_id) {
        return audit.fail(
            'denied',
            new InvalidAttempt(c, "You can't change your own access", 403),
            { reason: 'grantee_is_self', ...target },
        );
    }
    // endregion

    // region Revoke
    // false: someone else revoked it since it was loaded
    const revoked = await transaction(db, async () => {
        if (!(await deleteGrant(db, id))) return false;
        await audit.success(target);
        return true;
    });
    if (!revoked)
        return notFound(c, audit, { reason: 'unknown_grant', grantId: id });

    return c.body(null, 204);
    // endregion
});
// endregion
