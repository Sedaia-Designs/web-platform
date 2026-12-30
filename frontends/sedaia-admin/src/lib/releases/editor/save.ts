import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import { createRequest } from '@sedaia/api/solid';
import { createSignal } from 'solid-js';
import { createRelease, patchRelease, setReleaseLabels } from '~/api';
import type { ReleaseResponse } from '~/types';
import {
    releaseChanges,
    releaseCreateBody,
    type ReleaseForm,
    type VersionedListing,
} from './form';
import { sameLabels } from './labels';

export interface ReleaseSaveOptions {
    /** The project's slug, where a new release is created. */
    project: () => string;
    /** The loaded release, or none for a new one. */
    release: () => ReleaseResponse | undefined;
    /** The project's listings, which say whose versions the form sends; none when left out. */
    listings?: () => readonly VersionedListing[];
}

/**
 * Saving the release editor's form: as a new draft, or as the changed fields of the release, then
 * its labels when they changed. Labels go separately, since they don't change the release's
 * `updatedAt`, and a draft takes none. Saving never publishes. The request answers the saved
 * release.
 */
export function createReleaseSave(options: ReleaseSaveOptions) {
    // The release as a save last left it, when that save failed partway (the fields saved, the
    // labels refused): saving again carries on from it rather than sending a stale `updatedAt`,
    // or for a new release, creating a second one. It clears once a save is refetched
    const [saved, setSaved] = createSignal<ReleaseResponse | undefined>(() => {
        void options.release()?.updatedAt;
        return undefined;
    });

    async function save(
        form: ReleaseForm,
        labels: readonly ReleaseStatusLabel[],
        prefix: string,
    ): Promise<ReleaseResponse> {
        const listings = options.listings?.() ?? [];
        let release = saved() ?? options.release();
        if (release === undefined) {
            release = await createRelease(
                options.project(),
                releaseCreateBody(form, listings),
            );
            setSaved(release);
            return release;
        }

        const edit = releaseChanges(release, form, prefix, listings);
        if (Object.keys(edit).length > 0) {
            release = await patchRelease(release.id, {
                ...edit,
                updatedAt: release.updatedAt,
            });
            setSaved(release);
        }
        if (release.state !== 'draft' && !sameLabels(labels, release.labels)) {
            release = await setReleaseLabels(release.id, labels);
            setSaved(release);
        }
        return release;
    }

    return { request: createRequest(save) };
}

export type ReleaseSave = ReturnType<typeof createReleaseSave>;
