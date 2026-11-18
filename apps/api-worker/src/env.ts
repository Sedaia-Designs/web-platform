import type { Client } from 'pg';
import type { Catalogs } from './v1/catalogs/types.ts';

/**
 * Hono environment shared by every router.
 *
 * `Bindings` is the Worker's `Env`, generated from `wrangler.jsonc` into
 * `worker-configuration.d.ts` by `npx nx run api-worker:types`.
 */
export interface AppEnv {
    Bindings: Env & {
        /**
         * Signs admin cookies. Not in the generated `Env`, because `types` skips
         * `.env`; set it in `.env` locally and with `wrangler secret put` in production.
         */
        COOKIE_SECRET?: string;
    };
    Variables: {
        /** This request's database connection, opened on first use by `useDatabase`. */
        db?: Promise<Client>;
        dbAdmin?: Promise<Client>;
        /** The catalog sources behind /v1, set for every request by `createApp`. */
        catalogs: Catalogs;
    };
}
