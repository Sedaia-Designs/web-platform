import { Show } from 'solid-js';

/** The first sign-in step: the username and password form. */
export default function PasswordStep(props: {
    username: string;
    onUsername: (value: string) => void;
    password: string;
    onPassword: (value: string) => void;
    error: string | undefined;
    onSubmit: (e: SubmitEvent) => void;
}) {
    return (
        <>
            <form onSubmit={(e) => props.onSubmit(e)}>
                <div class={'text-contain'}>
                    <label for={'username'}>Username: </label>
                    <input
                        type={'text'}
                        name={'username'}
                        id={'username'}
                        placeholder={'Username'}
                        autocomplete={'username'}
                        value={props.username}
                        required={true}
                        onInput={(e) => props.onUsername(e.currentTarget.value)}
                    />
                </div>

                <div class={'text-contain'}>
                    <label for={'password'}>Password: </label>
                    <input
                        type={'password'}
                        name={'password'}
                        id={'password'}
                        placeholder={'Password'}
                        autocomplete={'current-password'}
                        value={props.password}
                        required={true}
                        onInput={(e) => props.onPassword(e.currentTarget.value)}
                    />
                </div>

                <input type={'submit'} value={'Login'} />
            </form>

            <Show when={props.error}>
                {(text) => <p role="alert">{text()}</p>}
            </Show>
        </>
    );
}
