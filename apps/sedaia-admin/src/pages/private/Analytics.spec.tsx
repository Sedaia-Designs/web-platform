import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
    within,
} from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import type {
    AnalyticsEventsResponse,
    AnalyticsPagesResponse,
    AnalyticsStorageResponse,
} from '@sedaia/types/api/v2/responses';
import { flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eachDay, presetRange } from '~/lib/analytics';
import AnalyticsPage from './Analytics';

const api = vi.hoisted(() => ({
    listAnalyticsSites: vi.fn(),
    getAnalyticsEvents: vi.fn(),
    getAnalyticsPages: vi.fn(),
    getAnalyticsStorage: vi.fn(),
}));

vi.mock('@solidjs/meta', () => ({ Title: () => null }));
vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    ...api,
}));

afterEach(cleanup);

const range = presetRange(30);
const days = eachDay(range);
const UPDATED = '2026-12-26T09:00:00.000Z';

function pages(): AnalyticsPagesResponse {
    return {
        ...range,
        updatedAt: UPDATED,
        daily: days.map((day, i) => ({ day, views: 10 + i, visits: 2 })),
        topPaths: [
            { host: 'sedaia-designs.org', path: '/', views: 300, visits: 50 },
            {
                host: 'sakura-sedaia.com',
                path: '/gallery',
                views: 120,
                visits: 10,
            },
        ],
    };
}

function events(): AnalyticsEventsResponse {
    return {
        ...range,
        updatedAt: UPDATED,
        daily: days.map((day) => ({ day, events: 1, value: 1 })),
        totals: [
            {
                site: 'business',
                name: 'release.download',
                label: 'sacr@1.4.0',
                events: 25,
                value: 25,
            },
            { site: 'docs', name: 'search', label: '', events: 5, value: 5 },
        ],
    };
}

function storage(): AnalyticsStorageResponse {
    const reading = (bucket: string, bytes: number) => ({
        day: range.to,
        bucket,
        payloadBytes: bytes,
        metadataBytes: 0,
        objects: 7,
    });
    return {
        ...range,
        updatedAt: UPDATED,
        daily: [
            reading('assets', 2_000_000_000),
            reading('backups', 500_000_000),
        ],
        latest: [
            reading('backups', 500_000_000),
            reading('assets', 2_000_000_000),
        ],
    };
}

beforeEach(() => {
    vi.resetAllMocks();
    api.listAnalyticsSites.mockResolvedValue([
        { id: 'business', hosts: ['sedaia-designs.org'] },
        { id: 'docs', hosts: ['docs.sedaia-designs.org'] },
    ]);
    api.getAnalyticsPages.mockImplementation(() => Promise.resolve(pages()));
    api.getAnalyticsEvents.mockImplementation(() => Promise.resolve(events()));
    api.getAnalyticsStorage.mockImplementation(() =>
        Promise.resolve(storage()),
    );
});

async function settle() {
    for (let i = 0; i < 4; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        flush();
    }
}

async function mount(url = '/dashboard/analytics') {
    const history = memoryHistory(url);
    const Router = createRouter({
        history,
        routes: [{ path: '*all', component: AnalyticsPage }],
    });
    render(() => (
        <Router>
            {(props) => (
                <Loading fallback={<p>Loading…</p>}>{props.children}</Loading>
            )}
        </Router>
    ));
    await screen.findByRole('heading', { name: 'Analytics' });
    await settle();
    return { search: () => new URLSearchParams(history.get().split('?')[1]) };
}

const section = (name: string) => within(screen.getByRole('region', { name }));

