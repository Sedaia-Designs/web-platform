import type {
    ProductBranch,
    ProductBuild,
    ProductCatalog,
    ProductRelease,
} from '@sedaia/types/api/v2/responses';
import type { Context } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import type { AppEnv } from '~/env';
import { useDatabase } from '~/lib/database';
import { databaseCatalogs } from '~/v1/catalogs/database';
import { fakeCatalogs, testEnv } from '~/test/fixtures';
import { ProductCatalogSchema } from './schemas.ts';

vi.mock('~/lib/database', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/lib/database')>()),
    useDatabase: vi.fn(),
}));

beforeEach(() => void vi.spyOn(console, 'log').mockImplementation(() => {}));

const SHA = 'a'.repeat(64);

function build(key: string, path: string): ProductBuild {
    const fileName = path.slice(path.lastIndexOf('/') + 1);
    return {
        buildKey: key,
        label: key,
        notes: null,
        fileName,
        path,
        sizeBytes: 1024,
        sha256: SHA,
        contentType: 'application/octet-stream',
    };
}

function release(
    prefix: string,
    version: string,
    fields: Partial<ProductRelease> = {},
): ProductRelease {
    return {
        id: `00000000-0000-4000-8000-${version.replace(/\D/g, '').padStart(12, '0')}`,
        version,
        displayVersion: `${prefix}${version}`,
        major: `${prefix}${version.split('.')[0]}`,
        productName: 'Sakura Character Rig',
        publishDate: '2026-01-01',
        requiresVersion: null,
        requiresVersionBasis: null,
        license: null,
        gitTag: `v${version}`,
        changelog: '',
        notes: '',
        labels: [],
        listingVersions: [],
        builds: [],
        ...fields,
    };
}

const sacrPath = (version: string, file: string) =>
    `blender/sakura-character-rig/release/R${version.split('.')[0]}/${version}/${file}`;

/** Sakura's Rig Interfaces on Blender Extensions, as a sync stores it. */
const rigInterfaces = {
    platform: 'blender-extensions',
    pageUrl: 'https://extensions.blender.org/add-ons/sakura-rig-gui/',
    state: 'live',
    fields: { extensionId: 'Sakura_Rig_GUI' },
    snapshot: {
        pageUrl: 'https://extensions.blender.org/add-ons/sakura-rig-gui/',
        name: "Sakura's Rig Interfaces",
        tagline: "A control script for use with Sakura's Rigs",
        type: 'add-on',
        blenderVersionMin: '4.2.0',
        blenderVersionMax: null,
        license: ['SPDX:GPL-3.0-or-later'],
        permissions: null,
        tags: ['Rigging', 'User Interface'],
        blocked: false,
        archives: [
            {
                version: '3.1.0',
                archiveUrl:
                    'https://extensions.blender.org/download/sha256:98421bd6/add-on-sakura-rig-gui-v3.1.0.zip',
                archiveSize: 23119,
                archiveHash: 'sha256:98421bd6',
                platforms: [],
            },
        ],
    },
} as const;

/** A SACR document as `release_catalog` serves it: highest version first in each branch. */
const sacr: ProductCatalog = ProductCatalogSchema.parse({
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
                release('R', '7.5.0', {
                    builds: [
                        build(
                            'Standard',
                            sacrPath('7.5.0', 'SACR.R7.5.0_Standard.blend'),
                        ),
                    ],
                }),
                release('R', '7.4.1', {
                    labels: ['latest', 'recommended'],
                    builds: [
                        build(
                            'Pack',
                            sacrPath('7.4.1', 'SACR.R7.4.1_Pack.zip'),
                        ),
                        {
                            ...build(
                                'Lite',
                                sacrPath('7.4.1', 'SACR.R7.4.1_Lite.zip'),
                            ),
                            sha256: 'b'.repeat(64),
                        },
                    ],
                }),
                release('R', '6.2.0'),
            ],
        },
        {
            key: 'beta',
            prefix: 'B',
            description: 'Betas',
            releases: [
                release('B', '8.0.0-beta.2', {
                    builds: [
                        build(
                            'Standard',
                            'blender/sakura-character-rig/beta/B8/8.0.0-beta.2/SACR.B8.0.0-beta.2_Standard.blend',
                        ),
                    ],
                }),
                release('B', '8.0.0-beta.1'),
            ],
        },
        { key: 'canary', prefix: 'C', description: 'Canaries', releases: [] },
    ],
    listings: [rigInterfaces],
});

