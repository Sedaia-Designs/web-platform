import { createEffect, createMemo, For, Show } from 'solid-js';
import {
    displayMajor,
    gitTagUrl,
    listingVersionLabel,
    parseVersion,
    releaseGitTag,
    VERSION_MAX_LENGTH,
} from '~/lib/releases/editor';
import type { Editable } from '~/lib/renders/editor';
import type {
    ReleaseListingDetail,
    ReleaseProjectResponse,
    ReleaseRequires,
    ReleaseSummary,
} from '~/types';
import ResetButton from '~/components/renders/editor/ResetButton';

const BASES: readonly ReleaseRequires['basis'][] = [
    'stated',
    'current at release',
];

/**
 * The release editor's Details fieldset: branch and version, with the major and git tag following
 * the version as it's typed; what it requires of the project's target software; its license; and
 * a product name in place of the project's; and one optional version for each listing that has
 * versions set on each release. A version that doesn't parse, or that the branch
 * already has, holds the form back through the field's own validity.
 */
export default function ReleaseDetailsFieldset(props: {
    project: ReleaseProjectResponse;
    /** The release being edited, left out of the taken-version check; none for a new one. */
    releaseId?: string;
    /** The project's releases, for the taken-version check. */
    releases: readonly ReleaseSummary[];
    branchKey: Editable;
    version: Editable;
    productName: Editable;
    requiresVersion: Editable;
    requiresBasis: Editable<ReleaseRequires['basis']>;
    license: Editable;
    /** The project's listings; those with versions set on each release get an input. */
    listings: readonly ReleaseListingDetail[];
    /** The typed version of each listing, by listing id. */
    listingVersions: Editable<Record<string, string>>;
    /** Whether the branch and version are locked, once it's published or scheduled. */
    versionLocked: boolean;
    /** Whether nothing can change, as for a release being deleted. */
    readOnly: boolean;
}) {
    const branch = createMemo(
        () =>
            props.project.branches.find(
                (b) => b.key === props.branchKey.value(),
            ) ?? props.project.branches[0],
    );
    const parsed = createMemo(() =>
        parseVersion(props.version.value(), branch().prefix),
    );
    const taken = createMemo(() => {
        const result = parsed();
        if (!result.ok) return undefined;
        return props.releases.find(
            (r) =>
                r.id !== props.releaseId &&
                r.branchKey === branch().key &&
                r.version === result.version,
        );
    });
    // Why the version can't be saved; a locked version was saved as it is
    const problem = () => {
        if (props.versionLocked) return undefined;
        const result = parsed();
        if (!result.ok) return result.message;
        const other = taken();
        return other === undefined
            ? undefined
            : `${other.displayVersion} already exists on this branch.`;
    };
    // The major and tag follow the typed version once it has a number
    const typed = () => parsed().version;
    const tag = () =>
        /^[0-9]/.test(typed())
            ? releaseGitTag(props.project, branch(), typed())
            : '';
    const tagUrl = () => gitTagUrl(props.project.repositoryUrl, tag());
    const software = () => props.project.targetSoftware ?? 'Software';

    let versionInput!: HTMLInputElement;
    // The browser holds the submit back and shows the message, as for any invalid field
    createEffect(
        () => problem() ?? '',
        (message) => versionInput.setCustomValidity(message),
    );

    return (
        <fieldset class={'details release-details'} disabled={props.readOnly}>
            <legend>Details</legend>

            <label for={'release-branch'}>Branch:</label>
            <select
                id={'release-branch'}
                disabled={props.versionLocked}
                value={props.branchKey.value()}
                onChange={(e) => props.branchKey.set(e.currentTarget.value)}
            >
                <For each={props.project.branches}>
                    {(b) => (
                        <option value={b.key}>
                            {b.key} ({b.prefix})
                        </option>
                    )}
                </For>
            </select>

            <label for={'release-version'}>Version:</label>
            <div class={'version-field'}>
                <div class={'field'}>
                    <span class={'version-prefix'} aria-hidden={'true'}>
                        {branch().prefix}
                    </span>
                    <input
                        ref={(el) => (versionInput = el)}
                        id={'release-version'}
                        type={'text'}
                        autocomplete={'off'}
                        data-protonpass-ignore={'true'}
                        spellcheck={'false'}
                        required
                        maxlength={VERSION_MAX_LENGTH}
                        placeholder={'7.4.1'}
                        disabled={props.versionLocked}
                        aria-invalid={problem() ? 'true' : undefined}
                        aria-describedby={'release-version-derived'}
                        value={props.version.value()}
                        onInput={(e) =>
                            props.version.set(e.currentTarget.value)
                        }
                    />
                    <Show when={!props.versionLocked}>
                        <ResetButton
                            field={props.version}
                            for={'release-version'}
                            label={'Version'}
                        />
                    </Show>
                </div>
                <Show when={problem()}>
                    {(message) => (
                        <p class={'field-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>
                <dl id={'release-version-derived'} class={'version-derived'}>
                    <dt>Major</dt>
                    <dd>{displayMajor(branch().prefix, typed()) || '–'}</dd>
                    <dt>Git tag</dt>
                    <dd>
                        <Show when={tag()} fallback={'–'}>
                            <Show
                                when={tagUrl()}
                                fallback={<code>{tag()}</code>}
                            >
                                {(url) => (
                                    <a
                                        href={url()}
                                        target={'_blank'}
                                        rel={'noopener noreferrer'}
                                    >
                                        <code>{tag()}</code>
                                    </a>
                                )}
                            </Show>
                        </Show>
                    </dd>
                </dl>
                <Show when={props.versionLocked && !props.readOnly}>
                    <p class={'field-note'}>
                        The branch and version are locked once a release is
                        published or scheduled.
                    </p>
                </Show>
            </div>

            <label for={'release-requires'}>Requires {software()}:</label>
            <div class={'requires-field'}>
                <div class={'field'}>
                    <input
                        id={'release-requires'}
                        type={'text'}
                        autocomplete={'off'}
                        data-protonpass-ignore={'true'}
                        maxlength={32}
                        placeholder={'5.0'}
                        value={props.requiresVersion.value()}
                        onInput={(e) =>
                            props.requiresVersion.set(e.currentTarget.value)
                        }
                    />
                    <ResetButton
                        field={props.requiresVersion}
                        for={'release-requires'}
                        label={`Requires ${software()}`}
                    />
                </div>
                <select
                    aria-label={'Requirement basis'}
                    disabled={props.requiresVersion.value().trim() === ''}
                    value={props.requiresBasis.value()}
                    onChange={(e) =>
                        props.requiresBasis.set(
                            e.currentTarget.value as ReleaseRequires['basis'],
                        )
                    }
                >
                    <For each={BASES}>
                        {(basis) => (
                            <option value={basis}>
                                {basis === 'stated'
                                    ? 'Stated'
                                    : 'Current at release'}
                            </option>
                        )}
                    </For>
                </select>
            </div>

            <label for={'release-license'}>License:</label>
            <div class={'field'}>
                <input
                    id={'release-license'}
                    type={'text'}
                    autocomplete={'off'}
                    data-protonpass-ignore={'true'}
                    maxlength={200}
                    value={props.license.value()}
                    onInput={(e) => props.license.set(e.currentTarget.value)}
                />
                <ResetButton
                    field={props.license}
                    for={'release-license'}
                    label={'License'}
                />
            </div>

            <label for={'release-product-name'}>Product Name:</label>
            <div class={'field'}>
                <input
                    id={'release-product-name'}
                    type={'text'}
                    autocomplete={'off'}
                    data-protonpass-ignore={'true'}
                    maxlength={200}
                    placeholder={props.project.name}
                    aria-describedby={'release-product-name-note'}
                    value={props.productName.value()}
                    onInput={(e) =>
                        props.productName.set(e.currentTarget.value)
                    }
                />
                <ResetButton
                    field={props.productName}
                    for={'release-product-name'}
                    label={'Product Name'}
                />
            </div>
            <p id={'release-product-name-note'} class={'field-note span'}>
                Leave empty to use the project's name.
            </p>

            <For each={props.listings.filter((l) => l.perReleaseVersions)}>
                {(listing) => (
                    <>
                        <label for={`release-listing-${listing.id}`}>
                            {listingVersionLabel(listing)}:
                        </label>
                        <div class={'field'}>
                            <input
                                id={`release-listing-${listing.id}`}
                                type={'text'}
                                autocomplete={'off'}
                                data-protonpass-ignore={'true'}
                                spellcheck={'false'}
                                maxlength={64}
                                placeholder={
                                    listing.versionScheme === 'semver'
                                        ? '4.0.0-alpha.1'
                                        : undefined
                                }
                                value={
                                    props.listingVersions.value()[listing.id] ??
                                    ''
                                }
                                onInput={(e) =>
                                    props.listingVersions.set({
                                        ...props.listingVersions.value(),
                                        [listing.id]: e.currentTarget.value,
                                    })
                                }
                            />
                        </div>
                    </>
                )}
            </For>
        </fieldset>
    );
}
