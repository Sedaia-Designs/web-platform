import { revalidate, useNavigate } from '@solidjs/router';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { IconBundle } from '@sedaia/icons/solid';
import { createSignal, createUniqueId, For, Show, useContext } from 'solid-js';
import {
    deleteRender,
    getRender,
    listRenders,
    listRenderTags,
    renderErrorMessage,
    stagedVariantUrl,
} from '~/api';
import { toggleDialog } from '~/dialog';
import { isStepUpCancelled, StepUpContext } from '~/step-up';

interface RenderListItemProps {
    data: RenderResponse;
    addTag: (tag: string) => void;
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

    const options = [
        {
            label: 'Edit',
            action: () =>
                navigate(
                    `/dashboard/renders/edit/${encodeURIComponent(data.id)}`,
                ),
        },
        { label: 'Delete', action: openDelete, danger: true },
    ];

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
            revalidate([
                listRenders.key,
                listRenderTags.key,
                getRender.keyFor(data.id),
            ]);
        } catch (error) {
            // Cancelling the password dialog leaves this one open, to try again or cancel
            if (!isStepUpCancelled(error)) {
                setDeleteError(renderErrorMessage(error));
            }
        } finally {
            setDeleting(false);
        }
    }

    const unpublished = data.publishDate == null;

    return (
        <div
            class={'render-list-item'}
            data-unfinished={unpublished}
        >
            <div class={'image-container'}>
                {/* Unpublished renders have no base path: their files are still in staging */}
                <img
                    src={
                        data.basePath === null
                            ? stagedVariantUrl(data.id, 'thumbnail')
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
                    when={data.publishDate}
                    fallback={<span class={'unpublished'}>Unpublished</span>}
                >
                    {(date) => date()}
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
                    <h2 id={deleteTitleId}>Delete {data.displayName}?</h2>
                    <p>
                        This removes the render from the catalog and can't be
                        undone. Type <code>{data.slug}</code> to confirm.
                    </p>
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
                                Delete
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
