import { Title } from '@solidjs/meta';
import {
    revalidate,
    useNavigate,
    useBeforeLeave,
    type BeforeLeaveEventArgs,
    type RouteSectionProps,
} from '@solidjs/router';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import {
    createEffect,
    createMemo,
    createSignal,
    Show,
    useContext,
} from 'solid-js';
import { createRequest } from '@sedaia/api/solid';
import {
    getRender,
    getRenderFiles,
    listRenders,
    listRenderTags,
    publishRender,
    rescheduleRender,
    unscheduleRender,
} from '~/api';
import {
    publishDateProblem,
    sameTags,
    type PublishAction,
} from '~/lib/renders';
import { now, today } from '~/lib/clock';
import { canEditRenders } from '~/lib/dashboard';
import { localDateTime } from '~/lib/dates';
import {
    createEditable,
    createImagePicker,
    createRegenerate,
    createRenderSave,
} from '~/lib/renders/editor';
import { toggleDialog } from '~/lib/dialog';
import { requestError } from '~/lib/request';
import { SessionContext } from '~/lib/session';
import { paths } from '~/router';
import ProgressBar from '~/components/shared/ProgressBar';
import DetailsFieldset from '~/components/renders/editor/DetailsFieldset';
import ImagePreview from '~/components/renders/editor/ImagePreview';
import PublishButtons from '~/components/renders/editor/PublishButtons';
import PublishNote from '~/components/renders/editor/PublishNote';
import PublishingFieldset from '~/components/renders/editor/PublishingFieldset';
import PublishConfirmDialog from '~/components/renders/editor/PublishConfirmDialog';
import RenderMetadataDialog from '~/components/renders/editor/RenderMetadataDialog';
import UnsavedWarningDialog from '~/components/renders/editor/UnsavedWarningDialog';

/**
 * The render editor. /edit/:id edits that render; /create, which has no id, starts a new one with
 * the same layout. Until a render is published, its one image can be picked or dropped onto the
 * preview, changed, or reset. Picking it starts making its preview and thumbnail in the browser;
 * saving uploads all three, replacing what an earlier image left in staging. Every render needs a
 * preview and thumbnail, so a saved one, published or not, can have them made again from its saved
 * image, and the editor says when either is missing.
 */
export default function RenderEditorPage(props: RouteSectionProps) {
    const session = useContext(SessionContext);
    const canEdit = () => canEditRenders(session?.session().role);
    return (
        <Show
            when={props.params.id}
            fallback={
                <Show
                    when={canEdit()}
                    fallback={
                        <article class={'page page-form'}>
                            <Title>New Render - Sedaia Admin</Title>
                            <p class={'form-error'} role={'alert'}>
                                Only sudoers and root can create renders.
                            </p>
                        </article>
                    }
                >
                    <RenderEditor />
                </Show>
            }
        >
            {(id) => <EditRender id={id()} />}
        </Show>
    );
}

/** The editor for one saved render, which it loads (the route's preload has usually started it). */
function EditRender(props: { id: string }) {
    // Refetches when the id in the path changes
    const render = createMemo(() => getRender(props.id));
    return <RenderEditor render={render()} />;
}

/**
 * The editor's layout and form.
 *
 * @param props.render The render being edited, or none for a new one.
 */
