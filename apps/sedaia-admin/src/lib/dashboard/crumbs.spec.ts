import { describe, expect, it } from 'vitest';
import type { RouteInfo, RouteMatch } from '@solidjs/router';
import { toCrumbs } from './crumbs';

function match(
    path: string,
    info?: RouteInfo,
    params: RouteMatch['params'] = {},
): RouteMatch {
    return {
        path,
        params,
        route: {
            key: path,
            originalPath: path,
            pattern: path,
            matcher: () => null,
            info,
        },
    };
}

describe('toCrumbs', () => {
    it('skips routes without a breadcrumb', () => {
        expect(
            toCrumbs([
                match('/', { filesystem: true }),
                match('/dashboard', { breadcrumb: 'Dashboard' }),
            ]),
        ).toEqual([{ label: 'Dashboard', path: '/dashboard' }]);
    });

    it('keeps the chain outermost first', () => {
        expect(
            toCrumbs([
                match('/catalog', { breadcrumb: 'Catalog' }),
                match('/catalog/sacr', { breadcrumb: 'SACR' }),
            ]),
        ).toEqual([
            { label: 'Catalog', path: '/catalog' },
            { label: 'SACR', path: '/catalog/sacr' },
        ]);
    });

    it('builds a label from the route params', () => {
        expect(
            toCrumbs([
                match(
                    '/users/sakura',
                    { breadcrumb: (params) => `User ${params.username}` },
                    { username: 'sakura' },
                ),
            ]),
        ).toEqual([{ label: 'User sakura', path: '/users/sakura' }]);
    });

    it('lets an index route replace a parent on the same path', () => {
        expect(
            toCrumbs([
                match('/catalog', { breadcrumb: 'Catalog' }),
                match('/catalog', { breadcrumb: 'All entries' }),
            ]),
        ).toEqual([{ label: 'All entries', path: '/catalog' }]);
    });

    it('is empty when nothing declares a breadcrumb', () => {
        expect(toCrumbs([match('/')])).toEqual([]);
    });
});
