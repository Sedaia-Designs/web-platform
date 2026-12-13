import type {
    ProductBranch,
    ProductBuild,
    ProductCatalog,
    ProductRelease,
} from '@sedaia/types/api/v2/responses';
import { ResourceNotFoundException } from '~/lib/errors';
import { normalizeVersion } from '~/v2/admin/releases/versions';

/**
 * Lookups over one project's `release_catalog` document. The view holds only what is public
 * (published, due, not hidden, not being deleted, and only published builds not being deleted),
 * so every route reads it and nothing else. Each throws a 404 when the thing asked for isn't there.
 */

export function findBranch(
    catalog: ProductCatalog,
    branchKey: string,
): ProductBranch {
    const branch = catalog.branches.find(({ key }) => key === branchKey);
    if (!branch) throw new ResourceNotFoundException('Branch not found');
    return branch;
}

/**
 * The branch's release labelled Latest, else its highest version. The view lists releases
 * highest version first (by `version_sort`), so the fallback is the first one.
 */
export function latestRelease(branch: ProductBranch): ProductRelease {
    const release =
        branch.releases.find(({ labels }) => labels.includes('latest')) ??
        branch.releases[0];
    if (!release) throw new ResourceNotFoundException('Release not found');
    return release;
}

/**
 * The release with this version, which may carry the branch's prefix (`R7.4.1` or `7.4.1`).
 * Another branch's prefix, or anything that isn't a version, is not found.
 */
export function findRelease(
    branch: ProductBranch,
    input: string,
): ProductRelease {
    const normalized = normalizeVersion(input, branch.prefix);
    const release = normalized.ok
        ? branch.releases.find(({ version }) => version === normalized.version)
        : undefined;
    if (!release) throw new ResourceNotFoundException('Release not found');
    return release;
}

export function findBuild(
    release: ProductRelease,
    buildKey: string,
): ProductBuild {
    const build = release.builds.find((build) => build.buildKey === buildKey);
    if (!build) throw new ResourceNotFoundException('Build not found');
    return build;
}
