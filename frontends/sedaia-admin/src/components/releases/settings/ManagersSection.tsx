import { revalidate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import {
    createMemo,
    createSignal,
    Errored,
    For,
    Loading,
    Show,
    useContext,
} from 'solid-js';
import {
    addManager,
    listManagers,
    releaseErrorMessage,
    removeManager,
} from '~/api';
import { localDate } from '~/lib/dates';
import { SessionContext } from '~/lib/session';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';
import type { ReleaseProjectResponse } from '~/types';

/**
 * The users who manage the project: a list, an add-by-username field and a Remove button per row,
 * except the signed-in user's own (the API refuses that with `self_change`). Both writes ask for a
 * passkey. It sits beside the settings form, not in it.
 */
export default function ManagersSection(props: {
    project: ReleaseProjectResponse;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('ManagersSection needs the StepUp provider');
    }
    const session = useContext(SessionContext);
    const managers = createMemo(() => listManagers(props.project.slug));
    const [username, setUsername] = createSignal('');
    const refresh = () => revalidate([listManagers.keyFor(props.project.slug)]);

    const add = createRequest((name: string) =>
        stepUp.withElevation(() => addManager(props.project.slug, name)),
    );
    const remove = createRequest((name: string) =>
        stepUp.withElevation(() => removeManager(props.project.slug, name)),
    );
    // Cancelling the step-up shows no error
    const shown = (request: { error: () => unknown }) => () => {
        const cause = request.error();
        return cause === undefined || isStepUpCancelled(cause)
            ? undefined
            : releaseErrorMessage(cause);
    };
    const addError = shown(add);
    const removeError = shown(remove);

    const own = (name: string) =>
        name.toLowerCase() === session?.session().username.toLowerCase();

    async function onAdd(event: SubmitEvent) {
        event.preventDefault();
        const name = username().trim();
        if (name === '' || add.pending()) return;
        remove.reset();
        if (await add.run(name)) {
            setUsername('');
            refresh();
        }
    }

    async function onRemove(name: string) {
        if (remove.pending()) return;
        add.reset();
        if (await remove.run(name)) refresh();
    }

    return (
        <section class={'editor-form release-form ci-section'}>
            <fieldset class={'project-managers'}>
                <legend>Managers</legend>
                <p class={'field-note'}>
                    Managers can change this project's settings and CI keys.
                    Root and sudoers manage every project and are listed only
                    when granted.
                </p>
                <Errored
                    fallback={(error) => (
                        <p class={'form-error'} role={'alert'}>
                            {releaseErrorMessage(error())}
                        </p>
                    )}
                >
                    <Loading
                        fallback={<p class={'field-note'}>Loading managers…</p>}
                    >
                        <Show
                            when={managers().length > 0}
                            fallback={
                                <p class={'field-note'}>
                                    No one has been granted manage on this
                                    project.
                                </p>
                            }
                        >
                            <ul class={'manager-rows'}>
                                <For each={managers()}>
                                    {(manager) => (
                                        <li class={'manager-row'}>
                                            <span class={'manager-name'}>
                                                {manager.username}
                                            </span>
                                            <span class={'field-note'}>
                                                {`granted by ${manager.grantedBy ?? 'a deleted account'} on ${localDate(manager.grantedAt)}`}
                                            </span>
                                            <Show when={!own(manager.username)}>
                                                <button
                                                    type={'button'}
                                                    class={'button danger'}
                                                    aria-label={`Remove ${manager.username}`}
                                                    disabled={remove.pending()}
                                                    onClick={() =>
                                                        void onRemove(
                                                            manager.username,
                                                        )
                                                    }
                                                >
                                                    Remove
                                                </button>
                                            </Show>
                                        </li>
                                    )}
                                </For>
                            </ul>
                        </Show>
                    </Loading>
                </Errored>
                <form class={'manager-add'} onSubmit={onAdd}>
                    <label for={'manager-username'}>Add a manager</label>
                    <input
                        id={'manager-username'}
                        type={'text'}
                        placeholder={'Username'}
                        value={username()}
                        autocomplete={'off'}
                        autocapitalize={'off'}
                        spellcheck={'false'}
                        disabled={add.pending()}
                        onInput={(e) => setUsername(e.currentTarget.value)}
                    />
                    <button
                        type={'submit'}
                        class={'button'}
                        disabled={add.pending() || username().trim() === ''}
                    >
                        Add
                    </button>
                </form>
                <Show when={addError() ?? removeError()}>
                    {(message) => (
                        <p class={'form-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>
            </fieldset>
        </section>
    );
}
