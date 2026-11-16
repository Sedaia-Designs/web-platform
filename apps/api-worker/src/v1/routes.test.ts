import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.ts';
import {
    blenderArtifacts,
    blenderCatalogOf,
    fakeCatalogs,
    render,
    sacrCatalog,
    testEnv,
} from '../test/fixtures.ts';
import type { Catalogs } from './catalogs/types.ts';

// Silences the request logger.
beforeEach(() => void vi.spyOn(console, 'log').mockImplementation(() => {}));

/** A request function for an app with fake catalogs, built per call so the logger is silenced. */
function appWith(overrides: Partial<Catalogs> = {}) {
    return (path: string, init: RequestInit = {}) =>
        createApp({ catalogs: () => fakeCatalogs(overrides) }).request(
            path,
            init,
            testEnv,
        );
}

const assets = 'https://assets.sedaia-designs.org/downloads';

describe('/v1 (ApplicationTest)', () => {
    const origins = [
        'https://sedaia-designs.org',
        'https://dev.sedaia-designs.org',
        'https://sakura-sedaia.com',
        'https://dev.sakura-sedaia.com',
        'http://localhost:3002',
        'http://localhost:3003',
        'http://localhost:3004',
        'http://localhost:4321',
    ];

    it.each(origins)('allows CORS from %s', async (origin) => {
        const get = appWith();
        const response = await get('/v1/health', {
            headers: { Origin: origin },
        });
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe(
            origin,
        );

        const preflight = await get('/v1/health', {
            method: 'OPTIONS',
            headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' },
        });
        expect(preflight.ok).toBe(true);
        expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(
            origin,
        );
    });

    it('rejects unlisted origins', async () => {
        const response = await appWith()('/v1/health', {
            headers: { Origin: 'https://other.example' },
        });
        expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    });

    it('answers /v1/health with uncached JSON without touching the database', async () => {
        const response = await createApp().request('/v1/health', {}, testEnv);

        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toMatch(
            /^application\/json/,
        );
        expect(await response.text()).toBe('{"status":"ok"}');
        expect(response.headers.get('Cache-Control')).toBeNull();
    });

    it('mounts the product routes under /v1', async () => {
        const get = appWith();
        expect(
            (await get('/v1/products/sakura-character-rig/unknown')).status,
        ).toBe(400);
        expect(
            (await get('/v1/products/blender-development/unknown')).status,
        ).toBe(400);
    });
});

