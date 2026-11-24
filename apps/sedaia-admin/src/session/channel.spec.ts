import { describe, expect, it, vi } from 'vitest';
import {
    openSessionChannel,
    parseSessionMessage,
    postSessionMessage,
} from './channel';

/** A channel stand-in that records posts and lets a spec deliver messages. */
function fakeChannel() {
    let listener: ((event: MessageEvent) => void) | undefined;
    const channel = {
        postMessage: vi.fn(),
        close: vi.fn(),
        addEventListener: vi.fn(
            (_type: string, fn: (event: MessageEvent) => void) => {
                listener = fn;
            },
        ),
    };
    const deliver = (data: unknown) => listener?.({ data } as MessageEvent);
    return { channel, deliver };
}

describe('parseSessionMessage', () => {
    it('reads a sign-out', () => {
        expect(parseSessionMessage({ type: 'signed-out' })).toEqual({
            type: 'signed-out',
        });
    });

    it('reads a moved idle deadline, dropping anything extra', () => {
        expect(
            parseSessionMessage({
                type: 'extended',
                idleExpiresAt: '2026-11-18T12:30:00.000Z',
                extra: true,
            }),
        ).toEqual({
            type: 'extended',
            idleExpiresAt: '2026-11-18T12:30:00.000Z',
        });
    });

    it('refuses anything else', () => {
        expect(parseSessionMessage(null)).toBeUndefined();
        expect(parseSessionMessage('signed-out')).toBeUndefined();
        expect(parseSessionMessage({ type: 'unknown' })).toBeUndefined();
        expect(parseSessionMessage({ type: 'extended' })).toBeUndefined();
        expect(
            parseSessionMessage({ type: 'extended', idleExpiresAt: 'soon' }),
        ).toBeUndefined();
    });
});

describe('openSessionChannel', () => {
    it('passes on valid messages and ignores the rest', () => {
        const { channel, deliver } = fakeChannel();
        const onMessage = vi.fn();
        openSessionChannel(onMessage, () => channel);

        deliver({ type: 'signed-out' });
        deliver({ type: 'unknown' });
        expect(onMessage).toHaveBeenCalledTimes(1);
        expect(onMessage).toHaveBeenCalledWith({ type: 'signed-out' });
    });

    it('posts and closes through the channel', () => {
        const { channel } = fakeChannel();
        const session = openSessionChannel(vi.fn(), () => channel);

        session.post({ type: 'signed-out' });
        session.close();
        expect(channel.postMessage).toHaveBeenCalledWith({
            type: 'signed-out',
        });
        expect(channel.close).toHaveBeenCalled();
    });

    it('does nothing without BroadcastChannel support', () => {
        const session = openSessionChannel(vi.fn(), () => undefined);
        expect(() => {
            session.post({ type: 'signed-out' });
            session.close();
        }).not.toThrow();
    });
});

describe('postSessionMessage', () => {
    it('posts one message, then closes the channel', () => {
        const { channel } = fakeChannel();
        postSessionMessage({ type: 'signed-out' }, () => channel);
        expect(channel.postMessage).toHaveBeenCalledWith({
            type: 'signed-out',
        });
        expect(channel.close).toHaveBeenCalled();
    });
});
