import { afterEach, describe, expect, test, vi } from 'vitest';
import { getDownloadCatalog } from './products.ts';

const stubCatalog = (body: unknown) =>
    vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({ ok: true, json: async () => body }),
    );

afterEach(() => vi.unstubAllGlobals());

describe('getDownloadCatalog', () => {
    test('links Sakura Character Rig builds by build key and orders builds by preference', async () => {
        stubCatalog({
            name: 'Sakura Character Rig',
            software: 'Blender',
            branches: {
                release: {
                    description: 'Stable releases',
                    versions: [
                        {
                            version: 'R7.4.1',
                            date: '2025-12-20',
                            blenderVersion: '5.0',
                            changelog: { Fixes: 'Fixed the eyes', ignored: 3 },
                            builds: [
                                {
                                    buildKey: 'default',
                                    label: 'Standard',
                                    sizeBytes: 1044757,
                                    notes: null,
                                },
                                {
                                    buildKey: 'Lite',
                                    label: 'Lite',
                                    sizeBytes: 900000,
                                    notes: null,
                                },
                                {
                                    buildKey: 'Pack',
                                    label: 'Packaged',
                                    sizeBytes: 1067350,
                                    notes: null,
                                },
                            ],
                        },
                    ],
                },
                beta: { description: 'Beta releases', versions: [] },
            },
        });

        const catalog = await getDownloadCatalog('sakura-character-rig');

        expect(fetch).toHaveBeenCalledWith('/v1/products/sakura-character-rig');
        expect(catalog.map((channel) => channel.key)).toEqual([
            'release',
            'beta',
            'canary',
        ]);
        const [release] = catalog[0].releases;
        expect(release.builds.map((build) => build.label)).toEqual([
            'Packaged',
            'Standard',
            'Lite',
        ]);
        expect(release.builds[0].href).toBe(
            '/v1/products/sakura-character-rig/release/R7/7.4.1/Pack',
        );
        expect(release.builds[0].size).toBe('1.0 MiB');
        expect(release.changelog).toEqual([
            { title: 'Fixes', summary: 'Fixed the eyes' },
        ]);
        expect(catalog[2].releases).toEqual([]);
    });

    test('links Blender Development artifacts by exact file name, newest first', async () => {
        stubCatalog({
            name: 'Blender Development',
            branches: {
                beta: {
                    B1: [
                        {
                            version: '1.0.0-beta.3',
                            branch: 'beta',
                            major: 'B1',
                            fileName:
                                'BlenderPythonDevelopment-1.0.0-beta.3.zip',
                            date: null,
                            size: '3 MB',
                            sizeBytes: 3000000,
                            notes: null,
                        },
                        {
                            version: '1.0.0-beta.10',
                            branch: 'beta',
                            major: 'B1',
                            fileName:
                                'BlenderPythonDevelopment-1.0.0-beta.10.zip',
                            date: '06/01/2026',
                            size: null,
                            sizeBytes: 2097152,
                            notes: 'Notes',
                        },
                    ],
                },
            },
        });

        const [beta, canary] = await getDownloadCatalog('blender-development');

        expect(beta.releases.map((release) => release.version)).toEqual([
            '1.0.0-beta.10',
            '1.0.0-beta.3',
        ]);
        expect(beta.releases[0].builds).toEqual([
            {
                key: 'BlenderPythonDevelopment-1.0.0-beta.10.zip',
                label: 'BlenderPythonDevelopment-1.0.0-beta.10.zip',
                size: '2.0 MiB',
                href: '/v1/products/blender-development/beta/B1/1.0.0-beta.10/BlenderPythonDevelopment-1.0.0-beta.10.zip',
                notes: 'Notes',
            },
        ]);
        expect(beta.releases[1].builds[0].size).toBe('3 MB');
        expect(canary).toEqual({
            key: 'canary',
            label: 'Canary',
            releases: [],
        });
    });

    test('rejects when the API responds with an error', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({
                ok: false,
                status: 503,
                json: async () => {
                    throw new SyntaxError('Unexpected end of JSON input');
                },
            }),
        );
        await expect(getDownloadCatalog('blender-development')).rejects.toThrow(
            '503',
        );
    });
});
