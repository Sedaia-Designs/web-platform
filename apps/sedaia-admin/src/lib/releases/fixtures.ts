import type { AccountRole } from '@sedaia/types/database';
import { toDeadlines, type SessionState } from '~/lib/session/context';
import type {
    ReleaseBranchSummary,
    ReleaseBuild,
    ReleaseBuildSummary,
    ReleaseListingDetail,
    ReleaseProjectResponse,
    ReleaseResponse,
    ReleaseSummary,
} from '~/types';

// Test data for the release specs. Not exported from the index, so it stays out of the app bundle.

const PREFIXES: Record<string, string> = {
    release: 'R',
    beta: 'B',
    canary: 'C',
};

/** A build with a verified file, overridable. */
export function build(
    overrides: Partial<ReleaseBuildSummary> = {},
): ReleaseBuildSummary {
    return {
        id: crypto.randomUUID(),
        buildKey: 'Pack',
        label: 'Pack',
        fileName: 'SACR.R7.4.1_Pack.blend',
        sizeBytes: 1024,
        uploaded: true,
        published: true,
        deleteAfter: null,
        ...overrides,
    };
}

/** A published release on `release`, overridable; the prefix follows the branch. */
export function release(
    overrides: Partial<ReleaseSummary> = {},
): ReleaseSummary {
    const branchKey = overrides.branchKey ?? 'release';
    const version = overrides.version ?? '7.4.1';
    const prefix = PREFIXES[branchKey] ?? 'X';
    return {
        id: crypto.randomUUID(),
        projectSlug: 'sakura-character-rig',
        branchKey,
        version,
        displayVersion: `${prefix}${version}`,
        major: `${prefix}${version.split('.')[0]}`,
        state: 'published',
        publishDate: '2026-11-01',
        undated: false,
        hidden: false,
        labels: [],
        listingVersions: [],
        builds: [build()],
        createdByApiKey: null,
        updatedAt: '2026-11-01T12:00:00.000Z',
        deleteAfter: null,
        ...overrides,
    };
}

/** A build with everything the editor shows, overridable. */
export function fullBuild(overrides: Partial<ReleaseBuild> = {}): ReleaseBuild {
    return {
        ...build(),
        notes: null,
        sha256: 'a'.repeat(64),
        contentType: 'application/octet-stream',
        uploadedAt: '2026-10-30T12:00:00.000Z',
        cdnPath: 'blender/sakura-character-rig/R7/7.4.1/SACR.R7.4.1_Pack.blend',
        publishedAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-01T12:00:00.000Z',
        ...overrides,
    };
}

/** A published release as the editor loads it, overridable; the prefix follows the branch. */
export function releaseDetail(
    overrides: Partial<ReleaseResponse> = {},
): ReleaseResponse {
    const { builds, ...summary } = release(overrides);
    void builds;
    return {
        ...summary,
        builds: [fullBuild()],
        productName: null,
        requiresVersion: '5.0',
        requiresVersionBasis: 'stated',
        license: 'MIT',
        changelog: '## Added\n\n- Face rig',
        notes: '',
        gitTag: `v${summary.version}`,
        createdAt: '2026-10-30T12:00:00.000Z',
        ...overrides,
    };
}

/** A Blender Extensions listing synced as live, overridable. */
export function listingDetail(
    overrides: Partial<ReleaseListingDetail> = {},
): ReleaseListingDetail {
    return {
        id: crypto.randomUUID(),
        platform: 'blender-extensions',
        fields: { extensionId: 'Sakura_Rig_GUI' },
        identity: 'Sakura_Rig_GUI',
        snapshot: { name: "Sakura's Rig Interfaces", archives: [] },
        pageUrl: null,
        state: 'live',
        syncedAt: '2026-12-10T12:00:00.000Z',
        syncError: null,
        hidden: false,
        perReleaseVersions: true,
        versionScheme: 'semver',
        displayOrder: 0,
        updatedAt: '2026-12-10T12:00:00.000Z',
        name: 'Blender Extensions',
        domain: 'https://extensions.blender.org/',
        ...overrides,
    };
}

/** A branch summary, overridable. */
export function branch(
    key: string,
    overrides: Partial<ReleaseBranchSummary> = {},
): ReleaseBranchSummary {
    return {
        key,
        prefix: PREFIXES[key] ?? 'X',
        description: `${key} channel`,
        latest: null,
        drafts: 0,
        scheduled: 0,
        ...overrides,
    };
}

/** The Sakura Character Rig project with its three branches, overridable. */
export function project(
    overrides: Partial<ReleaseProjectResponse> = {},
): ReleaseProjectResponse {
    return {
        id: crypto.randomUUID(),
        slug: 'sakura-character-rig',
        name: 'Sakura Character Rig',
        cdnPrefix: 'blender/sakura-character-rig/',
        multiBuild: true,
        versionFolders: true,
        targetSoftware: 'Blender',
        repositoryUrl: null,
        gitTagFormat: 'v{version}',
        fileNameTemplate: 'SACR.{prefix}{version}_{build}.blend',
        changelogPresets: ['Added', 'Changed', 'Fixed', 'Removed'],
        updatedAt: '2026-11-01T12:00:00.000Z',
        published: true,
        branches: [branch('release'), branch('beta'), branch('canary')],
        listings: [],
        canManage: true,
        ...overrides,
    };
}

/** A signed-in session with `role`, for pages that read the session context. */
export function sessionState(role: AccountRole = 'root'): SessionState {
    const session = {
        username: 'sakura',
        displayName: 'Sakura',
        role,
        avatarUrl: null,
        idleExpiresAt: '2999-01-01T00:00:00.000Z',
        absoluteExpiresAt: '2999-01-01T00:00:00.000Z',
        elevatedUntil: null,
    };
    return {
        session: () => session,
        deadlines: () => toDeadlines(session),
        extendIdle: () => {},
        setElevatedUntil: () => {},
        applySession: () => {},
        now: () => 0,
        tick: () => {},
    };
}
