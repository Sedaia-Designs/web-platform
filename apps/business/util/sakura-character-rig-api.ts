import { fetchApi } from '@sedaia/asyncHelpers';

const SAKURA_CHARACTER_RIG_API_URL = '/v1/products/sakura-character-rig';

export type SacrBranch = 'release' | 'beta' | 'canary';

export interface SacrBuild {
    buildKey: string;
    label: string;
    fileName: string;
    path: string;
    sizeBytes: number;
    sha256: string;
    notes: string | null;
}

export interface SacrRelease {
    version: string;
    date: string | null;
    blenderVersion: string | null;
    blenderVersionBasis: 'stated' | 'current at release' | null;
    changelogRef: string | null;
    changelog: unknown;
    builds: SacrBuild[];
}

export interface SacrBranchCatalog {
    description: string;
    versions: SacrRelease[];
}

export interface SacrCatalog {
    name: string;
    software: string;
    branches: Record<SacrBranch, SacrBranchCatalog>;
}

/** Retrieves the complete Sakura Character Rig release catalog. */
export function getSacrCatalog(): Promise<SacrCatalog> {
    return fetchApi<SacrCatalog>({
        apiRoute: SAKURA_CHARACTER_RIG_API_URL,
        errorMessage: 'Unable to load the Sakura Character Rig catalog',
        requestInit: { cache: 'no-store' },
    });
}

/** Retrieves the version keys available for one release branch. */
export function getSacrVersions(branch: SacrBranch): Promise<string[]> {
    return fetchApi<string[]>({
        apiRoute: `${SAKURA_CHARACTER_RIG_API_URL}/${branch}`,
        errorMessage: `Unable to load Sakura Character Rig ${branch} versions`,
    });
}

/** Retrieves the newest release in one release branch. */
export function getLatestSacrRelease(branch: SacrBranch): Promise<SacrRelease> {
    return fetchApi<SacrRelease>({
        apiRoute: `${SAKURA_CHARACTER_RIG_API_URL}/${branch}/latest`,
        errorMessage: `Unable to load the latest Sakura Character Rig ${branch} release`,
    });
}

/** The API redirects this URL to the current CDN location of the build. */
export function sacrDownloadPath(
    branch: SacrBranch,
    version: string,
    buildKey: string,
): string {
    const major = version.split('.')[0];
    const semver = version.slice(1);
    return `${SAKURA_CHARACTER_RIG_API_URL}/${branch}/${encodeURIComponent(major)}/${encodeURIComponent(semver)}/${encodeURIComponent(buildKey)}`;
}
