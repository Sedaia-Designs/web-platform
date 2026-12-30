import { describe, expect, it } from 'vitest';
import type { ListingFieldSpec } from '~/types';
import {
    channelMap,
    channelRows,
    listingChanged,
    listingFields,
    listingForm,
    listingStateName,
    moveListing,
    platformName,
    syncedSummary,
} from './listings';

const specs: Record<string, ListingFieldSpec> = {
    pluginId: { label: 'Plugin id', kind: 'text', required: true },
    xmlId: { label: 'XML id', kind: 'text', required: false },
    channels: { label: 'Channels', kind: 'branch-map', required: false },
};

describe('listingStateName', () => {
    it('names each state, and a listing with none as not synced', () => {
        expect(listingStateName('live')).toBe('Live');
        expect(listingStateName('pending')).toBe('Pending approval');
        expect(listingStateName('unavailable')).toBe('Unavailable');
        expect(listingStateName('missing')).toBe('Missing');
        expect(listingStateName('error')).toBe('Error');
        expect(listingStateName(null)).toBe('Not synced');
    });
});

describe('platformName', () => {
    it('falls back to the registry key', () => {
        const platforms = [{ key: 'a', name: 'Alpha' }];
        expect(platformName(platforms, 'a')).toBe('Alpha');
        expect(platformName(platforms, 'b')).toBe('b');
    });
});

describe('moveListing', () => {
    it('answers the ids in their new order, or nothing past either end', () => {
        const listings = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
        expect(moveListing(listings, 2, -1)).toEqual(['a', 'c', 'b']);
        expect(moveListing(listings, 0, 1)).toEqual(['b', 'a', 'c']);
        expect(moveListing(listings, 0, -1)).toBeUndefined();
        expect(moveListing(listings, 2, 1)).toBeUndefined();
    });
});

describe('channel rows and map', () => {
    it('makes a row for each branch, checked where the map has it', () => {
        expect(
            channelRows(['release', 'beta', 'canary'], {
                release: '',
                beta: 'dev',
            }),
        ).toEqual([
            { branch: 'release', publish: true, channel: '' },
            { branch: 'beta', publish: true, channel: 'dev' },
            { branch: 'canary', publish: false, channel: '' },
        ]);
    });

    it('ignores branches the project no longer has and a missing map', () => {
        expect(channelRows(['release'], { gone: 'x' })).toEqual([
            { branch: 'release', publish: false, channel: '' },
        ]);
        expect(channelRows(['release'], undefined)[0]?.publish).toBe(false);
    });

    it('maps only the checked rows, a blank channel as the default one', () => {
        expect(
            channelMap([
                { branch: 'release', publish: true, channel: '  ' },
                { branch: 'beta', publish: true, channel: ' dev ' },
                { branch: 'canary', publish: false, channel: 'ignored' },
            ]),
        ).toEqual({ release: '', beta: 'dev' });
    });
});

describe('listing form', () => {
    const branches = ['release', 'beta'];
    const saved = listingForm(
        specs,
        { pluginId: '33424', channels: { beta: 'dev' } },
        branches,
    );

    it('holds texts and channel rows', () => {
        expect(saved.texts).toEqual({ pluginId: '33424', xmlId: '' });
        expect(saved.maps.channels).toEqual([
            { branch: 'release', publish: false, channel: '' },
            { branch: 'beta', publish: true, channel: 'dev' },
        ]);
    });

    it('sends trimmed texts, leaving out blank optional ones and an empty map', () => {
        const form = {
            texts: { pluginId: ' 33424 ', xmlId: ' ' },
            maps: { channels: channelRows(branches, {}) },
        };
        expect(listingFields(specs, form)).toEqual({ pluginId: '33424' });
        expect(listingFields(specs, saved)).toEqual({
            pluginId: '33424',
            channels: { beta: 'dev' },
        });
    });

    it('sends a blank required text, for the API to refuse', () => {
        expect(
            listingFields(specs, {
                texts: { pluginId: '', xmlId: '' },
                maps: { channels: [] },
            }),
        ).toEqual({ pluginId: '' });
    });

    it('sees a changed text or channel, and not an untouched form', () => {
        expect(listingChanged(specs, saved, saved)).toBe(false);
        expect(
            listingChanged(specs, saved, {
                ...saved,
                texts: { ...saved.texts, pluginId: '1' },
            }),
        ).toBe(true);
        expect(
            listingChanged(specs, saved, {
                ...saved,
                maps: {
                    channels: [
                        { branch: 'release', publish: true, channel: '' },
                        { branch: 'beta', publish: true, channel: 'dev' },
                    ],
                },
            }),
        ).toBe(true);
    });
});

describe('syncedSummary', () => {
    it('reads the JetBrains name and newest update, with its channel', () => {
        const snapshot = {
            name: 'Blender Development',
            updates: [
                { version: '1.2.0', channel: 'dev' },
                { version: '1.1.0', channel: '' },
            ],
        };
        expect(
            syncedSummary({ platform: 'jetbrains-marketplace', snapshot }),
        ).toEqual({ name: 'Blender Development', version: '1.2.0 (dev)' });
        expect(
            syncedSummary({
                platform: 'jetbrains-marketplace',
                snapshot: {
                    ...snapshot,
                    updates: [{ version: '1.1.0', channel: '' }],
                },
            })?.version,
        ).toBe('1.1.0');
        expect(
            syncedSummary({
                platform: 'jetbrains-marketplace',
                snapshot: { ...snapshot, updates: [] },
            })?.version,
        ).toBeNull();
    });

    it('reads the Blender name and first archive version', () => {
        expect(
            syncedSummary({
                platform: 'blender-extensions',
                snapshot: {
                    name: 'Rig GUI',
                    archives: [{ version: '2.0.1' }, { version: '2.0.0' }],
                },
            }),
        ).toEqual({ name: 'Rig GUI', version: '2.0.1' });
    });

    it('has nothing before a sync worked', () => {
        expect(
            syncedSummary({
                platform: 'blender-extensions',
                snapshot: null,
            }),
        ).toBeUndefined();
    });
});
