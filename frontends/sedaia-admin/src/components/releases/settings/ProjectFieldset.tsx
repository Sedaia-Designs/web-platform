import { Checkbox } from '@sedaia/ui/solid';
import { createEffect, Show } from 'solid-js';
import {
    CDN_PREFIX_PATTERN,
    GIT_TAG_PATTERN,
    PREVIEW_VERSION,
    REPOSITORY_URL_PATTERN,
    settingsPreview,
    SLUG_PATTERN,
    type ProjectForm,
} from '~/lib/releases/settings';
import type { ReleaseProjectResponse } from '~/types';

/**
 * A project's settings beside its branches: name, slug, CDN folder, target software, repository,
 * git tag format and file name template (each with a live preview for the first branch), and the
 * multi-build and version folder switches. The slug, CDN folder and version folders lock once the
 * project has a published release.
 */
export default function ProjectFieldset(props: {
    form: ProjectForm;
    onChange: (patch: Partial<ProjectForm>) => void;
    /** Whether a release has been published or scheduled, which locks the download paths. */
    locked: boolean;
    /** The other projects, whose slugs and CDN folders this one can't take. */
    others: readonly ReleaseProjectResponse[];
}) {
    const preview = () => settingsPreview(props.form);
    let slugInput!: HTMLInputElement;
    let cdnInput!: HTMLInputElement;

    // The browser holds the submit back and shows the message, as for any invalid field
    createEffect(
        () =>
            props.others.some((p) => p.slug === props.form.slug.trim())
                ? 'Another project has this slug.'
                : '',
        (message) => slugInput.setCustomValidity(message),
    );
    createEffect(
        () =>
            props.others.some(
                (p) => p.cdnPrefix === props.form.cdnPrefix.trim(),
            )
                ? 'Another project uses this CDN folder.'
                : '',
        (message) => cdnInput.setCustomValidity(message),
    );

    return (
        <fieldset class={'details project-details'}>
            <legend>Project</legend>

            <label for={'project-name'}>Name:</label>
            <input
                id={'project-name'}
                type={'text'}
                required
                maxlength={200}
                value={props.form.name}
                onInput={(e) => props.onChange({ name: e.currentTarget.value })}
            />

            <label for={'project-slug'}>Slug:</label>
            <input
                ref={(el) => (slugInput = el)}
                id={'project-slug'}
                type={'text'}
                spellcheck={'false'}
                required
                maxlength={64}
                pattern={SLUG_PATTERN}
                title={'Lowercase letters, digits and single hyphens'}
                disabled={props.locked}
                value={props.form.slug}
                onInput={(e) => props.onChange({ slug: e.currentTarget.value })}
            />

            <label for={'project-cdn'}>CDN folder:</label>
            <div class={'project-cdn-field'}>
                <span class={'version-prefix'} aria-hidden={'true'}>
                    downloads/
                </span>
                <input
                    ref={(el) => (cdnInput = el)}
                    id={'project-cdn'}
                    type={'text'}
                    spellcheck={'false'}
                    required
                    maxlength={255}
                    pattern={CDN_PREFIX_PATTERN}
                    title={
                        'Lowercase folder names ending in "/", e.g. blender/sakura-character-rig/'
                    }
                    placeholder={'blender/sakura-character-rig/'}
                    disabled={props.locked}
                    value={props.form.cdnPrefix}
                    onInput={(e) =>
                        props.onChange({ cdnPrefix: e.currentTarget.value })
                    }
                />
            </div>

            <label for={'project-software'}>Target software:</label>
            <input
                id={'project-software'}
                type={'text'}
                maxlength={100}
                placeholder={'Blender'}
                value={props.form.targetSoftware}
                onInput={(e) =>
                    props.onChange({ targetSoftware: e.currentTarget.value })
                }
            />

            <label for={'project-repository'}>Repository:</label>
            <input
                id={'project-repository'}
                type={'url'}
                maxlength={500}
                pattern={REPOSITORY_URL_PATTERN}
                title={'An https:// URL'}
                placeholder={'https://github.com/…'}
                value={props.form.repositoryUrl}
                onInput={(e) =>
                    props.onChange({ repositoryUrl: e.currentTarget.value })
                }
            />

            <label for={'project-git-tag'}>Git tag format:</label>
            <div class={'previewed-field'}>
                <input
                    id={'project-git-tag'}
                    type={'text'}
                    spellcheck={'false'}
                    required
                    maxlength={100}
                    pattern={GIT_TAG_PATTERN}
                    title={'Must contain {version}, and no spaces'}
                    aria-describedby={'project-git-tag-preview'}
                    value={props.form.gitTagFormat}
                    onInput={(e) =>
                        props.onChange({ gitTagFormat: e.currentTarget.value })
                    }
                />
                <p id={'project-git-tag-preview'} class={'field-note'}>
                    {'{version}, {prefix} and {branch} are filled in; '}
                    {PREVIEW_VERSION} gives{' '}
                    <code>{preview().gitTag || '–'}</code>
                </p>
            </div>

            <label for={'project-file-name'}>File name template:</label>
            <div class={'previewed-field'}>
                <input
                    id={'project-file-name'}
                    type={'text'}
                    spellcheck={'false'}
                    maxlength={200}
                    aria-describedby={'project-file-name-preview'}
                    placeholder={'SACR.{prefix}{version}_{build}.blend'}
                    value={props.form.fileNameTemplate}
                    onInput={(e) =>
                        props.onChange({
                            fileNameTemplate: e.currentTarget.value,
                        })
                    }
                />
                <p id={'project-file-name-preview'} class={'field-note'}>
                    <Show
                        when={preview().fileName}
                        fallback={
                            'A suggestion for new builds; {build} is the build key.'
                        }
                    >
                        {(name) => (
                            <>
                                New builds suggest <code>{name()}</code>
                            </>
                        )}
                    </Show>
                </p>
            </div>

            <span class={'label'}>Builds:</span>
            <div class={'project-switches'}>
                <Checkbox
                    name={'multiBuild'}
                    checked={props.form.multiBuild}
                    onChange={(e) =>
                        props.onChange({ multiBuild: e.currentTarget.checked })
                    }
                >
                    Several builds per release
                </Checkbox>
                <Checkbox
                    name={'versionFolders'}
                    checked={props.form.versionFolders}
                    disabled={props.locked}
                    onChange={(e) =>
                        props.onChange({
                            versionFolders: e.currentTarget.checked,
                        })
                    }
                >
                    A folder per version on the CDN
                </Checkbox>
            </div>

            <Show when={props.locked}>
                <p class={'field-note span'}>
                    The slug, CDN folder and version folders are locked once a
                    release is published or scheduled, since they form download
                    URLs.
                </p>
            </Show>
        </fieldset>
    );
}
