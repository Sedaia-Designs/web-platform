/** How long the monitor gets to answer a heartbeat. */
export const HEARTBEAT_TIMEOUT_MS = 5_000;

/** What a heartbeat reads from the Worker's bindings. */
export interface HeartbeatEnv {
    /** The monitor's `POST /heartbeat/api-cron`; a var, overridden in local dev. */
    MONITOR_HEARTBEAT_URL?: string;
    /** Shared with the monitor; a Worker secret. */
    HEARTBEAT_SECRET?: string;
}

/**
 * Tells the uptime monitor that the hourly cron did its work. It never throws, so a
 * monitor that is down can't fail the cron: every failure is only logged, without the
 * secret. A redirect is a failure too, so the secret is never sent anywhere else.
 */
export async function sendHeartbeat(env: HeartbeatEnv): Promise<void> {
    const { MONITOR_HEARTBEAT_URL: url, HEARTBEAT_SECRET: secret } = env;
    if (!url || !secret) {
        console.warn(
            'No heartbeat sent: MONITOR_HEARTBEAT_URL or HEARTBEAT_SECRET is not set',
        );
        return;
    }
    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: { Authorization: `Bearer ${secret}` },
            redirect: 'manual',
            signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS),
        });
        await response.body?.cancel();
        if (!response.ok) {
            console.error(`The heartbeat got HTTP ${response.status}`);
        }
    } catch (error) {
        // Only the name: the message of an invalid header quotes its value.
        console.error(
            'The heartbeat failed',
            error instanceof Error ? error.name : 'unknown error',
        );
    }
}
