import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createMemo, Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { getRenderFiles } from '~/api';
import { VARIANT_NAMES, type VariantName } from '~/lib/renders/variants';

/**
 * Whether the saved render has its preview and thumbnail, with a button that makes both again
 * from its saved image. It reads the render's files, so it waits under a `<Loading>` boundary.
 *
 * @param props.busy Whether a save or another regeneration is running, which disables the button.
 * @param props.readOnly Whether the account may only read renders, which disables it too.
 */
export default function VariantStatus(props: {
    render: RenderResponse;
    busy: boolean;
    readOnly?: boolean;
    onRegenerate: () => void;
}) {
    const files = createMemo(() => getRenderFiles(props.render.id));
    const missing = () =>
        VARIANT_NAMES.filter((name) => files()[name].stored === null);
    const imageMissing = () => files().image.stored === null;
    const deleted = () => props.render.deleteAfter !== null;
    const published = () => props.render.basePath !== null;

    return (
        <div class={'variant-status'}>
            <Show
                when={imageMissing()}
                fallback={
                    <Show when={missing().length > 0}>
                        <p class={'variant-warning'} role={'status'}>
                            {missingMessage(missing())}{' '}
                            {published()
                                ? 'The site shows them, so make them again.'
                                : "It can't be published without them."}
                        </p>
                    </Show>
                }
            >
                <p class={'variant-warning'} role={'status'}>
                    This render has no saved image, so its preview and thumbnail
                    can't be made.
                    {published() ? '' : ' Choose one above, then save.'}
                </p>
            </Show>
            <button
                type={'button'}
                class={'button regenerate'}
                disabled={
                    props.busy || imageMissing() || deleted() || props.readOnly
                }
                title={
                    props.readOnly
                        ? 'Only sudoers and root can change renders'
                        : deleted()
                          ? 'Restore the render before changing it'
                          : published()
                            ? 'Replaces the ones on the CDN; cached copies can show for a while'
                            : 'Makes them from the saved image'
                }
                onClick={() => props.onRegenerate()}
            >
                <IconBundle name={'reset'} />
                Regenerate Preview & Thumbnail
            </button>
        </div>
    );
}

/** "This render has no preview." or "…no preview or thumbnail.", for the variants missing. */
function missingMessage(missing: VariantName[]): string {
    return `This render has no ${missing.join(' or ')}.`;
}
