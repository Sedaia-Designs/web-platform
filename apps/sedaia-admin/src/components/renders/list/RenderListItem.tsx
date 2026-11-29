import { revalidate, useNavigate } from '@solidjs/router';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { IconBundle } from '@sedaia/icons/solid';
import { createSignal, createUniqueId, For, Show, useContext } from 'solid-js';
import {
    deleteRender,
    getRender,
    listRenders,
    listRenderTags,
    publishRender,
    renderErrorMessage,
    restoreRender,
    stagedVariantUrl,
} from '~/api';
import { toggleDialog } from '~/lib/dialog';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';

interface RenderListItemProps {
    data: RenderResponse;
    addTag: (tag: string) => void;
}

/** One entry in a render's options menu. */
interface MenuOption {
    label: string;
    action: () => void;
    danger?: boolean;
}

export default function RenderListItem(props: RenderListItemProps) {
    const data = props.data;
    const navigate = useNavigate();

    // The menu is a native popover: it opens in the top layer (clear of the row's overflow
    // and masks), and closes on Escape or a click outside. CSS anchors it to its button.
    const menuId = `render-actions-${createUniqueId()}`;
    const anchorName = `--${menuId}`;
    // eslint-disable-next-line no-unassigned-vars
    let menu: HTMLDivElement | undefined;

    // A deleted render waits for the cron trigger to remove it, and can be restored until then.
    // Once its time has passed the trigger may already be removing its files, so it can't be.
    const scheduledForDeletion = data.deleteAfter !== null;
    const restorable =
        scheduledForDeletion && Date.parse(data.deleteAfter!) > Date.now();
    const unpublished = data.publishDate == null;

    // Deleting a render that's already scheduled removes it at once, so its label says so
    const options: MenuOption[] = [
        {
            label: 'Edit',
            action: () =>
                navigate(
                    `/dashboard/renders/edit/${encodeURIComponent(data.id)}`,
                ),
        },
        ...(unpublished && !scheduledForDeletion
            ? [{ label: 'Publish', action: openPublish }]
            : []),
        ...(restorable ? [{ label: 'Restore', action: onRestore }] : []),
        {
            label: scheduledForDeletion ? 'Delete now' : 'Delete',
            action: openDelete,
            danger: true,
        },
    ];

    function refresh() {
        revalidate([
            listRenders.key,
            listRenderTags.key,
            getRender.keyFor(data.id),
        ]);
    }

    const [restoreError, setRestoreError] = createSignal<string>();

    async function onRestore() {
        setRestoreError(undefined);
        try {
            await restoreRender(data.id);
            refresh();
        } catch (error) {
            setRestoreError(renderErrorMessage(error));
        }
    }

    // Publishing goes out today, or on a later date chosen here, the way the editor's does
    let publishDialog!: HTMLDialogElement;
    const publishTitleId = `render-publish-title-${createUniqueId()}`;
    const [publishDate, setPublishDate] = createSignal('');
    const [publishError, setPublishError] = createSignal<string>();
    const [publishing, setPublishing] = createSignal(false);
    const scheduledPublish = () => publishDate() > localToday();

    function openPublish() {
        setPublishDate(localToday());
        setPublishError(undefined);
        toggleDialog(publishDialog, true);
    }

    async function onPublishSubmit(event: SubmitEvent) {
        event.preventDefault();
        if (publishing()) return;
        const date = publishDate();
        if (date !== '' && date < localToday()) {
            setPublishError("A scheduled publish date can't be in the past.");
            return;
        }

        setPublishing(true);
        setPublishError(undefined);
        try {
            await publishRender(data.id, {
                updatedAt: data.updatedAt,
                publishDate: scheduledPublish() ? date : null,
            });
            toggleDialog(publishDialog, false);
            refresh();
        } catch (error) {
            setPublishError(renderErrorMessage(error));
        } finally {
            setPublishing(false);
        }
    }

    // Deleting asks for the render's slug here, then the API asks for a password confirmation,
    // which the step-up dialog collects before the delete is retried
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('RenderListItem needs the StepUp provider');
    }
    let deleteDialog!: HTMLDialogElement;
    const deleteTitleId = `render-delete-title-${createUniqueId()}`;
    const [typedSlug, setTypedSlug] = createSignal('');
    const [deleteError, setDeleteError] = createSignal<string>();
    const [deleting, setDeleting] = createSignal(false);
    const slugMatches = () => typedSlug().trim() === data.slug;

    function openDelete() {
        setTypedSlug('');
        setDeleteError(undefined);
        toggleDialog(deleteDialog, true);
    }

    async function onDeleteSubmit(event: SubmitEvent) {
        event.preventDefault();
        const slug = typedSlug().trim();
        if (slug !== data.slug || deleting()) return;

        setDeleting(true);
        setDeleteError(undefined);
        try {
            await stepUp!.withConfirmation(() => deleteRender(data.id, slug));
            toggleDialog(deleteDialog, false);
            refresh();
        } catch (error) {
            // Cancelling the password dialog leaves this one open, to try again or cancel
            if (!isStepUpCancelled(error)) {
                setDeleteError(renderErrorMessage(error));
            }
        } finally {
            setDeleting(false);
        }
    }

    return (
        <div
            class={'render-list-item'}
            data-unfinished={unpublished}
            data-deleting={scheduledForDeletion}
            title={
                scheduledForDeletion
                    ? `Deleted: removed for good after ${localDateTime(data.deleteAfter!)}`
                    : undefined
            }
        >
            <div class={'image-container'}>
                {/* Unpublished renders have no base path: their files are still in staging */}
                <img
                    src={
                        data.basePath === null
                            ? stagedVariantUrl(
                                  data.id,
                                  'thumbnail',
                                  data.uploadTimestamp,
                              )
                            : `/creations${data.basePath}thumbnail.webp`
                    }
                    alt={data.imageAlt ?? data.displayName}
                />
            </div>
            <div class={'title'}>{data.displayName}</div>
            <div class={'tags'}>
                <For each={data.tags}>
                    {(tag: string) => (
                        <button
                            class={'tag-pill'}
                            type={'button'}
                            onClick={() => props.addTag(tag)}
                        >
                            {tag}
                        </button>
                    )}
                </For>
            </div>
            <div class={'published-date'}>
                <Show
                    when={restoreError()}
                    fallback={
                        <Show
                            when={data.publishDate}
                            fallback={
                                <span class={'unpublished'}>Unpublished</span>
                            }
                        >
                            {(date) => date()}
                        </Show>
                    }
                >
                    {(message) => (
                        <span role={'alert'} title={message()}>
                            {message()}
                        </span>
                    )}
                </Show>
            </div>
            <div class={'updated-date'}>{localDate(data.updatedAt)}</div>
            <div class={'actions'}>
                <button
                    type={'button'}
                    popovertarget={menuId}
                    aria-label={`Options for ${data.displayName}`}
                    title={'Options'}
                    style={{ 'anchor-name': anchorName }}
                >
                    <IconBundle name={'dots-vertical'} />
                </button>
                <div
                    ref={menu}
                    id={menuId}
                    popover
                    role={'menu'}
                    class={'render-actions-menu'}
                    style={{ 'position-anchor': anchorName }}
                >
                    <For each={options}>
                        {(option) => (
                            <button
                                type={'button'}
                                role={'menuitem'}
                                class={{ danger: !!option.danger }}
                                onClick={() => {
                                    menu?.hidePopover();
                                    option.action();
                                }}
                            >
                                {option.label}
                            </button>
                        )}
                    </For>
                </div>
                <dialog
                    ref={(el) => (deleteDialog = el)}
                    class={'session-dialog step-up-dialog delete-render-dialog'}
                    aria-labelledby={deleteTitleId}
                >
                    <h2 id={deleteTitleId}>
                        Delete {data.displayName}
                        {scheduledForDeletion ? ' now' : ''}?
                    </h2>
                    <Show
                        when={scheduledForDeletion}
                        fallback={
                            <p>
                                This takes the render off the site at once. Its
                                files and entry are removed for good after{' '}
                                {unpublished ? 'a day' : '7 days'}; until then
                                you can restore it from its options. Type{' '}
                                <code>{data.slug}</code> to confirm.
                            </p>
                        }
                    >
                        <p>
                            This skips the wait and removes the render's files
                            and entry for good right away; it can't be restored
                            afterwards. Type <code>{data.slug}</code> to
                            confirm.
                        </p>
                    </Show>
                    <form onSubmit={onDeleteSubmit}>
                        <input
                            type={'text'}
                            name={'slug'}
                            value={typedSlug()}
                            onInput={(e) => setTypedSlug(e.currentTarget.value)}
                            aria-label={'Render slug'}
                            autocomplete={'off'}
                            autocapitalize={'off'}
                            spellcheck={'false'}
                            required
                            disabled={deleting()}
                        />
                        <p class={'step-up-error'} role={'alert'}>
                            {deleteError()}
                        </p>
                        <div class={'step-up-actions'}>
                            <button
                                type={'button'}
                                onClick={() =>
                                    toggleDialog(deleteDialog, false)
                                }
                            >
                                Cancel
                            </button>
                            <button
                                type={'submit'}
                                class={'danger'}
                                disabled={!slugMatches() || deleting()}
                            >
                                {scheduledForDeletion ? 'Delete now' : 'Delete'}
                            </button>
                        </div>
                    </form>
                </dialog>
                <dialog
                    ref={(el) => (publishDialog = el)}
                    class={'session-dialog step-up-dialog'}
                    aria-labelledby={publishTitleId}
                >
                    <h2 id={publishTitleId}>
                        {scheduledPublish() ? 'Schedule' : 'Publish'}{' '}
                        {data.displayName}?
                    </h2>
                    <p>
                        {scheduledPublish()
                            ? `It goes public on ${publishDate()}. Its files move to the CDN now.`
                            : 'It goes public today.'}{' '}
                        Choose a later date to schedule it. Once published, its
                        date and image can't be changed.
                    </p>
                    <form onSubmit={onPublishSubmit}>
                        <input
                            type={'date'}
                            name={'publishDate'}
                            aria-label={'Publish date'}
                            min={localToday()}
                            value={publishDate()}
                            onInput={(e) =>
                                setPublishDate(e.currentTarget.value)
                            }
                            disabled={publishing()}
                        />
                        <p class={'step-up-error'} role={'alert'}>
                            {publishError()}
                        </p>
                        <div class={'step-up-actions'}>
                            <button
                                type={'button'}
                                onClick={() =>
                                    toggleDialog(publishDialog, false)
                                }
                            >
                                Cancel
                            </button>
                            <button type={'submit'} disabled={publishing()}>
                                {scheduledPublish() ? 'Schedule' : 'Publish'}
                            </button>
                        </div>
                    </form>
                </dialog>
            </div>
        </div>
    );
}

/**
 * An ISO timestamp as its local calendar date, in the same YYYY-MM-DD form as a publish date.
 *
 * @param iso The timestamp, such as a render's `updatedAt`.
 */
function localDate(iso: string): string {
    // The en-CA locale formats dates as YYYY-MM-DD
    return new Date(iso).toLocaleDateString('en-CA');
}

/** Today's local date, in the same YYYY-MM-DD form as a publish date. */
function localToday(): string {
    return new Date().toLocaleDateString('en-CA');
}

/** An ISO timestamp as its local date and time, such as `2026-12-05 13:00`. */
function localDateTime(iso: string): string {
    const date = new Date(iso);
    const time = date.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
    });
    return `${localDate(iso)} ${time}`;
}
