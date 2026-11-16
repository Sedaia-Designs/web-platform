import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import { OPENAPI_PATH } from './lib/openapi.ts';

// The docs app renders the API reference from this committed snapshot. Regenerate it with
// `npx nx run api-worker:openapi` after changing a route.
const SNAPSHOT = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    'openapi.json',
);

describe('OpenAPI snapshot', () => {
    it('matches the document the API serves', async () => {
        vi.spyOn(console, 'log').mockImplementation(() => {});
        const env = {} as Env;
        const res = await createApp().request(OPENAPI_PATH, {}, env);
        const served = `${JSON.stringify(await res.json(), null, 4)}\n`;

        if (process.env['UPDATE_OPENAPI']) {
            writeFileSync(SNAPSHOT, served);
            return;
        }

        expect(
            existsSync(SNAPSHOT),
            'openapi.json is missing; run `npx nx run api-worker:openapi`',
        ).toBe(true);
        expect(
            readFileSync(SNAPSHOT, 'utf8'),
            'openapi.json is out of date; run `npx nx run api-worker:openapi`',
        ).toBe(served);
    });
});
