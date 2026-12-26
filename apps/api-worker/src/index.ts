import { createApp } from './app.ts';
import { cleanUp } from './v2/admin/cleanup.ts';

export { MonitorEntrypoint } from './monitor/entrypoint.ts';

const app = createApp();

export default {
    fetch: app.fetch,
    /**
     * The cron trigger in `wrangler.jsonc`: removes deleted renders, releases and builds once
     * their time passes, and abandoned build uploads, then syncs marketplace listings due a check.
     */
    scheduled(_controller, env, ctx) {
        ctx.waitUntil(cleanUp(env));
    },
} satisfies ExportedHandler<Env>;
