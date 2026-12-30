import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
} from '@solidjs/testing-library';
import { ApiError } from '@sedaia/api';
import { flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { release } from '~/lib/releases/fixtures';
import { StepUpContext, type StepUpState } from '~/lib/step-up';
import { publishToday } from '~/lib/dates';
import type { ReleaseSummary } from '~/types';
import DeleteReleaseDialog from './DeleteReleaseDialog';
import PublishReleaseDialog from './PublishReleaseDialog';

const api = vi.hoisted(() => ({
    publishRelease: vi.fn(),
    deleteRelease: vi.fn(),
}));

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    ...api,
}));

// jsdom's dialogs may lack showModal; the dialogs only need open to follow it
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
};

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);
beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
});

// Solid 2 batches updates until a flush; apply each event's before the next assertion
const fireEvent = {
    click: (el: Element) => (fire.click(el), flush()),
    input: (el: HTMLInputElement, value: string) => {
        el.value = value;
        fire.input(el);
        flush();
    },
};

/** A step-up that always passes, counting the password confirmations it was asked for. */
function stepUp() {
    const confirmations = vi.fn();
    const state: StepUpState = {
        withConfirmation: (action) => (confirmations(), action()),
        withElevation: (action) => action(),
        withStepUp: (action) => action(),
    };
    return { state, confirmations };
}

function setupDelete(data: ReleaseSummary) {
    const onDone = vi.fn();
    const guard = stepUp();
    let open = () => {};
    render(() => (
        <StepUpContext value={guard.state}>
            <DeleteReleaseDialog
                release={data}
                bindOpen={(fn) => (open = fn)}
                onDone={onDone}
            />
        </StepUpContext>
    ));
    open();
    flush();
    return { onDone, guard };
}

describe('DeleteReleaseDialog', () => {
    it('schedules a deletion without a typed version or a confirmation', async () => {
        const data = release({ state: 'draft', publishDate: null });
        api.deleteRelease.mockResolvedValue({ ...data, state: 'deleting' });
        const { onDone, guard } = setupDelete(data);

        expect(screen.getByText(/after a day/)).toBeInTheDocument();
        expect(screen.queryByRole('textbox')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(api.deleteRelease).toHaveBeenCalledWith(data.id, {
            updatedAt: data.updatedAt,
            confirmVersion: undefined,
        });
        expect(guard.confirmations).not.toHaveBeenCalled();
    });

    it('deletes now only once the version is typed, through the confirmation', async () => {
        const data = release({
            state: 'deleting',
            deleteAfter: '2099-01-01T00:00:00Z',
        });
        api.deleteRelease.mockResolvedValue(null);
        const { onDone, guard } = setupDelete(data);

        const submit = screen.getByRole('button', { name: 'Delete now' });
        const input = screen.getByRole('textbox', {
            name: 'Release version',
        }) as HTMLInputElement;
        fireEvent.input(input, '7.4.1');
        expect(submit).toBeDisabled();
        fireEvent.input(input, ' R7.4.1 ');
        expect(submit).toBeEnabled();
        fireEvent.click(submit);

        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(guard.confirmations).toHaveBeenCalledOnce();
        expect(api.deleteRelease).toHaveBeenCalledWith(data.id, {
            updatedAt: data.updatedAt,
            confirmVersion: 'R7.4.1',
        });
    });

    it("shows the API's refusal and stays open", async () => {
        const data = release();
        api.deleteRelease.mockRejectedValue(
            new ApiError('Could not delete the release', 409, {
                code: 'stale_row',
                message: 'The release changed since it was loaded',
            }),
        );
        const { onDone } = setupDelete(data);

        expect(screen.getByText(/after 7 days/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

        // The alert is always there, empty until something fails
        await vi.waitFor(() =>
            expect(screen.getByRole('alert')).toHaveTextContent(
                'The release changed since it was loaded',
            ),
        );
        expect(onDone).not.toHaveBeenCalled();
    });
});

function setupPublish(data: ReleaseSummary, highest: boolean) {
    const onDone = vi.fn();
    let open = () => {};
    render(() => (
        <PublishReleaseDialog
            release={data}
            highest={highest}
            bindOpen={(fn) => (open = fn)}
            onDone={onDone}
        />
    ));
    open();
    flush();
    return { onDone };
}

describe('PublishReleaseDialog', () => {
    const draft = release({ state: 'draft', publishDate: null });

    it("checks Latest for the branch's highest version and sends it", async () => {
        api.publishRelease.mockResolvedValue({ ...draft, state: 'published' });
        const { onDone } = setupPublish(draft, true);

        expect(
            screen.getByRole('checkbox', { name: 'Mark as Latest' }),
        ).toBeChecked();
        fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(api.publishRelease).toHaveBeenCalledWith(draft.id, {
            updatedAt: draft.updatedAt,
            date: null,
            labels: ['latest'],
        });
    });

    it('leaves Latest off below a higher release, and schedules a later date', async () => {
        api.publishRelease.mockResolvedValue({ ...draft, state: 'scheduled' });
        const { onDone } = setupPublish(draft, false);

        expect(
            screen.getByRole('checkbox', { name: 'Mark as Latest' }),
        ).not.toBeChecked();
        fireEvent.input(
            screen.getByLabelText('Publish date') as HTMLInputElement,
            '2099-06-01',
        );
        fireEvent.click(screen.getByRole('button', { name: 'Schedule' }));

        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(api.publishRelease).toHaveBeenCalledWith(draft.id, {
            updatedAt: draft.updatedAt,
            date: '2099-06-01',
            labels: [],
        });
    });

    // The date input's min stops a browser submitting this; the dialog checks again in case
    it('refuses a past date before sending', () => {
        setupPublish(draft, true);
        expect(
            (screen.getByLabelText('Publish date') as HTMLInputElement).value,
        ).toBe(publishToday());
        fireEvent.input(
            screen.getByLabelText('Publish date') as HTMLInputElement,
            '2000-01-01',
        );
        fire.submit(
            screen.getByRole('button', { name: 'Publish' }).closest('form')!,
        );
        flush();

        expect(screen.getByRole('alert')).toHaveTextContent(
            "A scheduled publish date can't be in the past.",
        );
        expect(api.publishRelease).not.toHaveBeenCalled();
    });
});
