import { transaction } from '~/v2/admin/lib';
import { changedFields } from '~/v2/admin/releases/audit';
import { planNewBuilds, releaseRefusal } from '~/v2/admin/releases/builds';
import { buildConflictMessage } from '~/v2/admin/releases/errors';
import { deleteBuildFiles } from '~/v2/admin/releases/files';
import type { BuildCreateInput } from '~/v2/admin/releases/schemas';
import type { Outcome, ReleaseContext } from '~/v2/admin/releases/service';
import { missing } from '~/v2/admin/releases/service/outcome';
import { conflict, refuse } from '~/v2/admin/releases/service/refusals';
import {
    deleteDraftBuild,
    getRelease,
    insertBuilds,
    lockRelease,
    updateBuild,
    updateRelease,
    type ReleaseColumns,
} from '~/v2/admin/releases/sql';
import type { ReleaseBuild, ReleaseResponse } from '~/v2/admin/releases/types';
import type { ManifestBuild } from './schemas';

/** A draft's build list made to match a manifest's, by build name. */

/** What matching a manifest against a draft's builds decides for each build. */
export interface BuildSyncPlan {
    /** Same file name, and a verified file that is the manifest's; nothing changes. */
    kept: ReleaseBuild[];
    /** A different file name, or a verified file that isn't the manifest's: forgets it. */
    changed: { build: ReleaseBuild; fileName: string }[];
    /** Manifest builds the draft doesn't have. */
    added: ManifestBuild[];
    /** Draft builds the manifest doesn't name. */
    removed: ReleaseBuild[];
}

/** Whether a verified build's file is the one the manifest declares. */
function sameFile(build: ReleaseBuild, wanted: ManifestBuild): boolean {
    return (
        build.fileName === wanted.fileName &&
        build.sizeBytes === wanted.size &&
        build.contentType === wanted.contentType &&
        build.sha256 === wanted.sha256
    );
}

/**
 * Matches a manifest's builds against a draft's by name. A build whose file isn't verified yet
 * is kept unless its file name changed; a verified one is kept only when its file name, size,
 * content type and hash all match.
 */
export function planBuildSync(
    existing: readonly ReleaseBuild[],
    manifest: readonly ManifestBuild[],
): BuildSyncPlan {
    const plan: BuildSyncPlan = {
        kept: [],
        changed: [],
        added: [],
        removed: [],
    };
    for (const wanted of manifest) {
        const build = existing.find((b) => b.buildKey === wanted.name);
        if (!build) {
            plan.added.push(wanted);
        } else if (
            build.uploaded
                ? sameFile(build, wanted)
                : build.fileName === wanted.fileName
        ) {
            plan.kept.push(build);
        } else {
            plan.changed.push({ build, fileName: wanted.fileName });
        }
    }
    const named = new Set(manifest.map((b) => b.name));
    plan.removed = existing.filter((b) => !named.has(b.buildKey));
    return plan;
}

/** Whether a plan changes any build. */
export function changesBuilds(plan: BuildSyncPlan): boolean {
    return (
        plan.changed.length > 0 ||
        plan.added.length > 0 ||
        plan.removed.length > 0
    );
}

/** What replaces a draft: its texts, when they are to change, and its builds. */
export interface DraftReplacement {
    texts?: { changelog: string; notes: string };
    builds: readonly ManifestBuild[];
    /** Each build's label by build key, for the builds it gains; a missing one uses the name. */
    labels: Record<string, string>;
}

/**
 * Replaces a draft's changelog, notes and build list in one transaction under the release's
 * lock, and records `release.update` as a `success` inside it with the changes. Removed builds
 * go at once, as a draft build's delete does; their staged files, and those of builds whose
 * file was forgotten, are deleted after the commit (a failure is only logged).
 *
 * @param details The audit details every entry of the request carries.
 * @return The release as stored, or the refusal, audited as a `failure` unless it's a 404.
 */
export async function replaceDraft(
    ctx: ReleaseContext,
    releaseId: string,
    replacement: DraftReplacement,
    details: Record<string, unknown>,
): Promise<Outcome<{ release: ReleaseResponse }>> {
    const { db, env, audit } = ctx;
    const discarded: { id: string }[] = [];
    let outcome: Outcome<{ release: ReleaseResponse }>;
    try {
        outcome = await transaction(
            db,
            async (): Promise<Outcome<{ release: ReleaseResponse }>> => {
                const locked = await lockRelease(db, releaseId);
                if (!locked) return missing();
                const refusal = releaseRefusal(locked.release);
                if (refusal) return refuse(audit, refusal, details);
                if (locked.release.state !== 'draft') {
                    return conflict(
                        audit,
                        'published',
                        'This release is already published or scheduled.',
                        details,
                    );
                }

                const plan = planBuildSync(
                    locked.release.builds,
                    replacement.builds,
                );
                const inputs: BuildCreateInput[] = plan.added.map((b) => ({
                    buildKey: b.name,
                    label: replacement.labels[b.name] ?? b.name,
                    notes: null,
                    fileName: b.fileName,
                }));
                const added = planNewBuilds(
                    inputs,
                    locked.multiBuild,
                    plan.kept.length + plan.changed.length,
                );
                if (!added.ok) return refuse(audit, added, details);

                const before = {
                    changelog: locked.release.changelog,
                    notes: locked.release.notes,
                };
                const after = replacement.texts ?? before;
                const columns: Partial<ReleaseColumns> = {};
                if (after.changelog !== before.changelog) {
                    columns.changelog_md = after.changelog;
                }
                if (after.notes !== before.notes)
                    columns.notes_md = after.notes;
                if (Object.keys(columns).length > 0) {
                    await updateRelease(db, releaseId, columns);
                }

                // Removed first, so an added build can take a removed one's file name
                for (const build of plan.removed) {
                    await deleteDraftBuild(db, build.id);
                    discarded.push(build);
                }
                for (const { build, fileName } of plan.changed) {
                    await updateBuild(
                        db,
                        build.id,
                        { file_name: fileName },
                        true,
                    );
                    discarded.push(build);
                }
                if (added.builds.length > 0) {
                    await insertBuilds(db, releaseId, added.builds);
                }

                await audit.success({
                    ...details,
                    changed: changedFields(before, after, [
                        'changelog',
                        'notes',
                    ]),
                    builds: {
                        added: plan.added.map((b) => b.name),
                        changed: plan.changed.map((b) => b.build.buildKey),
                        removed: plan.removed.map((b) => b.buildKey),
                        kept: plan.kept.map((b) => b.buildKey),
                    },
                });
                return {
                    ok: true,
                    release: (await getRelease(db, releaseId))!,
                };
            },
        );
    } catch (error) {
        const message = buildConflictMessage(error);
        if (!message) throw error;
        return conflict(audit, 'conflict', message, details);
    }
    if (!outcome.ok) return outcome;

    // The rows are committed, so a failure leaves only unused staging objects
    for (const build of discarded) {
        try {
            await deleteBuildFiles(env.ASSETS_BUCKET, {
                id: build.id,
                cdnPath: null,
            });
        } catch (error) {
            console.error(
                `Could not remove build ${build.id}'s staged files`,
                error,
            );
        }
    }
    return outcome;
}
