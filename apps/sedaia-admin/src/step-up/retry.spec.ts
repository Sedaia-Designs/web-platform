import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@sedaia/api';
import { StepUpError } from '~/api/auth';
import { StepUpCancelled } from './cancelled';
import { attemptStepUp, promptForStepUp, retryAfterPrompt } from './retry';

const missing = new Error('step-up missing');

/** Offers `prompt` for the `missing` error only. */
function promptFor(prompt: () => Promise<void>) {
    return (error: unknown) => (error === missing ? prompt : null);
}

describe('retryAfterPrompt', () => {
    it('answers the first result without prompting', async () => {
        const prompt = vi.fn();
        await expect(
            retryAfterPrompt(async () => 'done', promptFor(prompt)),
        ).resolves.toBe('done');
        expect(prompt).not.toHaveBeenCalled();
    });

    it('passes through a failure that needs no step-up', async () => {
        const other = new Error('Forbidden');
        const prompt = vi.fn();
        await expect(
            retryAfterPrompt(() => Promise.reject(other), promptFor(prompt)),
        ).rejects.toBe(other);
        expect(prompt).not.toHaveBeenCalled();
    });

    it('prompts, then retries the action once', async () => {
        const action = vi
            .fn()
            .mockRejectedValueOnce(missing)
            .mockResolvedValueOnce('done');
        const prompt = vi.fn().mockResolvedValue(undefined);

        await expect(retryAfterPrompt(action, promptFor(prompt))).resolves.toBe(
            'done',
        );
        expect(prompt).toHaveBeenCalledOnce();
        expect(action).toHaveBeenCalledTimes(2);
    });

    it('gives up without retrying when the user cancels', async () => {
        const action = vi.fn().mockRejectedValue(missing);
        const prompt = vi.fn().mockRejectedValue(new StepUpCancelled());

        await expect(
            retryAfterPrompt(action, promptFor(prompt)),
        ).rejects.toBeInstanceOf(StepUpCancelled);
        expect(action).toHaveBeenCalledOnce();
    });

    it('passes through a second failure without prompting again', async () => {
        const action = vi.fn().mockRejectedValue(missing);
        const prompt = vi.fn().mockResolvedValue(undefined);

        await expect(retryAfterPrompt(action, promptFor(prompt))).rejects.toBe(
            missing,
        );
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

describe('promptForStepUp', () => {
    const prompts = {
        confirmation: vi.fn(async () => undefined),
        elevation: vi.fn(async () => undefined),
    };
    const refused = (error: string) => new ApiError('Failed', 403, { error });

    it('picks the prompt the 403 names', () => {
        const promptFor = promptForStepUp(prompts);
        expect(promptFor(refused('Confirmation required'))).toBe(
            prompts.confirmation,
        );
        expect(promptFor(refused('Elevation required'))).toBe(
            prompts.elevation,
        );
    });

    it('answers only the step-up it is limited to', () => {
        const promptFor = promptForStepUp(prompts, 'confirmation');
        expect(promptFor(refused('Confirmation required'))).toBe(
            prompts.confirmation,
        );
        expect(promptFor(refused('Elevation required'))).toBeNull();
    });

    it('answers null to a role check or any other failure', () => {
        const promptFor = promptForStepUp(prompts);
        expect(promptFor(refused('Forbidden'))).toBeNull();
        expect(promptFor(new Error('Elevation required'))).toBeNull();
    });

    it('retries a refused call once the named prompt succeeds', async () => {
        const action = vi
            .fn()
            .mockRejectedValueOnce(refused('Elevation required'))
            .mockResolvedValueOnce('done');

        await expect(
            retryAfterPrompt(action, promptForStepUp(prompts)),
        ).resolves.toBe('done');
        expect(prompts.elevation).toHaveBeenCalledOnce();
    });
});
