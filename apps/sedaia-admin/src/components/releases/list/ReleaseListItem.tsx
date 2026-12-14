import { useNavigate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import { Show } from 'solid-js';
import {
    releaseErrorMessage,
    restoreRelease,
    setReleaseHidden,
    unscheduleRelease,
} from '~/api';
import { now } from '~/lib/clock';
import { localDate, localDateTime } from '~/lib/dates';
import {
    buildTotals,
    formatBytes,
    releaseActions,
    STATE_NAMES,
    type ReleaseAction,
} from '~/lib/releases';
import { requestError } from '~/lib/request';
import { paths } from '~/router';
import type { MarketplaceVersion } from '~/lib/releases/marketplaces';
import type { ReleaseSummary } from '~/types';
import RenderActionsMenu, {
    type MenuOption,
} from '~/components/renders/list/RenderActionsMenu';
import RenderListStatusFlag from '~/components/renders/list/RenderListStatusFlag';
import DeleteReleaseDialog from './DeleteReleaseDialog';
import PublishReleaseDialog from './PublishReleaseDialog';
import MarketplaceBadges from './MarketplaceBadges';
import ReleaseLabelBadges from './ReleaseLabelBadges';

interface ReleaseListItemProps {
    release: ReleaseSummary;
    /** Whether publishing it would make it its branch's highest version. */
    highest: boolean;
    /** The marketplaces that have published its version; may still be loading. */
    marketplaces: readonly MarketplaceVersion[];
    /** Whether the user manages the project; without it the menu only opens the release to view. */
    canManage: boolean;
    /** Called after any change, so the list and the projects page revalidate. */
    onChanged: () => void;
}

/** One release in a project's list, coloured by state, with its options menu. */
export default function ReleaseListItem(props: ReleaseListItemProps) {
    const navigate = useNavigate();
    const totals = () => buildTotals(props.release.builds);

    // A deleted release waits for the cron trigger to remove it, and can be restored until then.
    // Once its time has passed the trigger may already be removing its files, so it can't be.
    const restorable = () =>
        props.release.deleteAfter !== null &&
        Date.parse(props.release.deleteAfter) > now();

    // A draft a `draft`-scope key sent waits for a person to publish it
    const awaiting = () =>
        props.release.state === 'draft' &&
        props.release.createdByApiKey?.scope === 'draft';

    // Unschedule, hide, unhide and restore run from the menu without a dialog; a refusal shows
    // in the row's date cell, as the render list's restore does
    const quick = createRequest((run: () => Promise<unknown>) => run());
    const quickError = requestError(quick, releaseErrorMessage);
    async function runQuick(run: () => Promise<unknown>) {
        // A second run would replace the first, which then never refreshes the list
        if (quick.pending()) return;
        if (await quick.run(run)) props.onChanged();
    }

    // The dialogs hand over their open functions once they are created
    let openPublish = () => {};
    let openDelete = () => {};

    function edit() {
        navigate(
            paths.dashboard
                .releases(props.release.projectSlug)
                .edit(props.release.id)(),
        );
    }

    const ACTIONS: Record<ReleaseAction, MenuOption> = {
        edit: { label: 'Edit', action: edit },
        view: { label: 'View', action: edit },
        publish: { label: 'Publish', action: () => openPublish() },
        unschedule: {
            label: 'Unschedule',
            action: () =>
                runQuick(() =>
                    unscheduleRelease(
                        props.release.id,
                        props.release.updatedAt,
                    ),
                ),
        },
        hide: {
            label: 'Hide',
            action: () =>
                runQuick(() =>
                    setReleaseHidden(props.release.id, {
                        updatedAt: props.release.updatedAt,
                        hidden: true,
                    }),
                ),
        },
        unhide: {
            label: 'Unhide',
            action: () =>
                runQuick(() =>
                    setReleaseHidden(props.release.id, {
                        updatedAt: props.release.updatedAt,
                        hidden: false,
                    }),
                ),
        },
        restore: {
            label: 'Restore',
            action: () =>
                runQuick(() =>
                    restoreRelease(props.release.id, props.release.updatedAt),
                ),
        },
        delete: { label: 'Delete', action: () => openDelete(), danger: true },
        'delete-now': {
            label: 'Delete now',
            action: () => openDelete(),
            danger: true,
        },
    };
    const options = () =>
        releaseActions(props.release.state, restorable(), props.canManage).map(
            (action) => ACTIONS[action],
        );

    return (
        <div
            class={'render-list-item release-list-item'}
            role={'row'}
            data-state={props.release.state}
        >
            <div
                class={'version'}
                role={'cell'}
                title={props.release.displayVersion}
            >
                {props.release.displayVersion}
            </div>
            <div class={'status'} role={'cell'}>
                <span class={'state'}>{STATE_NAMES[props.release.state]}</span>
                <ReleaseLabelBadges labels={props.release.labels} />
                <Show when={props.release.createdByApiKey}>
                    {(key) => (
                        <span
                            class={'release-label ci-badge'}
                            data-label={'ci'}
                            title={
                                awaiting()
                                    ? 'Draft from CI, awaiting publish'
                                    : `Sent by CI key ${key().name}`
                            }
                        >
                            {`CI · ${key().name}${awaiting() ? ' · awaiting publish' : ''}`}
                        </span>
                    )}
                </Show>
                <MarketplaceBadges versions={props.marketplaces} />
            </div>
            <div class={'builds'} role={'cell'}>
                {totals().count}
                <Show when={totals().missing}>
                    {(missing) => (
                        <span
                            class={'missing'}
                            title={`${missing()} without a verified file`}
                        >
                            {' '}
                            ({missing()} missing)
                        </span>
                    )}
                </Show>
            </div>
            <div class={'size'} role={'cell'}>
                {formatBytes(totals().sizeBytes)}
            </div>
            <div class={'published-date'} role={'cell'}>
                <Show
                    when={quickError()}
                    fallback={
                        <Show
                            when={
                                !props.release.undated &&
                                props.release.publishDate
                            }
                            fallback={
                                <span class={'unpublished'}>
                                    {props.release.undated
                                        ? 'Undated'
                                        : 'Unpublished'}
                                </span>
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
                {localDate(props.release.updatedAt)}
            </div>
            <div class={'flags'} role={'cell'}>
                <RenderListStatusFlag
                    flag={'delete'}
                    when={props.release.deleteAfter}
                    tooltip={(date) =>
                        restorable()
                            ? `Deletion Scheduled for ${localDateTime(date)}`
                            : 'Deletion in Progress; Cannot be Restored'
                    }
                />
                <RenderListStatusFlag
                    flag={'publish-scheduled'}
                    when={
                        props.release.state === 'scheduled' &&
                        props.release.publishDate
                    }
                    tooltip={(date) => `Publish Scheduled for ${date}`}
                />
            </div>
            <div class={'actions'} role={'cell'}>
                <RenderActionsMenu
                    displayName={props.release.displayVersion}
                    options={options()}
                />
                <Show when={props.canManage}>
                    <DeleteReleaseDialog
                        release={props.release}
                        bindOpen={(open) => (openDelete = open)}
                        onDone={() => props.onChanged()}
                    />
                    <PublishReleaseDialog
                        release={props.release}
                        highest={props.highest}
                        bindOpen={(open) => (openPublish = open)}
                        onDone={() => props.onChanged()}
                    />
                </Show>
            </div>
        </div>
    );
}
