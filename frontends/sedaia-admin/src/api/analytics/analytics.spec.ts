import { ApiError } from '@sedaia/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    analyticsErrorMessage,
    getAnalyticsEvents,
    getAnalyticsPages,
    getAnalyticsStorage,
    listAnalyticsSites,
} from './index';

function answer(status: number, body: unknown) {
    const fetch = vi.fn(() =>
        Promise.resolve(
            new Response(JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
            }),
        ),
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
}

const url = (fetch: ReturnType<typeof answer>) =>
    (fetch.mock.calls[0] as unknown as [string])[0];

afterEach(() => {
    vi.unstubAllGlobals();
});

const range = { from: '2026-12-01', to: '2026-12-26' };

describe('analytics calls', () => {
    it('lists the sites', async () => {
        const fetch = answer(200, [{ id: 'docs', hosts: [] }]);
        await expect(listAnalyticsSites()).resolves.toHaveLength(1);
        expect(url(fetch)).toBe('/v2/admin/analytics/sites');
    });

    it('sends the range and only the filters that are set', async () => {
        const events = answer(200, { daily: [], totals: [] });
        await getAnalyticsEvents(range, { name: 'release.download' });
        expect(url(events)).toBe(
            '/v2/admin/analytics/events?from=2026-12-01&to=2026-12-26&name=release.download',
        );

        const pages = answer(200, { daily: [], topPaths: [] });
        await getAnalyticsPages(range, { site: 'business' });
        expect(url(pages)).toBe(
            '/v2/admin/analytics/pages?from=2026-12-01&to=2026-12-26&site=business',
        );

        const storage = answer(200, { daily: [], latest: [] });
        await getAnalyticsStorage({ from: '2026-11-01', to: '2026-11-30' });
        expect(url(storage)).toBe(
            '/v2/admin/analytics/storage?from=2026-11-01&to=2026-11-30',
        );
    });

    it("shows the API's own message for a refusal", async () => {
        answer(400, { error: 'A range can cover at most 366 days' });
        const error = await getAnalyticsStorage({
            from: '2020-01-01',
            to: '2026-12-26',
        }).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(ApiError);
        expect(analyticsErrorMessage(error)).toBe(
            'A range can cover at most 366 days.',
        );
    });
});