describe('/v1/products/sakura-character-rig (ProjectRoutesTest)', () => {
    const base = '/v1/products/sakura-character-rig';
    const get = appWith({
        sacr: {
            downloadCatalog: async () => sacrCatalog,
            artifact: async (branch, version, build) =>
                branch === 'release' &&
                version === 'R7.4.1' &&
                ['Lite', 'Standard'].includes(build)
                    ? {
                          path: `blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-${build}.zip`,
                          sha256: 'abc123',
                      }
                    : null,
            downloadUrl: (path) => `${assets}/${path}`,
        },
    });

    it('serves the catalog and lists versions', async () => {
        expect(await (await get(base)).text()).toContain(
            'Sakura Character Rig',
        );
        expect(await (await get(`${base}/release`)).text()).toBe(
            '["R7.4.1","R6.0.0"]',
        );
    });

    it('returns the latest release with explicit nulls', async () => {
        const latest = await (await get(`${base}/release/latest`)).text();
        expect(latest).toContain('"version":"R7.4.1"');
        // Absent database values stay explicit nulls, matching the frontend's `string | null` fields.
        expect(latest).toContain('"date":null');
        expect(latest).toContain('"notes":null');
    });

    it('resolves majors and short or full versions', async () => {
        expect(await (await get(`${base}/release/R7`)).text()).toContain(
            'R7.4.1',
        );
        expect(await (await get(`${base}/release/7`)).text()).toContain(
            'R7.4.1',
        );
        expect(await (await get(`${base}/release/R7/4.1`)).text()).toContain(
            'Lite',
        );
        expect(await (await get(`${base}/release/R7/7.4.1`)).text()).toContain(
            'Lite',
        );
    });

    it('redirects downloads to the CDN and serves checksums', async () => {
        const lite = await get(`${base}/release/R7/4.1/Lite`);
        expect(lite.status).toBe(302);
        expect(lite.headers.get('Location')).toBe(
            `${assets}/blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Lite.zip`,
        );

        const standard = await get(`${base}/release/R7/7.4.1/Standard`);
        expect(standard.status).toBe(302);
        expect(standard.headers.get('Location')).toBe(
            `${assets}/blender/sakura-character-rig/release/R7/7.4.1/SACR.R7.4.1-Standard.zip`,
        );

        const sha = await get(`${base}/release/R7/4.1/Lite/sha`);
        expect(sha.headers.get('Content-Type')).toMatch(/^text\/plain/);
        expect(await sha.text()).toBe('abc123');
    });

    it('returns errors for unknown builds, branches and malformed versions', async () => {
        expect((await get(`${base}/release/R7/4.1/Missing`)).status).toBe(404);
        expect((await get(`${base}/unknown`)).status).toBe(400);
        expect((await get(`${base}/release/R8/7.4.1`)).status).toBe(400);
        expect((await get(`${base}/release/R7/4.1.2.3`)).status).toBe(400);
        expect((await get(`${base}/beta`)).status).toBe(404);
    });

    it('marks catalog responses as publicly cacheable, but not errors', async () => {
        expect(
            (await get(base)).headers.get('CDN-Cache-Control'),
        ).not.toBeNull();
        expect(
            (await get(`${base}/release/R7/4.1/Lite`)).headers.get(
                'CDN-Cache-Control',
            ),
        ).not.toBeNull();
        expect(
            (await get(`${base}/unknown`)).headers.get('CDN-Cache-Control'),
        ).toBeNull();
    });
});

describe('/v1/products/blender-development (BlenderDevelopmentRoutesTest)', () => {
    const base = '/v1/products/blender-development';
    const { snapshot, newerSnapshot, latestBeta } = blenderArtifacts;
    const get = appWith({
        blenderDevelopment: {
            downloadCatalog: async () =>
                blenderCatalogOf([snapshot, newerSnapshot, latestBeta]),
            downloadUrl: (path) => `${assets}/${path}`,
        },
    });

    it('serves the catalog, versions and latest artifacts', async () => {
        expect(await (await get(base)).text()).toContain('Blender Development');
        expect(await (await get(`${base}/canary`)).text()).toBe(
            '["0.1.0-SNAPSHOT","0.10.0-SNAPSHOT"]',
        );
        expect(await (await get(`${base}/canary/latest`)).text()).toContain(
            '0.10.0-SNAPSHOT',
        );
        expect(await (await get(`${base}/beta/latest`)).text()).toContain(
            '1.0.0-beta.3',
        );
    });

    it('lists majors and finds versions', async () => {
        expect(await (await get(`${base}/canary/C0`)).text()).toContain(
            snapshot.fileName,
        );
        expect(await (await get(`${base}/canary/c0`)).text()).toContain(
            snapshot.fileName,
        );
        expect(
            await (await get(`${base}/canary/C0/0.1.0-SNAPSHOT`)).text(),
        ).toContain(snapshot.fileName);
    });

    it('redirects downloads to the CDN and serves checksums', async () => {
        const download = await get(
            `${base}/canary/C0/0.1.0-SNAPSHOT/${snapshot.fileName}`,
        );
        expect(download.status).toBe(302);
        expect(download.headers.get('Location')).toBe(
            `${assets}/${snapshot.path}`,
        );

        const beta = await get(
            `${base}/beta/B1/1.0.0-beta.3/${latestBeta.fileName}`,
        );
        expect(beta.status).toBe(302);
        expect(beta.headers.get('Location')).toBe(
            `${assets}/jetbrains/blender-pycharm/beta/B1/BlenderPythonDevelopment-1.0.0-beta.3.zip`,
        );

        expect(
            await (
                await get(
                    `${base}/beta/B1/1.0.0-beta.3/${latestBeta.fileName}/sha`,
                )
            ).text(),
        ).toBe(latestBeta.sha256);
    });

    it('returns errors for missing artifacts and mismatched majors', async () => {
        expect(
            (await get(`${base}/canary/C0/0.1.0-SNAPSHOT/missing.zip`)).status,
        ).toBe(404);
        expect((await get(`${base}/canary/C0/0.2.0-SNAPSHOT`)).status).toBe(
            404,
        );
        expect((await get(`${base}/canary/B1`)).status).toBe(400);
        expect((await get(`${base}/canary/C0/1.0.0-SNAPSHOT`)).status).toBe(
            400,
        );
    });

    it('fills omitted nullable fields with explicit nulls', async () => {
        const body = await (
            await get(`${base}/canary/C0/0.1.0-SNAPSHOT`)
        ).text();
        expect(body).toContain('"date":null');
        expect(body).toContain('"notes":null');
    });
});

