import type { Client } from 'pg';
import type { Audit } from '~/v2/admin/lib';
import {
    cdnPath,
    copyObject,
    downloadsKey,
    ObjectChangedError,
    stagingKey,
} from '../files';
import { lockCdnPaths, type LockedRelease, type PublishedBuild } from '../sql';
import type { ReleaseBuild } from '../types';
import type { Refused } from './outcome';
import { r2Failure } from './refusals';

/** One file to copy as part of a publish, and where it ends up. */
export interface Target {
    build: ReleaseBuild;
    /** The staging key. */
    from: string;
    /** The CDN key, with `downloads/`. */
    to: string;
    /** The CDN path, without `downloads/`. */
    cdnPath: string;
}

/** Where each build of a locked release goes when it's published. */
export function targetsFor(
    locked: LockedRelease,
    builds: readonly ReleaseBuild[],
): Target[] {
    const { release } = locked;
    const branch = locked.branches.find((b) => b.key === release.branchKey)!;
    return builds.map((build) => {
        const path = cdnPath(locked, branch, release.version, build.fileName);
        return {
            build,
            from: stagingKey(build.id, build.fileName),
            to: downloadsKey(path),
            cdnPath: path,
        };
    });
}

/**
 * Removes the copies of a publish or unschedule that didn't go through. A failure here is only
 * logged, so the caller can still answer with its own error.
 */
export async function removeCopies(
    bucket: R2Bucket,
    releaseId: string,
    copies: string[],
): Promise<void> {
    if (copies.length === 0) return;
    try {
        await bucket.delete(copies.splice(0));
    } catch (error) {
        console.error(
            `Could not remove release ${releaseId}'s partial copies`,
            error,
        );
    }
}

/**
 * Deletes the objects a committed publish or unschedule moved away from. A failure is only
 * logged: the change stands, and the leftovers go when the release is deleted.
 */
export async function removeMoved(
    bucket: R2Bucket,
    releaseId: string,
    keys: string[],
): Promise<void> {
    if (keys.length === 0) return;
    try {
        await bucket.delete(keys);
    } catch (error) {
        console.error(
            `Could not remove release ${releaseId}'s moved files`,
            error,
        );
    }
}

/**
 * Copies builds' staged files to their CDN paths under each path's lock, refusing any path that
 * already holds an object, so a published download is never overwritten. Each copy is hashed as
 * it streams and refused when it no longer matches the build's verified SHA-256, since the
 * upload URL outlives the verification. A failed copy removes the copies already made.
 *
 * @param copies Collects each CDN key copied to, so the caller can remove them when its
 *     transaction throws.
 * @return The refusal to answer with, or the builds with their paths.
 */
export async function copyToCdn(
    db: Client,
    bucket: R2Bucket,
    audit: Audit,
    targets: readonly Target[],
    details: Record<string, unknown>,
    copies: string[],
): Promise<Refused | PublishedBuild[]> {
    await lockCdnPaths(
        db,
        targets.map((t) => t.cdnPath),
    );
    try {
        const heads = await Promise.all(targets.map((t) => bucket.head(t.to)));
        const taken = targets
            .filter((_, i) => heads[i] !== null)
            .map((t) => t.cdnPath);
        if (taken.length > 0) {
            await audit.record('failure', {
                reason: 'object_exists',
                paths: taken,
                ...details,
            });
            return {
                ok: false,
                status: 409,
                code: 'object_exists',
                message: `A file is already published at ${taken.join(', ')}, and a published download is never replaced. Rename the build's file or change the version.`,
                extra: { paths: taken },
            };
        }

        for (const target of targets) {
            // Listed first: a copy that fails its hash is already written
            copies.push(target.to);
            await copyObject(
                bucket,
                target.from,
                target.to,
                target.build.contentType,
                target.build.sha256,
            );
        }
    } catch (error) {
        await removeCopies(bucket, details.id as string, copies);
        if (error instanceof ObjectChangedError) {
            const target = targets.find((t) => t.from === error.key)!;
            await audit.record('failure', {
                reason: 'file_changed',
                build: target.build.id,
                expected: error.expected,
                actual: error.actual,
                ...details,
            });
            return {
                ok: false,
                status: 409,
                code: 'file_changed',
                message: `The file of build ${target.build.label} changed after its upload was verified, so nothing was published. Upload the file again.`,
                extra: { builds: [target.build.buildKey] },
            };
        }
        return r2Failure(audit, error, details);
    }
    return targets.map((t) => ({ id: t.build.id, cdnPath: t.cdnPath }));
}
