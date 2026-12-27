import { revalidate } from '@solidjs/router';
import { createMemo, Errored, For, Loading, Show } from 'solid-js';
import { listKeys, releaseErrorMessage } from '~/api';
import { localDate } from '~/lib/dates';
import type { ApiKeySummary, ReleaseProjectResponse } from '~/types';
import KeySetupDialog from './KeySetupDialog';
import NewKeyDialog from './NewKeyDialog';
import RevokeKeyDialog from './RevokeKeyDialog';

/**
 * The project's CI keys: a table with a Setup action on every key and Revoke on live ones, and
 * **New key** above it. It sits beside the settings form, not in it, as it sends its own requests.
 */
export default function CiKeysSection(props: {
    project: ReleaseProjectResponse;
}) {
    let openNew!: () => void;
    const keys = createMemo(() => listKeys(props.project.slug));
    const refresh = () => revalidate([listKeys.keyFor(props.project.slug)]);

    return (
        <section class={'render-form release-form ci-section'}>
            <fieldset class={'project-ci-keys'}>
                <legend>CI keys</legend>
                <p class={'field-note'}>
                    Keys let a repository's CI send releases to this project.
                    Creating or revoking one asks for your passkey.
                </p>
                <button
                    type={'button'}
                    class={'button add-key'}
                    onClick={() => openNew()}
                >
                    New key
                </button>
                <Errored
                    fallback={(error) => (
                        <p class={'form-error'} role={'alert'}>
                            {releaseErrorMessage(error())}
                        </p>
                    )}
                >
                    <Loading
                        fallback={<p class={'field-note'}>Loading keys…</p>}
                    >
                        <Show
                            when={keys().length > 0}
                            fallback={
                                <p class={'field-note'}>
                                    This project has no CI keys.
                                </p>
                            }
                        >
                            <table class={'data-table key-table'}>
                                <thead>
                                    <tr>
                                        <th>Name</th>
                                        <th>Scope</th>
                                        <th>Branches</th>
                                        <th>Status</th>
                                        <th>Created by</th>
                                        <th>Last used</th>
                                        <th>Expires</th>
                                        <th>
                                            <span class={'visually-hidden'}>
                                                Actions
                                            </span>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <For each={keys()}>
                                        {(key) => (
                                            <KeyRow
                                                slug={props.project.slug}
                                                apiKey={key}
                                                onChange={refresh}
                                            />
                                        )}
                                    </For>
                                </tbody>
                            </table>
                        </Show>
                    </Loading>
                </Errored>
            </fieldset>
            <NewKeyDialog
                slug={props.project.slug}
                branches={props.project.branches.map((b) => b.key)}
                bindOpen={(open) => (openNew = open)}
                onDone={refresh}
            />
        </section>
    );
}

function KeyRow(props: {
    slug: string;
    apiKey: ApiKeySummary;
    onChange: () => void;
}) {
    let openSetup!: () => void;
    let openRevoke!: () => void;
    const dead = () =>
        props.apiKey.status === 'revoked' || props.apiKey.status === 'expired';

    return (
        <tr class={'key-row'} data-status={props.apiKey.status}>
            <td>{props.apiKey.name}</td>
            <td>{props.apiKey.scope}</td>
            <td>
                {props.apiKey.branches.length === 0
                    ? 'All branches'
                    : props.apiKey.branches.join(', ')}
            </td>
            <td>
                <span class={'key-status'} data-status={props.apiKey.status}>
                    {props.apiKey.status === 'expiring'
                        ? 'Expiring soon'
                        : props.apiKey.status}
                </span>
            </td>
            <td>{props.apiKey.createdBy ?? '-'}</td>
            <td>
                {props.apiKey.lastUsedAt === null
                    ? 'Never'
                    : localDate(props.apiKey.lastUsedAt)}
            </td>
            <td>{localDate(props.apiKey.expiresAt)}</td>
            <td class={'key-actions'}>
                <button
                    type={'button'}
                    class={'button'}
                    aria-label={`Setup for ${props.apiKey.name}`}
                    onClick={() => openSetup()}
                >
                    Setup
                </button>
                <Show when={!dead()}>
                    <button
                        type={'button'}
                        class={'button danger'}
                        aria-label={`Revoke ${props.apiKey.name}`}
                        onClick={() => openRevoke()}
                    >
                        Revoke
                    </button>
                </Show>
                <KeySetupDialog
                    slug={props.slug}
                    apiKey={props.apiKey}
                    bindOpen={(open) => (openSetup = open)}
                />
                <RevokeKeyDialog
                    slug={props.slug}
                    apiKey={props.apiKey}
                    bindOpen={(open) => (openRevoke = open)}
                    onDone={props.onChange}
                />
            </td>
        </tr>
    );
}
