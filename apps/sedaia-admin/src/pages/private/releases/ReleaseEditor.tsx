import { Title } from '@solidjs/meta';
import {
    revalidate,
    useBeforeLeave,
    useNavigate,
    type BeforeLeaveEventArgs,
    type RouteSectionProps,
} from '@solidjs/router';
import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import { ApiError } from '@sedaia/api';
import { createRequest } from '@sedaia/api/solid';
import {
    createEffect,
    createMemo,
    createSignal,
    Show,
    untrack,
} from 'solid-js';
import {
    getRelease,
    listListings,
    listReleaseProjects,
    listReleases,
    releaseErrorMessage,
    unscheduleRelease,
} from '~/api';
import { now } from '~/lib/clock';
import { localDateTime } from '~/lib/dates';
import { toggleDialog } from '~/lib/dialog';
import { isHighestOnBranch, STATE_NAMES } from '~/lib/releases';
import {
    CHANGELOG_MAX_BYTES,
    createReleaseSave,
    markdownBytes,
    NOTES_MAX_BYTES,
    releaseChanges,
    sameLabels,
    sameListingVersions,
    savedListingVersions,
    versionEditable,
    type ReleaseForm,
} from '~/lib/releases/editor';
import { createEditable } from '~/lib/renders/editor';
import { requestError } from '~/lib/request';
import { paths } from '~/router';
import type {
    ReleaseBuild,
    ReleaseListingDetail,
    ReleaseProjectResponse,
    ReleaseRequires,
    ReleaseResponse,
    ReleaseSummary,
} from '~/types';
import UnsavedWarningDialog from '~/components/renders/editor/UnsavedWarningDialog';
import PublishReleaseDialog from '~/components/releases/list/PublishReleaseDialog';
import BuildsFieldset from '~/components/releases/editor/BuildsFieldset';
import MarkdownEditor from '~/components/releases/editor/MarkdownEditor';
import ReleaseDetailsFieldset from '~/components/releases/editor/ReleaseDetailsFieldset';
import StatusLabelsFieldset from '~/components/releases/editor/StatusLabelsFieldset';
import UnscheduleReleaseDialog from '~/components/releases/editor/UnscheduleReleaseDialog';

/** The 404 the page error shows as not found, as the API answers an unknown id or slug. */
function notFound(what: string): ApiError {
    return new ApiError(`Could not load the ${what}`, 404, {
        code: 'not_found',
        message: `No ${what} has that ${what === 'project' ? 'slug' : 'id'}.`,
    });
}

/**
 * The release editor. /:project/edit/:id edits that release; /:project/create, which has no id,
 * starts a new draft with the same layout. Details, changelog, notes and status labels are saved
 * with Save, which never publishes: a draft is published from the publish dialog, which takes the
 * date and Latest. The branch and version lock once it's published or scheduled, and a release
 * scheduled for deletion opens read-only, as does every release for someone who doesn't manage
 * the project, which hides all its write controls. Builds are saved, uploaded and published row by row,
 * apart from Save.
 */
export default function ReleaseEditorPage(props: RouteSectionProps) {
    const slug = () => props.params.project!;
    const projects = createMemo(() => listReleaseProjects());
    const project = createMemo(() => {
        const found = projects().find((p) => p.slug === slug());
        if (!found) throw notFound('project');
        return found;
    });
    // The project's releases: the taken-version check, label holders and Latest's default
    const releases = createMemo(() => listReleases(slug()));
    // The listings with versions set on each release get an input in the editor
    const listings = createMemo(() =>
        project().listings.length > 0 ? listListings(slug()) : [],
    );

    return (
        <Show
            when={props.params.id}
            fallback={
                <Show
                    when={project().canManage}
                    fallback={
                        <article class={'page page-form page-form-wide'}>
                            <Title>{`New Release - ${project().name} - Sedaia Admin`}</Title>
                            <p class={'field-note'} role={'status'}>
                                {`You don't manage ${project().name}, so you can't create releases for it.`}
                            </p>
                            <a
                                href={String(
                                    paths.dashboard.releases(slug())(),
                                )}
                                class={'button cancel'}
                            >
                                Back
                            </a>
                        </article>
                    }
                >
                    <ReleaseEditor
                        project={project()}
                        releases={releases()}
                        listings={listings()}
                    />
                </Show>
            }
        >
            {(id) => (
                <EditRelease
                    id={id()}
                    project={project()}
                    releases={releases()}
                    listings={listings()}
                />
            )}
        </Show>
    );
}

