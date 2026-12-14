import { createRequest } from '@sedaia/api/solid';
import { createUniqueId, Show, untrack } from 'solid-js';
import { getKeySetup, releaseErrorMessage } from '~/api';
import { toggleDialog } from '~/lib/dialog';
import { requestError } from '~/lib/request';
import type { ApiKeySummary } from '~/types';
import KeySetupBlock from './KeySetupBlock';

/** A key's repository setup, loaded when the dialog opens. It never has the token. */
export default function KeySetupDialog(props: {
    slug: string;
    apiKey: ApiKeySummary;
    /** Receives the function that opens the dialog, once, for the row's Setup button. */
    bindOpen: (open: () => void) => void;
}) {
    let dialog!: HTMLDialogElement;
    const titleId = `key-setup-title-${createUniqueId()}`;
    const load = createRequest(() => getKeySetup(props.slug, props.apiKey.id));
    const error = requestError(load, releaseErrorMessage);

    function open() {
        load.reset();
        toggleDialog(dialog, true);
        void load.run();
    }
    untrack(() => props.bindOpen(open));

    return (
        <dialog
            ref={(el) => (dialog = el)}
            class={'confirm-dialog key-dialog'}
            aria-labelledby={titleId}
            onClose={() => load.reset()}
        >
            <h2 id={titleId}>{`Setup for ${props.apiKey.name}`}</h2>
            <Show
                when={load.data()}
                fallback={
                    <Show
                        when={error()}
                        fallback={<p class={'field-note'}>Loading setup…</p>}
                    >
                        {(message) => (
                            <p class={'confirm-dialog-error'} role={'alert'}>
                                {message()}
                            </p>
                        )}
                    </Show>
                }
            >
                {(setup) => <KeySetupBlock setup={setup()} />}
            </Show>
            <div class={'confirm-dialog-actions'}>
                <button
                    type={'button'}
                    onClick={() => toggleDialog(dialog, false)}
                >
                    Close
                </button>
            </div>
        </dialog>
    );
}
