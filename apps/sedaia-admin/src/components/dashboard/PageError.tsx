import { Title } from '@solidjs/meta';
import { useLocation } from '@solidjs/router';
import { ApiError } from '@sedaia/api';
import { createEffect, Show, untrack } from 'solid-js';
import { Anchor } from '@sedaia/ui/solid';
import { releaseErrorMessage } from '~/api';
import { paths } from '~/router';

/**
 * What the Dashboard layout shows in place of a page that failed, such as one whose data didn't
 * load: a 404 from the API reads as not found, anything else can be tried again. Moving to another
 * page clears it, so the next page gets its own try.
 */
export default function PageError(props: {
    error: unknown;
    reset: () => void;
}) {
    const location = useLocation();
    const notFound = () =>
        props.error instanceof ApiError && props.error.status === 404;
    // Ad blockers such as uBlock Origin block addresses with "analytics" in them, which is every
    // module and request the analytics page loads, so it fails here instead of rendering
    const analytics = () =>
        location.pathname.startsWith(String(paths.dashboard.analytics()));

    const failedAt = untrack(() => location.pathname);
    createEffect(
        () => location.pathname,
        (path) => {
            if (path !== failedAt) props.reset();
        },
    );

    return (
        <section class={'page-error'} role={'alert'}>
            <Title>
                {`${notFound() ? 'Not Found' : 'Error'} - Sedaia Admin`}
            </Title>
            <Show when={notFound()}>
                <p class={'page-error-code'}>404</p>
            </Show>
            <h1>{notFound() ? 'Not found' : "This page couldn't load"}</h1>
            {/* Reads both the render routes' { error } and the release routes' { code, message } */}
            <p>{releaseErrorMessage(props.error)}</p>
            <div class={'page-error-actions'}>
                <Show when={!notFound()}>
                    <button
                        type={'button'}
                        class={'button'}
                        onClick={() => props.reset()}
                    >
                        Try again
                    </button>
                </Show>
                <button
                    type={'button'}
                    class={'button'}
                    onClick={() => history.back()}
                >
                    Go back
                </button>
                <Anchor href={String(paths.dashboard())} emboss>
                    Go to the Dashboard
                </Anchor>
            </div>
            <Show when={analytics()}>
                <p class={'page-error-warning'} role={'note'}>
                    Ad blockers can stop this page from loading. Some block
                    anything with "analytics" in its address, which covers this
                    page and its figures. If it keeps failing, allow this site
                    in your ad blocker.
                </p>
            </Show>
        </section>
    );
}
