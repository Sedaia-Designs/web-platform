// Specs for a key's status.
import { describe, expect, it } from 'vitest';
import { apiKeyStatus } from './status';

const NOW = new Date('2026-12-13T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

function status(
    expiresInMs: number,
    { used = true, revoked = false } = {},
): ReturnType<typeof apiKeyStatus> {
    return apiKeyStatus(
        {
            expiresAt: new Date(NOW.getTime() + expiresInMs).toISOString(),
            lastUsedAt: used ? '2026-12-13T11:00:00.000Z' : null,
            revokedAt: revoked ? '2026-12-12T00:00:00.000Z' : null,
        },
        NOW,
    );
}

describe('apiKeyStatus', () => {
    it('is active for a used key with more than 14 days left', () => {
        expect(status(14 * DAY + 1)).toBe('active');
    });

    it('is expiring at exactly 14 days left, and inside them', () => {
        expect(status(14 * DAY)).toBe('expiring');
        expect(status(DAY)).toBe('expiring');
        expect(status(1)).toBe('expiring');
    });

    it('is expired at the moment it expires and after', () => {
        expect(status(0)).toBe('expired');
        expect(status(-DAY)).toBe('expired');
    });

    it('is unused for a never-used key with more than 14 days left', () => {
        expect(status(30 * DAY, { used: false })).toBe('unused');
    });

    it('is expiring, not unused, for a never-used key about to expire', () => {
        expect(status(5 * DAY, { used: false })).toBe('expiring');
    });

    it('is expired, not unused, for a never-used expired key', () => {
        expect(status(-DAY, { used: false })).toBe('expired');
    });

    it('is revoked before anything else', () => {
        expect(status(30 * DAY, { revoked: true })).toBe('revoked');
        expect(status(-DAY, { revoked: true })).toBe('revoked');
        expect(status(DAY, { used: false, revoked: true })).toBe('revoked');
    });
});
