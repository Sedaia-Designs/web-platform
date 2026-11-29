import type {
    BlenderDevelopmentArtifact,
    BlenderDevelopmentCatalog,
    RenderCatalogEntry,
    SacrCatalog,
} from '@sedaia/types/api/v1/responses';
import type { RenderCatalogEntry as CreationRenderCatalogEntry } from '@sedaia/types/api/v2/responses';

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

export interface CreationRenderCatalogSource {
    /** Every published render, in the order of the `creation_render_catalog` view. */
    renders(): Promise<CreationRenderCatalogEntry[]>;
}

/**
 * The public catalog sources behind /v1 and /v2/creations. Tests pass fakes through
 * `createApp({ catalogs })`.
 */
export interface Catalogs {
    sacr: SacrCatalogSource;
    blenderDevelopment: BlenderDevelopmentCatalogSource;
    /** The legacy `project_renders` catalog, for `/v1/creations`. */
    renders: RenderCatalogSource;
    /** The `creation_renders` catalog, for `/v2/creations`. */
    creationRenders: CreationRenderCatalogSource;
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
