import { describe, expect, it } from 'vitest';
import type { AccountPasskey } from '@sedaia/types/api/v2/responses';
import { passkeyLabel, passkeyWarnings, removalBlock } from './passkeys';

function passkey(overrides: Partial<AccountPasskey> = {}): AccountPasskey {
    return {
        id: 'key-1',
        nickname: null,
        deviceBound: true,
        transports: ['usb'],
        createdAt: '2026-12-01T10:00:00.000Z',
        lastUsedAt: null,
        ...overrides,
    };
}

const securityKey = passkey();
const otherKey = passkey({ id: 'key-2' });
const synced = passkey({ id: 'synced', deviceBound: false });

describe('passkeyLabel', () => {
    it('answers the nickname, or the kind when there is none', () => {
        expect(passkeyLabel(passkey({ nickname: 'YubiKey' }))).toBe('YubiKey');
        expect(passkeyLabel(securityKey)).toBe('Security key');
        expect(passkeyLabel(synced)).toBe('Synced passkey');
    });
});

describe('removalBlock', () => {
    it('keeps the only passkey', () => {
        expect(removalBlock([synced], synced)).toMatch(/only passkey/);
    });

    it('lets the last security key go while a synced passkey is left', () => {
        expect(
            removalBlock([securityKey, synced], securityKey),
        ).toBeUndefined();
    });

    it('allows removal while another passkey is left', () => {
        expect(
            removalBlock([securityKey, otherKey], securityKey),
        ).toBeUndefined();
        expect(removalBlock([securityKey, synced], synced)).toBeUndefined();
    });
});

describe('passkeyWarnings', () => {
    it('warns of nothing with two passkeys of any kind', () => {
        expect(passkeyWarnings([securityKey, otherKey])).toEqual([]);
        const other = passkey({ id: 'synced-2', deviceBound: false });
        expect(passkeyWarnings([synced, other])).toEqual([]);
    });

    it('asks for a backup when there is only one passkey', () => {
        expect(passkeyWarnings([synced])).toEqual([
            expect.stringMatching(/only one passkey\. Add a backup/),
        ]);
    });
});