function RenderEditor(props: { render?: RenderResponse }) {
    const session = useContext(SessionContext);
    // A user can open a render to look at it; the API refuses their changes too
    const canEdit = () => canEditRenders(session?.session().role);
    const creating = () => props.render === undefined;
    // Only suggestions: when they can't load, tags can still be typed, so the editor stays up
    const knownTags = createMemo(() =>
        listRenderTags().catch((): string[] => []),
    );
    const published = () => (props.render?.publishDate ?? null) !== null;
    // A scheduled render's schedule can change until its date comes. Once it's public, its date
    // is part of its path (/<year>/renders/<slug>/), so it's fixed
    const pendingSchedule = () =>
        published() && props.render!.publishDate! > today();
    // The form's values; each starts from the loaded render and resets when it reloads,
    // including the refetch after a save, so "modified" always means "differs from what's saved"
    const name = createEditable(() => props.render?.displayName);
    const description = createEditable(() => props.render?.description);
    const imageAlt = createEditable(() =>
        props.render === undefined ? undefined : (props.render.imageAlt ?? ''),
    );
    const tags = createEditable(() => props.render?.tags, {
        empty: [],
        equals: sameTags,
    });
    const mature = createEditable(() => props.render?.mature, {
        empty: false,
    });
    const hidden = createEditable(() => props.render?.hidden, {
        empty: false,
    });
    // Whether a save would change the render, or for a new one, whether the form has anything
    // in it. Publishing sends only the saved render and its refetch resets the form, so it waits
    // until these are saved
    const unsaved = () =>
        [name, description, imageAlt, tags, mature, hidden].some((field) =>
            field.changed(),
        );
    // Whether the publishing date field is in use, and its date; both reset when another render
    // loads. Neither is part of a save: only the Publish button publishes
    const [scheduled, setScheduled] = createSignal(() => published());
    const [publishDate, setPublishDate] = createSignal(
        () => props.render?.publishDate ?? '',
    );
    let publishDialog!: HTMLDialogElement;
    // What the confirmation is for, set as it opens
    const [publishAction, setPublishAction] =
        createSignal<PublishAction>('publish');
    const publish = createRequest(
        (
            render: RenderResponse,
            action: PublishAction,
            date: string | null,
        ) => {
            if (action === 'unschedule') {
                return unscheduleRender(render.id, render.updatedAt);
            }
            const change = { updatedAt: render.updatedAt, publishDate: date };
            return render.publishDate === null
                ? publishRender(render.id, change)
                : rescheduleRender(render.id, change);
        },
    );
    const publishError = requestError(publish);
    // Checked before the confirmation opens; the API checks the date against its own today too
    const [publishProblem, setPublishProblem] = createSignal<string>();

    // Deleted Render Protections
    const isDeleted = () => !!props.render?.deleteAfter;
    const restorable = () =>
        isDeleted() && Date.parse(props.render!.deleteAfter!) > now();
    // A new render is created with its image, so it can't be saved until one is picked
    const needsImage = () => creating() && picker.image() === undefined;
    const saveDisabled = () =>
        save.request.pending() || isDeleted() || !canEdit() || needsImage();

    // The image can change until the render is published, unless it's deleted or read-only
    const imageEditable = () => !published() && !isDeleted() && canEdit();
    // Picking or dropping an image, held still while a save is using it
    const picker = createImagePicker({
        render: () => props.render,
        enabled: () => imageEditable() && !save.request.pending(),
    });
    const save = createRenderSave({ render: () => props.render, picker });
    const saveError = requestError(save.request);
    // Making the saved image's preview and thumbnail again, then uploading them
    const regenerate = createRegenerate();
    const regenerateError = requestError(regenerate.request);

    const navigate = useNavigate();
    let form!: HTMLFormElement;
    // Leaving with unsaved changes or a picked image asks first, in the app and when the tab
    // closes or reloads
    const hasChanges = () => unsaved() || picker.image() !== undefined;
    // A deleted or read-only render can't be saved, so there's nothing to warn about losing
    const warnOnLeave = () => hasChanges() && !isDeleted() && canEdit();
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

    /**
     * Saves the form and refreshes what it changed. A refused save (such as someone else's
     * change since this one loaded) answers `undefined`, leaving its message in `saveError`.
     */
    async function saveForm(): Promise<RenderResponse | undefined> {
        const data = new FormData(form);
        const text = (name: string) => String(data.get(name) ?? '');

        const saved = await save.request.run(
            {
                displayName: text('displayName'),
                description: text('description'),
                imageAlt: text('imageAlt'),
                tags: tags.value(),
                mature: mature.value(),
                hidden: hidden.value(),
            },
            text('updatedAt'),
        );
        if (!saved) return undefined;

        revalidate([
            getRender.keyFor(saved.id),
            getRenderFiles.keyFor(saved.id),
            listRenders.key,
            listRenderTags.key,
        ]);
        return saved;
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

    /**
     * Saves the form. "Save & Exit" then returns to the render list; "Save" stays, and the
     * refetched render carries the new `updatedAt` for the next save. A new render's "Save"
     * moves on to its edit page. A refused save stays on the form with its message.
     *
     * @param e The submit event; its submitter says which button was used.
     */
    async function submitChanges(e: SubmitEvent) {
        e.preventDefault();
        const exit =
            (e.submitter as HTMLButtonElement | null)?.value === 'exit';
        const wasCreating = creating();

        const saved = await saveForm();
        if (!saved) return;
        if (exit) leaveSaved(() => navigate(paths.dashboard.renders()));
        else if (wasCreating) {
            leaveSaved(() =>
                navigate(paths.dashboard.renders.edit(saved.id)(), {
                    replace: true,
                }),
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
        if (!form.checkValidity()) {
            stay();
            form.reportValidity();
            return;
        }
        if (!(await saveForm())) return;
        stay();
        leave?.retry(true);
    }

    // A turned-back Publish's message is about the old schedule, so a change clears it
    function changeScheduled(value: boolean) {
        setPublishProblem(undefined);
        setScheduled(value);
    }

    function changePublishDate(value: string) {
        setPublishProblem(undefined);
        setPublishDate(value);
    }

    /**
     * Opens the publishing confirmation, once the schedule makes sense: a scheduled publishing needs a
     * date on or after today.
     */
    function openPublish() {
        const problem = publishDateProblem(scheduled(), publishDate());
        setPublishProblem(problem);
        if (problem !== undefined) return;
        // Going out today is a plain publish, even for a scheduled render
        setPublishAction(
            !(scheduled() && publishDate() > today())
                ? 'publish'
                : pendingSchedule()
                  ? 'reschedule'
                  : 'schedule',
        );
        publish.reset();
        toggleDialog(publishDialog, true);
    }

    /** Opens the confirmation for unscheduling a scheduled render back to unpublished. */
    function openUnschedule() {
        setPublishProblem(undefined);
        setPublishAction('unschedule');
        publish.reset();
        toggleDialog(publishDialog, true);
    }

    /**
     * Carries out the confirmed action on the saved render: publishes it, today or on the
     * scheduled date, or for a scheduled render, moves or unschedules it. Then shows it as saved.
     */
    async function confirmPublish() {
        const render = props.render;
        if (render === undefined) return;
        const done = await publish.run(
            render,
            publishAction(),
            publishAction() === 'publish' ? null : publishDate(),
        );
        if (!done) return;

        toggleDialog(publishDialog, false);
        // Its files moved: to the CDN, to another year's folder, or back to staging
        revalidate([
            getRender.keyFor(done.id),
            getRenderFiles.keyFor(done.id),
            listRenders.key,
        ]);
    }

    return (
        <article class={'page page-form'}>
            <Title>
                {`${props.render === undefined ? 'New Render' : `Edit ${props.render.displayName}`} - Sedaia Admin`}
            </Title>

            <header class={'page-header editor-header'}>
                <hgroup>
                    <p>Render Information</p>
                    <h1>{props.render?.displayName ?? 'New Render'}</h1>
                </hgroup>
                <Show when={props.render}>
                    <button
                        type={'button'}
                        class={'button'}
                        popovertarget={'render-metadata'}
                    >
                        See Hidden Metadata
                    </button>
                </Show>
            </header>

            <RenderMetadataDialog render={props.render} />

            <ImagePreview
                render={props.render}
                picker={picker}
                imageEditable={imageEditable()}
                saving={save.request.pending()}
                regenerate={regenerate}
                regenerateError={regenerateError()}
                readOnly={!canEdit()}
            />

            <form
                id={'render-form'}
                ref={(el) => (form = el)}
                class={'editor-form render-form'}
                // Nothing here is personal data, so keep browser autofill out of it
                autocomplete={'off'}
                onSubmit={submitChanges}
            >
                {/* The version this form edits, so a save can't overwrite someone else's */}
                <Show when={props.render}>
                    {(render) => (
                        <input
                            type={'hidden'}
                            name={'updatedAt'}
                            value={render().updatedAt}
                        />
                    )}
                </Show>

                <div class={'form-panels'}>
                    <DetailsFieldset
                        name={name}
                        description={description}
                        imageAlt={imageAlt}
                        altPlaceholder={name.value()}
                        tags={tags.value()}
                        knownTags={knownTags()}
                        onTagsChange={tags.set}
                    />

                    <PublishingFieldset
                        render={props.render}
                        mature={mature.value()}
                        onMatureChange={mature.set}
                        hidden={hidden.value()}
                        onHiddenChange={hidden.set}
                        scheduled={scheduled()}
                        onScheduledChange={changeScheduled}
                        publishDate={publishDate()}
                        onPublishDateChange={changePublishDate}
                    />
                </div>

                <Show when={saveError()}>
                    {(message) => (
                        <p class={'form-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>

                <Show when={save.uploadProgress()}>
                    {(progress) => (
                        <ProgressBar
                            id={'upload-progress'}
                            progress={progress()}
                            active={true}
                        />
                    )}
                </Show>

                <div class={'form-actions'}>
                    <div class={'form-notes'}>
                        <Show
                            when={isDeleted() || !canEdit()}
                            fallback={
                                <>
                                    {/* Kept in place so screen readers hear it change */}
                                    <p class={'unsaved-note'} role={'status'}>
                                        {hasChanges() ? 'Not saved' : ''}
                                    </p>
                                    <PublishNote
                                        render={props.render}
                                        scheduled={scheduled()}
                                        publishDate={publishDate()}
                                        imagePicked={
                                            picker.image() !== undefined
                                        }
                                        unsaved={unsaved()}
                                        problem={publishProblem()}
                                    />
                                </>
                            }
                        >
                            <p
                                id={'publish-note'}
                                class={'publish-note'}
                                data-deleted={isDeleted() || undefined}
                            >
                                {!isDeleted()
                                    ? 'Only sudoers and root can change renders; Saving disabled'
                                    : restorable()
                                      ? `Render is scheduled for deletion on ${localDateTime(props.render?.deleteAfter ?? '')}; Saving disabled`
                                      : `Render was deleted on ${localDateTime(props.render?.deleteAfter ?? '')}; Saving disabled`}
                            </p>
                        </Show>
                    </div>
                    <PublishButtons
                        render={props.render}
                        scheduled={scheduled()}
                        publishDate={publishDate()}
                        imagePicked={picker.image() !== undefined}
                        unsaved={unsaved()}
                        readOnly={isDeleted() || !canEdit()}
                        pending={publish.pending()}
                        onPublish={openPublish}
                        onUnschedule={openUnschedule}
                    />
                    <SaveButton
                        disabled={saveDisabled()}
                        busy={save.request.pending()}
                    />
                    <SaveButton
                        exit={true}
                        disabled={saveDisabled()}
                        busy={save.request.pending()}
                    />
                    <a
                        href={String(paths.dashboard.renders())}
                        class={'button cancel'}
                    >
                        Cancel
                    </a>
                </div>
            </form>

            <Show when={props.render}>
                {(render) => (
                    <PublishConfirmDialog
                        render={render()}
                        dialogRef={(el) => (publishDialog = el)}
                        action={publishAction()}
                        publishDate={publishDate()}
                        pending={publish.pending()}
                        error={publishError()}
                        onCancel={() => toggleDialog(publishDialog, false)}
                        onConfirm={confirmPublish}
                    />
                )}
            </Show>

            <UnsavedWarningDialog
                dialogRef={(el) => (unsavedDialog = el)}
                pending={save.request.pending()}
                canSave={!needsImage()}
                error={saveError()}
                onSave={() => void saveAndLeave()}
                onDiscard={discardAndLeave}
                onCancel={stay}
            />
        </article>
    );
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
