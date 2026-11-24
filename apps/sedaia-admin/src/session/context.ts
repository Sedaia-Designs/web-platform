import { createContext, createMemo, createSignal } from 'solid-js';
import type { SessionResponse } from '@sedaia/types/api/v2/responses';

/** The session's expiry times as epoch milliseconds, ready to compare with `Date.now()`. */
export interface SessionDeadlines {
    idleExpiresAt: number;
    absoluteExpiresAt: number;
    elevatedUntil: number | null;
}

/** Parses the ISO expiry times of a session response. */
export function toDeadlines(session: SessionResponse): SessionDeadlines {
    return {
        idleExpiresAt: Date.parse(session.idleExpiresAt),
        absoluteExpiresAt: Date.parse(session.absoluteExpiresAt),
        elevatedUntil:
            session.elevatedUntil === null
                ? null
                : Date.parse(session.elevatedUntil),
    };
}

/**
 * The idle expiry to keep when a keepalive answers `next`: the later of the two. Answers can
 * arrive out of order across tabs, and the server only ever extends a live session.
 */
export function laterIdleExpiry(current: string, next: string): string {
    return Date.parse(next) > Date.parse(current) ? next : current;
}

/** The signed-in session shared with every protected page. */
export interface SessionState {
    /** The session, with the latest deadlines from keepalives and server checks. */
    session: () => SessionResponse;
    /** The session's deadlines, parsed. */
    deadlines: () => SessionDeadlines;
    /** Takes the idle expiry a keepalive answered. */
    extendIdle(idleExpiresAt: string): void;
    /** Takes the elevation expiry a step-up answered, or `null` once it has ended. */
    setElevatedUntil(elevatedUntil: string | null): void;
    /** Takes a fresh session from `getSession()`, replacing every deadline. */
    applySession(session: SessionResponse): void;
    /**
     * The time the deadlines are judged against. Only `SessionTimeout` moves it, with
     * {@link tick}: one timer for the next moment anything can change, and when the tab
     * becomes visible again.
     */
    now: () => number;
    /** Moves {@link now} to the current time. */
    tick(): void;
}

/**
 * Creates the session state for the protected layout. It follows `user` (the `requireUser`
 * result) whenever that refetches, and keeps local updates in between, so a keepalive doesn't
 * have to refetch the whole session.
 */
export function createSessionState(user: () => SessionResponse): SessionState {
    const [session, setSession] = createSignal<SessionResponse>(() => user());
    const deadlines = createMemo(() => toDeadlines(session()));
    const [now, setNow] = createSignal(Date.now());

    return {
        session,
        deadlines,
        extendIdle: (idleExpiresAt) =>
            setSession((s) => ({
                ...s,
                idleExpiresAt: laterIdleExpiry(s.idleExpiresAt, idleExpiresAt),
            })),
        setElevatedUntil: (elevatedUntil) =>
            setSession((s) => ({ ...s, elevatedUntil })),
        applySession: (next) => setSession(() => next),
        now,
        tick: () => setNow(Date.now()),
    };
}

/** Provided by the protected layout, so it is only available to signed-in pages. */
export const SessionContext = createContext<SessionState>();
