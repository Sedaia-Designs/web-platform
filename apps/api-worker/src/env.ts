import type { Client } from 'pg';

/**
 * Hono environment shared by every router.
 *
 * `Bindings` is the Worker's `Env`, generated from `wrangler.jsonc` into
 * `worker-configuration.d.ts` by `npx nx run api-worker:types`.
 */
export interface AppEnv {
    Bindings: Env;
    Variables: {
        /** This request's database connection, opened on first use by `useDatabase`. */
        db?: Promise<Client>;
    };
}
