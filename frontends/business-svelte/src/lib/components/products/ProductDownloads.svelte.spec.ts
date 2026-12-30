import { page } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page as appPage } from '$app/state';
import { sacrCatalog } from '#lib/api/products.fixtures.ts';
import ProductDownloads from './ProductDownloads.svelte';

// There is no router in component tests: the page URL is a reactive SvelteURL that `goto` rewrites
vi.mock('$app/state', async () => {
    const { SvelteURL } = await import('svelte/reactivity');
    return { page: { url: new SvelteURL('http://localhost/products/sacr') } };
});
vi.mock('$app/navigation', async () => {
    const { page } = await import('$app/state');
    return {
        goto: vi.fn(async (url: URL) => {
            (page.url as URL).href = url.href;
        }),
    };
});

const downloads = {
    source: 'sakura-character-rig',
    heading: 'Download Sakura Character Rig',
    buildColumn: 'Build',
    prefixedVersions: true,
} as const;

/** The mocked page URL, which SvelteKit types as read-only */
const pageUrl = appPage.url as URL;

const respond = (body: unknown) => ({ ok: true, json: async () => body });

afterEach(() => {
    vi.unstubAllGlobals();
    pageUrl.href = 'http://localhost/products/sacr';
});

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
                '/v2/products/sakura-character-rig/release/7.4.1/default',
            );
        await expect.element(page.getByText('Latest')).toBeVisible();
        await expect.element(page.getByText('2.0 MiB')).toBeVisible();
        await expect.element(page.getByText('5.0+')).toBeVisible();
        // The requirement is named after the catalog's target software
        await expect
            .element(page.getByRole('term').filter({ hasText: 'Blender' }))
            .toBeVisible();
        await expect
            .element(page.getByText('Standard build notes'))
            .toBeVisible();
        await expect
            .element(page.getByRole('code').filter({ hasText: 'eye' }))
            .toBeVisible();
        // The changelog's own headings become section headings under "What's changed"
        await expect
            .element(page.getByRole('heading', { level: 4, name: 'Lite Rig' }))
            .toBeVisible();
        await expect
            .element(page.getByRole('link', { name: '3.1.0' }))
            .toHaveAttribute(
                'href',
                'https://extensions.blender.org/add-ons/sakura-rig-gui/',
            );
    });

    it('accepts the version without its branch prefix in the URL', async () => {
        pageUrl.href =
            'http://localhost/products/sacr?branch=release&version=7.4.0';
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(sacrCatalog)));
        render(ProductDownloads, { downloads });

        await expect
            .element(
                page.getByText('This build is not available for download yet.'),
            )
            .toBeVisible();
        await expect
            .element(page.getByRole('combobox', { name: 'Version' }))
            .toHaveValue('R7.4.0');
    });

    it("shows the project's marketplace listings", async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(sacrCatalog)));
        render(ProductDownloads, { downloads });

        await expect
            .element(page.getByRole('heading', { name: 'Also available on' }))
            .toBeVisible();
        await expect
            .element(
                page.getByText(
                    'Coming to Blender Extensions, pending approval',
                ),
            )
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
                '/v2/products/sakura-character-rig/release/7.4.1/Lite',
            );
        await expect.element(page.getByText('1.0 MiB')).toBeVisible();
        expect(pageUrl.searchParams.get('build')).toBe('Lite');
        expect(pageUrl.searchParams.get('version')).toBe('R7.4.1');
    });

    it('selects the build named in the URL', async () => {
        pageUrl.href =
            'http://localhost/products/sacr?branch=release&version=R7.4.1&build=Lite';
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(sacrCatalog)));
        render(ProductDownloads, { downloads });

        await expect
            .element(page.getByRole('button', { name: 'Lite' }))
            .toHaveAttribute('aria-pressed', 'true');
        await expect
            .element(page.getByRole('link', { name: /Download Lite/ }))
            .toHaveAttribute(
                'href',
                '/v2/products/sakura-character-rig/release/7.4.1/Lite',
            );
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
