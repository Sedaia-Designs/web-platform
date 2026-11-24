import { createSignal, onSettled, useContext } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { postConfirmPassword, postElevate } from '~/api/auth';
import type { StepUpKind } from '~/api/step-up';
import { toggleDialog } from '~/dialog';
import { SessionContext } from '~/session/context';
import { StepUpContext, type StepUpState } from './context';
import { createPromptGate } from './gate';
import { attemptStepUp, promptForStepUp, retryAfterPrompt } from './retry';

interface StepUpProps {
    children: JSX.Element;
}

/**
 * Provides {@link StepUpContext} and renders its two modal dialogs: the password confirmation
 * before a minor destructive action, and the security key (YubiKey) step-up before a root-level
 * one. Render it inside the protected layout's `SessionContext`.
 */
export default function StepUp(props: StepUpProps) {
    const session = useContext(SessionContext);

    let confirmDialog!: HTMLDialogElement;
    let passwordInput!: HTMLInputElement;
    const [confirmError, setConfirmError] = createSignal<string>();
    const [confirmBusy, setConfirmBusy] = createSignal(false);
    const confirmGate = createPromptGate(
        () => {
            setConfirmError(undefined);
            toggleDialog(confirmDialog, true);
        },
        () => toggleDialog(confirmDialog, false),
    );

    let elevateDialog!: HTMLDialogElement;
    const [elevateError, setElevateError] = createSignal<string>();
    const [elevateBusy, setElevateBusy] = createSignal(false);
    const elevateGate = createPromptGate(
        () => {
            setElevateError(undefined);
            toggleDialog(elevateDialog, true);
        },
        () => toggleDialog(elevateDialog, false),
    );

    // Leaving the protected pages (sign-out or expiry) gives up any prompt still open
    onSettled(() => () => {
        confirmGate.cancel();
        elevateGate.cancel();
    });

    const prompts: Record<StepUpKind, () => Promise<void>> = {
        confirmation: () => confirmGate.request(),
        elevation: () => elevateGate.request(),
    };

    /** A wrapper that answers the step-up a refused call names, if it is `only` (or any). */
    function wrapper(only?: StepUpKind) {
        return <T,>(action: () => Promise<T>): Promise<T> =>
            retryAfterPrompt(action, promptForStepUp(prompts, only));
    }

    const state: StepUpState = {
        withConfirmation: wrapper('confirmation'),
        withElevation: wrapper('elevation'),
        withStepUp: wrapper(),
    };

    async function onConfirmSubmit(event: SubmitEvent): Promise<void> {
        event.preventDefault();
        const password = passwordInput.value;
        // Never keep the password around, whatever the attempt's outcome
        passwordInput.value = '';
        setConfirmBusy(true);
        const error = await attemptStepUp(() => postConfirmPassword(password));
        setConfirmBusy(false);
        setConfirmError(error);
        if (error === undefined) confirmGate.succeed();
        else passwordInput.focus();
    }

    async function onElevate(): Promise<void> {
        setElevateBusy(true);
        const error = await attemptStepUp(async () => {
            const res = await postElevate();
            session.setElevatedUntil(res.elevatedUntil);
        });
        setElevateBusy(false);
        setElevateError(error);
        if (error === undefined) elevateGate.succeed();
    }

    return (
        <StepUpContext value={state}>
            {props.children}
            <dialog
                ref={(el) => (confirmDialog = el)}
                class={'session-dialog step-up-dialog'}
                aria-labelledby={'step-up-confirm-title'}
                onClose={() => confirmGate.cancel()}
            >
                <h2 id={'step-up-confirm-title'}>Confirm your password</h2>
                <p>Enter your password to continue with this action.</p>
                <form onSubmit={onConfirmSubmit}>
                    <input
                        ref={(el) => (passwordInput = el)}
                        type={'password'}
                        name={'password'}
                        autocomplete={'current-password'}
                        aria-label={'Password'}
                        aria-describedby={'step-up-confirm-error'}
                        required
                        autofocus
                        disabled={confirmBusy()}
                    />
                    <p
                        id={'step-up-confirm-error'}
                        class={'step-up-error'}
                        role={'alert'}
                    >
                        {confirmError()}
                    </p>
                    <div class={'step-up-actions'}>
                        <button
                            type={'button'}
                            onClick={() => confirmGate.cancel()}
                        >
                            Cancel
                        </button>
                        <button type={'submit'} disabled={confirmBusy()}>
                            Confirm
                        </button>
                    </div>
                </form>
            </dialog>
            <dialog
                ref={(el) => (elevateDialog = el)}
                class={'session-dialog step-up-dialog'}
                aria-labelledby={'step-up-elevate-title'}
                onClose={() => elevateGate.cancel()}
            >
                <h2 id={'step-up-elevate-title'}>Use your security key</h2>
                <p>
                    This action needs your security key. It unlocks root-level
                    actions for 5 minutes.
                </p>
                <p class={'step-up-error'} role={'alert'}>
                    {elevateError()}
                </p>
                <div class={'step-up-actions'}>
                    <button
                        type={'button'}
                        onClick={() => elevateGate.cancel()}
                    >
                        Cancel
                    </button>
                    <button
                        type={'button'}
                        onClick={onElevate}
                        disabled={elevateBusy()}
                    >
                        Use security key
                    </button>
                </div>
            </dialog>
        </StepUpContext>
    );
}
