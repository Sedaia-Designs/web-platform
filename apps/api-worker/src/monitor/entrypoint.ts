import { WorkerEntrypoint } from 'cloudflare:workers';
import { handleMonitorRequest } from './handler.ts';

/**
 * What the uptime monitor Worker calls over its service binding (`entrypoint:
 * "MonitorEntrypoint"`). The internet only reaches the default export, so nothing here is a
 * public route and no request is authenticated.
 *
 * It is a `fetch()` handler and not RPC methods because the monitor is written in Rust, and
 * calling RPC methods from workers-rs is still experimental.
 */
export class MonitorEntrypoint extends WorkerEntrypoint<Env> {
    override fetch(request: Request): Promise<Response> {
        return handleMonitorRequest(request, this.env);
    }
}
