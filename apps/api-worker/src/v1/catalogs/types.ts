import type {
    BlenderDevelopmentArtifact,
    BlenderDevelopmentCatalog,
    RenderCatalogEntry,
    SacrCatalog,
} from '@sedaia/types/api/v1/responses';

/** The published download path and checksum for one SACR build. */
export interface SacrArtifact {
    path: string;
    sha256: string;
}

export interface SacrCatalogSource {
    downloadCatalog(): Promise<SacrCatalog>;
    artifact(
        branch: string,
        version: string,
        build: string,
    ): Promise<SacrArtifact | null>;
    downloadUrl(path: string): string;
}

export interface BlenderDevelopmentCatalogSource {
    downloadCatalog(): Promise<BlenderDevelopmentCatalog>;
    downloadUrl(path: string): string;
}

export interface RenderCatalogSource {
    /** Every render, in the order of the `render_catalog` view. */
    renders(): Promise<RenderCatalogEntry[]>;
}

/** The catalog sources behind /v1. Tests pass fakes through `createApp({ catalogs })`. */
export interface Catalogs {
    sacr: SacrCatalogSource;
    blenderDevelopment: BlenderDevelopmentCatalogSource;
    renders: RenderCatalogSource;
}

export const DEFAULT_ASSETS_ORIGIN = 'https://assets.sedaia-designs.org';

/** The CDN URL of a file under `downloads/`. */
export function downloadUrl(
    path: string,
    origin: string = DEFAULT_ASSETS_ORIGIN,
): string {
    return `${origin.replace(/\/+$/, '')}/downloads/${path.replace(/^\/+/, '')}`;
}

/** Every artifact in a Blender Development catalog, in catalog order. */
export function blenderDevelopmentArtifacts(
    catalog: BlenderDevelopmentCatalog,
): BlenderDevelopmentArtifact[] {
    return Object.values(catalog.branches).flatMap((majors) =>
        Object.values(majors).flat(),
    );
}
