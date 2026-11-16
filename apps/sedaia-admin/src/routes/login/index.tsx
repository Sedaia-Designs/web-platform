import { Title } from '@solidjs/meta';
import { createSignal, Show } from 'solid-js';
import { createRequest, errorMessage } from '@sedaia/api/solid';
import { fetchAdminStatus } from '../../api/admin';
import {createCookie, readCookie} from "@sedaia/cookies";

export default function Login() {
    const auth = createRequest(fetchAdminStatus);
    const message = () => auth.data()?.message;
    const error = () => {
        const cause = auth.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    const [username, setUsername] = createSignal('');
    const [password, setPassword] = createSignal('');

    // Currently Written as a Test, making sure that the login page can submit a form.
    function submitAuth(e: SubmitEvent) {
        e.preventDefault();
        const date = new Date()
        createCookie({name: "commissioned", value:date.toUTCString()})
        window.alert(`Username: ${username()}\nPassword: ${password()}\nCreated: ${readCookie("commissioned")}`);

    }

    return (
        <main id={'login'}>
            <Title>Sedaia Designs - Management</Title>

            <article id={'signOnArticle'}>
                <div class={'container'}>
                    <h1>Sedaia Designs - Login</h1>

                    <form onSubmit={submitAuth}>
                        <div class={'text-contain'}>
                            <label for={'username'}>Username: </label>
                            <input
                                type={'text'}
                                name={'username'}
                                id={'username'}
                                placeholder={'Username'}
                                autocomplete={'username'}
                                value={username()}
                                required={true}
                                onInput={(e) =>
                                    setUsername(e.currentTarget.value)
                                }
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
                                value={password()}
                                required={true}
                                onInput={(e) =>
                                    setPassword(e.currentTarget.value)
                                }
                            />
                        </div>

                        <input type={'submit'} value={'Login'} />
                    </form>

                    <p role="status" aria-live="polite">
                        <Show when={message()}>{(text) => text()}</Show>
                    </p>
                    <Show when={error()}>
                        {(text) => <p role="alert">{text()}</p>}
                    </Show>
                </div>

                <div class={'notice'}>
                    <p>
                        <strong>Restricted area.</strong> This system is for
                        authorized Sedaia Designs staff and partners only.
                        Sign-in attempts are logged.
                    </p>
                    <p>
                        Looking for the public site? Visit{' '}
                        <a class={'link'} href={'https://sedaia-designs.org'}>
                            sedaia-designs.org
                        </a>
                        .
                    </p>
                </div>
            </article>
        </main>
    );
}
