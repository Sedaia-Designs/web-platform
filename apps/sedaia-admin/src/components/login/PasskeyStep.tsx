import { Show } from 'solid-js';
import StartOver from '~/components/login/StartOver';

const TEXT = {
    check: {
        prompt: "Confirm it's you with your passkey or security key.",
        submit: 'Use passkey',
    },
    enroll: {
        prompt: 'Your account needs a passkey before you can continue. Your browser will ask you to create one, saved on this device, in your password manager or on a security key. You will use it each time you sign in. Sudoer and root accounts need a security key, such as a YubiKey.',
        submit: 'Create passkey',
    },
} as const;

/**
 * The passkey steps: checking an existing passkey, or enrolling the first one.
 * Started from a button, because Safari only opens the passkey prompt after a
 * user gesture.
 */
export default function PasskeyStep(props: {
    mode: 'check' | 'enroll';
    pending: boolean;
    error: string | undefined;
    onSubmit: (e: SubmitEvent) => void;
    onStartOver: (e: SubmitEvent) => void;
}) {
    return (
        <>
            <form onSubmit={(e) => props.onSubmit(e)}>
                <p>{TEXT[props.mode].prompt}</p>
                <input
                    type={'submit'}
                    value={
                        props.pending
                            ? 'Waiting for passkey…'
                            : TEXT[props.mode].submit
                    }
                    disabled={props.pending}
                />
            </form>
            <StartOver onStartOver={props.onStartOver} />

            <Show when={props.error}>
                {(text) => <p role="alert">{text()}</p>}
            </Show>
        </>
    );
}
