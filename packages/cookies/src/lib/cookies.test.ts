import { afterEach, describe, expect, test } from 'vitest';
import {
    createCookie,
    getCookies,
    invalidateCookie,
    readCookie,
} from './cookies.js';

afterEach(() => {
    for (const { name } of getCookies()) invalidateCookie(name);
});

describe('createCookie', () => {
    test('writes a cookie that can be read back', () => {
        expect(createCookie({ name: 'theme', value: 'dark' })).toBe(true);
        expect(readCookie('theme')).toBe('dark');
    });

    test('encodes values containing separators', () => {
        const value = 'a b;c=1,d';
        expect(createCookie({ name: 'tricky', value })).toBe(true);
        expect(readCookie('tricky')).toBe(value);
    });

    test('accepts expiry and SameSite options', () => {
        const created = createCookie({
            name: 'opts',
            value: '1',
            options: {
                expires: new Date(Date.now() + 60_000),
                maxAge: 60,
                sameSite: 'Strict',
            },
        });
        expect(created).toBe(true);
    });

    test('returns false for a cookie that is already expired', () => {
        expect(
            createCookie({ name: 'gone', value: '1', options: { maxAge: 0 } }),
        ).toBe(false);
        expect(readCookie('gone')).toBeUndefined();
    });
});

describe('getCookies', () => {
    test('returns an empty list when there are no cookies', () => {
        expect(getCookies()).toEqual([]);
    });

    test('lists every cookie with decoded values', () => {
        createCookie({ name: 'a', value: '1 2' });
        createCookie({ name: 'b', value: '3' });
        expect(getCookies()).toEqual([
            { name: 'a', value: '1 2' },
            { name: 'b', value: '3' },
        ]);
    });

    test('keeps the raw text of a value with a malformed escape', () => {
        document.cookie = 'bad=100%; Path=/';
        expect(readCookie('bad')).toBe('100%');
    });
});

describe('invalidateCookie', () => {
    test('removes a cookie created with the default path', () => {
        createCookie({ name: 'session', value: 'x' });
        expect(invalidateCookie('session')).toBe(true);
        expect(readCookie('session')).toBeUndefined();
    });
});
