import { createRequest } from '@sedaia/api/solid';
import { createSignal, createUniqueId, Show } from 'solid-js';
import { createBuild } from '~/api';
import {
    buildCreateBody,
    buildFileName,
    type BuildForm,
} from '~/lib/releases/editor';
import type { ReleaseResponse } from '~/types';
import BuildFields from './BuildFields';
import { RefusalMessage } from './BuildFile';

/**
 * A build not yet added: its key (multi-build projects), label, notes and file name, which follows
 * the project's template as the key is typed until it's edited by hand. **Add build** creates it,
 * after which its own row takes the file.
 */
export default function NewBuildRow(props: {
    releaseId: string;
    multiBuild: boolean;
    fileNameTemplate: string | null;
    /** The release's branch prefix and version, for the template. */
    prefix: string;
    version: string;
    /** Called with the release once the build is added. */
    onRelease: (release: ReleaseResponse) => void;
    /** Closes the row; left out when the row can't be closed (a single-build release's one build). */
    onCancel?: () => void;
}) {
    const formId = `build-new-${createUniqueId()}`;
    const [form, setForm] = createSignal<BuildForm>({
        buildKey: '',
        label: '',
        notes: '',
        fileName: '',
    });
    // Whether the file name was typed, after which the template stops filling it
    const [named, setNamed] = createSignal(false);
    const values = (): BuildForm => {
        const current = form();
        if (named()) return current;
        return {
            ...current,
            fileName: buildFileName(props.fileNameTemplate, {
                prefix: props.prefix,
                version: props.version,
                build: props.multiBuild ? current.buildKey : '',
            }),
        };
    };
    function set(field: keyof BuildForm, value: string) {
        if (field === 'fileName') setNamed(true);
        setForm((current) => ({ ...current, [field]: value }));
    }

    const add = createRequest((body: BuildForm) =>
        createBuild(props.releaseId, buildCreateBody(body, props.multiBuild)),
    );
    const inputs: (HTMLInputElement | HTMLTextAreaElement)[] = [];

    async function submit() {
        if (add.pending()) return;
        const invalid = inputs.find(
            (el) => el.isConnected && !el.checkValidity(),
        );
        if (invalid) {
            invalid.reportValidity();
            return;
        }
        const release = await add.run(values());
        if (release) props.onRelease(release);
    }

    return (
        <li class={'build-row new-build'}>
            <div class={'build-row-header'}>
                <h3>New build</h3>
            </div>
            <BuildFields
                form={formId}
                values={values()}
                onInput={set}
                onEnter={() => void submit()}
                multiBuild={props.multiBuild}
                locked={false}
                disabled={add.pending()}
                inputRef={(el) => inputs.push(el)}
            />
            <p class={'field-note'}>
                The file is uploaded once the build is added.
            </p>
            <Show when={add.error()}>
                {(cause) => <RefusalMessage error={cause()} />}
            </Show>
            <div class={'build-actions'}>
                <button
                    type={'button'}
                    class={'button'}
                    disabled={add.pending()}
                    aria-busy={add.pending() ? 'true' : undefined}
                    onClick={() => void submit()}
                >
                    Add build
                </button>
                <Show when={props.onCancel !== undefined}>
                    <button
                        type={'button'}
                        class={'button cancel'}
                        disabled={add.pending()}
                        onClick={() => props.onCancel?.()}
                    >
                        Cancel
                    </button>
                </Show>
            </div>
        </li>
    );
}
