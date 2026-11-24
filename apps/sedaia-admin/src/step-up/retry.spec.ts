import { describe, expect, it, vi } from 'vitest';
import { StepUpError } from '~/api/auth';
import { StepUpCancelled } from './cancelled';
import { attemptStepUp, retryAfterPrompt } from './retry';

const missing = new Error('step-up missing');
const needsPrompt = (error: unknown) => error === missing;

describe('retryAfterPrompt', () => {
    it('answers the first result without prompting', async () => {
        const prompt = vi.fn();
        await expect(
            retryAfterPrompt(async () => 'done', needsPrompt, prompt),
        ).resolves.toBe('done');
        expect(prompt).not.toHaveBeenCalled();
    });

    it('passes through a failure that needs no step-up', async () => {
        const other = new Error('Forbidden');
        const prompt = vi.fn();
        await expect(
            retryAfterPrompt(() => Promise.reject(other), needsPrompt, prompt),
        ).rejects.toBe(other);
        expect(prompt).not.toHaveBeenCalled();
    });

    it('prompts, then retries the action once', async () => {
        const action = vi
            .fn()
            .mockRejectedValueOnce(missing)
            .mockResolvedValueOnce('done');
        const prompt = vi.fn().mockResolvedValue(undefined);

        await expect(
            retryAfterPrompt(action, needsPrompt, prompt),
        ).resolves.toBe('done');
        expect(prompt).toHaveBeenCalledOnce();
        expect(action).toHaveBeenCalledTimes(2);
    });

    it('gives up without retrying when the user cancels', async () => {
        const action = vi.fn().mockRejectedValue(missing);
        const prompt = vi.fn().mockRejectedValue(new StepUpCancelled());

        await expect(
            retryAfterPrompt(action, needsPrompt, prompt),
        ).rejects.toBeInstanceOf(StepUpCancelled);
        expect(action).toHaveBeenCalledOnce();
    });

    it('passes through a second failure without prompting again', async () => {
        const action = vi.fn().mockRejectedValue(missing);
        const prompt = vi.fn().mockResolvedValue(undefined);

        await expect(
            retryAfterPrompt(action, needsPrompt, prompt),
        ).rejects.toBe(missing);
        expect(prompt).toHaveBeenCalledOnce();
        expect(action).toHaveBeenCalledTimes(2);
    });
});

describe('attemptStepUp', () => {
    it('answers undefined on success', async () => {
        await expect(
            attemptStepUp(async () => undefined),
        ).resolves.toBeUndefined();
    });

    it("answers a StepUpError's message", async () => {
        await expect(
            attemptStepUp(() =>
                Promise.reject(
                    new StepUpError('That password was not accepted.', 401),
                ),
            ),
        ).resolves.toBe('That password was not accepted.');
    });

    it('answers a generic message for anything else', async () => {
        await expect(
            attemptStepUp(() =>
                Promise.reject(new TypeError('Failed to fetch')),
            ),
        ).resolves.toBe('Something went wrong. Try again.');
    });
});
