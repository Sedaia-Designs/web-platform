import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
    blenderDragUrl,
    blenderExtensions,
    blenderExtensionsResponseSchema,
    blenderFieldsSchema,
    blenderSnapshot,
    blenderSnapshotSchema,
} from './blender.js';

/** A saved platform response, as unparsed JSON. */
function fixture(name: string): unknown {
    return JSON.parse(
        readFileSync(
            join(import.meta.dirname, 'fixtures', `${name}.json`),
            'utf8',
        ),
    );
}

const response = blenderExtensionsResponseSchema.parse(
    fixture('blender-extensions'),
);

describe('Blender fields', () => {
    test('keeps the case of the id', () => {
        expect(
            blenderFieldsSchema.parse({ extensionId: ' Sakura_Rig_GUI ' }),
        ).toEqual({ extensionId: 'Sakura_Rig_GUI' });
    });

    test.each([
        { extensionId: '' },
        { extensionId: 'sakura-rig-gui' },
        { extensionId: 'Sakura_Rig_GUI', platform: 'Windows' },
        { extensionId: 'Sakura_Rig_GUI', type: 'add-on' },
    ])('refuses %j', (fields) => {
        expect(blenderFieldsSchema.safeParse(fields).success).toBe(false);
    });
});

describe('blenderSnapshot', () => {
    test("builds Sakura's Rig Interfaces", () => {
        const snapshot = blenderSnapshot(
            { extensionId: 'Sakura_Rig_GUI' },
            response,
        );
        expect(snapshot).toEqual({
            pageUrl: 'https://extensions.blender.org/add-ons/sakura-rig-gui/',
            name: "Sakura's Rig Interfaces",
            tagline: "A control script for use with Sakura's Rigs",
            type: 'add-on',
            blenderVersionMin: '4.2.0',
            blenderVersionMax: null,
            license: ['SPDX:GPL-3.0-or-later'],
            permissions: {
                files: 'Save and Store Player Skin Information and Downloaded Rigs',
                network:
                    'Download Minecraft Skin Information from minecraft.net',
            },
            tags: ['Rigging', 'User Interface'],
            blocked: false,
            archives: [
                {
                    version: '3.1.0',
                    archiveUrl:
                        'https://extensions.blender.org/download/sha256:98421bd610dd89103aa63177dd25a3bb04e8a71899ad0c93dcba026908e07bf0/add-on-sakura-rig-gui-v3.1.0.zip',
                    archiveSize: 23119,
                    archiveHash:
                        'sha256:98421bd610dd89103aa63177dd25a3bb04e8a71899ad0c93dcba026908e07bf0',
                    platforms: [],
                },
            ],
        });
        expect(blenderSnapshotSchema.parse(snapshot)).toEqual(snapshot);
        expect(blenderExtensions.state(snapshot!)).toBe('live');
        expect(blenderExtensions.pageUrl({ extensionId: 'x' }, snapshot)).toBe(
            snapshot!.pageUrl,
        );
    });

    test('keeps every OS build, or only the chosen one', () => {
        const all = blenderSnapshot({ extensionId: 'FDMfier' }, response);
        expect(all?.archives.map((a) => a.platforms)).toEqual([
            ['windows-x64'],
            ['macos-arm64'],
            ['linux-x64'],
        ]);
        const mac = blenderSnapshot(
            { extensionId: 'FDMfier', platform: 'macos-arm64' },
            response,
        );
        expect(mac?.archives).toHaveLength(1);
        expect(mac?.archives[0]?.archiveSize).toBe(316406);
        expect(
            blenderSnapshot(
                { extensionId: 'FDMfier', platform: 'windows-arm64' },
                response,
            ),
        ).toBeNull();
    });

    test('reads the highest Blender version when there is one', () => {
        expect(
            blenderSnapshot(
                { extensionId: 'quick_favorites_manager' },
                response,
            )?.blenderVersionMax,
        ).toBe('5.4.0');
    });

    test('is null for an id that is not listed; ids are case-sensitive', () => {
        expect(
            blenderSnapshot({ extensionId: 'sakura_rig_gui' }, response),
        ).toBeNull();
    });

    test('is unavailable when blocklisted', () => {
        const snapshot = blenderSnapshot(
            { extensionId: 'Sakura_Rig_GUI' },
            { ...response, blocklist: ['Sakura_Rig_GUI'] },
        );
        expect(snapshot?.blocked).toBe(true);
        expect(blenderExtensions.state(snapshot!)).toBe('unavailable');
    });

    test('ignores odd rows of other extensions', () => {
        const snapshot = blenderSnapshot(
            { extensionId: 'Sakura_Rig_GUI' },
            { ...response, data: [{ id: 'Other' }, null, ...response.data] },
        );
        expect(snapshot?.name).toBe("Sakura's Rig Interfaces");
    });
});

describe('blenderDragUrl', () => {
    test('builds the drag-and-drop install link', () => {
        expect(
            blenderDragUrl(
                {
                    archiveUrl:
                        'https://extensions.blender.org/download/sha256:98421bd6/add-on-sakura-rig-gui-v3.1.0.zip',
                },
                '4.2.0',
            ),
        ).toBe(
            'https://extensions.blender.org/download/sha256:98421bd6/add-on-sakura-rig-gui-v3.1.0.zip?repository=%2Fapi%2Fv1%2Fextensions%2F&blender_version_min=4.2.0',
        );
    });
});
