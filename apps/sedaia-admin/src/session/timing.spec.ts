import { describe, expect, it } from 'vitest';
import {
    CHECK_RETRY_MS,
    delayUntil,
    KEEPALIVE_INTERVAL_MS,
    keepaliveDue,
    sessionStatus,
    WARNING_LEAD_MS,
} from './timing';

const MINUTE = 60_000;
const start = Date.UTC(2026, 10, 18, 12, 0);

describe('keepaliveDue', () => {
    it('sends the first keepalive straight away', () => {
        expect(keepaliveDue(undefined, start)).toBe(true);
    });

    it('waits a full interval after the last keepalive', () => {
        expect(keepaliveDue(start, start)).toBe(false);
        expect(keepaliveDue(start, start + KEEPALIVE_INTERVAL_MS - 1)).toBe(
            false,
        );
        expect(keepaliveDue(start, start + KEEPALIVE_INTERVAL_MS)).toBe(true);
    });
});

describe('delayUntil', () => {
    it('measures the time left until a deadline', () => {
        expect(delayUntil(start + 5000, start)).toBe(5000);
    });

    it('fires straight away for a deadline already passed', () => {
        expect(delayUntil(start - 5000, start)).toBe(0);
    });
});

describe('sessionStatus', () => {
    // Idle in 15 minutes, absolute in 4 hours
    const deadlines = {
        idleExpiresAt: start + 15 * MINUTE,
        absoluteExpiresAt: start + 240 * MINUTE,
    };

    it('shows nothing until the idle warning, and looks again then', () => {
        expect(sessionStatus(deadlines, start)).toEqual({
            notice: 'none',
            checkDue: false,
            nextChangeAt: deadlines.idleExpiresAt - WARNING_LEAD_MS,
        });
    });

    it('warns a minute before the idle deadline, and looks again at it', () => {
        const now = deadlines.idleExpiresAt - WARNING_LEAD_MS;
        expect(sessionStatus(deadlines, now)).toEqual({
            notice: 'idle',
            checkDue: false,
            nextChangeAt: deadlines.idleExpiresAt,
        });
    });

    it('asks the server once the idle deadline passes', () => {
        const now = deadlines.idleExpiresAt;
        expect(sessionStatus(deadlines, now)).toEqual({
            notice: 'idle',
            checkDue: true,
            nextChangeAt: now + CHECK_RETRY_MS,
        });
    });

    it('waits between server checks while the deadline stays passed', () => {
        const checkedAt = deadlines.idleExpiresAt;
        const now = checkedAt + 1000;
        expect(sessionStatus(deadlines, now, checkedAt)).toEqual({
            notice: 'idle',
            checkDue: false,
            nextChangeAt: checkedAt + CHECK_RETRY_MS,
        });
        expect(
            sessionStatus(deadlines, checkedAt + CHECK_RETRY_MS, checkedAt)
                .checkDue,
        ).toBe(true);
    });

    it('ignores a check from before the deadline passed', () => {
        const checkedAt = start;
        expect(
            sessionStatus(deadlines, deadlines.idleExpiresAt, checkedAt)
                .checkDue,
        ).toBe(true);
    });

    it('shows the absolute notice a minute before the absolute deadline', () => {
        const nearEnd = {
            idleExpiresAt: start + 30 * MINUTE,
            absoluteExpiresAt: start + 10 * MINUTE,
        };
        const now = nearEnd.absoluteExpiresAt - WARNING_LEAD_MS;
        expect(sessionStatus(nearEnd, now)).toEqual({
            notice: 'absolute',
            checkDue: false,
            nextChangeAt: nearEnd.absoluteExpiresAt,
        });
        expect(sessionStatus(nearEnd, nearEnd.absoluteExpiresAt).checkDue).toBe(
            true,
        );
    });

    it('prefers the absolute notice when both warnings apply', () => {
        const both = {
            idleExpiresAt: start + MINUTE,
            absoluteExpiresAt: start + MINUTE / 2,
        };
        expect(sessionStatus(both, start).notice).toBe('absolute');
    });

    it('looks again at the idle deadline when it falls inside the absolute notice', () => {
        const both = {
            idleExpiresAt: start + 30_000,
            absoluteExpiresAt: start + 50_000,
        };
        expect(sessionStatus(both, start).nextChangeAt).toBe(
            both.idleExpiresAt,
        );
    });
});
