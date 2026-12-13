import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
    jetBrainsChannelMap,
    jetBrainsChannelRepositoryUrl,
    jetBrainsChannelsResponseSchema,
    jetBrainsFieldsSchema,
    jetBrainsMarketplace,
    jetBrainsPluginResponseSchema,
    jetBrainsSnapshot,
    jetBrainsSnapshotSchema,
    jetBrainsUnknownBranches,
    jetBrainsUnknownChannels,
    jetBrainsUpdateResponseSchema,
    jetBrainsUpdatesApiUrl,
    jetBrainsUpdatesResponseSchema,
} from './jetbrains.js';

/** A saved platform response, as unparsed JSON. */
function fixture(name: string): unknown {
    return JSON.parse(
        readFileSync(
            join(import.meta.dirname, 'fixtures', `${name}.json`),
            'utf8',
        ),
    );
}

const plugin = fixture('jetbrains-plugin-33424');
const channels = fixture('jetbrains-channels-33424');
const devUpdates = fixture('jetbrains-updates-33424-dev');
const pendingUpdate = fixture('jetbrains-update-1236160');

const responses = {
    plugin: jetBrainsPluginResponseSchema.parse(plugin),
    channels: jetBrainsChannelsResponseSchema.parse(channels),
    updates: { dev: jetBrainsUpdatesResponseSchema.parse(devUpdates) },
};

describe('JetBrains fields', () => {
    test('accepts the Blender Development listing', () => {
        expect(
            jetBrainsFieldsSchema.parse({
                pluginId: ' 33424 ',
                channels: { beta: 'dev' },
            }),
        ).toEqual({ pluginId: '33424', channels: { beta: 'dev' } });
    });

    test.each([
        { pluginId: '0' },
        { pluginId: '33424-blender-development' },
        { pluginId: '33424', slug: 'blender-development' },
        { pluginId: '33424', channels: { Beta: 'dev' } },
        { pluginId: '33424', channels: { beta: 'dev channel' } },
    ])('refuses %j', (fields) => {
        expect(jetBrainsFieldsSchema.safeParse(fields).success).toBe(false);
    });
});

describe('jetBrainsChannelMap', () => {
    test('keeps a stated map', () => {
        expect(
            jetBrainsChannelMap({ pluginId: '1', channels: { beta: 'dev' } }, [
                'stable',
                'beta',
            ]),
        ).toEqual({ beta: 'dev' });
    });

    test('maps the first branch to the default channel when empty', () => {
        expect(
            jetBrainsChannelMap({ pluginId: '1', channels: {} }, [
                'stable',
                'beta',
            ]),
        ).toEqual({ stable: '' });
        expect(jetBrainsChannelMap({ pluginId: '1' }, [])).toEqual({});
    });

    test('reports branches and channels that do not exist', () => {
        const map = { beta: 'dev', alpha: 'eap', stable: '' };
        expect(jetBrainsUnknownBranches(map, ['stable', 'beta'])).toEqual([
            'alpha',
        ]);
        expect(jetBrainsUnknownChannels(map, responses.channels)).toEqual([
            'eap',
        ]);
    });
});

describe('jetBrainsSnapshot', () => {
    const snapshot = jetBrainsSnapshot({ beta: 'dev' }, responses);

    test('builds the Blender Development snapshot', () => {
        expect(snapshot).toEqual({
            pageUrl:
                'https://plugins.jetbrains.com/plugin/33424-blender-development',
            xmlId: 'com.sakurasedaia.BlenderDevelopment',
            name: 'Blender Development',
            approved: false,
            hidden: false,
            blocked: false,
            downloads: 13,
            channels: ['dev'],
            updates: [
                {
                    updateId: 1140410,
                    version: '1.0.0-beta.3',
                    channel: 'dev',
                    branchKey: 'beta',
                    date: '2026-08-16',
                    since: '261.0',
                    until: null,
                    sizeBytes: 3671925,
                    downloads: 11,
                    pageUrl:
                        'https://plugins.jetbrains.com/plugin/33424-blender-development/versions/dev/1140410',
                    downloadUrl:
                        'https://plugins.jetbrains.com/plugin/download?rel=true&updateId=1140410',
                },
            ],
        });
        expect(jetBrainsSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    });

    test('is pending while the plugin is not approved', () => {
        expect(jetBrainsMarketplace.state(snapshot)).toBe('pending');
        expect(
            jetBrainsMarketplace.state({ ...snapshot, approved: true }),
        ).toBe('live');
        expect(
            jetBrainsMarketplace.state({
                ...snapshot,
                approved: true,
                updates: [],
            }),
        ).toBe('pending');
    });

    test('is unavailable when hidden or blocked', () => {
        expect(jetBrainsMarketplace.state({ ...snapshot, hidden: true })).toBe(
            'unavailable',
        );
        expect(
            jetBrainsMarketplace.state({
                ...snapshot,
                approved: true,
                blocked: true,
            }),
        ).toBe('unavailable');
    });

    test('leaves out an update under review', () => {
        const update = jetBrainsUpdateResponseSchema.parse(pendingUpdate);
        const result = jetBrainsSnapshot(
            { beta: 'dev' },
            {
                ...responses,
                updates: { dev: [update, ...responses.updates.dev] },
            },
        );
        expect(result.updates.map((u) => u.version)).toEqual(['1.0.0-beta.3']);
    });

    test('keeps newest first across channels and adds the default channel', () => {
        const [beta3] = responses.updates.dev;
        const stable = {
            ...beta3!,
            id: 1300000,
            version: '1.0.0',
            channel: '',
            cdate: String(Date.UTC(2027, 0, 2)),
            until: '271.*',
        };
        const result = jetBrainsSnapshot(
            { stable: '', beta: 'dev' },
            { ...responses, updates: { '': [stable], dev: [beta3!] } },
        );
        expect(result.channels).toEqual(['', 'dev']);
        expect(
            result.updates.map((u) => [
                u.version,
                u.branchKey,
                u.date,
                u.until,
            ]),
        ).toEqual([
            ['1.0.0', 'stable', '2027-01-02', '271.*'],
            ['1.0.0-beta.3', 'beta', '2026-08-16', null],
        ]);
    });

    test('ignores channels that are not mapped', () => {
        expect(jetBrainsSnapshot({}, responses).updates).toEqual([]);
    });
});

describe('JetBrains URLs', () => {
    test('builds the API, page and repository URLs', () => {
        expect(jetBrainsUpdatesApiUrl('33424', 'dev')).toBe(
            'https://plugins.jetbrains.com/api/plugins/33424/updates?channel=dev',
        );
        expect(jetBrainsChannelRepositoryUrl('dev')).toBe(
            'https://plugins.jetbrains.com/plugins/list?channel=dev',
        );
        expect(jetBrainsMarketplace.pageUrl({ pluginId: '33424' })).toBe(
            'https://plugins.jetbrains.com/plugin/33424',
        );
        expect(jetBrainsMarketplace.identity({ pluginId: '33424' })).toBe(
            '33424',
        );
    });
});
