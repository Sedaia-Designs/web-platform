// Specs for who an upload belongs to.
import { describe, expect, it } from 'vitest';
import type { VerifiedApiKey } from '~/v2/ci/lib';
import { actorUserId, uploadOwner, type SessionRow } from './actor';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const KEY_ID = '99999999-9999-4999-8999-999999999999';

const user = {
    kind: 'user' as const,
    session: { user_id: USER_ID } as SessionRow,
};
const key = {
    kind: 'key' as const,
    key: { id: KEY_ID, name: 'Main CI' } as VerifiedApiKey,
};

describe('uploadOwner', () => {
    it("owns a user's uploads by the user id alone", () => {
        expect(uploadOwner(user)).toEqual({ userId: USER_ID });
    });

    it("owns a key's uploads by the key id alone", () => {
        expect(uploadOwner(key)).toEqual({ apiKeyId: KEY_ID });
    });
});

describe('actorUserId', () => {
    it('is the session user for a user and throws for a key', () => {
        expect(actorUserId(user)).toBe(USER_ID);
        expect(() => actorUserId(key)).toThrow();
    });
});
