import { createRequest } from '@sedaia/api/solid';
import {
    createSignal,
    createUniqueId,
    For,
    Show,
    untrack,
    useContext,
} from 'solid-js';
import { createKey, releaseErrorMessage } from '~/api';
import { toggleDialog } from '~/lib/dialog';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';
import type { ApiKeyCreated, ApiKeyScope } from '~/types';
import CopyButton from './CopyButton';
import KeySetupBlock from './KeySetupBlock';

const DEFAULT_DAYS = 90;
const MAX_DAYS = 365;

/**
 * Creates a CI key behind a passkey step-up. On success the dialog switches to the token, shown
 * once, and the repository setup. The token lives only in this component's `created` signal and is
 * cleared whenever the dialog opens or closes, however it closes.
 */
export default function NewKeyDialog(props: {
    slug: string;
    /** The project's branch keys, offered as checkboxes. */
    branches: readonly string[];
    /** Receives the function that opens the dialog, once, for the section's button. */
    bindOpen: (open: () => void) => void;
    /** Called once a key is created, so the list revalidates. */
    onDone: () => void;
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('NewKeyDialog needs the StepUp provider');
    }

    let dialog!: HTMLDialogElement;
    const titleId = `key-new-title-${createUniqueId()}`;
    const [name, setName] = createSignal('');
    const [scope, setScope] = createSignal<ApiKeyScope>('draft');
    const [chosen, setChosen] = createSignal<string[]>([]);
    const [days, setDays] = createSignal(String(DEFAULT_DAYS));
    const [created, setCreated] = createSignal<ApiKeyCreated>();
    const [problem, setProblem] = createSignal<string>();
    const [stale, setStale] = createSignal(false);

    // Answers true rather than the key, so the token is held by `created` alone
    const create = createRequest((body: Parameters<typeof createKey>[1]) =>
        stepUp
            .withElevation(() => createKey(props.slug, body))
            .then((result) => {
                setCreated(result);
                return true;
            }),
    );
    // Cancelling the step-up leaves the form as it was, with no error
    const error = () => {
        const cause = create.error();
        if (stale() || cause === undefined || isStepUpCancelled(cause)) {
            return undefined;
        }
        return releaseErrorMessage(cause);
    };

    function reset() {
        setName('');
        setScope('draft');
        setChosen([]);
        setDays(String(DEFAULT_DAYS));
        setCreated(undefined);
        setProblem(undefined);
        setStale(true);
        create.reset();
    }

    function open() {
        reset();
        toggleDialog(dialog, true);
    }
    untrack(() => props.bindOpen(open));

    function toggleBranch(key: string, on: boolean) {
        setChosen((now) =>
            on ? [...now, key] : now.filter((branch) => branch !== key),
        );
    }

    async function onSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (create.pending()) return;
        const trimmed = name().trim();
        const expiresInDays = Number(days());
        if (trimmed.length < 1 || trimmed.length > 64) {
            setProblem('The name takes 1 to 64 characters.');
            return;
        }
        if (
            !Number.isInteger(expiresInDays) ||
            expiresInDays < 1 ||
            expiresInDays > MAX_DAYS
        ) {
            setProblem(`The expiry takes 1 to ${MAX_DAYS} days.`);
            return;
        }
        setProblem(undefined);
        setStale(false);
        const result = await create.run({
            name: trimmed,
            scope: scope(),
            branches: chosen(),
            expiresInDays,
        });
        if (result) props.onDone();
    }

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog key-dialog new-key-dialog'}
            aria-labelledby={titleId}
            onClose={reset}
        >
            <Show
                when={created()}
                fallback={
                    <>
                        <h2 id={titleId}>New CI key</h2>
                        <form onSubmit={onSubmit}>
                            <label for={`${titleId}-name`}>Name</label>
                            <input
                                id={`${titleId}-name`}
                                type={'text'}
                                value={name()}
                                maxlength={64}
                                autocomplete={'off'}
                                required
                                disabled={create.pending()}
                                onInput={(e) => setName(e.currentTarget.value)}
                            />
                            <fieldset class={'key-scope'}>
                                <legend>Scope</legend>
                                <label>
                                    <input
                                        type={'radio'}
                                        name={`${titleId}-scope`}
                                        value={'draft'}
                                        checked={scope() === 'draft'}
                                        onChange={() => setScope('draft')}
                                    />
                                    Draft
                                </label>
                                <p class={'field-note'}>
                                    Sends drafts that a person publishes.
                                </p>
                                <label>
                                    <input
                                        type={'radio'}
                                        name={`${titleId}-scope`}
                                        value={'publish'}
                                        checked={scope() === 'publish'}
                                        onChange={() => setScope('publish')}
                                    />
                                    Publish
                                </label>
                                <p class={'field-note'}>
                                    Also publishes the drafts it sent itself.
                                </p>
                            </fieldset>
                            <fieldset class={'key-branches'}>
                                <legend>Branches</legend>
                                <For each={props.branches}>
                                    {(branch) => (
                                        <label>
                                            <input
                                                type={'checkbox'}
                                                checked={chosen().includes(
                                                    branch,
                                                )}
                                                onChange={(e) =>
                                                    toggleBranch(
                                                        branch,
                                                        e.currentTarget.checked,
                                                    )
                                                }
                                            />
                                            {branch}
                                        </label>
                                    )}
                                </For>
                                <p class={'field-note'}>
                                    None checked means every branch.
                                </p>
                            </fieldset>
                            <label for={`${titleId}-days`}>
                                Expires in (days)
                            </label>
                            <input
                                id={`${titleId}-days`}
                                type={'number'}
                                value={days()}
                                min={1}
                                max={MAX_DAYS}
                                step={1}
                                required
                                disabled={create.pending()}
                                onInput={(e) => setDays(e.currentTarget.value)}
                            />
                            <p class={'confirm-dialog-error'} role={'alert'}>
                                {problem() ?? error()}
                            </p>
                            <div class={'confirm-dialog-actions'}>
                                <button
                                    type={'button'}
                                    onClick={() => toggleDialog(dialog, false)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type={'submit'}
                                    disabled={create.pending()}
                                >
                                    Create key
                                </button>
                            </div>
                        </form>
                    </>
                }
            >
                {(result) => (
                    <>
                        <h2
                            id={titleId}
                        >{`Key ${result().key.name} created`}</h2>
                        <p class={'field-note'}>
                            This token is shown only this once. Copy it into the
                            repository's secret now.
                        </p>
                        <div class={'setup-line'}>
                            <input
                                type={'text'}
                                readonly
                                aria-label={'CI key token'}
                                value={result().token}
                            />
                            <CopyButton
                                text={result().token}
                                label={'Copy token'}
                            />
                        </div>
                        <KeySetupBlock setup={result().setup} />
                        <div class={'confirm-dialog-actions'}>
                            <button
                                type={'button'}
                                onClick={() => toggleDialog(dialog, false)}
                            >
                                Done
                            </button>
                        </div>
                    </>
                )}
            </Show>
        </dialog>
    );
}
