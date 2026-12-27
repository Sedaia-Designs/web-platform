import { revalidate, useNavigate } from '@solidjs/router';
import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createRequest } from '@sedaia/api/solid';
import { For, Show, useContext } from 'solid-js';
import {
    getRender,
    listRenders,
    listRenderTags,
    publishedVariantUrl,
    renderErrorMessage,
    restoreRender,
    stagedVariantUrl,
} from '~/api';
import { now, today } from '~/lib/clock';
import { canEditRenders } from '~/lib/dashboard';
import { localDate, localDateTime } from '~/lib/dates';
import { requestError } from '~/lib/request';
import { SessionContext } from '~/lib/session';
import { paths } from '~/router';
import RenderActionsMenu, {
    type MenuOption,
} from '~/components/renders/list/RenderActionsMenu';
import QuickPublishDialog from '~/components/renders/list/QuickPublishDialog';
import DeleteRenderDialog from '~/components/renders/list/DeleteRenderDialog';
import RenderListStatusFlag from '~/components/renders/list/RenderListStatusFlag';

interface RenderListItemProps {
    data: RenderResponse;
    addTag: (tag: string) => void;
}

export default function RenderListItem(props: RenderListItemProps) {
    const navigate = useNavigate();
    // A user can open a render to look at it, and nothing more
    const session = useContext(SessionContext);
    const canEdit = () => canEditRenders(session?.session().role);

    // A deleted render waits for the cron trigger to remove it, and can be restored until then.
    // Once its time has passed the trigger may already be removing its files, so it can't be.
    const scheduledForDeletion = () => props.data.deleteAfter !== null;
    const restorable = () =>
        scheduledForDeletion() && Date.parse(props.data.deleteAfter!) > now();
    const unpublished = () => props.data.publishDate == null;
    const scheduledForPublish = () =>
        props.data.publishDate !== null && today() < props.data.publishDate;

    function refresh() {
        revalidate([
            listRenders.key,
            listRenderTags.key,
            getRender.keyFor(props.data.id),
        ]);
    }

    const restore = createRequest(() => restoreRender(props.data.id));
    const restoreError = requestError(restore, renderErrorMessage);

    async function onRestore() {
        // A second run would replace the first, which then never refreshes the row
        if (restore.pending()) return;
        const result = await restore.run();
        if (result) refresh();
    }

    // The dialogs hand over their open functions once they are created
    let openPublish = () => {};
    let openDelete = () => {};

    // The editor is read-only for a deleted render, and for a user, so its entry says View.
    // Deleting a render that's already scheduled removes it at once, so its label says so.
    const view = (): MenuOption => ({
        label: scheduledForDeletion() || !canEdit() ? 'View' : 'Edit',
        action: () => navigate(paths.dashboard.renders.edit(props.data.id)()),
    });
    const options = (): MenuOption[] =>
        !canEdit()
            ? [view()]
            : [
                  view(),
                  ...(unpublished() && !scheduledForDeletion()
                      ? [{ label: 'Publish', action: () => openPublish() }]
                      : []),
                  ...(restorable()
                      ? [{ label: 'Restore', action: onRestore }]
                      : []),
                  {
                      label: scheduledForDeletion() ? 'Delete now' : 'Delete',
                      action: () => openDelete(),
                      danger: true,
                  },
              ];

    return (
        <div
            class={'catalog-item render-list-item'}
            role={'row'}
            data-unfinished={unpublished()}
            data-deleting={scheduledForDeletion()}
            data-publish-scheduled={scheduledForPublish()}
        >
            <div class={'image-container'} role={'cell'}>
                {/* Unpublished renders have no base path: their files are still in staging.
                    Lazy, so a long list fetches only the thumbnails near the screen, not one per row at once */}
                <img
                    loading={'lazy'}
                    decoding={'async'}
                    src={
                        props.data.basePath === null
                            ? stagedVariantUrl(
                                  props.data.id,
                                  'thumbnail',
                                  props.data.uploadTimestamp,
                              )
                            : publishedVariantUrl(
                                  props.data.basePath,
                                  'thumbnail',
                                  props.data.variantsUpdatedAt,
                              )
                    }
                    alt={props.data.imageAlt ?? props.data.displayName}
                />
            </div>
            <div class={'title'} role={'cell'}>
                {props.data.displayName}
            </div>
            <div class={'tags'} role={'cell'}>
                <For each={props.data.tags}>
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
            <div class={'published-date'} role={'cell'}>
                <Show
                    when={restoreError()}
                    fallback={
                        <Show
                            when={props.data.publishDate}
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
            <div class={'updated-date'} role={'cell'}>
                {localDate(props.data.updatedAt)}
            </div>
            <div class={'flags'} role={'cell'}>
                <RenderListStatusFlag
                    flag={'delete'}
                    when={props.data.deleteAfter}
                    tooltip={(date) =>
                        restorable()
                            ? `Deletion Scheduled for ${localDateTime(date)}`
                            : 'Deletion in Progress; Cannot be Restored'
                    }
                />
                <RenderListStatusFlag
                    flag={'publish-scheduled'}
                    when={scheduledForPublish() && props.data.publishDate}
                    tooltip={(date) => `Publish Scheduled for ${date}`}
                />
            </div>
            <div class={'actions'} role={'cell'}>
                <RenderActionsMenu
                    displayName={props.data.displayName}
                    options={options()}
                />
                <DeleteRenderDialog
                    render={props.data}
                    bindOpen={(open) => (openDelete = open)}
                    onDone={refresh}
                />
                <QuickPublishDialog
                    render={props.data}
                    bindOpen={(open) => (openPublish = open)}
                    onDone={refresh}
                />
            </div>
        </div>
    );
}