describe('Analytics', () => {
    it('shows the headline figures for the last 30 days', async () => {
        await mount();
        const overview = section('Overview');
        // 10 + 11 + … + 39
        expect(overview.getByText('735')).toBeVisible();
        expect(overview.getByText('60')).toBeVisible();
        expect(overview.getByText('30')).toBeVisible();
        expect(overview.getByText('2.5 GB')).toBeVisible();
        expect(api.getAnalyticsPages).toHaveBeenCalledWith(range, {
            site: undefined,
        });
    });

    it('breaks traffic, events and storage down, largest first', async () => {
        await mount();
        const traffic = section('Page traffic');
        expect(
            traffic.getByRole('img', { name: /Page views and visits per day/ }),
        ).toBeVisible();
        expect(
            within(traffic.getByRole('list', { name: 'Most-viewed pages' }))
                .getAllByRole('listitem')
                .map((item) => item.textContent),
        ).toEqual([
            expect.stringContaining('/sedaia-designs.org300'),
            expect.stringContaining('/gallerysakura-sedaia.com120'),
        ]);

        expect(
            section('Events').getByText('release.download · sacr@1.4.0'),
        ).toBeVisible();

        const buckets = within(
            section('Storage').getByRole('list', { name: 'Storage by bucket' }),
        ).getAllByRole('listitem');
        expect(buckets[0]).toHaveTextContent('assets');
        expect(buckets[0]).toHaveTextContent('2.0 GB');
    });

    it('scopes everything to the range and site chosen, in the URL', async () => {
        const { search } = await mount();

        fire.click(screen.getByRole('button', { name: '7 days' }));
        flush();
        await settle();
        expect(search().get('range')).toBe('7');
        expect(api.getAnalyticsEvents).toHaveBeenLastCalledWith(
            presetRange(7),
            {
                site: undefined,
            },
        );
        expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute(
            'aria-pressed',
            'true',
        );

        fire.change(screen.getByLabelText('Site'), {
            target: { value: 'docs' },
        });
        flush();
        await settle();
        expect(search().get('site')).toBe('docs');
        expect(api.getAnalyticsPages).toHaveBeenLastCalledWith(presetRange(7), {
            site: 'docs',
        });
        // Storage isn't per site
        expect(api.getAnalyticsStorage).toHaveBeenLastCalledWith(
            presetRange(7),
        );
    });

    it('opens on the range and site in a linked URL', async () => {
        await mount('/dashboard/analytics?range=90&site=business');
        expect(api.getAnalyticsEvents).toHaveBeenCalledWith(presetRange(90), {
            site: 'business',
        });
    });

    it('says when there is nothing yet', async () => {
        api.getAnalyticsPages.mockResolvedValue({
            ...range,
            updatedAt: null,
            daily: days.map((day) => ({ day, views: 0, visits: 0 })),
            topPaths: [],
        });
        await mount();
        expect(
            section('Page traffic').getByText(/No page traffic for this range/),
        ).toBeVisible();
        expect(
            section('Page traffic').getByText(
                'Nothing rolled up for this range yet.',
            ),
        ).toBeVisible();
    });

    it("keeps the other sections when one doesn't load", async () => {
        api.getAnalyticsStorage.mockRejectedValue(new Error('Storage is down'));
        await mount();
        expect(section('Storage').getByRole('alert')).toHaveTextContent(
            'Storage is down',
        );
        expect(section('Overview').getByText('Unavailable')).toBeVisible();
        expect(section('Events').queryByRole('alert')).toBeNull();
    });

    it('reads each day from the keyboard and as a table', async () => {
        await mount();
        const chart = section('Events').getByRole('img', {
            name: /Events per day/,
        });
        fire.focus(chart);
        flush();
        const readout = section('Events').getByRole('status');
        expect(readout).toHaveTextContent('1Events');

        fire.keyDown(chart, { key: 'Home' });
        flush();
        expect(readout).toHaveTextContent(
            new Date(`${range.from}T00:00:00Z`).getUTCFullYear().toString(),
        );

        const table = section('Events').getByRole('table', {
            name: 'Events per day',
        });
        // A header row and one row a day
        expect(within(table).getAllByRole('row')).toHaveLength(31);
    });
});
