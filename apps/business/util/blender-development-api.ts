import { fetchApi } from '@sedaia/asyncHelpers';

const API_URL = '/v1/products/blender-development';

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

export function getBlenderDevelopmentCatalog(): Promise<BlenderDevelopmentCatalog> {
    return fetchApi<BlenderDevelopmentCatalog>({
        apiRoute: API_URL,
        errorMessage: 'Unable to load Blender Development catalog',
        requestInit: { cache: 'no-store' },
    });
}

export function blenderDevelopmentDownloadPath(
    artifact: BlenderDevelopmentArtifact,
): string {
    return `${API_URL}/${encodeURIComponent(artifact.branch)}/${encodeURIComponent(artifact.major)}/${encodeURIComponent(artifact.version)}/${encodeURIComponent(artifact.fileName)}`;
}
