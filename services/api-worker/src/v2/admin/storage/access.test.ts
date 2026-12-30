// Specs for the storage permission rules in access.ts.
import { describe, expect, it, vi } from 'vitest';
import { STORAGE_BUCKET } from '~/v2/admin/constants.ts';
import {
    ancestorFolders,
    atLeast,
    checkAccess,
    effectiveLevel,
    isGrantablePrefix,
    normalizeFolder,
    normalizeKey,
    resolveGrants,
    type StorageGrant,
} from './access';
import { listUserGrants } from './sql';

vi.mock('./sql', () => ({ listUserGrants: vi.fn() }));

const B = STORAGE_BUCKET;
const grant = (prefix: string, level: StorageGrant['level']): StorageGrant => ({
    bucket: B,
    prefix,
    level,
});

describe('normalizeKey', () => {
    it.each([
        'users/alice/render.png',
        'a',
        'users/alice/.hidden',
        'users/alice/file..name.zip',
        'café/menü.pdf',
    ])('accepts %j', (key) => {
        expect(normalizeKey(key)).toBe(key);
    });

    it.each([
        ['empty', ''],
        ['a folder', 'users/alice/'],
        ['a leading slash', '/users/alice/a.png'],
        ['an empty segment', 'users//a.png'],
        ['a . segment', 'users/./a.png'],
        ['a .. segment', 'users/alice/../bob/a.png'],
        ['a trailing ..', 'users/..'],
        ['a backslash', 'users\\alice\\a.png'],
        ['a NUL', 'users/a\u0000.png'],
        ['a newline', 'users/a\n.png'],
        ['DEL', 'users/a\u007f.png'],
        ['a C1 control', 'users/a\u0085.png'],
        ['a non-NFC name', 'café.png'],
        ['too long', 'a'.repeat(1025)],
        ['not a string', 42],
    ])('refuses %s', (_, key) => {
        expect(normalizeKey(key)).toBeNull();
    });

    it('measures the length in UTF-8 bytes', () => {
        expect(normalizeKey('é'.repeat(512))).not.toBeNull();
        expect(normalizeKey(`${'é'.repeat(512)}a`)).toBeNull();
    });
});

describe('normalizeFolder', () => {
    it.each(['', 'users/', 'users/alice/', 'creations/2026/renders/'])(
        'accepts %j',
        (folder) => {
            expect(normalizeFolder(folder)).toBe(folder);
        },
    );

    it.each([
        ['no trailing slash', 'users/alice'],
        ['only a slash', '/'],
        ['a leading slash', '/users/'],
        ['an empty segment', 'users//'],
        ['a .. segment', 'users/../'],
        ['a . segment', './'],
        ['not a string', null],
    ])('refuses %s', (_, folder) => {
        expect(normalizeFolder(folder)).toBeNull();
    });
});

describe('isGrantablePrefix', () => {
    it('accepts the root and ASCII folders', () => {
        expect(isGrantablePrefix('')).toBe(true);
        expect(isGrantablePrefix('users/alice_2/v1.0-beta/')).toBe(true);
    });

    it('refuses folders the database CHECK would refuse', () => {
        expect(isGrantablePrefix('café/')).toBe(false);
        expect(isGrantablePrefix('my folder/')).toBe(false);
    });
});

describe('atLeast', () => {
    it('orders read < write < delete < manage', () => {
        expect(atLeast('manage', 'read')).toBe(true);
        expect(atLeast('write', 'write')).toBe(true);
        expect(atLeast('write', 'delete')).toBe(false);
        expect(atLeast(null, 'read')).toBe(false);
    });
});

describe('effectiveLevel', () => {
    it("doesn't let users/al/ match users/alice/", () => {
        expect(
            effectiveLevel(
                [grant('users/al/', 'manage')],
                B,
                'users/alice/a.png',
            ),
        ).toBeNull();
    });

    it('takes the highest level among the grants that contain the path', () => {
        const grants = [
            grant('users/', 'read'),
            grant('users/alice/', 'delete'),
            grant('users/alice/shared/', 'write'),
        ];
        expect(effectiveLevel(grants, B, 'users/alice/shared/a.png')).toBe(
            'delete',
        );
        expect(effectiveLevel(grants, B, 'users/bob/a.png')).toBe('read');
    });

    it('lets a root grant cover everything', () => {
        expect(effectiveLevel([grant('', 'read')], B, 'anything/at/all')).toBe(
            'read',
        );
    });

    it('ignores grants on other buckets', () => {
        expect(
            effectiveLevel(
                [{ bucket: 'other', prefix: '', level: 'manage' }],
                B,
                'a.png',
            ),
        ).toBeNull();
    });
});

describe('checkAccess', () => {
    const grants = [grant('users/alice/', 'write')];

    it('passes with enough level', () => {
        expect(checkAccess(grants, B, 'users/alice/a.png', 'write')).toEqual({
            ok: true,
            level: 'write',
        });
    });

    it('answers 403 when the path is readable but the level is too low', () => {
        expect(checkAccess(grants, B, 'users/alice/a.png', 'delete')).toEqual({
            ok: false,
            level: 'write',
            status: 403,
        });
    });

    it("answers 404 when the path isn't readable at all", () => {
        expect(checkAccess(grants, B, 'users/bob/a.png', 'read')).toEqual({
            ok: false,
            level: null,
            status: 404,
        });
    });
});

describe('ancestorFolders', () => {
    const grants = [
        grant('users/alice/', 'delete'),
        grant('users/bob/photos/', 'read'),
        grant('creations/', 'read'),
    ];

    it('leads from the root towards each grant', () => {
        expect(ancestorFolders(grants, B, '')).toEqual([
            'creations/',
            'users/',
        ]);
        expect(ancestorFolders(grants, B, 'users/')).toEqual([
            'users/alice/',
            'users/bob/',
        ]);
        expect(ancestorFolders(grants, B, 'users/bob/')).toEqual([
            'users/bob/photos/',
        ]);
    });

    it('is empty at or below a grant, and away from every grant', () => {
        expect(ancestorFolders(grants, B, 'users/alice/')).toEqual([]);
        expect(ancestorFolders(grants, B, 'downloads/')).toEqual([]);
        expect(ancestorFolders(grants, B, 'users/al/')).toEqual([]);
    });
});

describe('resolveGrants', () => {
    const db = {} as never;

    it('gives root manage on the bucket root without reading any rows', async () => {
        await expect(
            resolveGrants(db, { user_id: 'root-id', role: 'root' }),
        ).resolves.toEqual([grant('', 'manage')]);
        expect(listUserGrants).not.toHaveBeenCalled();
    });

    it("reads everyone else's own grant rows, sudoers included", async () => {
        vi.mocked(listUserGrants).mockResolvedValue([
            grant('users/x/', 'read'),
        ]);
        await expect(
            resolveGrants(db, { user_id: 'sudoer-id', role: 'sudoer' }),
        ).resolves.toEqual([grant('users/x/', 'read')]);
        expect(listUserGrants).toHaveBeenCalledWith(db, 'sudoer-id');
    });
});
