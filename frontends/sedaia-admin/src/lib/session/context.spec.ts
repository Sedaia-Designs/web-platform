import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoot, createSignal, flush } from 'solid-js';
import type { SessionResponse } from '@sedaia/types/api/v2/responses';
import { createSessionState, laterIdleExpiry, toDeadlines } from './context';

const session: SessionResponse = {
    username: 'sakura',
    displayName: 'Sakura',
    role: 'root',
    avatarUrl: null,
    idleExpiresAt: '2026-11-18T12:15:00.000Z',
    absoluteExpiresAt: '2026-11-18T16:00:00.000Z',
    elevatedUntil: null,
};

describe('toDeadlines', () => {
    it('parses the expiry times to epoch milliseconds', () => {
        expect(
            toDeadlines({
                ...session,
                elevatedUntil: '2026-11-18T12:05:00.000Z',
            }),
        ).toEqual({
            idleExpiresAt: Date.UTC(2026, 10, 18, 12, 15),
            absoluteExpiresAt: Date.UTC(2026, 10, 18, 16, 0),
            elevatedUntil: Date.UTC(2026, 10, 18, 12, 5),
        });
    });

    it('keeps a missing elevation as null', () => {
        expect(toDeadlines(session).elevatedUntil).toBeNull();
    });
});

describe('laterIdleExpiry', () => {
    it('takes the later of two expiry times', () => {
        const earlier = '2026-11-18T12:15:00.000Z';
        const later = '2026-11-18T12:30:00.000Z';
        expect(laterIdleExpiry(earlier, later)).toBe(later);
        expect(laterIdleExpiry(later, earlier)).toBe(later);
    });
});

describe('createSessionState', () => {
    function setup() {
        return createRoot((dispose) => {
            const [user, setUser] = createSignal(session);
            const state = createSessionState(user);
            return { state, setUser, dispose };
        });
    }

    it('starts from the user and parses its deadlines', () => {
        const { state, dispose } = setup();
        expect(state.session()).toEqual(session);
        expect(state.deadlines()).toEqual(toDeadlines(session));
        dispose();
    });

    it('extends the idle deadline without moving it backwards', () => {
        const { state, dispose } = setup();
        state.extendIdle('2026-11-18T12:30:00.000Z');
        flush();
        expect(state.session().idleExpiresAt).toBe('2026-11-18T12:30:00.000Z');

        state.extendIdle('2026-11-18T12:20:00.000Z');
        flush();
        expect(state.session().idleExpiresAt).toBe('2026-11-18T12:30:00.000Z');
        dispose();
    });

    it('sets and clears the elevation deadline', () => {
        const { state, dispose } = setup();
        state.setElevatedUntil('2026-11-18T12:05:00.000Z');
        flush();
        expect(state.deadlines().elevatedUntil).toBe(
            Date.UTC(2026, 10, 18, 12, 5),
        );

        state.setElevatedUntil(null);
        flush();
        expect(state.deadlines().elevatedUntil).toBeNull();
        dispose();
    });

    it('replaces every deadline with a fresh session', () => {
        const { state, dispose } = setup();
        const fresh = { ...session, idleExpiresAt: '2026-11-18T12:10:00.000Z' };
        state.applySession(fresh);
        flush();
        expect(state.session()).toEqual(fresh);
        dispose();
    });

    it('follows the user again when it refetches', () => {
        const { state, setUser, dispose } = setup();
        state.extendIdle('2026-11-18T12:30:00.000Z');
        flush();

        const refetched = {
            ...session,
            idleExpiresAt: '2026-11-18T12:40:00.000Z',
        };
        setUser(refetched);
        flush();
        expect(state.session()).toEqual(refetched);
        dispose();
    });

    describe('now', () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        it('starts at the current time and moves only on tick', () => {
            vi.useFakeTimers({ now: Date.UTC(2026, 10, 24, 12, 0) });
            const { state, dispose } = setup();
            expect(state.now()).toBe(Date.UTC(2026, 10, 24, 12, 0));

            vi.setSystemTime(Date.UTC(2026, 10, 24, 12, 5));
            expect(state.now()).toBe(Date.UTC(2026, 10, 24, 12, 0));
            state.tick();
            flush();
            expect(state.now()).toBe(Date.UTC(2026, 10, 24, 12, 5));
            dispose();
        });
    });
});
