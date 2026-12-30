import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import { OPENAPI_PATH } from './lib/openapi.ts';
import { V2_OPENAPI_PATH } from './v2/openapi/document.ts';

// The docs app renders the API reference from these committed snapshots: `/api/` from
// openapi.json and `/api/v2/` from openapi-v2.json. Regenerate them with
// `npx nx run api-worker:openapi` after changing a route.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

async function served(path: string): Promise<string> {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const res = await createApp().request(path, {}, {} as Env);
    expect(res.status).toBe(200);
    return `${JSON.stringify(await res.json(), null, 4)}\n`;
}

describe.each([
    { file: 'openapi.json', path: OPENAPI_PATH },
    { file: 'openapi-v2.json', path: V2_OPENAPI_PATH },
])('OpenAPI snapshot $file', ({ file, path }) => {
    it('matches the document the API serves', async () => {
        const snapshot = join(ROOT, file);
        const document = await served(path);

        if (process.env['UPDATE_OPENAPI']) {
            writeFileSync(snapshot, document);
            return;
        }

        expect(
            existsSync(snapshot),
            `${file} is missing; run \`npx nx run api-worker:openapi\``,
        ).toBe(true);
        expect(
            readFileSync(snapshot, 'utf8'),
            `${file} is out of date; run \`npx nx run api-worker:openapi\``,
        ).toBe(document);
    });
});

describe('the /v2 OpenAPI document', () => {
    // The /v2 routes are described apart from their handlers (v2/openapi/document.ts), so check
    // the two against each other: every documented operation is served, and every public or CI
    // route is documented. /v2/admin and /v2/analytics are the admin panel's own.
    const UNDOCUMENTED = /^\/v2\/(admin|analytics)(\/|$)|^\/v2\/openapi\.json$/;

    function servedRoutes(): Set<string> {
        const routes = createApp().routes.filter(
            (r) => r.method !== 'ALL' && r.path.startsWith('/v2/'),
        );
        return new Set(
            routes
                .filter((r) => !UNDOCUMENTED.test(r.path))
                .map(
                    (r) =>
                        `${r.method} ${r.path.replaceAll(/:([^/]+)/g, '{$1}')}`,
                ),
        );
    }

    async function documentedRoutes(): Promise<Set<string>> {
        const document = JSON.parse(await served(V2_OPENAPI_PATH)) as {
            paths: Record<string, Record<string, unknown>>;
        };
        return new Set(
            Object.entries(document.paths).flatMap(([path, operations]) =>
                Object.keys(operations).map(
                    (m) => `${m.toUpperCase()} ${path}`,
                ),
            ),
        );
    }

    it('documents only routes the app serves', async () => {
        const routes = servedRoutes();
        expect(
            [...(await documentedRoutes())].filter((op) => !routes.has(op)),
        ).toEqual([]);
    });

    it('documents every public and CI route', async () => {
        const documented = await documentedRoutes();
        expect([...servedRoutes()].filter((op) => !documented.has(op))).toEqual(
            [],
        );
    });

    it('leaves the admin routes out', async () => {
        expect(
            [...(await documentedRoutes())].filter((op) =>
                UNDOCUMENTED.test(op.split(' ')[1] ?? ''),
            ),
        ).toEqual([]);
    });
});
