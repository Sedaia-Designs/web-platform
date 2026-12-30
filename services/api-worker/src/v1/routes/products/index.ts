import { publicCacheHeaders } from '~/lib/cache-headers';
import { createRouter } from '~/lib/router';
import { blenderDevelopment } from './blender-development.ts';
import { sacr } from './sacr.ts';

/** `/v1/products`: every response here is publicly cacheable. */
export const products = createRouter();
products.use('*', publicCacheHeaders());
products.route('/sakura-character-rig', sacr);
products.route('/blender-development', blenderDevelopment);
