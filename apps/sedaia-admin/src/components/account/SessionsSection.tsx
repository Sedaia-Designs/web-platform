import { revalidate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import type { AccountSession } from '@sedaia/types/api/v2/responses';
import { createMemo, Errored, For, Loading, Show } from 'solid-js';
import {
    accountErrorMessage,
    listAccountSessions,
    revokeAccountSession,
    revokeOtherSessions,
} from '~/api';
import { describeUserAgent } from '~/lib/account';
import { formatTime } from '~/lib/dates';
import { requestError } from '~/lib/request';

/**
 * Where the account is signed in: this session first in its own row, then the others, each with
 * Sign out, and **Sign out other sessions** for all of them at once. Signing out asks for nothing,
 * as it only takes access away.
 */
export default function SessionsSection() {
    const sessions = createMemo(() => listAccountSessions());
    const others = () => sessions().filter((session) => !session.current);
    const refresh = () => revalidate(listAccountSessions.key);

    const revokeAll = createRequest(() => revokeOtherSessions());
    const allError = requestError(revokeAll, accountErrorMessage);

    async function onRevokeAll() {
        if (revokeAll.pending()) return;
        const result = await revokeAll.run();
        if (result) refresh();
    }

    return (
        <section
            class={'page-panel account-panel'}
            aria-labelledby={'account-sessions'}
        >
            <div class={'account-panel-header'}>
                <h2 id={'account-sessions'}>Sessions</h2>
            </div>
            <p class={'field-note'}>
                Where you're signed in. Sign out of any session you don't
                recognise, then change your password.
            </p>
            <Errored
                fallback={(error) => (
                    <p class={'form-error'} role={'alert'}>
                        {accountErrorMessage(error())}
                    </p>
                )}
            >
                <Loading
                    fallback={<p class={'field-note'}>Loading sessions…</p>}
                >
                    <ul class={'account-list'}>
                        <For each={sessions()}>
                            {(session) => (
                                <SessionRow
                                    session={session}
                                    onChange={refresh}
                                />
                            )}
                        </For>
                    </ul>
                    <Show when={others().length > 0}>
                        <div class={'account-actions'}>
                            <button
                                type={'button'}
                                class={'danger'}
                                disabled={revokeAll.pending()}
                                onClick={() => void onRevokeAll()}
                            >
                                Sign out other sessions
                            </button>
                        </div>
                    </Show>
                    <Show when={allError()}>
                        {(message) => (
                            <p class={'form-error'} role={'alert'}>
                                {message()}
                            </p>
                        )}
                    </Show>
                    <Show when={revokeAll.data()}>
                        {(result) => (
                            <p class={'form-status'} role={'status'}>
                                {result().revoked === 1
                                    ? 'Signed out 1 session.'
                                    : `Signed out ${result().revoked} sessions.`}
                            </p>
                        )}
                    </Show>
                </Loading>
            </Errored>
        </section>
    );
}

function SessionRow(props: { session: AccountSession; onChange: () => void }) {
    const revoke = createRequest(() =>
        revokeAccountSession(props.session.id).then(() => true),
    );
    const error = requestError(revoke, accountErrorMessage);
    const device = () => describeUserAgent(props.session.userAgent);

    async function onRevoke() {
        if (revoke.pending()) return;
        const result = await revoke.run();
        if (result) props.onChange();
    }

    return (
        <li class={'account-row'}>
            <div class={'account-row-main'}>
                <span
                    class={'account-row-title'}
                    title={props.session.userAgent ?? undefined}
                >
                    {device()}
                </span>
                <Show when={props.session.current}>
                    <span class={'badge account-badge'} data-kind={'current'}>
                        This session
                    </span>
                </Show>
            </div>
            <p class={'account-row-meta'}>
                {props.session.ip ?? 'Unknown IP'} · Signed in{' '}
                {formatTime(props.session.createdAt)} · Last active{' '}
                {formatTime(props.session.lastActivityAt)}
            </p>
            <Show when={error()}>
                {(message) => (
                    <p class={'form-error'} role={'alert'}>
                        {message()}
                    </p>
                )}
            </Show>
            <Show when={!props.session.current}>
                <div class={'account-row-actions'}>
                    <button
                        type={'button'}
                        class={'danger'}
                        aria-label={`Sign out ${device()}`}
                        disabled={revoke.pending()}
                        onClick={() => void onRevoke()}
                    >
                        Sign out
                    </button>
                </div>
            </Show>
        </li>
    );
}
