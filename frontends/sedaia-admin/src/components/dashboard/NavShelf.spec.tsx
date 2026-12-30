import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import { createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessionState } from '~/lib/releases/fixtures';
import { SessionContext } from '~/lib/session';
import NavShelf from './NavShelf';

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);

const toggle = () => screen.getByRole('button', { name: 'Toggle' });
const outside = () => screen.getByRole('button', { name: 'Outside' });
const isOpen = () => {
    flush();
    return toggle().getAttribute('aria-expanded') === 'true';
};
const shelf = () => document.getElementById('navigation-shelf')!;
const link = () => shelf().querySelector('a')!;

function Layout() {
    const [open, setOpen] = createSignal(false);
    return (
        <>
            <button
                type={'button'}
                aria-controls={'navigation-shelf'}
                aria-expanded={open() ? 'true' : 'false'}
                onClick={() => setOpen(!open())}
            >
                Toggle
            </button>
            <button type={'button'}>Outside</button>
            <NavShelf isOpen={open()} onClose={() => setOpen(false)} />
        </>
    );
}

describe('NavShelf', () => {
    beforeEach(async () => {
        const Router = createRouter({
            history: memoryHistory('/'),
            routes: [{ path: '*all', component: () => <p>Page</p> }],
        });
        render(() => (
            <SessionContext value={sessionState('user')}>
                <Router>{() => <Layout />}</Router>
            </SessionContext>
        ));
        fireEvent.click(await screen.findByRole('button', { name: 'Toggle' }));
        expect(isOpen()).toBe(true);
    });

    it('closes when a route is selected', () => {
        fireEvent.click(link());
        expect(isOpen()).toBe(false);
    });

    it('stays open when a link is opened in a new tab', () => {
        fireEvent.click(link(), { metaKey: true });
        expect(isOpen()).toBe(true);
    });

    it('stays open on a press inside that follows no link', () => {
        const heading = shelf().querySelector('h2')!;
        fireEvent.pointerDown(heading);
        fireEvent.click(heading);
        expect(isOpen()).toBe(true);
    });

    it('closes on a press outside', () => {
        fireEvent.pointerDown(outside());
        expect(isOpen()).toBe(false);
    });

    it('closes when focus leaves it, but not when it moves within it', () => {
        link().focus();
        shelf().querySelectorAll('a')[1].focus();
        expect(isOpen()).toBe(true);
        outside().focus();
        expect(isOpen()).toBe(false);
    });

    it('leaves a press on its toggle to the toggle', () => {
        link().focus();
        fireEvent.pointerDown(toggle());
        toggle().focus();
        expect(isOpen()).toBe(true);
        fireEvent.click(toggle());
        expect(isOpen()).toBe(false);
    });
});

describe('NavShelf sections', () => {
    it.each([
        ['root', true],
        ['sudoer', true],
        ['user', false],
    ] as const)(
        'links to Users and the audit log for %s: %s',
        async (role, shown) => {
            const Router = createRouter({
                history: memoryHistory('/'),
                routes: [{ path: '*all', component: () => <p>Page</p> }],
            });
            render(() => (
                <SessionContext value={sessionState(role)}>
                    <Router>
                        {() => <NavShelf isOpen onClose={() => {}} />}
                    </Router>
                </SessionContext>
            ));
            await screen.findByRole('link', { name: 'Render Manager' });
            expect(screen.queryByRole('link', { name: 'Users' }) !== null).toBe(
                shown,
            );
            expect(screen.queryByText('Administration') !== null).toBe(shown);
            expect(
                screen.queryByRole('link', { name: 'Audit log' }) !== null,
            ).toBe(shown);
            expect(
                screen.queryByRole('link', { name: 'Activity' }) !== null,
            ).toBe(!shown);
            expect(
                shelf().querySelectorAll('a[href="/dashboard/audit"]'),
            ).toHaveLength(1);
        },
    );
});
