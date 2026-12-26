import { describe, expect, it, vi } from 'vitest';
import worker, { MonitorEntrypoint } from '~/index.ts';

// The module only exists inside workerd. This is as much of its base class as the entrypoint uses
vi.mock('cloudflare:workers', () => ({
    WorkerEntrypoint: class {
        constructor(
            protected ctx: unknown,
            protected env: unknown,
        ) {}
    },
}));

describe('the Worker entry module', () => {
    it('exports the monitor entrypoint beside the public handlers', async () => {
        const entrypoint = new MonitorEntrypoint(
            {} as ExecutionContext,
            {} as Env,
        );

        const response = await entrypoint.fetch(
            new Request('https://api/unknown'),
        );

        expect(response.status).toBe(404);
        expect(Object.keys(worker).sort()).toEqual(['fetch', 'scheduled']);
    });
});
