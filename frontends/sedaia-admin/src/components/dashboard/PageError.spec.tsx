import { cleanup, render, screen } from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import { ApiError } from '@sedaia/api';
import { createMemo, Errored, flush, Loading } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';
import PageError from './PageError';

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);

/** A page whose data fails to load with `error`, the way a rejected query does. */
function failingPage(error: unknown) {
    return () => {
        const data = createMemo((): Promise<string> => Promise.reject(error));
        return <p>{data()}</p>;
    };
}

/** The Dashboard layout's boundary, around routes that fail or load, starting at `start`. */
function setup(start: string) {
    const history = memoryHistory(start);
    const Router = createRouter({
        history,
        routes: [
            {
                path: '/missing',
                component: failingPage(
                    new ApiError('Could not load the render', 404, {
                        error: 'No render has that id.',
                    }),
                ),
            },
            {
                path: '/broken',
                component: failingPage(new Error('Could not load the renders')),
            },
            {
                path: '/dashboard/analytics',
                component: failingPage(
                    new TypeError('error loading dynamically imported module'),
                ),
            },
            { path: '/fine', component: () => <p>Loaded</p> },
        ],
    });
    render(() => (
        <Router>
            {(props) => (
                <Loading fallback={<p>Loading…</p>}>
                    <Errored
                        fallback={(error, reset) => (
                            <PageError error={error()} reset={reset} />
                        )}
                    >
                        {props.children}
                    </Errored>
                </Loading>
            )}
        </Router>
    ));
    return history;
}

describe('PageError', () => {
    it("shows a 404 from the API as not found, with the API's message", async () => {
        setup('/missing');
        expect(
            await screen.findByRole('heading', { name: 'Not found' }),
        ).toBeInTheDocument();
        expect(screen.getByText('No render has that id.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });

    it('offers another try for any other failure', async () => {
        setup('/broken');
        expect(
            await screen.findByRole('heading', {
                name: "This page couldn't load",
            }),
        ).toBeInTheDocument();
        expect(
            screen.getByText('Could not load the renders'),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Try again' }),
        ).toBeInTheDocument();
    });

    it('warns that an ad blocker can stop the analytics page', async () => {
        setup('/dashboard/analytics');
        await screen.findByRole('heading', { name: "This page couldn't load" });
        expect(screen.getByRole('note')).toHaveTextContent(
            /Ad blockers can stop this page from loading/,
        );
    });

    it('leaves the ad blocker warning off other pages', async () => {
        setup('/broken');
        await screen.findByRole('heading', { name: "This page couldn't load" });
        expect(screen.queryByRole('note')).toBeNull();
    });

    it('clears once another page is opened', async () => {
        const history = setup('/broken');
        await screen.findByRole('heading', { name: "This page couldn't load" });

        history.set({ value: '/fine' });
        flush();

        expect(await screen.findByText('Loaded')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
