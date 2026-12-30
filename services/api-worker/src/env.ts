import type { Client } from 'pg';
import type { Catalogs } from './v1/catalogs/types.ts';
import type { SessionRow } from './v2/admin/lib/sql.ts';
import type { VerifiedApiKey } from './v2/ci/lib/middleware';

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
         * Generate a new one (32 random bytes, base64) on macOS or Unix with
         * `openssl rand -base64 32`, or pipe it straight into the Worker secret:
         * `openssl rand -base64 32 | npx wrangler secret put COOKIE_SECRET`.
         */
        COOKIE_SECRET?: string;
        /**
         * `true` in local dev's `.env` to serve `/creations/*` from the simulated R2 bucket,
         * falling back to the CDN (see `lib/local-assets.ts`). Never set in production.
         */
        LOCAL_ASSETS?: string;
        /**
         * The `sedaia-designs.org` zone's ID and an API token limited to Zone → Cache Purge on
         * it (`wrangler secret put`), for `lib/cache-purge.ts`. Unset locally, where nothing is
         * purged.
         */
        CF_ZONE_ID?: string;
        CF_CACHE_PURGE_TOKEN?: string;
        /**
         * An R2 API token limited to the asset bucket, object read and write
         * (`wrangler secret put`), and the Cloudflare account's ID, for signing presigned upload
         * URLs (`lib/r2-presign.ts`). The bucket also needs a CORS rule allowing `PUT` from the
         * admin panel's origins. Unset, uploads answer 500.
         */
        R2_ACCESS_KEY_ID?: string;
        R2_SECRET_ACCESS_KEY?: string;
        R2_ACCOUNT_ID?: string;
        /**
         * A Cloudflare API token for the hourly analytics rollup (`wrangler secret put`), with
         * Account → Account Analytics → Read (Analytics Engine and R2 storage) and Zone →
         * Analytics → Read on the zones in `ANALYTICS_ZONE_IDS` (page traffic). The account is
         * `R2_ACCOUNT_ID`. Unset, nothing is rolled up.
         */
        CF_ANALYTICS_TOKEN?: string;
    };
    Variables: {
        /** This request's database connection, opened on first use by `useDatabase`. */
        db?: Promise<Client>;
        dbAdmin?: Promise<Client>;
        /** The catalog sources behind /v1, set for every request by `createApp`. */
        catalogs: Catalogs;
        /**
         * The admin session the guard checked, set by `requireStage` (stage 1) or
         * `requireSession` (stage 2) before the route runs, and read by `requireRole`.
         * `hash` is the cookie token's SHA-256 (`admin.sessions.token_hash`); `session`
         * is the row `getSession` loaded. Unset on routes without a guard.
         */
        adminSession?: { hash: Uint8Array; session: SessionRow };
        /**
         * The CI API key `requireApiKey` verified: its id, project, name, scope, branch
         * limits and expiry, never its hash. Unset on routes without that guard.
         */
        apiKey?: VerifiedApiKey;
    };
}
