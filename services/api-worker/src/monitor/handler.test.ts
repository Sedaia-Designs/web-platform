import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { connect } from '~/lib/database/client.ts';
import { handleMonitorRequest } from './handler.ts';

vi.mock('~/lib/database/client.ts', () => ({ connect: vi.fn() }));

// region Setup
/** An error no response may repeat. */
const SECRET = 'postgresql://api:hunter2@db.internal/sedaia refused';

const env = {
    HYPERDRIVE: { connectionString: 'postgresql://public' },
    HYPERDRIVE_ADMIN: { connectionString: 'postgresql://admin' },
} as Env;

const query = vi.fn();
const end = vi.fn();
const client = { query, end } as unknown as Awaited<ReturnType<typeof connect>>;
const logged = vi.spyOn(console, 'error');

function send(path: string, method = 'GET'): Promise<Response> {
    return handleMonitorRequest(
        new Request(`https://api${path}`, { method }),
        env,
    );
}

beforeEach(() => {
    vi.mocked(connect).mockReset().mockResolvedValue(client);
    query.mockReset().mockResolvedValue({ rows: [] });
    end.mockReset().mockResolvedValue(undefined);
    logged.mockReset().mockImplementation(() => undefined);
});

afterEach(() => {
    vi.useRealTimers();
});
// endregion

describe('GET /database', () => {
    it('runs SELECT 1 through the public binding and closes', async () => {
        vi.useFakeTimers();
        query.mockImplementation(async () => {
            vi.advanceTimersByTime(42);
            return { rows: [] };
        });

        const response = await send('/database');

        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toEqual({ ok: true, ms: 42 });
        expect(connect).toHaveBeenCalledExactlyOnceWith('postgresql://public');
        expect(query).toHaveBeenCalledExactlyOnceWith('SELECT 1');
        expect(end).toHaveBeenCalledOnce();
    });

    it.each([
        ['connecting', () => vi.mocked(connect), 0],
        ['the query', () => query, 1],
    ])(
        'answers 503 without the error when %s fails',
        async (_what, failing, closes) => {
            failing().mockRejectedValue(new Error(SECRET));

            const response = await send('/database');

            expect(response.status).toBe(503);
            expect(response.headers.get('Cache-Control')).toBe('no-store');
            expect(await response.json()).toEqual({
                ok: false,
                ms: expect.any(Number),
            });
            expect(logged).toHaveBeenCalledOnce();
            expect(end).toHaveBeenCalledTimes(closes);
        },
    );

    it('still succeeds when closing fails', async () => {
        end.mockRejectedValue(new Error(SECRET));

        expect((await send('/database')).status).toBe(200);
    });

    it('gives up on a hung query after 5 seconds and closes', async () => {
        vi.useFakeTimers();
        query.mockReturnValue(new Promise(() => undefined));
        let response: Response | undefined;
        void send('/database').then((value) => (response = value));

        await vi.advanceTimersByTimeAsync(4_999);
        expect(response).toBeUndefined();
        await vi.advanceTimersByTimeAsync(1);

        expect(response?.status).toBe(503);
        expect(await response?.json()).toEqual({ ok: false, ms: 5_000 });
        expect(end).toHaveBeenCalledOnce();
    });

    it('closes a connection that opens after the timeout', async () => {
        vi.useFakeTimers();
        let open = () => {};
        vi.mocked(connect).mockReturnValue(
            new Promise((resolve) => {
                open = () => resolve(client);
            }),
        );
        const response = send('/database');

        await vi.advanceTimersByTimeAsync(5_000);
        expect((await response).status).toBe(503);
        expect(end).not.toHaveBeenCalled();
        open();
        await vi.advanceTimersByTimeAsync(0);

        expect(end).toHaveBeenCalledOnce();
        expect(query).not.toHaveBeenCalled();
    });
});

describe('GET /recipients', () => {
    it('answers only the addresses, read through the admin binding', async () => {
        query.mockResolvedValue({
            rows: [
                { username: 'alpha', email: 'alpha@example.test' },
                { username: 'beta', email: 'beta@example.test' },
            ],
        });

        const response = await send('/recipients');

        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toEqual({
            emails: ['alpha@example.test', 'beta@example.test'],
        });
        expect(connect).toHaveBeenCalledExactlyOnceWith('postgresql://admin');
        expect(end).toHaveBeenCalledOnce();
    });

    it.each([
        ['connecting', () => vi.mocked(connect), 0],
        ['the query', () => query, 1],
    ])(
        'answers 503 without the error when %s fails',
        async (_what, failing, closes) => {
            failing().mockRejectedValue(new Error(SECRET));

            const response = await send('/recipients');

            expect(response.status).toBe(503);
            expect(response.headers.get('Cache-Control')).toBe('no-store');
            expect(await response.json()).toEqual({ error: 'unavailable' });
            expect(end).toHaveBeenCalledTimes(closes);
        },
    );

    it('gives up on a hung query after 5 seconds and closes', async () => {
        vi.useFakeTimers();
        query.mockReturnValue(new Promise(() => undefined));
        const response = send('/recipients');

        await vi.advanceTimersByTimeAsync(5_000);

        expect((await response).status).toBe(503);
        expect(end).toHaveBeenCalledOnce();
    });
});

describe('other requests', () => {
    it.each(['/', '/database/', '/users', '/v2/health'])(
        'answers 404 for %s without connecting',
        async (path) => {
            const response = await send(path);

            expect(response.status).toBe(404);
            expect(response.headers.get('Cache-Control')).toBe('no-store');
            expect(connect).not.toHaveBeenCalled();
        },
    );

    it.each(['/database', '/recipients'])(
        'answers 405 for a POST to %s without connecting',
        async (path) => {
            const response = await send(path, 'POST');

            expect(response.status).toBe(405);
            expect(response.headers.get('Allow')).toBe('GET');
            expect(response.headers.get('Cache-Control')).toBe('no-store');
            expect(connect).not.toHaveBeenCalled();
        },
    );
});

describe('the public app', () => {
    it.each(['/database', '/recipients'])('has no %s route', async (path) => {
        const response = await createApp().request(path, {}, env);

        expect(response.status).toBe(404);
        expect(connect).not.toHaveBeenCalled();
    });
});
