import type { AdminAuditEntry } from '@sedaia/types/api/v2/responses';
import { describe, expect, it } from 'vitest';
import { canReport, canReviewAudit, ciKeyProject, isOwnEntry } from './entries';
import { reviewLabel } from './reviews';

function entry(parts: Partial<AdminAuditEntry> = {}): AdminAuditEntry {
    return {
        id: 1,
        occurredAt: '2026-12-25T00:00:00.000Z',
        actor: {
            id: 'u1',
            username: 'Mika',
            displayName: 'Mika',
            avatarUrl: null,
        },
        username: 'mika',
        action: 'auth.login',
        result: 'success',
        ip: null,
        userAgent: null,
        sessionId: null,
        apiKeyId: null,
        subject: null,
        details: {},
        review: null,
        ...parts,
    };
}

describe('canReviewAudit', () => {
    it.each([
        ['root', true],
        ['sudoer', true],
        ['user', false],
        [undefined, false],
    ] as const)('answers for %s', (role, expected) => {
        expect(canReviewAudit(role)).toBe(expected);
    });
});

describe('isOwnEntry', () => {
    it('compares the actor to the session username, case ignored', () => {
        expect(isOwnEntry(entry(), 'mika')).toBe(true);
        expect(isOwnEntry(entry(), 'ren')).toBe(false);
    });

    it('is false without an actor or a session, whatever was typed', () => {
        expect(isOwnEntry(entry({ actor: null }), 'mika')).toBe(false);
        expect(isOwnEntry(entry({ actor: null }), undefined)).toBe(false);
        expect(isOwnEntry(entry(), undefined)).toBe(false);
    });
});

describe('canReport', () => {
    it.each([null, 'acknowledged', 'resolved'] as const)(
        'offers a user their own entry with review %s',
        (review) => {
            expect(canReport(entry({ review }), 'mika', 'user')).toBe(true);
        },
    );

    it('refuses a reported entry, also once a later review took over', () => {
        expect(canReport(entry({ review: 'reported' }), 'mika', 'user')).toBe(
            false,
        );
        const reported = {
            id: 1,
            status: 'reported' as const,
            note: null,
            reviewer: null,
            createdAt: '2026-12-25T00:00:00.000Z',
        };
        expect(
            canReport(entry({ review: 'resolved' }), 'mika', 'user', [
                reported,
            ]),
        ).toBe(false);
    });

    it('refuses sudoers, root and someone else’s entry', () => {
        expect(canReport(entry(), 'mika', 'sudoer')).toBe(false);
        expect(canReport(entry(), 'mika', 'root')).toBe(false);
        expect(canReport(entry(), 'mika', undefined)).toBe(false);
        expect(canReport(entry(), 'ren', 'user')).toBe(false);
    });
});

describe('ciKeyProject', () => {
    it('reads the slug of a key entry', () => {
        expect(
            ciKeyProject(
                entry({ apiKeyId: 'k1', username: 'ci:sacr/GitHub/main' }),
            ),
        ).toBe('sacr');
    });

    it.each([
        ['no key', null, 'ci:sacr/main'],
        ['another form', 'k1', 'mika'],
        ['no key name', 'k1', 'ci:sacr/'],
        ['no slug', 'k1', 'ci:/main'],
        ['a path in the slug', 'k1', 'ci:../main'],
        ['no username', 'k1', null],
    ])('is undefined with %s', (_, apiKeyId, username) => {
        expect(ciKeyProject(entry({ apiKeyId, username }))).toBeUndefined();
    });
});

describe('reviewLabel', () => {
    it.each([
        ['none', 'Not reviewed'],
        ['reported', 'Reported'],
        ['flagged', 'Flagged'],
        ['acknowledged', 'Acknowledged'],
        ['resolved', 'Resolved'],
    ] as const)('labels %s', (status, label) => {
        expect(reviewLabel(status)).toBe(label);
    });
});
