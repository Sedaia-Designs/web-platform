import { For } from 'solid-js';
import type { ApiKeySetup } from '~/types';
import CopyButton from './CopyButton';

/**
 * What a repository needs to publish with a key: the Actions secret to create, the variables to
 * set and a manifest template to start from, each with its own Copy button. It never holds the
 * token, so the same block serves a new key and a key's Setup dialog.
 */
export default function KeySetupBlock(props: { setup: ApiKeySetup }) {
    const manifest = () => JSON.stringify(props.setup.manifest, null, 2);

    return (
        <div class={'key-setup'}>
            <h3>Repository setup</h3>
            <section>
                <h4>Secret</h4>
                <p class={'field-note'}>
                    In the repository's Forgejo Actions settings, add a secret
                    with this name and the key's token as its value.
                </p>
                <div class={'setup-line'}>
                    <code>{props.setup.secret.name}</code>
                    <CopyButton
                        text={props.setup.secret.name}
                        label={'Copy secret name'}
                    />
                </div>
            </section>
            <section>
                <h4>Variables</h4>
                <ul class={'setup-lines'}>
                    <For each={Object.entries(props.setup.variables)}>
                        {(entry) => (
                            <li class={'setup-line'}>
                                <code>{`${entry[0]} = ${entry[1]}`}</code>
                                <CopyButton
                                    text={entry[1]}
                                    label={`Copy ${entry[0]} value`}
                                />
                            </li>
                        )}
                    </For>
                </ul>
            </section>
            <section>
                <h4>Manifest template</h4>
                <p class={'field-note'}>
                    A starting point for the workflow's release manifest; fill
                    in the version, changelog and each build's size, type and
                    SHA-256.
                </p>
                <pre class={'setup-manifest'}>{manifest()}</pre>
                <CopyButton
                    text={manifest()}
                    label={'Copy manifest template'}
                />
            </section>
        </div>
    );
}
