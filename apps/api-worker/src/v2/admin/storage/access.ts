// region Imports
import type { Client } from 'pg';
import type { SessionRow } from '~/v2/admin/lib';
import { STORAGE_BUCKET, STORAGE_KEY_MAX_BYTES } from '~/v2/admin/constants.ts';
import { listUserGrants } from './sql';
// endregion

/**
 * Every storage permission check, in one place. Every storage route goes through
 * these functions: R2 has no per-user permissions, so the Worker enforces them all.
 *
 * 1. Validate the key or folder ({@link normalizeKey}, {@link normalizeFolder}).
 * 2. Load the user's grants ({@link resolveGrants}).
 * 3. Compare their level on the key with the one the action needs
 *    ({@link checkAccess}).
 */

// region Levels
/** The access levels, lowest first. Each includes everything below it. */
export const STORAGE_LEVELS = ['read', 'write', 'delete', 'manage'] as const;

/** One access level, matching the `admin.storage_level` enum. */
export type StorageLevel = (typeof STORAGE_LEVELS)[number];

/** One level held on one folder: a grant row, or root's implicit grant. */
export interface StorageGrant {
    bucket: string;
    /** `''` for the bucket root; otherwise a folder ending in `/`. */
    prefix: string;
    level: StorageLevel;
}

/**
 * Whether `have` includes `need`.
 *
 * @param have The level held, or `null` for none.
 * @param need The level the action needs.
 * @return `true` when `have` is `need` or higher.
 */
export function atLeast(
    have: StorageLevel | null,
    need: StorageLevel,
): boolean {
    return (
        have !== null &&
        STORAGE_LEVELS.indexOf(have) >= STORAGE_LEVELS.indexOf(need)
    );
}
// endregion

// region Keys and folders
/** C0 and C1 control characters, DEL included. */
const CONTROL_CHARACTERS = /\p{Cc}/u;

/** The folder names a grant may use, matching the `storage_grants.prefix` CHECK. */
const GRANTABLE_PREFIX = /^([A-Za-z0-9._-]+\/)+$/;

const encoder = new TextEncoder();

/** A segment between slashes: not empty, and not `.` or `..`. */
function validSegment(segment: string): boolean {
    return segment !== '' && segment !== '.' && segment !== '..';
}

/**
 * The checks keys and folders share: no leading `/`, backslash or control character,
 * unchanged by Unicode NFC normalization, and within R2's key length.
 */
function validPath(path: string): boolean {
    return (
        !path.startsWith('/') &&
        !path.includes('\\') &&
        !CONTROL_CHARACTERS.test(path) &&
        path.normalize('NFC') === path &&
        encoder.encode(path).length <= STORAGE_KEY_MAX_BYTES
    );
}

/**
 * Checks a file key. Keys aren't rewritten, only accepted or refused, so a key that
 * passes is used exactly as sent.
 *
 * @param raw The key from the request.
 * @return The key, or `null` when it's empty, ends in `/`, has an empty, `.` or `..`
 *     segment, or fails the shared checks.
 */
export function normalizeKey(raw: unknown): string | null {
    if (typeof raw !== 'string' || raw === '' || raw.endsWith('/')) return null;
    if (!validPath(raw) || !raw.split('/').every(validSegment)) return null;
    return raw;
}

/**
 * Checks a folder. Folders always end in `/`, so `users/al/` never matches
 * `users/alice/`.
 *
 * @param raw The folder from the request.
 * @return The folder, `''` for the bucket root, or `null` when it doesn't end in `/`,
 *     has an empty, `.` or `..` segment, or fails the shared checks.
 */
export function normalizeFolder(raw: unknown): string | null {
    if (raw === '') return '';
    if (typeof raw !== 'string' || !raw.endsWith('/')) return null;
    if (!validPath(raw) || !raw.slice(0, -1).split('/').every(validSegment))
        return null;
    return raw;
}

