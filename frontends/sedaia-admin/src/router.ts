import { createRouter, intentPreload } from '@solidjs/router';
import { httpStatus } from '@solidjs/web';
import { lazy } from 'solid-js';
import {
    getAccount,
    getAnalyticsEvents,
    getAnalyticsPages,
    getAnalyticsStorage,
    getRelease,
    getRender,
    listAccountPasskeys,
    listAccountSessions,
    listAnalyticsSites,
    listReleaseProjects,
    listReleases,
    listRenders,
    listRenderTags,
    requireUser,
} from '~/api';
import {
    DEFAULT_RANGE,
    DOWNLOAD_EVENT,
    parseAnalyticsSearch,
    presetRange,
} from '~/lib/analytics';
import { projectCrumb } from '~/lib/releases/crumbs';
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
        // Where an emailed invite link lands; the token is in the fragment
        {
            path: '/invite',
            component: lazy(() => import('./pages/public/Invite')),
        },
        // Where the link that confirms a new email address lands; the token is in the fragment.
        // Public, so it works in whichever browser opens the email
        {
            path: '/confirm-email',
            component: lazy(() => import('./pages/public/ConfirmEmail')),
        },
        // What an account stores; public, so it can be read before accepting an invite
        {
            path: '/privacy',
            component: lazy(() => import('./pages/public/Privacy')),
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
                    // Not returned: the page shows its project list's and figures' own loading
                    // states
                    preload: () => {
                        void listReleaseProjects();
                        const range = presetRange(DEFAULT_RANGE);
                        void getAnalyticsEvents(range, {
                            name: DOWNLOAD_EVENT,
                        });
                        void getAnalyticsPages(range, {});
                        void getAnalyticsStorage(range);
                    },
                    info: { breadcrumb: 'Dashboard' },
                },
                {
                    path: '/account',
                    component: lazy(() => import('./pages/private/Account')),
                    preload: () => {
                        // The passkeys and sessions load beside the profile
                        void listAccountPasskeys();
                        void listAccountSessions();
                        return getAccount();
                    },
                    info: { breadcrumb: 'Account' },
                },
                {
                    path: '/users',
                    // No preload: only sudoers and root may list users
                    component: lazy(() => import('./pages/private/Users')),
                    info: { breadcrumb: 'Users' },
                },
                {
                    path: '/audit',
                    // No preload: the filters a role may use come from the session, which only
                    // the layout has
                    component: lazy(() => import('./pages/private/Audit')),
                    info: { breadcrumb: 'Activity' },
                },
                {
                    path: '/analytics',
                    component: lazy(() => import('./pages/private/Analytics')),
                    // Not returned: each section shows its own loading state. The same
                    // arguments as the page's calls, so they hit this cache
                    preload: ({ location }) => {
                        const { range, site } = parseAnalyticsSearch(
                            Object.fromEntries(
                                new URLSearchParams(location.search),
                            ),
                        );
                        const days = presetRange(range);
                        void listAnalyticsSites();
                        void getAnalyticsPages(days, { site });
                        void getAnalyticsEvents(days, { site });
                        void getAnalyticsStorage(days);
                    },
                    info: { breadcrumb: 'Analytics' },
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
                                    import('./pages/private/renders/RenderEditor'),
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
                                    import('./pages/private/renders/RenderEditor'),
                            ),
                            // The editor's tag suggestions
                            preload: () => listRenderTags(),
                            info: { breadcrumb: 'Create' },
                        },
                    ],
                    info: { breadcrumb: 'Renders' },
                },
                {
                    path: '/releases',
                    children: [
                        {
                            path: '/',
                            component: lazy(
                                () =>
                                    import('./pages/private/releases/ReleaseProjects'),
                            ),
                            preload: () => listReleaseProjects(),
                            info: { breadcrumb: 'Releases' },
                        },
                        {
                            // Static, so it's matched before a project slug
                            path: '/create',
                            component: lazy(
                                () =>
                                    import('./pages/private/releases/ProjectSettings'),
                            ),
                            preload: () => listReleaseProjects(),
                            info: { breadcrumb: 'New Project' },
                        },
                        {
                            path: '/:project',
                            children: [
                                {
                                    path: '/',
                                    component: lazy(
                                        () =>
                                            import('./pages/private/releases/ReleaseList'),
                                    ),
                                    preload: ({ params }) => {
                                        // The list reads the project's branches and name beside its releases
                                        void listReleaseProjects();
                                        return listReleases(params.project!);
                                    },
                                },
                                {
                                    path: '/edit/:id',
                                    component: lazy(
                                        () =>
                                            import('./pages/private/releases/ReleaseEditor'),
                                    ),
                                    preload: ({ params }) => {
                                        // The project, and its releases for the version and
                                        // label checks, load beside the release
                                        void listReleaseProjects();
                                        void listReleases(params.project!);
                                        return getRelease(params.id!);
                                    },
                                    info: { breadcrumb: 'Edit' },
                                },
                                {
                                    path: '/create',
                                    component: lazy(
                                        () =>
                                            import('./pages/private/releases/ReleaseEditor'),
                                    ),
                                    preload: ({ params }) => {
                                        void listReleaseProjects();
                                        return listReleases(params.project!);
                                    },
                                    info: { breadcrumb: 'Create' },
                                },
                                {
                                    path: '/settings',
                                    component: lazy(
                                        () =>
                                            import('./pages/private/releases/ProjectSettings'),
                                    ),
                                    preload: () => listReleaseProjects(),
                                    info: { breadcrumb: 'Settings' },
                                },
                            ],
                            info: {
                                breadcrumb: (params) =>
                                    projectCrumb(params.project),
                            },
                        },
                    ],
                    info: { breadcrumb: 'Releases' },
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
