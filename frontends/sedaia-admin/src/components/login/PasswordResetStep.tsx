import { Show } from 'solid-js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '~/lib/password';
import StartOver from '~/components/login/StartOver';

/** The forced change of a temporary password: the new password, typed twice. */
export default function PasswordResetStep(props: {
    /** The account being reset, so password managers save the new password under it. */
    username: string;
    /** Replaces the explanation, for an account that had no temporary password to give. */
    intro?: string;
    newPassword: string;
    onNewPassword: (value: string) => void;
    confirmPassword: string;
    onConfirmPassword: (value: string) => void;
    pending: boolean;
    error: string | undefined;
    onSubmit: (e: SubmitEvent) => void;
    onStartOver: (e: SubmitEvent) => void;
}) {
    return (
        <>
            <form onSubmit={(e) => props.onSubmit(e)}>
                <p>
                    {props.intro ??
                        `Your temporary password must be changed before you can continue. Choose a new one of ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters.`}
                </p>

                {/* Lets password managers save the new password under the right account */}
                <input
                    type={'text'}
                    name={'username'}
                    autocomplete={'username'}
                    value={props.username}
                    readonly={true}
                    hidden={true}
                />

                <div class={'text-contain'}>
                    <label for={'newPassword'}>New password: </label>
                    <input
                        type={'password'}
                        name={'newPassword'}
                        id={'newPassword'}
                        placeholder={'New password'}
                        autocomplete={'new-password'}
                        minlength={PASSWORD_MIN_LENGTH}
                        maxlength={PASSWORD_MAX_LENGTH}
                        value={props.newPassword}
                        required={true}
                        onInput={(e) =>
                            props.onNewPassword(e.currentTarget.value)
                        }
                    />
                </div>

                <div class={'text-contain'}>
                    <label for={'confirmPassword'}>Confirm password: </label>
                    <input
                        type={'password'}
                        name={'confirmPassword'}
                        id={'confirmPassword'}
                        placeholder={'Confirm password'}
                        autocomplete={'new-password'}
                        minlength={PASSWORD_MIN_LENGTH}
                        maxlength={PASSWORD_MAX_LENGTH}
                        value={props.confirmPassword}
                        required={true}
                        onInput={(e) =>
                            props.onConfirmPassword(e.currentTarget.value)
                        }
                    />
                </div>

                <input
                    type={'submit'}
                    value={
                        props.pending ? 'Changing password…' : 'Change password'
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
