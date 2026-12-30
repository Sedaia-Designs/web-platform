import { transaction } from '~/v2/admin/lib';
import { planNewBuilds } from '../builds';
import { buildConflictMessage } from '../errors';
import { checkListingVersions } from '../listing-versions';
import type { ReleaseCreateInput } from '../schemas';
import {
    createRelease,
    getProject,
    getRelease,
    insertBuilds,
    listVersionedListings,
    lockProject,
    replaceListingVersions,
} from '../sql';
import type { ReleaseListingVersion, ReleaseResponse } from '../types';
import { normalizeVersion } from '../versions';
import { missing, type Outcome, type ReleaseContext } from './outcome';
import { badRequest, conflict, refuse } from './refusals';

type CreateOutcome =
    | { status: 'missing' }
    | { status: 'refused'; message: string }
    | { status: 'created'; release: ReleaseResponse };

/**
 * Creates a draft release on one of a project's branches, with its builds (without files) and
 * listing versions, and records `release.create` as a `success` inside the transaction.
 *
 * @param input The parsed request body.
 * @param extraDetails Added to the details of every audit entry the call writes, such as a CI
 *     request's `Idempotency-Key`.
 * @return The release as stored, or the refusal, audited as a `failure` unless it's a 404.
 */
export async function createDraft(
    ctx: ReleaseContext,
    slug: string,
    input: ReleaseCreateInput,
    extraDetails: Record<string, unknown> = {},
): Promise<Outcome<{ release: ReleaseResponse }>> {
    const { db, audit } = ctx;
    const project = await getProject(db, slug);
    if (!project) return missing();

    const { branchKey, requires, builds, listingVersions, ...fields } = input;
    const details = { project: slug, branch: branchKey, ...extraDetails };
    const plan = planNewBuilds(builds, project.multiBuild, 0, true);
    if (!plan.ok) return refuse(audit, plan, details);
    const branch = project.branches.find((b) => b.key === branchKey);
    if (!branch) {
        return badRequest(
            audit,
            `branchKey: No branch is named ${branchKey}`,
            details,
        );
    }
    const version = normalizeVersion(fields.version, branch.prefix);
    if (!version.ok) {
        return badRequest(audit, `version: ${version.message}`, details);
    }

    let outcome: CreateOutcome;
    try {
        outcome = await transaction(db, async (): Promise<CreateOutcome> => {
            let versions: ReleaseListingVersion[] = [];
            if (listingVersions !== undefined) {
                const locked = await lockProject(db, slug, project.updatedAt);
                if (!locked) return { status: 'missing' };
                const checked = checkListingVersions(
                    listingVersions,
                    await listVersionedListings(db, locked.project.id),
                );
                if (!checked.ok) {
                    return { status: 'refused', message: checked.message };
                }
                versions = checked.versions;
            }
            const id = await createRelease(db, project.id, {
                branch_key: branchKey,
                version: version.version,
                product_name: fields.productName,
                requires_version: requires?.version ?? null,
                requires_version_basis: requires?.basis ?? null,
                license_name: fields.license,
                changelog_md: fields.changelog,
                notes_md: fields.notes,
                ...(ctx.actor.kind === 'key' && {
                    created_by_api_key: ctx.actor.key.id,
                }),
            });
            await insertBuilds(db, id, plan.builds);
            if (versions.length > 0) {
                await replaceListingVersions(
                    db,
                    { id, projectId: project.id },
                    versions,
                );
            }
            await audit.success({
                id,
                ...details,
                version: version.version,
                builds: plan.builds.map((b) => b.build_key),
                ...(versions.length > 0 && { listingVersions: versions }),
            });
            return { status: 'created', release: (await getRelease(db, id))! };
        });
    } catch (error) {
        const message = buildConflictMessage(error);
        if (!message) throw error;
        return conflict(audit, 'conflict', message, {
            ...details,
            version: version.version,
        });
    }
    switch (outcome.status) {
        case 'missing':
            return missing();
        case 'refused':
            return badRequest(audit, outcome.message, details);
        case 'created':
            return { ok: true, release: outcome.release };
    }
}
