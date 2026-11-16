// HANDWRITTEN API ONLY, NO LLM ASSISTANCE
// Ported from the handwritten Kotlin `v2/Routes.kt` during the Workers migration, with the
// user's permission. Keep further `/v2` changes handwritten.
import { publicCors } from '../lib/cors.ts';
import { createRouter } from '../lib/router.ts';
import { admin } from './admin/index.ts';

/** Body of `GET /v2/health`. */
export interface HealthResponseV2 {
    /** Always `ok` when the API answers. */
    message: string;
}

/**
 * The `/v2` route tree, mounted by `createApp`. Like the Kotlin routes, these are not part
 * of the public OpenAPI document.
 */
export const v2 = createRouter();

v2.use('/health', publicCors);
v2.get('/health', (c) => c.json<HealthResponseV2>({ message: 'ok' }));

v2.route('/admin', admin);