/** Blender Development: single-build releases without version folders. */
const blenderDevelopment: ProductCatalog = ProductCatalogSchema.parse({
    slug: 'blender-development',
    name: 'Blender Development',
    targetSoftware: 'JetBrains IDEs',
    repositoryUrl: null,
    branches: [
        {
            key: 'beta',
            prefix: 'B',
            description: 'Betas',
            releases: [
                release('B', '1.0.0-beta.3', {
                    productName: 'Blender Development',
                    builds: [
                        build(
                            'bundle',
                            'jetbrains/blender-pycharm/beta/B1/BlenderPythonDevelopment-1.0.0-beta.3.zip',
                        ),
                    ],
                }),
            ],
        },
    ],
    listings: [],
});

const catalogs = {
    [sacr.slug]: sacr,
    [blenderDevelopment.slug]: blenderDevelopment,
};

function get(path: string, init: RequestInit = {}) {
    const catalog = vi.fn(async (project: string) => catalogs[project] ?? null);
    const app = createApp({
        catalogs: () =>
            fakeCatalogs({
                products: {
                    catalog,
                    downloadUrl: (path) =>
                        `https://assets.sedaia-designs.org/downloads/${path}`,
                },
            }),
    });
    return app.request(path, init, testEnv);
}

const SACR = '/v2/products/sakura-character-rig';

async function expectNotFound(res: Response, message: string) {
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ code: 'not_found', message });
    expect(res.headers.get('Cache-Control')).toBeNull();
    expect(res.headers.get('Cache-Tag')).toBeNull();
}

function expectCached(
    res: Response,
    tag = 'catalog-releases-sakura-character-rig',
) {
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=60');
    expect(res.headers.get('CDN-Cache-Control')).not.toBeNull();
    expect(res.headers.get('Cache-Tag')).toBe(tag);
}

describe('GET /v2/products/{project}', () => {
    it("answers the project's catalog with its cache tag", async () => {
        const res = await get(SACR);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(sacr);
        expectCached(res);
    });

    it('tags each project with its own slug', async () => {
        const res = await get('/v2/products/blender-development');
        expect(await res.json()).toEqual(blenderDevelopment);
        expectCached(res, 'catalog-releases-blender-development');
    });

    it('answers 404 to an unknown project without caching it', async () => {
        await expectNotFound(
            await get('/v2/products/nope'),
            'Project not found',
        );
    });

    it('allows the public Sedaia origins without credentials', async () => {
        const res = await get(SACR, {
            headers: { Origin: 'https://sakura-sedaia.com' },
        });
        expect(res.headers.get('Access-Control-Allow-Origin')).toBe(
            'https://sakura-sedaia.com',
        );
        expect(res.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    });

    it('is left out of the public OpenAPI document', async () => {
        const res = await get('/v1/openapi.json');
        const doc = (await res.json()) as { paths: Record<string, unknown> };
        expect(
            Object.keys(doc.paths).filter((path) => path.startsWith('/v2')),
        ).toEqual([]);
    });
});

describe('GET /v2/products/{project}/{branch}', () => {
    it('answers the whole branch with the cache tag', async () => {
        const res = await get(`${SACR}/release`);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(sacr.branches[0]);
        expectCached(res);
    });

    it('keeps the releases highest version first', async () => {
        const res = await get(`${SACR}/beta`);
        const branch = (await res.json()) as ProductBranch;
        expect(branch.releases.map(({ version }) => version)).toEqual([
            '8.0.0-beta.2',
            '8.0.0-beta.1',
        ]);
    });

    it('answers a branch without releases', async () => {
        const res = await get(`${SACR}/canary`);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            key: 'canary',
            prefix: 'C',
            description: 'Canaries',
            releases: [],
        });
    });

    it("tags another project's branch with that project's slug", async () => {
        const res = await get('/v2/products/blender-development/beta');
        expect(await res.json()).toEqual(blenderDevelopment.branches[0]);
        expectCached(res, 'catalog-releases-blender-development');
    });

    it.each(['nightly', 'Release', 'R'])(
        'answers 404 to the branch %s',
        async (branch) => {
            await expectNotFound(
                await get(`${SACR}/${branch}`),
                'Branch not found',
            );
        },
    );

    it('answers 404 for an unknown project', async () => {
        await expectNotFound(
            await get('/v2/products/nope/release'),
            'Project not found',
        );
    });
});

