// Keeps every open admin tab on the same session: the tab in use shares its new deadlines and its
// sign-out, so the others neither warn about a session that is still active nor stay on a page
// after it has ended.

/** The BroadcastChannel name every admin tab shares. */
export const SESSION_CHANNEL = 'sedaia-admin-session';

/** A message between admin tabs. */
export type SessionMessage =
    /** A keepalive or server check moved the idle deadline. */
    | { type: 'extended'; idleExpiresAt: string }
    /** The user signed out in another tab. */
    | { type: 'signed-out' };

/** Reads a message from another tab, or `undefined` for anything this app didn't send. */
export function parseSessionMessage(data: unknown): SessionMessage | undefined {
    if (typeof data !== 'object' || data === null) return undefined;
    const message = data as Record<string, unknown>;
    if (message.type === 'signed-out') return { type: 'signed-out' };
    if (
        message.type === 'extended' &&
        typeof message.idleExpiresAt === 'string' &&
        !Number.isNaN(Date.parse(message.idleExpiresAt))
    ) {
        return { type: 'extended', idleExpiresAt: message.idleExpiresAt };
    }
    return undefined;
}

/** The parts of a BroadcastChannel this module uses. */
interface Channel {
    postMessage(message: unknown): void;
    close(): void;
    addEventListener(
        type: 'message',
        listener: (event: MessageEvent) => void,
    ): void;
}

/** Opens the shared channel, or `undefined` in a browser without BroadcastChannel. */
function defaultOpen(): Channel | undefined {
    return typeof BroadcastChannel === 'undefined'
        ? undefined
        : new BroadcastChannel(SESSION_CHANNEL);
}

/** An open connection to the other admin tabs. */
export interface SessionChannel {
    post(message: SessionMessage): void;
    close(): void;
}

/**
 * Listens for messages from the other admin tabs. A tab never receives its own messages. Without
 * BroadcastChannel support, posting and listening do nothing and each tab follows its own timers.
 *
 * @param onMessage Called with each valid message from another tab.
 * @param open Opens the underlying channel; replaced in specs.
 */
export function openSessionChannel(
    onMessage: (message: SessionMessage) => void,
    open: () => Channel | undefined = defaultOpen,
): SessionChannel {
    const channel = open();
    channel?.addEventListener('message', (event) => {
        const message = parseSessionMessage(event.data);
        if (message !== undefined) onMessage(message);
    });
    return {
        post: (message) => channel?.postMessage(message),
        close: () => channel?.close(),
    };
}

/**
 * Sends one message to the other admin tabs, for code that doesn't keep a channel open. The
 * message is queued for every other tab as it is posted, so closing straight after is safe.
 */
export function postSessionMessage(
    message: SessionMessage,
    open: () => Channel | undefined = defaultOpen,
): void {
    const channel = open();
    channel?.postMessage(message);
    channel?.close();
}
