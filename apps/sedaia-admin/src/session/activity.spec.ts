import { describe, expect, it, vi } from 'vitest';
import { trackActivity } from './activity';

/**
 * A target that records its listeners, so a spec can deliver events with `isTrusted` set.
 * Real dispatched events always have it false, and the DOM won't let a spec change that.
 */
function fakeTarget() {
    const listeners = new Map<string, EventListener>();
    const target = {
        addEventListener: (type: string, listener: EventListener) =>
            listeners.set(type, listener),
        removeEventListener: (type: string) => listeners.delete(type),
    } as unknown as EventTarget;
    const fire = (type: string, isTrusted: boolean) =>
        listeners.get(type)?.({ type, isTrusted } as Event);
    return { target, fire, listeners };
}

describe('trackActivity', () => {
    it('reports trusted clicks and key presses', () => {
        const { target, fire } = fakeTarget();
        const onActivity = vi.fn();
        trackActivity(target, onActivity);

        fire('pointerdown', true);
        fire('keydown', true);
        expect(onActivity).toHaveBeenCalledTimes(2);
    });

    it('ignores events a script dispatched', () => {
        const { target, fire } = fakeTarget();
        const onActivity = vi.fn();
        trackActivity(target, onActivity);

        fire('pointerdown', false);
        fire('keydown', false);
        expect(onActivity).not.toHaveBeenCalled();
    });

    it('only listens for clicks and key presses', () => {
        const { target, listeners } = fakeTarget();
        trackActivity(target, vi.fn());
        expect([...listeners.keys()]).toEqual(['pointerdown', 'keydown']);
    });

    it('ignores real dispatched events, which are never trusted', () => {
        const target = new EventTarget();
        const onActivity = vi.fn();
        const stop = trackActivity(target, onActivity);

        target.dispatchEvent(new Event('pointerdown'));
        expect(onActivity).not.toHaveBeenCalled();
        stop();
    });

    it('stops listening once stopped', () => {
        const { target, listeners } = fakeTarget();
        trackActivity(target, vi.fn())();
        expect(listeners.size).toBe(0);
    });
});
