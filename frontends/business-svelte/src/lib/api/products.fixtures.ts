// `/v2/products/{project}` catalogs for the product download tests, in the API's response shape.

import type {
    ProductBuild,
    ProductCatalog,
    ProductListing,
    ProductRelease,
} from '@sedaia/types/api/v2/responses';

export const build = (
    buildKey: string,
    label: string,
    sizeBytes: number,
    notes: string | null = null,
): ProductBuild => ({
    buildKey,
    label,
    notes,
    fileName: `${buildKey}.zip`,
    path: `downloads/${buildKey}.zip`,
    sizeBytes,
    sha256: '0'.repeat(64),
    contentType: 'application/zip',
});

export const release = (
    prefix: string,
    version: string,
    fields: Partial<ProductRelease> = {},
): ProductRelease => ({
    id: `${prefix}${version}`,
    version,
    displayVersion: `${prefix}${version}`,
    major: `${prefix}${version.split('.')[0]}`,
    productName: 'Sakura Character Rig',
    publishDate: null,
    requiresVersion: null,
    requiresVersionBasis: null,
    license: 'GPL-3.0-or-later',
    gitTag: `v${version}`,
    changelog: '',
    notes: '',
    labels: [],
    listingVersions: [],
    builds: [],
    ...fields,
});

export const blenderListing: ProductListing = {
    platform: 'blender-extensions',
    name: 'Blender Extensions',
    domain: 'https://extensions.blender.org/',
    pageUrl: 'https://extensions.blender.org/add-ons/sakura-rig-gui/',
    state: 'pending',
    fields: { extensionId: 'Sakura_Rig_GUI' },
    snapshot: {
        pageUrl: 'https://extensions.blender.org/add-ons/sakura-rig-gui/',
        name: "Sakura's Rig Interfaces",
        tagline: 'A control script',
        type: 'add-on',
        blenderVersionMin: '4.2.0',
        blenderVersionMax: null,
        license: ['SPDX:GPL-3.0-or-later'],
        permissions: null,
        tags: [],
        blocked: false,
        archives: [],
    },
};

export const sacrCatalog: ProductCatalog = {
    slug: 'sakura-character-rig',
    name: 'Sakura Character Rig',
    targetSoftware: 'Blender',
    repositoryUrl: null,
    branches: [
        {
            key: 'release',
            prefix: 'R',
            description: 'Stable releases',
            releases: [
                release('R', '7.4.1', {
                    publishDate: '2025-12-20',
                    requiresVersion: '5.0',
                    requiresVersionBasis: 'stated',
                    changelog:
                        '## Fixed\n\n- Fixed the `eye` controls.\n\n## Lite Rig\n\n- Removed the accessories.',
                    listingVersions: [
                        {
                            platform: 'blender-extensions',
                            identity: 'Sakura_Rig_GUI',
                            name: "Sakura's Rig Interfaces",
                            pageUrl:
                                'https://extensions.blender.org/add-ons/sakura-rig-gui/',
                            version: '3.1.0',
                        },
                    ],
                    builds: [
                        build('Lite', 'Lite', 1048576),
                        build(
                            'default',
                            'Standard',
                            2097152,
                            'Standard build notes',
                        ),
                    ],
                }),
                release('R', '7.4.0'),
            ],
        },
        { key: 'beta', prefix: 'B', description: 'Beta builds', releases: [] },
    ],
    listings: [blenderListing],
};
