import { fireEvent, render, waitFor } from '@solidjs/testing-library';
import { afterEach, expect, test, vi } from 'vitest';
import DownloadBlenderDevelopment from './download-blender-development';
import { createRouter } from '@solidjs/router';

const TestRouter = createRouter({
    routes: [
        {
            path: '/products',
            component: () => (
                <a href="/products/blender-development?branch=canary&version=0.1.0-SNAPSHOT#downloads">
                    Canary update
                </a>
            ),
        },
        {
            path: '/products/blender-development',
            component: DownloadBlenderDevelopment,
        },
    ],
});

afterEach(() => vi.unstubAllGlobals());

test('selects Blender releases and links through the exact file name route', async () => {
    vi.stubGlobal('scrollTo', vi.fn());
    window.history.replaceState(null, '', '/products/blender-development');
    vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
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
                                notes: null,
                            },
                        ],
                    },
                    canary: {
                        C0: [
                            {
                                version: '0.1.0-SNAPSHOT',
                                branch: 'canary',
                                major: 'C0',
                                fileName:
                                    'BlenderPythonDevelopment-0.1.0-SNAPSHOT.zip',
                                date: null,
                                size: '2 MB',
                                notes: null,
                            },
                        ],
                    },
                },
            }),
        }),
    );

    const view = render(() => <TestRouter />);
    expect(
        await waitFor(() =>
            view.getByRole('link', { name: /Download 1.0.0-beta.3/ }),
        ),
    ).toHaveAttribute(
        'href',
        '/v1/products/blender-development/beta/B1/1.0.0-beta.3/BlenderPythonDevelopment-1.0.0-beta.3.zip',
    );
    expect(
        view.getByRole('link', { name: /Download 1.0.0-beta.3/ }),
    ).toHaveAttribute('rel', 'external');

    fireEvent.change(view.getByRole('combobox', { name: 'Release channel:' }), {
        target: { value: 'canary' },
    });
    expect(
        await waitFor(() =>
            view.getByRole('link', { name: /Download 0.1.0-SNAPSHOT/ }),
        ),
    ).toHaveAttribute(
        'href',
        '/v1/products/blender-development/canary/C0/0.1.0-SNAPSHOT/BlenderPythonDevelopment-0.1.0-SNAPSHOT.zip',
    );
    expect(window.location.search).toBe(
        '?branch=canary&version=0.1.0-SNAPSHOT',
    );
    window.history.replaceState(
        null,
        '',
        '/products/blender-development?branch=beta&version=1.0.0-beta.3',
    );
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(
        await waitFor(() =>
            view.getByRole('link', { name: /Download 1\.0\.0-beta\.3/ }),
        ),
    ).toBeTruthy();
    view.unmount();
    window.history.replaceState(
        null,
        '',
        '/products/blender-development?branch=canary&version=0.1.0-SNAPSHOT',
    );
    const deepLink = render(() => <TestRouter />);
    expect(
        await waitFor(() =>
            deepLink.getByRole('link', { name: /Download 0\.1\.0-SNAPSHOT/ }),
        ),
    ).toBeTruthy();
    expect(window.location.search).toBe(
        '?branch=canary&version=0.1.0-SNAPSHOT',
    );
    deepLink.unmount();
    window.history.replaceState(null, '', '/products');
    const fromFeed = render(() => <TestRouter />);
    fireEvent.click(fromFeed.getByRole('link', { name: 'Canary update' }));
    expect(
        await waitFor(() =>
            fromFeed.getByRole('link', { name: /Download 0\.1\.0-SNAPSHOT/ }),
        ),
    ).toBeTruthy();
    fromFeed.unmount();
    window.history.replaceState(null, '', '/');
});
