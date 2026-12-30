import { describe, expect, it } from 'vitest';
import { canEditRenders, canManageUsers } from './navigation';

describe('role checks', () => {
    it.each([
        ['root', true],
        ['sudoer', true],
        ['user', false],
        [undefined, false],
    ] as const)('lets %s change renders: %s', (role, allowed) => {
        expect(canEditRenders(role)).toBe(allowed);
    });

    it('lets the same roles manage users', () => {
        expect(canManageUsers('sudoer')).toBe(true);
        expect(canManageUsers('user')).toBe(false);
    });
});
