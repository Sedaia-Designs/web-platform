import type { Catalogs } from '~/v1/catalogs/types';
import { downloadUrl } from '~/v1/catalogs/types';
import type {
    BlenderDevelopmentArtifact,
    RenderCatalogEntry,
} from '@sedaia/types/api/v1/responses';
import {
    BlenderDevelopmentCatalogSchema,
    RenderCatalogEntrySchema,
    SacrCatalogSchema,
} from '~/v1/schemas';
import type { RenderCatalogEntry as CreationRenderCatalogEntry } from '@sedaia/types/api/v2/responses';
import { RenderCatalogEntrySchema as CreationRenderCatalogEntrySchema } from '~/v2/creations/schemas';

/** Test-only: the bindings `app.request()` needs, without a real Hyperdrive. */
export const testEnv = {
    HYPERDRIVE: { connectionString: 'postgresql://unused' },
    ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
} as unknown as Env;

const unused = (): never => {
    throw new Error('Catalog not used by this test');
};

/** Catalogs whose sources throw unless a test replaces them. */
export function fakeCatalogs(overrides: Partial<Catalogs> = {}): Catalogs {
    return {
        sacr: {
            downloadCatalog: unused,
            artifact: unused,
            downloadUrl: (path) => downloadUrl(path),
        },
        blenderDevelopment: {
            downloadCatalog: unused,
            downloadUrl: (path) => downloadUrl(path),
        },
        renders: { renders: unused },
        creationRenders: { renders: unused },
        products: {
            catalog: unused,
            downloadUrl: (path) => downloadUrl(path),
        },
        ...overrides,
    };
}

const sacrBuild = (key: string) => ({
    buildKey: key,
    label: key,
    fileName: `SACR.R7.4.1-${key}.zip`,
    path: `blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-${key}.zip`,
    sizeBytes: 1024,
    sha256: 'abc123',
});

/** Mirrors the Kotlin ProjectRoutesTest catalog; rows omit nullable fields like the views can. */
export const sacrCatalog = SacrCatalogSchema.parse({
    name: 'Sakura Character Rig',
    software: 'Blender',
    branches: {
        release: {
            description: 'Stable releases',
            versions: [
                {
                    version: 'R7.4.1',
                    builds: [sacrBuild('Standard'), sacrBuild('Lite')],
                },
                { version: 'R6.0.0' },
            ],
        },
    },
});

const snapshot: BlenderDevelopmentArtifact = {
    version: '0.1.0-SNAPSHOT',
    fileName: 'BlenderPythonDevelopment-0.1.0-SNAPSHOT.zip',
    path: 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.1.0-SNAPSHOT.zip',
    date: null,
    size: '3.18 MB',
    sizeBytes: 3617149,
    sha256: 'a'.repeat(64),
    notes: null,
    license: 'GNU/GPL V3',
    branch: 'canary',
    major: 'C0',
};

/** Mirrors the Kotlin BlenderDevelopmentRoutesTest artifacts. */
export const blenderArtifacts = {
    snapshot,
    newerSnapshot: {
        ...snapshot,
        version: '0.10.0-SNAPSHOT',
        fileName: 'BlenderPythonDevelopment-0.10.0-SNAPSHOT.zip',
        path: 'jetbrains/blender-pycharm/canary/C0/BlenderPythonDevelopment-0.10.0-SNAPSHOT.zip',
        sizeBytes: 3184574,
    },
    latestBeta: {
        ...snapshot,
        version: '1.0.0-beta.3',
        fileName: 'BlenderPythonDevelopment-1.0.0-beta.3.zip',
        path: 'jetbrains/blender-pycharm/beta/B1/BlenderPythonDevelopment-1.0.0-beta.3.zip',
        branch: 'beta',
        major: 'B1',
    },
} satisfies Record<string, BlenderDevelopmentArtifact>;

/** Groups artifacts by branch and major, as the catalog view does. */
export function blenderCatalogOf(artifacts: BlenderDevelopmentArtifact[]) {
    const branches: Record<
        string,
        Record<string, BlenderDevelopmentArtifact[]>
    > = {};
    for (const artifact of artifacts) {
        ((branches[artifact.branch] ??= {})[artifact.major] ??= []).push(
            artifact,
        );
    }
    return BlenderDevelopmentCatalogSchema.parse({ branches });
}

export function render(slug: string, publishDate: string): RenderCatalogEntry {
    const year = publishDate.slice(0, 4);
    return RenderCatalogEntrySchema.parse({
        slug,
        displayName: slug[0]!.toUpperCase() + slug.slice(1),
        publishDate,
        basePath: `/${year}/${slug}/`,
        originalImage: `${slug}.avif`,
        imagePath: `/${year}/${slug}/${slug}.avif`,
        description: '',
        tags: ['render'],
        uploadTimestamp: `${publishDate}T00:00:00+00:00`,
        contentHash: '0'.repeat(64),
    });
}

/** A published `creation_render_catalog` entry, as `/v2/creations` serves it. */
export function creationRender(
    slug: string,
    publishDate: string,
): CreationRenderCatalogEntry {
    const basePath = `/${publishDate.slice(0, 4)}/renders/${slug}/`;
    return CreationRenderCatalogEntrySchema.parse({
        id: '00000000-0000-4000-8000-000000000000',
        slug,
        displayName: slug[0]!.toUpperCase() + slug.slice(1),
        publishDate,
        basePath,
        originalImage: `${slug}.avif`,
        imagePath: `${basePath}${slug}.avif`,
        imageWidth: 3840,
        imageHeight: 2160,
        imageAlt: slug[0]!.toUpperCase() + slug.slice(1),
        description: '',
        tags: ['render'],
        mature: false,
        uploadTimestamp: `${publishDate}T00:00:00+00:00`,
    });
}
