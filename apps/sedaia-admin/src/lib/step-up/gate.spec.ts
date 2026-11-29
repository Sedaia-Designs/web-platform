import { describe, expect, it, vi } from 'vitest';
import { StepUpCancelled } from './cancelled';
import { createPromptGate } from './gate';

function gate() {
    const open = vi.fn();
    const close = vi.fn();
    return { open, close, gate: createPromptGate(open, close) };
}

describe('createPromptGate', () => {
    it('opens the dialog and resolves when the step-up succeeds', async () => {
        const { open, close, gate: g } = gate();
        const request = g.request();

        expect(open).toHaveBeenCalledOnce();
        expect(g.pending).toBe(true);
        g.succeed();
        await expect(request).resolves.toBeUndefined();
        expect(close).toHaveBeenCalledOnce();
        expect(g.pending).toBe(false);
    });

    it('rejects with StepUpCancelled when the user cancels', async () => {
        const { close, gate: g } = gate();
        const request = g.request();

        g.cancel();
        await expect(request).rejects.toBeInstanceOf(StepUpCancelled);
        expect(close).toHaveBeenCalledOnce();
    });

    it('shares one open dialog between requests', async () => {
        const { open, gate: g } = gate();
        const first = g.request();
        const second = g.request();

        expect(open).toHaveBeenCalledOnce();
        expect(second).toBe(first);
        g.succeed();
        await expect(Promise.all([first, second])).resolves.toEqual([
            undefined,
            undefined,
        ]);
    });

    it('ignores a cancel from the close event that follows a success', async () => {
        // Closing a real dialog fires its close event, whose handler cancels
        const close = vi.fn(() => reentrant.cancel());
        const reentrant = createPromptGate(vi.fn(), close);
        const request = reentrant.request();

        reentrant.succeed();
        await expect(request).resolves.toBeUndefined();
        expect(close).toHaveBeenCalledOnce();
    });

    it('does nothing when no request is open', () => {
        const { close, gate: g } = gate();
        g.succeed();
        g.cancel();
        expect(close).not.toHaveBeenCalled();
    });

    it('opens again for a request after the last one settled', async () => {
        const { open, gate: g } = gate();
        const first = g.request();
        g.cancel();
        await first.catch(() => undefined);

        const second = g.request();
        expect(open).toHaveBeenCalledTimes(2);
        g.succeed();
        await expect(second).resolves.toBeUndefined();
    });
});
