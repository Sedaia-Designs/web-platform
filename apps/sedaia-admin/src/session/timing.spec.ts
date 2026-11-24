import { describe, expect, it } from 'vitest';
import { KEEPALIVE_INTERVAL_MS, keepaliveDue } from './timing';

describe('keepaliveDue', () => {
    const sentAt = Date.UTC(2026, 10, 18, 12, 0);

    it('sends the first keepalive straight away', () => {
        expect(keepaliveDue(undefined, sentAt)).toBe(true);
    });

    it('waits a full interval after the last keepalive', () => {
        expect(keepaliveDue(sentAt, sentAt)).toBe(false);
        expect(keepaliveDue(sentAt, sentAt + KEEPALIVE_INTERVAL_MS - 1)).toBe(
            false,
        );
        expect(keepaliveDue(sentAt, sentAt + KEEPALIVE_INTERVAL_MS)).toBe(true);
    });
});
