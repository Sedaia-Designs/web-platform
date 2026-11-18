import type { Context } from 'hono';
import { logger } from 'hono/logger';
import type { AppEnv } from './env.ts';
import { publicCors } from './lib/cors.ts';
import { closeDatabase } from './lib/database/index.ts';
import { errorHandler, notFoundHandler } from './lib/error-handler.ts';
import { registerOpenApiDocument } from './lib/openapi.ts';
import { createRouter } from './lib/router.ts';
import { databaseCatalogs } from './v1/catalogs/database.ts';
import type { Catalogs } from './v1/catalogs/types.ts';
import { v1 } from './v1/index.ts';
import { v2 } from './v2/index.ts';

export interface AppOptions {
    /** Supplies the /v1 catalog sources for a request; defaults to the database views. */
    catalogs?: (c: Context<AppEnv>) => Catalogs;
}

/** Builds the API: shared middleware, the `/v1` and `/v2` trees, and the OpenAPI document. */
export function createApp({ catalogs = databaseCatalogs }: AppOptions = {}) {
    const app = createRouter();

    app.use(logger());
    app.use(closeDatabase);
    app.use(async (c, next) => {
        c.set('catalogs', catalogs(c));
        await next();
    });
    app.use('/v1/*', publicCors);

    app.route('/v1', v1);
    // HANDWRITTEN API ONLY, NO LLM ASSISTANCE
    app.route('/v2', v2);

    registerOpenApiDocument(app);

    app.notFound(notFoundHandler);
    app.onError(errorHandler);
    return app;
}
