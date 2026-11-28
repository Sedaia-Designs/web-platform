import { Title } from '@solidjs/meta';
import type { RouteSectionProps } from '@solidjs/router';
import { createMemo } from 'solid-js';
import { getRender } from '~/api';

export default function ModifyRender(props: RouteSectionProps) {
    // Refetches when the id in the path changes; the route's preload has usually started it.
    // The route only matches /edit/:id, so the param is always there
    const render = createMemo(() => getRender(props.params.id!));

    return (
        <article id={'modify-render'}>
            <Title>Edit {render().displayName} - Sedaia Admin</Title>
            <pre>{JSON.stringify(render(), null, 4)}</pre>
        </article>
    );
}
