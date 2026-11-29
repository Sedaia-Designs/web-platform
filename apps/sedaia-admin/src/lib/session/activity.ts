/** The events that count as user activity: clicking and typing. Hovering and scrolling don't. */
const ACTIVITY_EVENTS = ['pointerdown', 'keydown'] as const;

/**
 * Calls `onActivity` whenever the user clicks or types anywhere in `target`. Events a script
 * dispatched (`isTrusted` false) are ignored, so fake clicks can't keep a session alive.
 * Listens in the capture phase, so a handler that stops propagation still counts.
 *
 * @return A function that stops listening.
 */
export function trackActivity(
    target: EventTarget,
    onActivity: () => void,
): () => void {
    const listener = (event: Event) => {
        if (event.isTrusted) onActivity();
    };
    const options = { capture: true, passive: true };
    for (const type of ACTIVITY_EVENTS) {
        target.addEventListener(type, listener, options);
    }
    return () => {
        for (const type of ACTIVITY_EVENTS) {
            target.removeEventListener(type, listener, options);
        }
    };
}