describe('GET /v2/products/{project}/{branch}/latest', () => {
    it('answers the release labelled Latest over a higher version', async () => {
        const res = await get(`${SACR}/release/latest`);
        expect(res.status).toBe(200);
        expect(((await res.json()) as ProductRelease).displayVersion).toBe(
            'R7.4.1',
        );
        expectCached(res);
    });

    it('falls back to the highest version without a Latest label', async () => {
        const res = await get(`${SACR}/beta/latest`);
        expect(((await res.json()) as ProductRelease).version).toBe(
            '8.0.0-beta.2',
        );
    });

    it('answers a single-build project', async () => {
        const res = await get('/v2/products/blender-development/beta/latest');
        expect(((await res.json()) as ProductRelease).displayVersion).toBe(
            'B1.0.0-beta.3',
        );
    });

    it('answers 404 for a branch without releases', async () => {
        await expectNotFound(
            await get(`${SACR}/canary/latest`),
            'Release not found',
        );
    });

    it('answers 404 for an unknown branch or project', async () => {
        await expectNotFound(
            await get(`${SACR}/nightly/latest`),
            'Branch not found',
        );
        await expectNotFound(
            await get('/v2/products/nope/release/latest'),
            'Project not found',
        );
    });
});

describe('GET /v2/products/{project}/{branch}/major/{m}', () => {
    it.each(['7', 'R7'])(
        'answers the releases of the major %s, highest first, with the cache tag',
        async (major) => {
            const res = await get(`${SACR}/release/major/${major}`);
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual([
                sacr.branches[0].releases[0],
                sacr.branches[0].releases[1],
            ]);
            expectCached(res);
        },
    );

    it('leaves out the releases of other majors', async () => {
        const res = await get(`${SACR}/release/major/6`);
        const releases = (await res.json()) as ProductRelease[];
        expect(releases.map(({ displayVersion }) => displayVersion)).toEqual([
            'R6.2.0',
        ]);
    });

    it('answers prereleases in their major', async () => {
        const res = await get(`${SACR}/beta/major/B8`);
        const releases = (await res.json()) as ProductRelease[];
        expect(releases.map(({ version }) => version)).toEqual([
            '8.0.0-beta.2',
            '8.0.0-beta.1',
        ]);
    });

    it('reads major without a number as a version', async () => {
        await expectNotFound(
            await get(`${SACR}/release/major`),
            'Release not found',
        );
    });

    it.each(['5', 'B7', 'r7', 'RR7', '07', '7.4', '7.4.1', 'seven'])(
        'answers 404 to the major %s',
        async (major) => {
            await expectNotFound(
                await get(`${SACR}/release/major/${major}`),
                'Major version not found',
            );
        },
    );

    it('answers 404 for a branch without releases', async () => {
        await expectNotFound(
            await get(`${SACR}/canary/major/0`),
            'Major version not found',
        );
    });

    it('answers 404 for an unknown branch or project', async () => {
        await expectNotFound(
            await get(`${SACR}/nightly/major/7`),
            'Branch not found',
        );
        await expectNotFound(
            await get('/v2/products/nope/release/major/7'),
            'Project not found',
        );
    });
});