/** The editor for one saved release, which it loads (the route's preload has usually started it). */
function EditRelease(props: {
    id: string;
    project: ReleaseProjectResponse;
    releases: ReleaseSummary[];
    listings: ReleaseListingDetail[];
}) {
    // Refetches when the id in the path changes
    const release = createMemo(() => getRelease(props.id));
    // A release of another project reads as not found, rather than editing it under this one
    const checked = createMemo(() => {
        const found = release();
        if (found.projectSlug !== props.project.slug) throw notFound('release');
        return found;
    });
    return (
        <ReleaseEditor
            project={props.project}
            releases={props.releases}
            listings={props.listings}
            release={checked()}
        />
    );
}

/**
 * The editor's layout and form.
 *
 * @param props.release The release being edited, or none for a new one.
 */
function ReleaseEditor(props: {
    project: ReleaseProjectResponse;
    releases: ReleaseSummary[];
    listings: ReleaseListingDetail[];
    release?: ReleaseResponse;
}) {
    const creating = () => props.release === undefined;
    const state = () => props.release?.state;
    // A release scheduled for deletion can't change until it's restored, which the list does
    const deleted = () => state() === 'deleting';
    // Writing is for the project's managers; everyone else sees the release read-only
    const manager = () => props.project.canManage;
    const readOnly = () => deleted() || !manager();
    const restorable = () =>
        deleted() && Date.parse(props.release!.deleteAfter!) > now();

    // The form's values; each starts from the loaded release and resets when it reloads,
    // including the refetch after a save, so "modified" always means "differs from what's saved"
    // A new release starts on the project's first branch
    const firstBranch = untrack(() => props.project.branches[0]?.key ?? '');
    const branchKey = createEditable(() => props.release?.branchKey, {
        empty: firstBranch,
    });
    const version = createEditable(() => props.release?.version);
    // Optional texts start from '' on a saved release, so they can be reset to empty
    const saved = (value: (r: ReleaseResponse) => string | null) => () =>
        props.release === undefined ? undefined : (value(props.release) ?? '');
    const productName = createEditable(saved((r) => r.productName));
    const requiresVersion = createEditable(saved((r) => r.requiresVersion));
    const requiresBasis = createEditable<ReleaseRequires['basis']>(
        () =>
            props.release === undefined
                ? undefined
                : (props.release.requiresVersionBasis ?? 'stated'),
        { empty: 'stated' },
    );
    const license = createEditable(saved((r) => r.license));
    const changelog = createEditable(() => props.release?.changelog);
    const notes = createEditable(() => props.release?.notes);
    // One typed version per listing with versions set on each release; those of switched-off
    // listings aren't held, since they're ignored and never sent
    const listingVersions = createEditable<Record<string, string>>(
        () =>
            props.release === undefined
                ? undefined
                : savedListingVersions(props.release, props.listings),
        { empty: {}, equals: sameListingVersions },
    );
    const labels = createEditable<ReleaseStatusLabel[]>(
        () => props.release?.labels,
        { empty: [], equals: sameLabels },
    );

    const branch = () =>
        props.project.branches.find((b) => b.key === branchKey.value()) ??
        props.project.branches[0];
    const form = (): ReleaseForm => ({
        branchKey: branchKey.value(),
        version: version.value(),
        productName: productName.value(),
        requiresVersion: requiresVersion.value(),
        requiresBasis: requiresBasis.value(),
        license: license.value(),
        changelog: changelog.value(),
        notes: notes.value(),
        listingVersions: listingVersions.value(),
    });

    // Whether a save would change the release, compared as the API stores it, or for a new one,
    // whether the form has anything in it. Publishing sends only the saved release and its
    // refetch resets the form, so it waits until these are saved
    const unsaved = createMemo(() => {
        const release = props.release;
        if (release === undefined) {
            return [
                version,
                productName,
                requiresVersion,
                license,
                changelog,
                notes,
                listingVersions,
            ].some((field) => field.changed());
        }
        if (
            Object.keys(
                releaseChanges(
                    release,
                    form(),
                    branch().prefix,
                    props.listings,
                ),
            ).length > 0
        ) {
            return true;
        }
        return release.state !== 'draft' && labels.modified();
    });
    const overLimit = () =>
        markdownBytes(changelog.value()) > CHANGELOG_MAX_BYTES ||
        markdownBytes(notes.value()) > NOTES_MAX_BYTES;

    const save = createReleaseSave({
        project: () => props.project.slug,
        release: () => props.release,
        listings: () => props.listings,
    });
    const saveError = requestError(save.request, releaseErrorMessage);
    const saveDisabled = () =>
        save.request.pending() || readOnly() || overLimit();

    const navigate = useNavigate();
    let formElement!: HTMLFormElement;
    // Leaving with unsaved changes asks first, in the app and when the tab closes or reloads.
    // A release being deleted can't be saved, so there's nothing to warn about losing
    const warnOnLeave = () => unsaved() && !readOnly();
    let unsavedDialog!: HTMLDialogElement;
    // The navigation the unsaved changes dialog is holding back
    let blockedLeave: BeforeLeaveEventArgs | undefined;
    // Set while leaving right after a save, before its refetch clears the changes
    let leavingSaved = false;

    useBeforeLeave((e) => {
        if (leavingSaved || e.defaultPrevented || !warnOnLeave()) return;
        e.preventDefault();
        blockedLeave = e;
        toggleDialog(unsavedDialog, true);
    });

    // The browser's own prompt, listened for only while there's something to lose
    createEffect(
        () => warnOnLeave(),
        (changed) => {
            if (!changed) return;
            const warn = (e: BeforeUnloadEvent) => {
                e.preventDefault();
            };
            window.addEventListener('beforeunload', warn);
            return () => window.removeEventListener('beforeunload', warn);
        },
    );

    /** Refreshes the release, the project's list and the projects page after a change. */
    function refresh(id: string) {
        revalidate([
            getRelease.keyFor(id),
            listReleases.keyFor(props.project.slug),
            listReleaseProjects.key,
        ]);
    }

    // The builds as the last build write answered them. Build writes don't change the release's
    // `updatedAt`, so only the builds are taken from their answer, and the release is refetched
    // only when that wouldn't reset unsaved fields; the next save's refetch catches it up
    const [builds, setBuilds] = createSignal<readonly ReleaseBuild[]>(
        () => props.release?.builds ?? [],
    );
    function buildsAnswered(release: ReleaseResponse) {
        setBuilds(release.builds);
        const keys = [
            listReleases.keyFor(props.project.slug),
            listReleaseProjects.key,
        ];
        if (!unsaved()) keys.push(getRelease.keyFor(release.id));
        revalidate(keys);
    }

    /**
     * Saves the form and refreshes what it changed. A refused save (such as someone else's
     * change since this one loaded) answers `undefined`, leaving its message in `saveError`.
     */
    async function saveForm(): Promise<ReleaseResponse | undefined> {
        const result = await save.request.run(
            form(),
            labels.value(),
            branch().prefix,
        );
        if (!result) return undefined;
        refresh(result.id);
        return result;
    }

    /** Navigates right after a save, past the leave guard, which would still see the changes. */
    function leaveSaved(go: () => void) {
        leavingSaved = true;
        try {
            go();
        } finally {
            leavingSaved = false;
        }
    }

    const listPath = () => paths.dashboard.releases(props.project.slug)();

    /**
     * Saves the form. "Save & Exit" then returns to the release list; "Save" stays, and the
     * refetched release carries the new `updatedAt` for the next save. A new release's "Save"
     * moves on to its edit page. A refused save stays on the form with its message.
     *
     * @param e The submit event; its submitter says which button was used.
     */
    async function submitChanges(e: SubmitEvent) {
        e.preventDefault();
        if (saveDisabled()) return;
        const exit =
            (e.submitter as HTMLButtonElement | null)?.value === 'exit';
        const wasCreating = creating();
        // Where to go, read before the save: the handler isn't a tracked scope
        const list = listPath();
        const editPath = paths.dashboard.releases(props.project.slug).edit;

        const result = await saveForm();
        if (!result) return;
        if (exit) leaveSaved(() => navigate(list));
        else if (wasCreating) {
            leaveSaved(() =>
                navigate(editPath(result.id)(), { replace: true }),
            );
        }
    }

    /** Closes the unsaved changes dialog, staying on the editor. */
    function stay() {
        blockedLeave = undefined;
        toggleDialog(unsavedDialog, false);
    }

    /** Leaves where the held-back navigation was going, dropping the changes. */
    function discardAndLeave() {
        const leave = blockedLeave;
        stay();
        leave?.retry(true);
    }

    /**
     * Saves, then leaves where the held-back navigation was going. A field the browser rejects
     * closes the dialog to show it; a refused save keeps the dialog open with its message.
     */
    async function saveAndLeave() {
        const leave = blockedLeave;
        if (!formElement.checkValidity()) {
            stay();
            formElement.reportValidity();
            return;
        }
        if (!(await saveForm())) return;
        stay();
        leave?.retry(true);
    }

    // Publishing a draft: the list's dialog, which takes the date and Latest
    let openPublish = () => {};
    const highest = () =>
        props.release !== undefined &&
        isHighestOnBranch(props.release, props.releases);

    // Unscheduling a scheduled release, after a confirmation
    let unscheduleDialog!: HTMLDialogElement;
    const unschedule = createRequest((release: ReleaseResponse) =>
        unscheduleRelease(release.id, release.updatedAt),
    );
    const unscheduleError = requestError(unschedule, releaseErrorMessage);
    function openUnschedule() {
        unschedule.reset();
        toggleDialog(unscheduleDialog, true);
    }
    async function confirmUnschedule() {
        const release = props.release;
        if (release === undefined) return;
        const done = await unschedule.run(release);
        if (!done) return;
        toggleDialog(unscheduleDialog, false);
        refresh(done.id);
    }

    const heading = () => props.release?.displayVersion ?? 'New Release';

    return (
        <article class={'page page-form page-form-wide'}>
            <Title>
                {`${creating() ? 'New Release' : `Edit ${heading()}`} - ${props.project.name} - Sedaia Admin`}
            </Title>

            <header class={'page-header editor-header'}>
                <hgroup>
                    <p>{props.project.name}</p>
                    <h1>{heading()}</h1>
                    <Show when={props.release?.createdByApiKey}>
                        {(key) => (
                            <p class={'ci-source'}>
                                {`Sent by CI key ${key().name}`}
                            </p>
                        )}
                    </Show>
                </hgroup>
                <Show when={state()}>
                    {(current) => (
                        <span class={'release-state'} data-state={current()}>
                            {STATE_NAMES[current()]}
                        </span>
                    )}
                </Show>
            </header>

            <form
                id={'release-form'}
                ref={(el) => (formElement = el)}
                class={'render-form release-form'}
                // Nothing here is personal data, so keep browser autofill out of it
                autocomplete={'off'}
                onSubmit={submitChanges}
            >
                <div class={'form-panels'}>
                    <ReleaseDetailsFieldset
                        project={props.project}
                        releaseId={props.release?.id}
                        releases={props.releases}
                        branchKey={branchKey}
                        version={version}
                        productName={productName}
                        requiresVersion={requiresVersion}
                        requiresBasis={requiresBasis}
                        license={license}
                        listings={props.listings}
                        listingVersions={listingVersions}
                        versionLocked={!versionEditable(state())}
                        readOnly={readOnly()}
                    />

                    <StatusLabelsFieldset
                        release={{
                            id: props.release?.id ?? '',
                            branchKey: branchKey.value(),
                            state: state(),
                        }}
                        labels={labels.value()}
                        saved={props.release?.labels ?? []}
                        releases={props.releases}
                        onChange={labels.set}
                        readOnly={readOnly()}
                    />
                </div>

                <BuildsFieldset
                    project={props.project}
                    release={props.release}
                    builds={builds()}
                    onRelease={buildsAnswered}
                    readOnly={!manager()}
                />

                <MarkdownEditor
                    id={'release-changelog'}
                    legend={'Changelog'}
                    field={changelog}
                    maxBytes={CHANGELOG_MAX_BYTES}
                    presets={props.project.changelogPresets}
                    readOnly={readOnly()}
                />

                <MarkdownEditor
                    id={'release-notes'}
                    legend={'Notes'}
                    field={notes}
                    maxBytes={NOTES_MAX_BYTES}
                    placeholder={'Known issues, install steps, anything else'}
                    readOnly={readOnly()}
                />

                <Show when={saveError()}>
                    {(message) => (
                        <p class={'form-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>

                <div class={'form-actions'}>
                    <div class={'form-notes'}>
                        <Show
                            when={readOnly()}
                            fallback={
                                <>
                                    {/* Kept in place so screen readers hear it change */}
                                    <p class={'unsaved-note'} role={'status'}>
                                        {unsaved() ? 'Not saved' : ''}
                                    </p>
                                    <p
                                        id={'publish-note'}
                                        class={'publish-note'}
                                    >
                                        {publishNote(props.release, unsaved())}
                                    </p>
                                </>
                            }
                        >
                            <Show
                                when={manager()}
                                fallback={
                                    <p
                                        id={'publish-note'}
                                        class={'publish-note'}
                                        role={'status'}
                                    >
                                        {
                                            "You don't manage this project, so this release is read-only."
                                        }
                                    </p>
                                }
                            >
                                <p
                                    id={'publish-note'}
                                    class={'publish-note'}
                                    data-deleted
                                >
                                    {restorable()
                                        ? `Release is scheduled for deletion on ${localDateTime(props.release?.deleteAfter ?? '')}; restore it from the list to edit it`
                                        : `Release was deleted on ${localDateTime(props.release?.deleteAfter ?? '')}; Saving disabled`}
                                </p>
                            </Show>
                        </Show>
                    </div>

                    <Show when={manager() && state() === 'draft'}>
                        <button
                            type={'button'}
                            class={'button publish'}
                            // Publishing sends the saved release, so unsaved changes would be
                            // left out, then cleared when it reloads
                            disabled={unsaved() || save.request.pending()}
                            aria-describedby={'publish-note'}
                            onClick={() => openPublish()}
                        >
                            Publish
                        </button>
                    </Show>
                    <Show when={manager() && state() === 'scheduled'}>
                        <button
                            type={'button'}
                            class={'button publish'}
                            disabled={
                                unsaved() ||
                                save.request.pending() ||
                                unschedule.pending()
                            }
                            aria-describedby={'publish-note'}
                            onClick={openUnschedule}
                        >
                            Unschedule
                        </button>
                    </Show>
                    <Show when={manager()}>
                        <SaveButton
                            disabled={saveDisabled()}
                            busy={save.request.pending()}
                        />
                        <SaveButton
                            exit={true}
                            disabled={saveDisabled()}
                            busy={save.request.pending()}
                        />
                    </Show>
                    <a href={String(listPath())} class={'button cancel'}>
                        {manager() ? 'Cancel' : 'Back'}
                    </a>
                </div>
            </form>

            <Show when={manager() && props.release}>
                {(release) => (
                    <>
                        <PublishReleaseDialog
                            release={release()}
                            highest={highest()}
                            bindOpen={(open) => (openPublish = open)}
                            onDone={() => refresh(release().id)}
                        />
                        <UnscheduleReleaseDialog
                            displayVersion={release().displayVersion}
                            publishDate={release().publishDate ?? ''}
                            dialogRef={(el) => (unscheduleDialog = el)}
                            pending={unschedule.pending()}
                            error={unscheduleError()}
                            onCancel={() =>
                                toggleDialog(unscheduleDialog, false)
                            }
                            onConfirm={() => void confirmUnschedule()}
                        />
                    </>
                )}
            </Show>

            <UnsavedWarningDialog
                dialogRef={(el) => (unsavedDialog = el)}
                pending={save.request.pending()}
                canSave={!overLimit()}
                error={saveError()}
                onSave={() => void saveAndLeave()}
                onDiscard={discardAndLeave}
                onCancel={stay}
            />
        </article>
    );
}

/** What the publish button would do, or where the release stands, under the unsaved note. */
function publishNote(
    release: ReleaseResponse | undefined,
    unsaved: boolean,
): string {
    if (release === undefined) {
        return 'Save the draft first; it can be published once its builds are uploaded.';
    }
    switch (release.state) {
        case 'draft':
            return unsaved
                ? 'Save before publishing.'
                : 'Publishing takes the date and Latest, and copies its builds to the CDN.';
        case 'scheduled':
            return unsaved
                ? 'Save before unscheduling.'
                : `Goes public on ${release.publishDate}.`;
        case 'published':
        case 'hidden':
            return release.undated
                ? 'Published, without a known date.'
                : `Published on ${release.publishDate}${release.hidden ? ', hidden from the catalog' : ''}.`;
        case 'deleting':
            return '';
    }
}

function SaveButton(props: {
    exit?: boolean;
    disabled?: boolean;
    /** Whether a save is running, which shows a busy cursor rather than a refusal. */
    busy?: boolean;
}) {
    return (
        <button
            type={'submit'}
            class={'button'}
            value={props.exit ? 'exit' : undefined}
            disabled={props.disabled}
            aria-busy={props.busy ? 'true' : undefined}
        >
            {props.exit ? 'Save & Exit' : 'Save'}
        </button>
    );
}
