import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The clock starts its timer once per module, so each test loads it, and Solid with it, afresh
let solid: typeof import('solid-js');
let now: typeof import('./clock').now;
let today: typeof import('./clock').today;

describe('clock', () => {
    beforeEach(async () => {
        vi.useFakeTimers();
        // Midday, so the date is the same in every time zone the tests run in
        vi.setSystemTime(new Date('2026-06-15T12:00:30Z'));
        vi.resetModules();
        solid = await import('solid-js');
        ({ now, today } = await import('./clock'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('reads the time fresh outside a computation', () => {
        expect(now()).toBe(Date.parse('2026-06-15T12:00:30Z'));
        vi.setSystemTime(new Date('2026-06-16T12:00:00Z'));
        expect(now()).toBe(Date.parse('2026-06-16T12:00:00Z'));
        expect(today()).toBe('2026-06-16');
    });

    it("counts today in the publish time zone, not the browser's", () => {
        // 9 PM in Chicago on the 15th is already the 16th in UTC
        vi.setSystemTime(new Date('2026-06-16T02:00:00Z'));
        expect(today()).toBe('2026-06-15');
        vi.setSystemTime(new Date('2026-06-16T05:00:00Z'));
        expect(today()).toBe('2026-06-16');
    });

    it('re-runs computations as each minute passes', () => {
        const { createMemo, createRoot, flush } = solid;
        // The timers run outside the root, as they do from the event loop
        const { date, restorable, dispose } = createRoot((dispose) => ({
            date: createMemo(() => today()),
            restorable: createMemo(
                () => Date.parse('2026-06-15T12:01:10Z') > now(),
            ),
            dispose,
        }));
        flush();
        expect(date()).toBe('2026-06-15');
        expect(restorable()).toBe(true);

        vi.advanceTimersByTime(60_000);
        flush();
        expect(restorable()).toBe(false);

        vi.setSystemTime(new Date('2026-06-16T12:00:00Z'));
        vi.advanceTimersByTime(60_000);
        flush();
        expect(date()).toBe('2026-06-16');
        dispose();
    });
});
