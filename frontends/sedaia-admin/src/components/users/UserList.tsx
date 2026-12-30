import { revalidate } from '@solidjs/router';
import {
    createMemo,
    createSignal,
    Errored,
    For,
    Loading,
    Show,
    useContext,
} from 'solid-js';
import type { AdminInviteResponse } from '@sedaia/types/api/v2/responses';
import { listUsers, usersErrorMessage } from '~/api';
import { SessionContext } from '~/lib/session';
import InviteDialog from './InviteDialog';
import InviteNotice, { type Invited } from './InviteNotice';
import UserRow from './UserRow';

/**
 * Every account with its invite state, **Invite user** above it, and the outcome of the last
 * invite or resend.
 */
export default function UserList() {
    let openInvite!: () => void;
    const session = useContext(SessionContext);
    const users = createMemo(() => listUsers());
    const [invited, setInvited] = createSignal<Invited>();
    const refresh = () => revalidate([listUsers.key]);

    function onInvited(result: AdminInviteResponse, resent: boolean) {
        setInvited({ result, resent });
        refresh();
    }

    /** After a disable, enable or revoke, the last invite's notice may no longer hold. */
    function onChange() {
        setInvited(undefined);
        refresh();
    }

    const own = (username: string) =>
        username.toLowerCase() === session?.session().username.toLowerCase();

    return (
        <section
            class={'page-panel users-panel'}
            aria-labelledby={'users-accounts'}
        >
            <div class={'users-panel-header'}>
                <h2 id={'users-accounts'}>Accounts</h2>
                <button type={'button'} onClick={() => openInvite()}>
                    Invite user
                </button>
            </div>
            <p class={'field-note'}>Every change here asks for your passkey.</p>
            <Show when={invited()}>
                {(notice) => (
                    <InviteNotice
                        notice={notice()}
                        onResent={(result) => onInvited(result, true)}
                    />
                )}
            </Show>
            <Errored
                fallback={(error) => (
                    <p class={'form-error'} role={'alert'}>
                        {usersErrorMessage(error())}
                    </p>
                )}
            >
                <Loading fallback={<p class={'field-note'}>Loading users…</p>}>
                    <div class={'data-table-scroll'}>
                        <table class={'data-table users-table'}>
                            <thead>
                                <tr>
                                    <th>Name</th>
                                    <th>Email</th>
                                    <th>Role</th>
                                    <th>Status</th>
                                    <th>Invite</th>
                                    <th>Invite expiry</th>
                                    <th>
                                        <span class={'visually-hidden'}>
                                            Actions
                                        </span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                <For each={users()} keyed={(user) => user.id}>
                                    {(user) => (
                                        <UserRow
                                            user={user()}
                                            own={own(user().username)}
                                            onResent={(result) =>
                                                onInvited(result, true)
                                            }
                                            onChange={onChange}
                                        />
                                    )}
                                </For>
                            </tbody>
                        </table>
                    </div>
                </Loading>
            </Errored>
            <InviteDialog
                bindOpen={(open) => (openInvite = open)}
                onDone={(result) => onInvited(result, false)}
            />
        </section>
    );
}
