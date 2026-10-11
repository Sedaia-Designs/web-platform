const API_URL = '/v1/project/blender-development';

export type BlenderDevelopmentBranch = 'beta' | 'canary';

export interface BlenderDevelopmentArtifact {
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

export interface BlenderDevelopmentCatalog {
    name: string;
    branches: Partial<
        Record<
            BlenderDevelopmentBranch,
            Record<string, BlenderDevelopmentArtifact[]>
        >
    >;
}

export async function getBlenderDevelopmentCatalog(): Promise<BlenderDevelopmentCatalog> {
    const response = await fetch(API_URL, { cache: 'no-store' });
    if (!response.ok)
        throw new Error(
            `Unable to load Blender Development catalog: ${response.status}`,
        );
    return (await response.json()) as BlenderDevelopmentCatalog;
}

export function blenderDevelopmentDownloadPath(
    artifact: BlenderDevelopmentArtifact,
): string {
    return `${API_URL}/${encodeURIComponent(artifact.branch)}/${encodeURIComponent(artifact.major)}/${encodeURIComponent(artifact.version)}/${encodeURIComponent(artifact.fileName)}`;
}
