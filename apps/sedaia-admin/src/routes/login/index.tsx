import {Title} from '@solidjs/meta';
import {createSignal, Show} from 'solid-js';
import {createRequest, errorMessage} from '@sedaia/api/solid';
import {IconBundle} from '@sedaia/icons/solid';
import {fetchAdminStatus} from '../../api/admin';

export default function Home() {
    const auth = createRequest(fetchAdminStatus);
    const message = () => auth.data()?.message;
    const error = () => {
        const cause = auth.error();
        return cause === undefined ? undefined : errorMessage(cause);
    };

    const [username, setUsername] = createSignal("")
    const [password, setPassword] = createSignal("")

    function submitAuth() {
        window.alert("Auth Submitted")
    }

    return (
        <main id={"login"}>
            <Title>Sedaia Designs - Management</Title>

            <article id={'signOnArticle'}>
                <div class={'container'}>
                    <h1>Sedaia Designs - Login</h1>

                    {/*
                        TODO: Write the initial username/password gate here
                    */}
                    <div class={"text-contain"}>
                        <label for={"username"}>Username: </label>
                        <input type={"text"} name={"username"} id={"username"} placeholder={"Username"}/>
                    </div>

                    <div class={"text-contain"}>
                        <label for={"password"}>Password: </label>
                        <input type={"password"} name={"password"} id={"password"} placeholder={"Password"}/>
                    </div>

                    <button>Login</button>

                    <p role="status" aria-live="polite">
                        <Show when={message()}>{(text) => text()}</Show>
                    </p>
                    <Show when={error()}>
                        {(text) => <p role="alert">{text()}</p>}
                    </Show>
                </div>

                <div class={'notice'}>
                    <p>
                        <strong>Restricted area.</strong> This system is for authorized
                        Sedaia Designs staff and partners only. Sign-in attempts are logged.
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