/**
 * Whether a folder can carry a grant: stricter than {@link normalizeFolder}, since the
 * database allows only ASCII letters, digits, `.`, `_` and `-` in grant prefixes.
 *
 * @param prefix A folder that already passed {@link normalizeFolder}.
 * @return `true` for `''` or a folder the `storage_grants.prefix` CHECK accepts.
 */
export function isGrantablePrefix(prefix: string): boolean {
    return prefix === '' || GRANTABLE_PREFIX.test(prefix);
}
// endregion

// region Grants
/**
 * Loads the grants a user holds. This is the only place that knows where grants come
 * from; when groups arrive, it adds the grants of the user's groups here, and nothing
 * else changes.
 *
 * @param db The admin database client.
 * @param session The signed-in session.
 * @return Root's implicit `manage` on the bucket root, or the user's grant rows.
 */
export async function resolveGrants(
    db: Client,
    session: Pick<SessionRow, 'user_id' | 'role'>,
): Promise<StorageGrant[]> {
    if (session.role === 'root')
        return [{ bucket: STORAGE_BUCKET, prefix: '', level: 'manage' }];
    return listUserGrants(db, session.user_id);
}

/**
 * A user's level on a key or folder: the highest among the grants whose folder
 * contains it. Grants only add access; there are no deny rules.
 *
 * @param grants The user's grants, from {@link resolveGrants}.
 * @param bucket The bucket.
 * @param path A key or folder that passed {@link normalizeKey} or
 *     {@link normalizeFolder}.
 * @return The level, or `null` when no grant covers it.
 */
export function effectiveLevel(
    grants: readonly StorageGrant[],
    bucket: string,
    path: string,
): StorageLevel | null {
    let best: StorageLevel | null = null;
    for (const grant of grants) {
        if (grant.bucket !== bucket || !path.startsWith(grant.prefix)) continue;
        if (!atLeast(best, grant.level)) best = grant.level;
    }
    return best;
}

/** The outcome of {@link checkAccess}. */
export type AccessCheck =
    | { ok: true; level: StorageLevel }
    | {
          ok: false;
          level: StorageLevel | null;
          /**
           * 404 when the user can't `read` the path, so the panel doesn't reveal that
           * other users' files exist; 403 when they can read it but need more.
           */
          status: 403 | 404;
      };

/**
 * Checks that a user holds `need` on a key or folder.
 *
 * @param grants The user's grants, from {@link resolveGrants}.
 * @param bucket The bucket.
 * @param path A key or folder that passed {@link normalizeKey} or
 *     {@link normalizeFolder}.
 * @param need The level the action needs.
 * @return The level held, and whether it's enough.
 */
export function checkAccess(
    grants: readonly StorageGrant[],
    bucket: string,
    path: string,
    need: StorageLevel,
): AccessCheck {
    const level = effectiveLevel(grants, bucket, path);
    if (level !== null && atLeast(level, need)) return { ok: true, level };
    return { ok: false, level, status: atLeast(level, 'read') ? 403 : 404 };
}

/**
 * The made-up folders to show in a folder that's only an ancestor of the user's
 * grants (say `users/` when they hold `users/alice/`), leading towards each grant
 * without listing R2, so nobody sees the other folders there.
 *
 * @param grants The user's grants, from {@link resolveGrants}.
 * @param bucket The bucket.
 * @param folder A folder that passed {@link normalizeFolder}.
 * @return The child folders on the way to a grant, sorted; empty when no grant lies
 *     below `folder`.
 */
export function ancestorFolders(
    grants: readonly StorageGrant[],
    bucket: string,
    folder: string,
): string[] {
    const folders = new Set<string>();
    for (const grant of grants) {
        if (
            grant.bucket !== bucket ||
            grant.prefix === folder ||
            !grant.prefix.startsWith(folder)
        )
            continue;
        const next = grant.prefix.slice(folder.length).split('/')[0];
        folders.add(`${folder}${next}/`);
    }
    return [...folders].sort();
}
// endregion
