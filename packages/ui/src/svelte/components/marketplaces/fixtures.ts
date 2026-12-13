import type {
    BlenderSnapshot,
    JetBrainsSnapshot,
    JetBrainsUpdate,
    ProductListing,
} from '@sedaia/types/api/v2/responses';

type JetBrainsListing = Extract<
    ProductListing,
    { platform: 'jetbrains-marketplace' }
>;
type BlenderListing = Extract<
    ProductListing,
    { platform: 'blender-extensions' }
>;

export function jetBrainsUpdate(
    overrides: Partial<JetBrainsUpdate> = {},
): JetBrainsUpdate {
    return {
        updateId: 1001,
        version: '1.2.0',
        channel: '',
        branchKey: 'stable',
        date: '2026-01-02',
        since: '261.0',
        until: null,
        sizeBytes: 1000,
        downloads: 5,
        pageUrl:
            'https://plugins.jetbrains.com/plugin/42-example/versions/1001',
        downloadUrl:
            'https://plugins.jetbrains.com/plugin/download?rel=true&updateId=1001',
        ...overrides,
    };
}

export function jetBrainsListing(
    updates: JetBrainsUpdate[],
    overrides: Partial<JetBrainsListing> = {},
): JetBrainsListing {
    const snapshot: JetBrainsSnapshot = {
        pageUrl: 'https://plugins.jetbrains.com/plugin/42-example',
        xmlId: 'org.example.Plugin',
        name: 'Example Plugin',
        approved: true,
        hidden: false,
        blocked: false,
        downloads: 10,
        channels: [],
        updates,
    };
    return {
        platform: 'jetbrains-marketplace',
        name: 'JetBrains Marketplace',
        domain: 'https://plugins.jetbrains.com/',
        fields: { pluginId: '42' },
        state: 'live',
        pageUrl: snapshot.pageUrl,
        snapshot,
        ...overrides,
    } as JetBrainsListing;
}

export function blenderListing(
    platforms: string[][] = [[]],
    overrides: Partial<BlenderListing> = {},
): BlenderListing {
    const snapshot: BlenderSnapshot = {
        pageUrl: 'https://extensions.blender.org/add-ons/example/',
        name: 'Example',
        tagline: 'An example',
        type: 'add-on',
        blenderVersionMin: '4.2.0',
        blenderVersionMax: null,
        license: ['SPDX:GPL-3.0-or-later'],
        permissions: null,
        tags: [],
        blocked: false,
        archives: platforms.map((list, index) => ({
            version: '1.0.0',
            archiveUrl: `https://extensions.blender.org/download/sha256:abc${index}/example-${index}.zip`,
            archiveSize: 100,
            archiveHash: `sha256:abc${index}`,
            platforms: list,
        })),
    };
    return {
        platform: 'blender-extensions',
        name: 'Blender Extensions',
        domain: 'https://extensions.blender.org/',
        fields: { extensionId: 'Example' },
        state: 'live',
        pageUrl: snapshot.pageUrl,
        snapshot,
        ...overrides,
    } as BlenderListing;
}
