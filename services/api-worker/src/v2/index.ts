import type { HealthResponse } from '@sedaia/types/api/v2/responses';
import { publicCacheHeaders } from '~/lib/cache-headers';
import { publicCors } from '~/lib/cors';
import { createRouter } from '~/lib/router';
import { admin } from '~/v2/admin';
import { analytics } from '~/v2/analytics';
import { ci } from '~/v2/ci';
import { creations } from '~/v2/creations';
import { v2OpenApiDocument } from '~/v2/openapi/document';
import { products } from '~/v2/products';

/**
 * The `/v2` route tree, mounted by `createApp`. The public and CI routes are described in their
 * own OpenAPI document, `/v2/openapi.json` (see `v2/openapi/document.ts`), not in `/v1`'s.
 */
export const v2 = createRouter();

v2.use('/health', publicCors);
v2.get('/health', (c) => c.json<HealthResponse>({ message: 'ok' }));

v2.use('/openapi.json', publicCors, publicCacheHeaders());
v2.get('/openapi.json', (c) => c.json(v2OpenApiDocument()));

v2.route('/creations', creations);
v2.route('/products', products);
v2.route('/admin', admin);
v2.route('/ci', ci);
v2.route('/analytics', analytics);