describe('/v1/creations (PortfolioRoutesTest)', () => {
    const rendersOf = (...entries: ReturnType<typeof render>[]) =>
        appWith({ renders: { renders: async () => entries } });

    it('returns the render catalog', async () => {
        const response = await rendersOf(render('sakura', '2020-05-01'))(
            '/v1/creations/renders',
        );

        expect(response.status).toBe(200);
        expect(await response.text()).toBe(
            '[{"slug":"sakura","displayName":"Sakura","publishDate":"2020-05-01","basePath":"/2020/sakura/",' +
                '"originalImage":"sakura.avif","imagePath":"/2020/sakura/sakura.avif","description":"",' +
                `"tags":["render"],"uploadTimestamp":"2020-05-01T00:00:00+00:00","contentHash":"${'0'.repeat(64)}"}]`,
        );
        expect(response.headers.get('CDN-Cache-Control')).not.toBeNull();
    });

    it('limits the latest renders and sorts them by publish date', async () => {
        const get = rendersOf(
            render('old', '2020-01-01'),
            render('new', '2024-01-01'),
            render('middle', '2022-01-01'),
        );

        const response = await get('/v1/creations/renders/latest/2');
        expect(response.status).toBe(200);
        const slugs = ((await response.json()) as { slug: string }[]).map(
            (entry) => entry.slug,
        );
        expect(slugs).toEqual(['new', 'middle']);

        expect(await (await get('/v1/creations/renders/latest/0')).text()).toBe(
            '[]',
        );

        for (const n of ['-1', 'nope', '1.5', '99999999999']) {
            const invalid = await get(`/v1/creations/renders/latest/${n}`);
            expect(invalid.status).toBe(400);
            expect(await invalid.text()).toBe(
                '{"code":"invalid_request","message":"n must be a nonnegative integer"}',
            );
        }
    });
});

describe('OpenAPI document', () => {
    it('documents every /v1 operation under its Ktor operation ID', async () => {
        const response = await appWith()('/v1/openapi.json');
        const doc = (await response.json()) as {
            paths: Record<string, Record<string, { operationId: string }>>;
        };
        const ids = Object.values(doc.paths).flatMap((methods) =>
            Object.values(methods).map((operation) => operation.operationId),
        );

        // The documentation app uses these IDs as page URLs, so they must not change.
        expect(ids.sort()).toEqual(
            [
                'get-health',
                'get-sacr-catalog',
                'list-sacr-versions',
                'get-latest-sacr-release',
                'list-sacr-major-releases',
                'get-sacr-release',
                'download-sacr-build',
                'get-sacr-build-checksum',
                'get-blender-development-catalog',
                'list-blender-development-versions',
                'get-latest-blender-development-artifact',
                'list-blender-development-major-artifacts',
                'get-blender-development-artifact',
                'download-blender-development-artifact',
                'get-blender-development-artifact-checksum',
                'list-renders',
                'list-latest-renders',
            ].sort(),
        );
        expect(Object.keys(doc.paths)).toContain(
            '/v1/products/sakura-character-rig/{branch}/{major}/{semver}/{build}/sha',
        );
    });
});
