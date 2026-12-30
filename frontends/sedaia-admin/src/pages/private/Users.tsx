import { Title } from '@solidjs/meta';
import { Show, useContext } from 'solid-js';
import { canManageUsers } from '~/lib/dashboard';
import { SessionContext } from '~/lib/session';
import UserList from '~/components/users/UserList';

/** Invites and accounts, for sudoers and root. Others are told so, and nothing is requested. */
export default function UsersPage() {
    const session = useContext(SessionContext);
    const allowed = () => canManageUsers(session?.session().role);

    return (
        <article class={'page page-wide page-panels'}>
            <Title>Users - Sedaia Admin</Title>

            <header class={'page-header'}>
                <hgroup>
                    <h1>Users</h1>
                    <p>Invite people and manage who can sign in.</p>
                </hgroup>
            </header>

            <Show
                when={allowed()}
                fallback={
                    <p class={'form-error'} role={'alert'}>
                        You aren't allowed to manage users.
                    </p>
                }
            >
                <UserList />
            </Show>
        </article>
    );
}
