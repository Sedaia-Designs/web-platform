import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { vi } from 'vitest';

/** The saved platform responses `@sedaia/lib`'s marketplace tests use. */
const FIXTURES = join(
    import.meta.dirname,
    '../../../../packages/lib/src/lib/marketplaces/fixtures',
);

/** Test-only: a saved platform response, such as `jetbrains-plugin-33424`. */
export function marketplaceFixture<T = unknown>(name: string): T {
    return JSON.parse(
        readFileSync(join(FIXTURES, `${name}.json`), 'utf8'),
    ) as T;
}

/** What a mocked URL answers: a JSON body, or a status with no body. */
export type MockAnswer = unknown | { status: number };

/**
 * Test-only: stubs `fetch` to answer each URL from `routes` (a JSON body with 200, or
 * `{ status }`), and 404 for any other. Returns the mock, to check the URLs and headers sent.
 */
export function mockPlatformFetch(routes: Record<string, MockAnswer>) {
    const fetchMock = vi.fn(
        async (input: RequestInfo | URL, _init?: RequestInit) => {
            const url = String(input);
            if (!Object.hasOwn(routes, url)) {
                return new Response('Not found', { status: 404 });
            }
            const answer = routes[url];
            if (
                typeof answer === 'object' &&
                answer !== null &&
                !Array.isArray(answer) &&
                Object.keys(answer).length === 1 &&
                'status' in answer &&
                typeof answer.status === 'number'
            ) {
                return new Response(null, { status: answer.status });
            }
            return Response.json(answer);
        },
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
}
