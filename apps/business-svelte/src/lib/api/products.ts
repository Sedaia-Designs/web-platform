// Typed handlers for the product download catalogs served by the Ktor API under `/v1/products`.
// Ported from apps/business/util/{blender-development,sakura-character-rig}-api.ts. Both catalogs
// are normalized into one `DownloadCatalog` shape so product pages share a download section.
//
// Download links use the API redirect routes (`.../{file|build}`), never a CDN URL built from
// an artifact's bucket-relative `path`. The release-publishing POST API requires a repository
// credential; never call it from here.

const API_URL = '/v1/products';

export type DownloadSource = 'blender-development' | 'sakura-character-rig';

export interface DownloadBuild {
    /** Identifies the build within its release */
    key: string;
    label: string;
    /** Display file size */
    size: string;
    href: string;
    notes: string | null;
}

export interface DownloadRelease {
    version: string;
    /** As published by the API; ISO or MM/DD/YYYY */
    date: string | null;
    blenderVersion: string | null;
    changelog: { title: string; summary: string }[];
    /** Ordered by preference; the first build is selected by default */
    builds: DownloadBuild[];
}

export interface DownloadChannel {
    key: string;
    label: string;
    /** Newest first */
    releases: DownloadRelease[];
}

export type DownloadCatalog = DownloadChannel[];

async function fetchJson<T>(url: string, errorMessage: string): Promise<T> {
    // Default caching: the API's Cache-Control lets the browser reuse a response briefly, and
    // Vercel's CDN serves cached catalogs while it revalidates them against the API.
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${errorMessage}: ${res.status}`);
    return (await res.json()) as T;
}

const formatSize = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

const byVersionDescending = (
    left: { version: string },
    right: { version: string },
) => right.version.localeCompare(left.version, undefined, { numeric: true });

// Blender Development
// GET /v1/products/blender-development -> { name, branches: { beta: { B1: Artifact[] }, canary: { C0: [...] } } }
// GET .../{branch}/{major}/{version}/{fileName} -> 302 redirect to the ZIP

type BlenderDevelopmentBranch = 'beta' | 'canary';

interface BlenderDevelopmentArtifact {
    version: string;
    fileName: string;
    path: string;
    date: string | null;
    size: string | null;
    sizeBytes: number;
    sha256: string;
    notes: string | null;
    license: string | null;
    branch: BlenderDevelopmentBranch;
    major: string;
}

interface BlenderDevelopmentCatalog {
    name: string;
    branches: Partial<
        Record<
            BlenderDevelopmentBranch,
            Record<string, BlenderDevelopmentArtifact[]>
        >
    >;
}

const blenderDevelopmentChannels: {
    key: BlenderDevelopmentBranch;
    label: string;
}[] = [
    { key: 'beta', label: 'Beta' },
    { key: 'canary', label: 'Canary' },
];

function blenderDevelopmentDownloadPath(
    artifact: BlenderDevelopmentArtifact,
): string {
    const segments = [
        artifact.branch,
        artifact.major,
        artifact.version,
        artifact.fileName,
    ];
    return `${API_URL}/blender-development/${segments.map(encodeURIComponent).join('/')}`;
}

async function getBlenderDevelopmentDownloads(): Promise<DownloadCatalog> {
    const catalog = await fetchJson<BlenderDevelopmentCatalog>(
        `${API_URL}/blender-development`,
        'Unable to load the Blender Development catalog',
    );
    return blenderDevelopmentChannels.map(({ key, label }) => ({
        key,
        label,
        releases: Object.values(catalog.branches[key] ?? {})
            .flat()
            .sort(byVersionDescending)
            .map((artifact) => ({
                version: artifact.version,
                date: artifact.date,
                blenderVersion: null,
                changelog: [],
                builds: [
                    {
                        key: artifact.fileName,
                        label: artifact.fileName,
                        size: artifact.size ?? formatSize(artifact.sizeBytes),
                        href: blenderDevelopmentDownloadPath(artifact),
                        notes: artifact.notes,
                    },
                ],
            })),
    }));
}

// Sakura Character Rig
// GET /v1/products/sakura-character-rig -> { name, software, branches: { release|beta|canary: { description, versions } } }
// GET .../{branch}/{major}/{semver}/{buildKey} -> 302 redirect to the archive; `semver` drops the branch letter.

type SacrBranch = 'release' | 'beta' | 'canary';

interface SacrBuild {
    buildKey: string;
    label: string;
    fileName: string;
    path: string;
    sizeBytes: number;
    sha256: string;
    notes: string | null;
}

interface SacrRelease {
    version: string;
    date: string | null;
    blenderVersion: string | null;
    blenderVersionBasis: 'stated' | 'current at release' | null;
    changelogRef: string | null;
    changelog: unknown;
    builds: SacrBuild[];
}

interface SacrCatalog {
    name: string;
    software: string;
    branches: Partial<
        Record<SacrBranch, { description: string; versions: SacrRelease[] }>
    >;
}

const sacrChannels: { key: SacrBranch; label: string }[] = [
    { key: 'release', label: 'Stable' },
    { key: 'beta', label: 'Beta' },
    { key: 'canary', label: 'Canary' },
];

const sacrBuildPriority = (key: string) => {
    switch (key.toLowerCase()) {
        case 'pack':
            return 0;
        case 'standard':
        case 'default':
            return 1;
        case 'lite':
            return 2;
        default:
            return 3;
    }
};

function sacrDownloadPath(
    branch: SacrBranch,
    version: string,
    buildKey: string,
): string {
    const major = version.split('.')[0];
    const semver = version.slice(1);
    return `${API_URL}/sakura-character-rig/${[branch, major, semver, buildKey].map(encodeURIComponent).join('/')}`;
}

/** The changelog is a `{ title: summary }` object; anything else is ignored. */
function sacrChangelog(value: unknown): DownloadRelease['changelog'] {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    return Object.entries(value)
        .filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
        )
        .map(([title, summary]) => ({ title, summary }));
}

async function getSacrDownloads(): Promise<DownloadCatalog> {
    const catalog = await fetchJson<SacrCatalog>(
        `${API_URL}/sakura-character-rig`,
        'Unable to load the Sakura Character Rig catalog',
    );
    return sacrChannels.map(({ key, label }) => ({
        key,
        label,
        releases: (catalog.branches[key]?.versions ?? []).map((release) => ({
            version: release.version,
            date: release.date,
            blenderVersion: release.blenderVersion,
            changelog: sacrChangelog(release.changelog),
            builds: [...release.builds]
                .sort(
                    (left, right) =>
                        sacrBuildPriority(left.buildKey) -
                        sacrBuildPriority(right.buildKey),
                )
                .map((build) => ({
                    key: build.buildKey,
                    label: build.label,
                    size: formatSize(build.sizeBytes),
                    href: sacrDownloadPath(
                        key,
                        release.version,
                        build.buildKey,
                    ),
                    notes: build.notes,
                })),
        })),
    }));
}

/** Retrieves a product's download catalog, normalized into channels of releases. */
export function getDownloadCatalog(
    source: DownloadSource,
): Promise<DownloadCatalog> {
    switch (source) {
        case 'blender-development':
            return getBlenderDevelopmentDownloads();
        case 'sakura-character-rig':
            return getSacrDownloads();
    }
}
