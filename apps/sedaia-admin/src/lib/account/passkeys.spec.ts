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
    it('keeps the only passkey, whatever the role', () => {
        expect(removalBlock([synced], synced, 'user')).toMatch(/only passkey/);
    });

    it("keeps a sudoer's or root's last security key", () => {
        expect(
            removalBlock([securityKey, synced], securityKey, 'sudoer'),
        ).toMatch(/security key/);
        expect(
            removalBlock([securityKey, synced], securityKey, 'root'),
        ).toMatch(/security key/);
    });

    it('lets a user remove their last security key', () => {
        expect(
            removalBlock([securityKey, synced], securityKey, 'user'),
        ).toBeUndefined();
    });

    it('allows removal while another security key is left', () => {
        expect(
            removalBlock([securityKey, otherKey], securityKey, 'root'),
        ).toBeUndefined();
    });

    it('allows removing a synced passkey beside a security key', () => {
        expect(
            removalBlock([securityKey, synced], synced, 'sudoer'),
        ).toBeUndefined();
    });
});

describe('passkeyWarnings', () => {
    it('warns of nothing with two security keys', () => {
        expect(passkeyWarnings([securityKey, otherKey], 'sudoer')).toEqual([]);
        expect(passkeyWarnings([securityKey, otherKey], 'root')).toEqual([]);
    });

    it('warns of nothing for a user with two synced passkeys', () => {
        const other = passkey({ id: 'synced-2', deviceBound: false });
        expect(passkeyWarnings([synced, other], 'user')).toEqual([]);
    });

    it('asks a user with one passkey for a backup', () => {
        expect(passkeyWarnings([synced], 'user')).toEqual([
            expect.stringMatching(/only one passkey\. Add a backup/),
        ]);
    });

    it('asks a sudoer with one passkey for a second security key', () => {
        expect(passkeyWarnings([securityKey], 'sudoer')).toEqual([
            expect.stringMatching(/Add a second security key/),
        ]);
    });

    it.each(['sudoer', 'root'] as const)(
        'warns a %s without a security key first',
        (role) => {
            expect(passkeyWarnings([synced], role)).toEqual([
                expect.stringMatching(/no security key/),
                expect.stringMatching(/only one passkey/),
            ]);
            const other = passkey({ id: 'synced-2', deviceBound: false });
            expect(passkeyWarnings([synced, other], role)).toEqual([
                expect.stringMatching(/no security key/),
            ]);
        },
    );
});
