import { Title } from '@solidjs/meta';
import type { RouteSectionProps } from '@solidjs/router';
import { createMemo, createSignal } from 'solid-js';
import { getRender, listRenderTags } from '~/api';
import TagPicker from '~/components/renders/tag-picker';

export default function ModifyRender(props: RouteSectionProps) {
    // Refetches when the id in the path changes; the route's preload has usually started it.
    // The route only matches /edit/:id, so the param is always there
    const render = createMemo(() => getRender(props.params.id!));
    const knownTags = createMemo(() => listRenderTags());
    // Starts from the loaded render's tags and resets when another render loads
    const [tags, setTags] = createSignal(() => render().tags);

    function submitChanges(e: SubmitEvent) {
        e.preventDefault();
    }

    return (
        <article id={'modify-render'}>
            <Title>Edit {render().displayName} - Sedaia Admin</Title>
            <pre>{JSON.stringify(render(), null, 4)}</pre>
            <form onSubmit={submitChanges}>
                <label for={'name'}>Name:</label>
                <input
                    name={'name'}
                    id={'name'}
                    type={'text'}
                    value={render().displayName}
                />

                <label for={'description'}>Description:</label>
                <textarea
                    name={'description'}
                    id={'description'}
                    rows={5}
                    value={render().description}
                    spellcheck={true}
                />

                <label for={'name'}>Image Alt:</label>
                <input type={'text'} value={render().imageAlt ?? ''} />

                <label for={'tags'}>Tags:</label>
                <TagPicker
                    id={'tags'}
                    name={'tags'}
                    tags={tags()}
                    knownTags={knownTags()}
                    onChange={setTags}
                />

                <label for={'mature'}>Mature:</label>
                <input
                    name={'mature'}
                    id={'mature'}
                    type={'checkbox'}
                    checked={render().mature}
                />

                <label for={'hidden'}>Hidden:</label>
                <input
                    name={'hidden'}
                    id={'hidden'}
                    type={'checkbox'}
                    checked={render().hidden}
                />
            </form>
        </article>
    );
}
