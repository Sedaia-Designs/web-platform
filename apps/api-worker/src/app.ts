import { logger } from 'hono/logger';
import { publicCors } from './lib/cors.ts';
import { closeDatabase } from './lib/database.ts';
import { errorHandler, notFoundHandler } from './lib/error-handler.ts';
import { registerOpenApiDocument } from './lib/openapi.ts';
import { createRouter } from './lib/router.ts';
import { v1 } from './v1/index.ts';
import { v2 } from './v2/index.ts';

/** Builds the API: shared middleware, the `/v1` and `/v2` trees, and the OpenAPI document. */
export function createApp() {
    const app = createRouter();

    app.use(logger());
    app.use(closeDatabase);
    app.use('/v1/*', publicCors);

    app.route('/v1', v1);
    // HANDWRITTEN API ONLY, NO LLM ASSISTANCE
    app.route('/v2', v2);

    registerOpenApiDocument(app);

    app.notFound(notFoundHandler);
    app.onError(errorHandler);
    return app;
}
