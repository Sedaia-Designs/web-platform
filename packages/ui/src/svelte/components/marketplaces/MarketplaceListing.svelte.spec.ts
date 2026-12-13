import { page } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import MarketplaceListing from './MarketplaceListing.svelte';
import { loadJetBrainsWidget } from './embed-script';
import { blenderListing, jetBrainsListing, jetBrainsUpdate } from './fixtures';

const setupMarketplaceWidget = vi.fn();

// The real loader would fetch mp-widget.js from plugins.jetbrains.com
vi.mock('./embed-script', () => ({
    loadJetBrainsWidget: vi.fn(async () => ({ setupMarketplaceWidget })),
}));

const devUpdate = jetBrainsUpdate({
    updateId: 2002,
    version: '2.0.0-beta.1',
    channel: 'dev',
    branchKey: 'beta',
    pageUrl:
        'https://plugins.jetbrains.com/plugin/42-example/versions/dev/2002',
});

describe('MarketplaceListing.svelte', () => {
    beforeEach(() => {
        setupMarketplaceWidget.mockClear();
        vi.mocked(loadJetBrainsWidget).mockClear();
    });

    describe('states', () => {
        it('shows a pending listing as a note, without a link or a widget', async () => {
            render(MarketplaceListing, {
                listing: jetBrainsListing([], { state: 'pending' }),
            });

            await expect
                .element(
                    page.getByText(
                        'Coming to JetBrains Marketplace, pending approval',
                    ),
                )
                .toBeVisible();
            expect(page.getByRole('link').elements()).toHaveLength(0);
            expect(loadJetBrainsWidget).not.toHaveBeenCalled();
        });

        it.each([
            ['unavailable', 'Unavailable'],
            ['missing', 'Missing'],
            ['error', 'Error'],
        ] as const)(
            'shows a %s listing as the platform name and its status',
            async (state, status) => {
                render(MarketplaceListing, {
                    listing: blenderListing([[]], { state }),
                });

                await expect.element(page.getByText(status)).toBeVisible();
                await expect
                    .element(page.getByText('Blender Extensions'))
                    .toBeVisible();
                expect(document.querySelector('a, button, iframe')).toBeNull();
            },
        );

        it('shows a missing listing that has no snapshot or page URL', async () => {
            render(MarketplaceListing, {
                listing: jetBrainsListing([], {
                    state: 'missing',
                    pageUrl: null,
                    snapshot: null,
                }),
            });

            await expect.element(page.getByText('Missing')).toBeVisible();
        });
    });

    describe('JetBrains', () => {
        it('mounts the widget on its own element for a default-channel update', async () => {
            render(MarketplaceListing, {
                listing: jetBrainsListing([jetBrainsUpdate()]),
            });

            await vi.waitFor(() =>
                expect(setupMarketplaceWidget).toHaveBeenCalledTimes(1),
            );
            const [type, id, element] = setupMarketplaceWidget.mock.calls[0];
            expect(type).toBe('install');
            expect(id).toBe('42');
            expect(element.closest('.jetbrains')).not.toBeNull();
            await expect
                .element(
                    page.getByRole('link', {
                        name: 'View on JetBrains Marketplace',
                    }),
                )
                .toHaveAttribute(
                    'href',
                    'https://plugins.jetbrains.com/plugin/42-example',
                );
        });

        it('shows the repository, not a widget, when only a dev channel has an update', async () => {
            render(MarketplaceListing, {
                listing: jetBrainsListing([devUpdate]),
            });

            expect(setupMarketplaceWidget).not.toHaveBeenCalled();
            expect(loadJetBrainsWidget).not.toHaveBeenCalled();
            await expect
                .element(page.getByRole('textbox'))
                .toHaveValue(
                    'https://plugins.jetbrains.com/plugins/list?channel=dev',
                );
            await expect
                .element(page.getByRole('textbox'))
                .toHaveAttribute('readonly');
            await expect
                .element(
                    page.getByRole('link', {
                        name: '2.0.0-beta.1 on the Marketplace',
                    }),
                )
                .toHaveAttribute('href', devUpdate.pageUrl);
            await expect
                .element(page.getByText('beta 2.0.0-beta.1').first())
                .toBeVisible();
        });

        it('keeps the steps collapsed until opened', async () => {
            render(MarketplaceListing, {
                listing: jetBrainsListing([devUpdate]),
            });

            const details = document.querySelector('details');
            expect(details?.open).toBe(false);
            await page.getByText('How to add this repository').click();
            expect(details?.open).toBe(true);
            await expect
                .element(page.getByText(/Manage Plugin Repositories/))
                .toBeVisible();
        });

        it('shows the widget and the channel together, newest update per channel', async () => {
            const older = jetBrainsUpdate({
                ...devUpdate,
                updateId: 1999,
                version: '1.9.0-beta.1',
            });
            render(MarketplaceListing, {
                listing: jetBrainsListing([
                    jetBrainsUpdate(),
                    devUpdate,
                    older,
                ]),
            });

            await vi.waitFor(() =>
                expect(setupMarketplaceWidget).toHaveBeenCalledTimes(1),
            );
            expect(page.getByRole('textbox').elements()).toHaveLength(1);
            await expect
                .element(page.getByText('1.9.0-beta.1'))
                .not.toBeInTheDocument();
        });

        it('copies the repository URL and says so', async () => {
            const writeText = vi
                .spyOn(navigator.clipboard, 'writeText')
                .mockResolvedValue();
            render(MarketplaceListing, {
                listing: jetBrainsListing([devUpdate]),
            });

            await page.getByRole('button', { name: 'Copy' }).click();

            expect(writeText).toHaveBeenCalledWith(
                'https://plugins.jetbrains.com/plugins/list?channel=dev',
            );
            await expect.element(page.getByText('Copied')).toBeVisible();
            writeText.mockRestore();
        });

        it('tells the visitor when the clipboard is refused', async () => {
            const writeText = vi
                .spyOn(navigator.clipboard, 'writeText')
                .mockImplementation(() => Promise.reject(new Error('denied')));
            render(MarketplaceListing, {
                listing: jetBrainsListing([devUpdate]),
            });

            await page.getByRole('button', { name: 'Copy' }).click();

            // The message clears itself after a moment, so read it right after the click
            expect(document.querySelector('[role="status"]')?.textContent).toBe(
                "Couldn't copy; select the address instead",
            );
            writeText.mockRestore();
        });

        it('keeps the Marketplace link when the script fails to load', async () => {
            vi.mocked(loadJetBrainsWidget).mockRejectedValueOnce(
                new Error('blocked'),
            );
            render(MarketplaceListing, {
                listing: jetBrainsListing([jetBrainsUpdate()]),
            });

            await expect
                .element(page.getByText(/install button couldn't be loaded/))
                .toBeVisible();
            await expect
                .element(page.getByRole('link', { name: /View on/ }))
                .toBeVisible();
        });

        it('calls the loader once per instance, which the loader shares', async () => {
            render(MarketplaceListing, {
                listing: jetBrainsListing([jetBrainsUpdate()]),
            });
            render(MarketplaceListing, {
                listing: jetBrainsListing([jetBrainsUpdate()]),
            });

            await vi.waitFor(() =>
                expect(setupMarketplaceWidget).toHaveBeenCalledTimes(2),
            );
            expect(loadJetBrainsWidget).toHaveBeenCalledTimes(2);
        });
    });

    describe('Blender', () => {
        it('links a draggable archive with the repository and minimum version', async () => {
            render(MarketplaceListing, { listing: blenderListing() });

            const drag = page.getByRole('link', {
                name: 'Drag and Drop into Blender',
            });
            await expect.element(drag).toHaveAttribute('draggable', 'true');
            await expect
                .element(drag)
                .toHaveAttribute(
                    'href',
                    'https://extensions.blender.org/download/sha256:abc0/example-0.zip?repository=%2Fapi%2Fv1%2Fextensions%2F&blender_version_min=4.2.0',
                );
            await expect
                .element(
                    page.getByRole('link', {
                        name: 'View on Blender Extensions',
                    }),
                )
                .toHaveAttribute(
                    'href',
                    'https://extensions.blender.org/add-ons/example/',
                );
        });

        it('renders one link per archive, labelled with its platforms', async () => {
            render(MarketplaceListing, {
                listing: blenderListing([['windows-x64'], ['macos-arm64'], []]),
            });

            await expect
                .element(
                    page.getByRole('link', {
                        name: 'Drag and Drop into Blender (windows-x64)',
                    }),
                )
                .toBeVisible();
            await expect
                .element(
                    page.getByRole('link', {
                        name: 'Drag and Drop into Blender (macos-arm64)',
                    }),
                )
                .toBeVisible();
            await expect
                .element(
                    page.getByRole('link', {
                        name: 'Drag and Drop into Blender (all platforms)',
                    }),
                )
                .toBeVisible();
        });
    });
});
