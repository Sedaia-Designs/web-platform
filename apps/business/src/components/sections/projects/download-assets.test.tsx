import { fireEvent, render, waitFor, within } from '@solidjs/testing-library';
import { afterEach, expect, test, vi } from 'vitest';
import DownloadAssets from './download-assets';
import { createRouter } from '@solidjs/router';

const TestRouter = createRouter({
    routes: [
        {
            path: '/products',
            component: () => (
                <a href="/products/sakura-character-rig?branch=release&version=R7.1.1#downloads">
                    Rig update
                </a>
            ),
        },
        { path: '/products/sakura-character-rig', component: DownloadAssets },
    ],
});

afterEach(() => vi.unstubAllGlobals());

test('uses the artifact key, not its display label, for the API download redirect', async () => {
    vi.stubGlobal('scrollTo', vi.fn());
    window.history.replaceState(null, '', '/products/sakura-character-rig');
    vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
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
                                changelog: null,
                                builds: [
                                    {
                                        buildKey: 'default',
                                        label: 'Standard',
                                        sizeBytes: 1044757,
                                    },
                                    {
                                        buildKey: 'Lite',
                                        label: 'Lite',
                                        sizeBytes: 900000,
                                    },
                                    {
                                        buildKey: 'Pack',
                                        label: 'Packaged',
                                        sizeBytes: 1067350,
                                    },
                                ],
                            },
                            {
                                version: 'R7.1.1',
                                date: null,
                                blenderVersion: null,
                                changelog: null,
                                builds: [
                                    {
                                        buildKey: 'Lite',
                                        label: 'Lite',
                                        sizeBytes: 900000,
                                    },
                                    {
                                        buildKey: 'default',
                                        label: 'Standard',
                                        sizeBytes: 1000000,
                                    },
                                ],
                            },
                        ],
                    },
                    beta: {
                        description: 'Beta releases',
                        versions: [
                            {
                                version: 'B1.0.0',
                                date: null,
                                blenderVersion: null,
                                changelog: null,
                                builds: [
                                    {
                                        buildKey: 'default',
                                        label: 'Standard',
                                        sizeBytes: 1000000,
                                    },
                                ],
                            },
                        ],
                    },
                    canary: { description: 'Canary releases', versions: [] },
                },
            }),
        }),
    );

    const view = render(() => <TestRouter />);
    const download = await waitFor(() =>
        view.getByRole('link', { name: /Download R7\.4\.1 Packaged/ }),
    );
    expect(fetch).toHaveBeenCalledWith('/v1/products/sakura-character-rig', {
        cache: 'no-store',
    });
    expect(download).toHaveAttribute(
        'href',
        '/v1/products/sakura-character-rig/release/R7/7.4.1/Pack',
    );
    expect(download).toHaveAttribute('rel', 'external');
    expect(
        within(view.getByRole('group', { name: 'Build' }))
            .getAllByRole('button')
            .map((button) => button.textContent),
    ).toEqual(['Packaged', 'Standard', 'Lite']);

    fireEvent.click(view.getByRole('button', { name: 'Standard' }));
    const standard = await waitFor(() =>
        view.getByRole('link', { name: /Download R7\.4\.1 Standard/ }),
    );
    expect(standard).toHaveAttribute(
        'href',
        '/v1/products/sakura-character-rig/release/R7/7.4.1/default',
    );

    fireEvent.change(view.getByRole('combobox', { name: 'Version:' }), {
        target: { value: 'R7.1.1' },
    });
    const olderStandard = await waitFor(() =>
        view.getByRole('link', { name: /Download R7\.1\.1 Standard/ }),
    );
    expect(olderStandard).toHaveAttribute(
        'href',
        '/v1/products/sakura-character-rig/release/R7/7.1.1/default',
    );
    expect(window.location.search).toBe('?branch=release&version=R7.1.1');
    expect(
        within(view.getByRole('group', { name: 'Build' }))
            .getAllByRole('button')
            .map((button) => button.textContent),
    ).toEqual(['Standard', 'Lite']);

    fireEvent.change(view.getByRole('combobox', { name: 'Release channel:' }), {
        target: { value: 'beta' },
    });
    expect(
        await waitFor(() =>
            view.getByRole('link', { name: /Download B1\.0\.0 Standard/ }),
        ),
    ).toHaveAttribute(
        'href',
        '/v1/products/sakura-character-rig/beta/B1/1.0.0/default',
    );
    expect(window.location.search).toBe('?branch=beta&version=B1.0.0');
    window.history.replaceState(
        null,
        '',
        '/products/sakura-character-rig?branch=release&version=R7.1.1',
    );
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(
        await waitFor(() =>
            view.getByRole('link', { name: /Download R7\.1\.1 Standard/ }),
        ),
    ).toBeTruthy();
    view.unmount();
    window.history.replaceState(
        null,
        '',
        '/products/sakura-character-rig?branch=release&version=R7.1.1',
    );
    const deepLink = render(() => <TestRouter />);
    expect(
        await waitFor(() =>
            deepLink.getByRole('link', { name: /Download R7\.1\.1 Standard/ }),
        ),
    ).toBeTruthy();
    expect(window.location.search).toBe('?branch=release&version=R7.1.1');
    deepLink.unmount();
    window.history.replaceState(null, '', '/products');
    const fromFeed = render(() => <TestRouter />);
    fireEvent.click(fromFeed.getByRole('link', { name: 'Rig update' }));
    expect(
        await waitFor(() =>
            fromFeed.getByRole('link', { name: /Download R7\.1\.1 Standard/ }),
        ),
    ).toBeTruthy();
    fromFeed.unmount();
    window.history.replaceState(null, '', '/');
});
