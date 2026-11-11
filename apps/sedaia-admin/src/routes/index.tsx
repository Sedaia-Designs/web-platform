import { Title } from '@solidjs/meta';
import { IconBundle } from '@sedaia/icons/solid';

export default function Home() {
    function authenticate() {
        window.alert('Request received, feature not implemented');
    }

    return (
        <main>
            <Title>Admin Sign In</Title>

            <article id={'signOnArticle'}>
                <div class={'container'}>
                    <h1>Admin Sign in</h1>

                    <button onClick={authenticate}>
                        <IconBundle name="passkey" />
                        Sign in with Passkey
                    </button>
                </div>

                <div class={'notice'}>
                    <p>This page is not designed for public access.</p>
                    <p>
                        For the public site, please visit{' '}
                        <a class={'link'} href={'https://sedaia-designs.org'}>
                            sedaia-designs.org
                        </a>
                    </p>
                </div>
            </article>
        </main>
    );
}
