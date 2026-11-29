import { createRouter, intentPreload } from '@solidjs/router';
import { httpStatus } from '@solidjs/web';
import { lazy } from 'solid-js';
import { getRender, listRenders, listRenderTags, requireUser } from '~/api';
import { returnPath } from '~/lib/redirect';

// The whole route tree. Pages and layouts load on demand through lazy(); preload and info stay
// here, so the tree can be read in one place without loading any page.
//
// Keep every panel page, and the panel's 404, under /dashboard: the Dashboard layout's preload
// checks the session before anything under it loads. See "Not-found pages" in the README.
export const Router = createRouter({
    routes: [
        // No page of its own: sends signed-in users to the dashboard and everyone else to login
        { path: '/', component: lazy(() => import('./pages/public/Index')) },
        {
            path: '/login',
            component: lazy(() => import('./pages/public/Login')),
        },
        {
            path: '/dashboard',
            component: lazy(() => import('./layouts/Dashboard')),
            // Starts the session check before the layout renders, or on link hover. Without a
            // session, requireUser redirects to /login?redirect=<path>
            preload: ({ location }) => requireUser(returnPath(location)),
            // Every page under /dashboard gets a "Dashboard" crumb; the home page's replaces it
            info: { breadcrumb: 'Dashboard' },
            children: [
                {
                    path: '/',
                    component: lazy(() => import('./pages/private/Home')),
                    info: { breadcrumb: 'Dashboard' },
                },
                {
                    path: '/renders',
                    children: [
                        {
                            path: '/',
                            component: lazy(
                                () =>
                                    import('./pages/private/renders/RenderList'),
                            ),
                            preload: () => listRenders(),
                            info: { breadcrumb: 'Renders' },
                        },
                        {
                            path: '/edit/:id',
                            component: lazy(
                                () =>
                                    import('./pages/private/renders/RenderEditor.tsx'),
                            ),
                            preload: ({ params }) => {
                                // The editor's tag suggestions load beside the render
                                void listRenderTags();
                                return getRender(params.id!);
                            },
                            info: { breadcrumb: 'Edit' },
                        },
                        {
                            path: '/create',
                            component: lazy(
                                () =>
                                    import('./pages/private/renders/RenderEditor.tsx'),
                            ),
                            // The editor's tag suggestions
                            preload: () => listRenderTags(),
                            info: { breadcrumb: 'Create' },
                        },
                    ],
                    info: { breadcrumb: 'Renders' },
                },
                {
                    path: '*404',
                    component: lazy(() => import('./pages/private/NotFound')),
                    info: { breadcrumb: 'Not Found' },
                    // A no-op in the browser; sets the status under SSR
                    preload: () => httpStatus(404),
                },
            ],
        },
        // Paths outside /dashboard. Keep it generic: nothing that says this is an admin panel
        {
            path: '*404',
            component: lazy(() => import('./pages/public/NotFound')),
            preload: () => httpStatus(404),
        },
    ],
    // Link preloading is opt-in. intentPreload() warms a link's code and runs
    // its preload when the pointer rests on it (or on focus/touch).
    preloadLinks: intentPreload(),
});

export const { paths } = Router;
