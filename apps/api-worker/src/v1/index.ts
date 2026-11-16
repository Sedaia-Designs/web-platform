import { createRouter } from '../lib/router.ts';
import { creations } from './routes/creations.ts';
import { health } from './routes/health.ts';
import { products } from './routes/products/index.ts';

/**
 * The public `/v1` route tree, mounted by `createApp`. CORS for Sedaia sites is applied
 * to every `/v1` path in `app.ts`; products and creations add public cache headers.
 *
 * Handlers read their data through `c.var.catalogs`, so tests can swap in fakes.
 */
export const v1 = createRouter();
v1.route('/', health);
v1.route('/products', products);
v1.route('/creations', creations);
