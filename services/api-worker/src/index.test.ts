import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '~/index.ts';
import { sendHeartbeat } from '~/monitor/heartbeat.ts';
import { cleanUp } from '~/v2/admin/cleanup.ts';

// As in monitor/entrypoint.test.ts: the module only exists inside workerd
vi.mock('cloudflare:workers', () => ({ WorkerEntrypoint: class {} }));
vi.mock('~/v2/admin/cleanup.ts', () => ({ cleanUp: vi.fn() }));
vi.mock('~/monitor/heartbeat.ts', () => ({ sendHeartbeat: vi.fn() }));

const env = {} as Env;

/** Runs the cron handler and returns the work it handed to `waitUntil`. */
function runCron(): Promise<unknown> {
    let work: Promise<unknown> = Promise.resolve();
    const ctx = {
        waitUntil: (promise: Promise<unknown>) => {
            work = promise;
        },
    } as ExecutionContext;
    void worker.scheduled({} as ScheduledController, env, ctx);
    return work;
}

beforeEach(() => {
    vi.resetAllMocks();
});

describe('the cron handler', () => {
    it('sends the heartbeat only once the cleanup has finished', async () => {
        let finish = () => {};
        vi.mocked(cleanUp).mockReturnValue(
            new Promise<void>((resolve) => {
                finish = resolve;
            }),
        );

        const work = runCron();
        await Promise.resolve();
        expect(sendHeartbeat).not.toHaveBeenCalled();

        finish();
        await work;
        expect(sendHeartbeat).toHaveBeenCalledExactlyOnceWith(env);
    });

    it('sends none when the cleanup throws, and keeps the failure', async () => {
        vi.mocked(cleanUp).mockRejectedValue(new Error('no database'));

        await expect(runCron()).rejects.toThrow('no database');

        expect(sendHeartbeat).not.toHaveBeenCalled();
    });
});