describe('GET /v2/products/{project}/{branch}/{version}', () => {
    it.each(['7.4.1', 'R7.4.1'])(
        'answers the whole release for %s with the cache tag',
        async (version) => {
            const res = await get(`${SACR}/release/${version}`);
            expect(res.status).toBe(200);
            expect(await res.json()).toEqual(sacr.branches[0].releases[1]);
            expectCached(res);
        },
    );

    it('answers a release that is not the latest', async () => {
        const res = await get(`${SACR}/release/7.5.0`);
        expect(await res.json()).toEqual(sacr.branches[0].releases[0]);
    });

    it('answers a prerelease with its prefix, even without builds', async () => {
        const res = await get(`${SACR}/beta/B8.0.0-beta.1`);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual(sacr.branches[1].releases[1]);
    });

    it('answers a single-build project with its own cache tag', async () => {
        const res = await get(
            '/v2/products/blender-development/beta/1.0.0-beta.3',
        );
        expect(await res.json()).toEqual(
            blenderDevelopment.branches[0].releases[0],
        );
        expectCached(res, 'catalog-releases-blender-development');
    });

    it.each(['B7.4.1', 'r7.4.1', '7.4', '07.4.1', '7.4.2'])(
        'answers 404 to the version %s',
        async (version) => {
            await expectNotFound(
                await get(`${SACR}/release/${version}`),
                'Release not found',
            );
        },
    );

    it("answers 404 to another branch's version", async () => {
        await expectNotFound(
            await get(`${SACR}/beta/7.4.1`),
            'Release not found',
        );
    });

    it('answers 404 for an unknown branch or project', async () => {
        await expectNotFound(
            await get(`${SACR}/nightly/7.4.1`),
            'Branch not found',
        );
        await expectNotFound(
            await get('/v2/products/nope/release/7.4.1'),
            'Project not found',
        );
    });
});

describe('GET /v2/products/{project}/{branch}/{version}/{build}', () => {
    it('redirects to the file on the asset CDN with the cache tag', async () => {
        const res = await get(`${SACR}/release/7.4.1/Lite`);
        expect(res.status).toBe(302);
        expect(res.headers.get('Location')).toBe(
            `https://assets.sedaia-designs.org/downloads/${sacrPath('7.4.1', 'SACR.R7.4.1_Lite.zip')}`,
        );
        expectCached(res);
    });

    it.each(['7.4.1', 'R7.4.1'])('takes the version as %s', async (version) => {
        const res = await get(`${SACR}/release/${version}/Pack`);
        expect(res.status).toBe(302);
        expect(res.headers.get('Location')).toContain('SACR.R7.4.1_Pack.zip');
    });

    it('takes a prerelease with its prefix', async () => {
        const res = await get(
            '/v2/products/blender-development/beta/B1.0.0-beta.3/bundle',
        );
        expect(res.headers.get('Location')).toBe(
            'https://assets.sedaia-designs.org/downloads/jetbrains/blender-pycharm/beta/B1/BlenderPythonDevelopment-1.0.0-beta.3.zip',
        );
        expectCached(res, 'catalog-releases-blender-development');
    });

    it.each(['B7.4.1', 'r7.4.1', '7.4', 'latest', '07.4.1'])(
        'answers 404 to the version %s',
        async (version) => {
            await expectNotFound(
                await get(`${SACR}/release/${version}/Pack`),
                'Release not found',
            );
        },
    );

    it('answers 404 to a release that has no such build', async () => {
        await expectNotFound(
            await get(`${SACR}/release/7.4.1/Standard`),
            'Build not found',
        );
        await expectNotFound(
            await get(`${SACR}/beta/8.0.0-beta.1/Standard`),
            'Build not found',
        );
    });

    it('answers 404 to a version the branch does not have', async () => {
        await expectNotFound(
            await get(`${SACR}/release/7.4.2/Pack`),
            'Release not found',
        );
        await expectNotFound(
            await get(`${SACR}/beta/7.4.1/Pack`),
            'Release not found',
        );
    });
});

describe('GET /v2/products/{project}/{branch}/{version}/{build}/sha', () => {
    it('answers the SHA-256 as plain text with the cache tag', async () => {
        const res = await get(`${SACR}/release/R7.4.1/Lite/sha`);
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toMatch(/^text\/plain/);
        expect(await res.text()).toBe('b'.repeat(64));
        expectCached(res);
    });

    it('answers 404 to an unknown build', async () => {
        await expectNotFound(
            await get(`${SACR}/release/7.4.1/Nope/sha`),
            'Build not found',
        );
    });
});

