import { revalidate, useNavigate } from '@solidjs/router';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createRequest } from '@sedaia/api/solid';
import { For, Show } from 'solid-js';
import {
    getRender,
    listRenders,
    listRenderTags,
    renderErrorMessage,
    restoreRender,
    stagedVariantUrl,
} from '~/api';
import { localDate, localDateTime } from '~/lib/dates';
import { requestError } from '~/lib/request';
import { paths } from '~/router';
import RenderActionsMenu, {
    type MenuOption,
} from '~/components/renders/list/RenderActionsMenu';
import PublishRenderDialog from '~/components/renders/list/PublishRenderDialog';
import DeleteRenderDialog from '~/components/renders/list/DeleteRenderDialog';

interface RenderListItemProps {
    data: RenderResponse;
    addTag: (tag: string) => void;
}

export default function RenderListItem(props: RenderListItemProps) {
    const data = props.data;
    const navigate = useNavigate();

    // A deleted render waits for the cron trigger to remove it, and can be restored until then.
    // Once its time has passed the trigger may already be removing its files, so it can't be.
    const scheduledForDeletion = data.deleteAfter !== null;
    const restorable =
        scheduledForDeletion && Date.parse(data.deleteAfter!) > Date.now();
    const unpublished = data.publishDate == null;

    function refresh() {
        revalidate([
            listRenders.key,
            listRenderTags.key,
            getRender.keyFor(data.id),
        ]);
    }

    const restore = createRequest(() => restoreRender(data.id));
    const restoreError = requestError(restore, renderErrorMessage);

    async function onRestore() {
        const result = await restore.run();
        if (result) refresh();
    }

    // The dialogs hand over their open functions once they are created
    let openPublish = () => {};
    let openDelete = () => {};

    // Deleting a render that's already scheduled removes it at once, so its label says so
    const options: MenuOption[] = [
        {
            label: 'Edit',
            action: () => navigate(paths.dashboard.renders.edit(data.id)()),
        },
        ...(unpublished && !scheduledForDeletion
            ? [{ label: 'Publish', action: () => openPublish() }]
            : []),
        ...(restorable ? [{ label: 'Restore', action: onRestore }] : []),
        {
            label: scheduledForDeletion ? 'Delete now' : 'Delete',
            action: () => openDelete(),
            danger: true,
        },
    ];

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
                <RenderActionsMenu
                    displayName={data.displayName}
                    options={options}
                />
                <DeleteRenderDialog
                    render={data}
                    bindOpen={(open) => (openDelete = open)}
                    onDone={refresh}
                />
                <PublishRenderDialog
                    render={data}
                    bindOpen={(open) => (openPublish = open)}
                    onDone={refresh}
                />
            </div>
        </div>
    );
}
