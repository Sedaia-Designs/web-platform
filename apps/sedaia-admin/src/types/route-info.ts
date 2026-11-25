import type { Params } from '@solidjs/router';

declare module '@solidjs/router' {
    interface RouteInfo {
        /**
         * The route's label in the page ribbon's breadcrumb. A function builds it from the route's
         * params, for pages about one record. Routes without one are left out of the trail.
         */
        breadcrumb?: string | ((params: Params) => string);
    }
}
