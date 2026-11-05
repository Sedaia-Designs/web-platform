import { page } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ProductDownloads from './ProductDownloads.svelte';

const sacrCatalog = {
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
                    blenderVersionBasis: 'stated',
                    changelogRef: null,
                    changelog: { Fixes: 'Fixed the `eye` controls' },
                    builds: [
                        {
                            buildKey: 'Lite',
                            label: 'Lite',
                            fileName: 'sacr-lite.zip',
                            path: '',
                            sizeBytes: 1048576,
                            sha256: '',
                            notes: null,
                        },
                        {
                            buildKey: 'default',
                            label: 'Standard',
                            fileName: 'sacr.zip',
                            path: '',
                            sizeBytes: 2097152,
                            sha256: '',
                            notes: 'Standard build notes',
                        },
                    ],
                },
                {
                    version: 'R7.4.0',
                    date: null,
                    blenderVersion: null,
                    blenderVersionBasis: null,
                    changelogRef: null,
                    changelog: null,
                    builds: [],
                },
            ],
        },
    },
};

const downloads = {
    source: 'sakura-character-rig',
    heading: 'Download Sakura Character Rig',
    buildColumn: 'Build',
} as const;

const respond = (body: unknown) => ({ ok: true, json: async () => body });

afterEach(() => vi.unstubAllGlobals());

describe('ProductDownloads.svelte', () => {
    it('shows the newest release with its preferred build selected', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(sacrCatalog)));
        render(ProductDownloads, { downloads });

        const download = page.getByRole('link', { name: /Download Standard/ });
        await expect.element(download).toBeVisible();
        await expect
            .element(download)
            .toHaveAttribute(
                'href',
                '/v1/products/sakura-character-rig/release/R7/7.4.1/default',
            );
        await expect.element(page.getByText('Latest')).toBeVisible();
        await expect.element(page.getByText('2.0 MiB')).toBeVisible();
        await expect.element(page.getByText('5.0+')).toBeVisible();
        await expect
            .element(page.getByText('Standard build notes'))
            .toBeVisible();
        await expect
            .element(page.getByRole('code').filter({ hasText: 'eye' }))
            .toBeVisible();
    });

    it('switches builds without leaving the release', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(sacrCatalog)));
        render(ProductDownloads, { downloads });

        const lite = page.getByRole('button', { name: 'Lite' });
        await lite.click();

        await expect.element(lite).toHaveAttribute('aria-pressed', 'true');
        await expect
            .element(page.getByRole('link', { name: /Download Lite/ }))
            .toHaveAttribute(
                'href',
                '/v1/products/sakura-character-rig/release/R7/7.4.1/Lite',
            );
        await expect.element(page.getByText('1.0 MiB')).toBeVisible();
    });

    it('offers a retry when the catalog cannot be loaded', async () => {
        const fetch = vi
            .fn()
            .mockResolvedValueOnce({ ok: false, status: 503 })
            .mockResolvedValue(respond(sacrCatalog));
        vi.stubGlobal('fetch', fetch);
        render(ProductDownloads, { downloads });

        const alert = page.getByRole('alert');
        await expect.element(alert).toBeVisible();
        expect(alert.element().textContent).toContain(
            'The download catalog could not be loaded.',
        );
        await page.getByRole('button', { name: 'Retry' }).click();

        await expect
            .element(page.getByRole('link', { name: /Download Standard/ }))
            .toBeVisible();
        expect(fetch).toHaveBeenCalledTimes(2);
    });
});
