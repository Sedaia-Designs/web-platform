import { describe, expect, it } from 'vitest';
import { auditSearchParams, parseAuditSearch } from './filters';

const USER = '0f8e4a1c-2b3d-4e5f-8a9b-0c1d2e3f4a5b';

const ALL = {
    user: USER,
    action: 'auth.',
    result: 'denied',
    from: '2026-12-01T00:00:00Z',
    to: '2026-12-25T12:30:00.000+02:00',
    ip: '203.0.113.7',
    review: 'none',
    entry: '42',
};

describe('parseAuditSearch', () => {
    it.each(['sudoer', 'root'] as const)(
        'reads every filter for %s',
        (role) => {
            const { entry: _, ...filters } = ALL;
            expect(parseAuditSearch(new URLSearchParams(ALL), role)).toEqual({
                filters,
                entry: 42,
            });
        },
    );

    it.each(['user', undefined] as const)(
        'drops the user and ip filters for %s',
        (role) => {
            const { filters, entry } = parseAuditSearch(ALL, role);
            expect(filters).not.toHaveProperty('user');
            expect(filters).not.toHaveProperty('ip');
            expect(filters.action).toBe('auth.');
            expect(entry).toBe(42);
        },
    );

    it.each([
        ['user', 'mika'],
        ['user', '0f8e4a1c-2b3d-0e5f-8a9b-0c1d2e3f4a5b'],
        ['action', 'auth'],
        ['action', 'Auth.Login'],
        ['action', ''],
        ['result', 'ok'],
        ['from', '2026-12-01'],
        ['from', '2026-12-01T00:00:00'],
        ['to', '2027-02-29T00:00:00Z'],
        ['to', '2026-13-01T00:00:00Z'],
        ['ip', '256.0.0.1'],
        ['ip', 'example.test'],
        ['ip', 'a]@b:['],
        ['ip', ':::'],
        ['review', 'open'],
        ['entry', '0'],
        ['entry', '-1'],
        ['entry', '1.5'],
        ['entry', '99999999999999999999'],
        ['before', '10'],
    ])('drops %s=%s', (key, value) => {
        expect(parseAuditSearch({ [key]: value }, 'root')).toEqual({
            filters: {},
        });
    });

    it.each(['2001:db8::1', '::1'])('keeps the address %s', (ip) => {
        expect(parseAuditSearch({ ip }, 'root').filters.ip).toBe(ip);
    });

    it('keeps a leap day', () => {
        const from = '2028-02-29T00:00:00Z';
        expect(parseAuditSearch({ from }, 'user').filters.from).toBe(from);
    });

    it('takes the first of a repeated value', () => {
        expect(
            parseAuditSearch({ result: ['failure', 'success'] }, 'user')
                .filters,
        ).toEqual({ result: 'failure' });
    });
});

describe('auditSearchParams', () => {
    it('writes the filters and entry back as they were read', () => {
        const search = parseAuditSearch(ALL, 'root');
        expect(auditSearchParams(search)).toEqual(ALL);
    });

    it('names every key, so what is off gets cleared', () => {
        expect(auditSearchParams({ filters: {} })).toStrictEqual({
            user: undefined,
            action: undefined,
            result: undefined,
            from: undefined,
            to: undefined,
            ip: undefined,
            review: undefined,
            entry: undefined,
        });
    });
});