describe('databaseCatalogs().products', () => {
    function source(rows: { data: string }[]) {
        const query = vi.fn(async () => ({ rows }));
        vi.mocked(useDatabase).mockResolvedValue({ query } as never);
        const c = { env: testEnv } as unknown as Context<AppEnv>;
        return { products: databaseCatalogs(c).products, query };
    }

    it("reads only the project's release_catalog row", async () => {
        const { products, query } = source([{ data: JSON.stringify(sacr) }]);
        expect(await products.catalog('sakura-character-rig')).toEqual(sacr);
        expect(query).toHaveBeenCalledWith({
            text: 'SELECT data::text AS data FROM release_catalog WHERE project_slug = $1',
            values: ['sakura-character-rig'],
        });
    });

    it("adds each listing's platform name and domain from the registry", async () => {
        const { products } = source([{ data: JSON.stringify(sacr) }]);
        const catalog = await products.catalog('sakura-character-rig');
        expect(catalog?.listings).toEqual([
            {
                ...rigInterfaces,
                name: 'Blender Extensions',
                domain: 'https://extensions.blender.org/',
            },
        ]);
    });

    it('leaves out listings the registry no longer accepts', async () => {
        const { products } = source([
            {
                data: JSON.stringify({
                    ...sacr,
                    listings: [
                        { ...rigInterfaces, platform: 'retired-store' },
                        {
                            ...rigInterfaces,
                            snapshot: {
                                ...rigInterfaces.snapshot,
                                archives: [],
                            },
                        },
                        {
                            ...rigInterfaces,
                            fields: { slug: 'sakura-rig-gui' },
                        },
                        rigInterfaces,
                    ],
                }),
            },
        ]);
        const catalog = await products.catalog('sakura-character-rig');
        expect(catalog?.listings).toEqual(sacr.listings);
    });

    it('keeps listings of every state, with a status only for unavailable, missing and error', async () => {
        const failed = {
            ...rigInterfaces,
            state: 'error',
            snapshot: null,
            pageUrl: null,
        };
        const { products } = source([
            {
                data: JSON.stringify({
                    ...sacr,
                    listings: [
                        { ...rigInterfaces, state: 'unavailable' },
                        { ...rigInterfaces, state: 'missing' },
                        failed,
                    ],
                }),
            },
        ]);
        const catalog = await products.catalog('sakura-character-rig');
        expect(catalog?.listings.map((listing) => listing.state)).toEqual([
            'unavailable',
            'missing',
            'error',
        ]);
        expect(catalog?.listings[2]).toMatchObject({
            snapshot: null,
            pageUrl: null,
            name: 'Blender Extensions',
        });
    });

    it('keeps an error listing without a snapshot and drops a live one', async () => {
        const { products } = source([
            {
                data: JSON.stringify({
                    ...sacr,
                    listings: [
                        { ...rigInterfaces, state: 'live', snapshot: null },
                        { ...rigInterfaces, state: 'live', pageUrl: null },
                        { ...rigInterfaces, state: 'error', snapshot: null },
                        {
                            ...rigInterfaces,
                            state: 'missing',
                            snapshot: null,
                            pageUrl: null,
                        },
                    ],
                }),
            },
        ]);
        const catalog = await products.catalog('sakura-character-rig');
        expect(
            catalog?.listings.map((listing) => [
                listing.state,
                listing.snapshot,
            ]),
        ).toEqual([
            ['error', null],
            ['missing', null],
        ]);
    });

    it('drops an error listing whose snapshot no longer parses', async () => {
        const { products } = source([
            {
                data: JSON.stringify({
                    ...sacr,
                    listings: [
                        {
                            ...rigInterfaces,
                            state: 'error',
                            snapshot: {
                                ...rigInterfaces.snapshot,
                                archives: [],
                            },
                        },
                    ],
                }),
            },
        ]);
        const catalog = await products.catalog('sakura-character-rig');
        expect(catalog?.listings).toEqual([]);
    });

    it('refuses a state the view never serves', async () => {
        const { products } = source([
            {
                data: JSON.stringify({
                    ...sacr,
                    listings: [{ ...rigInterfaces, state: 'retired' }],
                }),
            },
        ]);
        await expect(
            products.catalog('sakura-character-rig'),
        ).rejects.toThrow();
    });

    describe('listing versions', () => {
        const stored = {
            platform: 'blender-extensions',
            identity: 'Sakura_Rig_GUI',
        };

        /** `sacr` with its latest release recording `versions`, as the view stores them. */
        function withVersions(
            versions: unknown[],
            listings: unknown[] = [rigInterfaces],
        ) {
            const doc = JSON.parse(JSON.stringify(sacr));
            doc.branches[0].releases[1].listingVersions = versions;
            doc.listings = listings;
            return { data: JSON.stringify(doc) };
        }

        it("names each version's listing by its snapshot and gives its page", async () => {
            const { products } = source([
                withVersions([{ ...stored, version: '3.1.0' }]),
            ]);
            const catalog = await products.catalog('sakura-character-rig');
            expect(catalog?.branches[0].releases[1].listingVersions).toEqual([
                {
                    platform: 'blender-extensions',
                    identity: 'Sakura_Rig_GUI',
                    name: "Sakura's Rig Interfaces",
                    pageUrl:
                        'https://extensions.blender.org/add-ons/sakura-rig-gui/',
                    version: '3.1.0',
                },
            ]);
            expect(catalog?.branches[0].releases[0].listingVersions).toEqual(
                [],
            );
        });

        it("falls back to the platform's name for a listing without a snapshot", async () => {
            const failed = {
                ...rigInterfaces,
                state: 'error',
                snapshot: null,
                pageUrl: null,
            };
            const { products } = source([
                withVersions([{ ...stored, version: '3.0.0' }], [failed]),
            ]);
            const catalog = await products.catalog('sakura-character-rig');
            expect(catalog?.branches[0].releases[1].listingVersions).toEqual([
                {
                    platform: 'blender-extensions',
                    identity: 'Sakura_Rig_GUI',
                    name: 'Blender Extensions',
                    pageUrl: null,
                    version: '3.0.0',
                },
            ]);
        });

        it('drops a version whose listing is not in the catalog or did not parse', async () => {
            const { products } = source([
                withVersions(
                    [
                        { ...stored, version: '3.1.0' },
                        { ...stored, identity: 'Other_Id', version: '1.0.0' },
                        {
                            platform: 'jetbrains-marketplace',
                            identity: 'Sakura_Rig_GUI',
                            version: '2.0.0',
                        },
                    ],
                    [rigInterfaces],
                ),
            ]);
            const kept = await products.catalog('sakura-character-rig');
            expect(
                kept?.branches[0].releases[1].listingVersions.map(
                    (v) => v.version,
                ),
            ).toEqual(['3.1.0']);
        });

        it('drops a version whose listing no longer parses', async () => {
            const broken = {
                ...rigInterfaces,
                snapshot: { ...rigInterfaces.snapshot, archives: [] },
            };
            const { products } = source([
                withVersions([{ ...stored, version: '3.1.0' }], [broken]),
            ]);
            const catalog = await products.catalog('sakura-character-rig');
            expect(catalog?.listings).toEqual([]);
            expect(catalog?.branches[0].releases[1].listingVersions).toEqual(
                [],
            );
        });

        it('refuses a version entry without a version', async () => {
            const { products } = source([withVersions([{ ...stored }])]);
            await expect(
                products.catalog('sakura-character-rig'),
            ).rejects.toThrow();
        });
    });

    it('answers null for a project the view has no row for', async () => {
        const { products } = source([]);
        expect(await products.catalog('nope')).toBeNull();
    });

    it('refuses a document that does not match the catalog types', async () => {
        const { products } = source([
            { data: JSON.stringify({ ...sacr, branches: null }) },
        ]);
        await expect(
            products.catalog('sakura-character-rig'),
        ).rejects.toThrow();
    });

    it('builds download URLs on ASSETS_ORIGIN', () => {
        const { products } = source([]);
        expect(products.downloadUrl('a/b.zip')).toBe(
            'https://assets.sedaia-designs.org/downloads/a/b.zip',
        );
    });
});
