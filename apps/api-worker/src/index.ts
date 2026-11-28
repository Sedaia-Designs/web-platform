import { createApp } from './app.ts';
import { cleanUpRenders } from './v2/admin/renders/cleanup.ts';

const app = createApp();

export default {
    fetch: app.fetch,
    /** The cron trigger in `wrangler.jsonc`: removes deleted renders once their time passes. */
    scheduled(_controller, env, ctx) {
        ctx.waitUntil(cleanUpRenders(env));
    },
} satisfies ExportedHandler<Env>;
