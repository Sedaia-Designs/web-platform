import { Title } from '@solidjs/meta';
import { createMemo, Errored, Loading, Show, useContext } from 'solid-js';
import { accountErrorMessage, getAccount } from '~/api';
import { SessionContext } from '~/lib/session';
import PasskeysSection from '~/components/account/PasskeysSection';
import PasswordSection from '~/components/account/PasswordSection';
import ProfileSection from '~/components/account/ProfileSection';
import SessionsSection from '~/components/account/SessionsSection';

/**
 * The signed-in user's own account: their profile and display name, password, passkeys and
 * sessions. Each section loads and saves on its own, so one failing leaves the others usable.
 */
export default function AccountPage() {
    const session = useContext(SessionContext);
    const account = createMemo(() => getAccount());

    return (
        <article class={'page page-narrow page-panels'}>
            <Title>Account - Sedaia Admin</Title>

            <header class={'page-header'}>
                <hgroup>
                    <h1>Your account</h1>
                    <p>Manage how you sign in and where you're signed in.</p>
                </hgroup>
            </header>

            <Errored
                fallback={(error) => (
                    <p class={'form-error'} role={'alert'}>
                        {accountErrorMessage(error())}
                    </p>
                )}
            >
                <Loading
                    fallback={<p class={'field-note'}>Loading your account…</p>}
                >
                    <ProfileSection account={account()} />
                </Loading>
            </Errored>

            <Show when={session?.session()}>
                {(user) => (
                    <>
                        <PasswordSection username={user().username} />
                        <PasskeysSection />
                    </>
                )}
            </Show>

            <SessionsSection />
        </article>
    );
}
