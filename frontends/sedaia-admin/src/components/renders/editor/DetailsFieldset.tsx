import type { Editable } from '~/lib/renders/editor';
import ResetButton from '~/components/renders/editor/ResetButton';
import TagPicker from '~/components/renders/editor/TagPicker';

/** The editor's Details fieldset: the render's name, description, image alt and tags. */
export default function DetailsFieldset(props: {
    name: Editable;
    description: Editable;
    imageAlt: Editable;
    /** Shown in an empty image alt, which falls back to the name. */
    altPlaceholder: string;
    tags: string[];
    knownTags: string[];
    onTagsChange: (tags: string[]) => void;
}) {
    return (
        <fieldset class={'details'}>
            <legend>Details</legend>

            <label for={'display-name'}>Name:</label>
            <div class={'field'}>
                <input
                    // Not "name", which password managers read as a person's name
                    name={'displayName'}
                    id={'display-name'}
                    type={'text'}
                    autocomplete={'off'}
                    // Proton Pass ignores autocomplete="off", but skips fields marked so
                    data-protonpass-ignore={'true'}
                    required
                    value={props.name.value()}
                    onInput={(e) => props.name.set(e.currentTarget.value)}
                />
                <ResetButton
                    field={props.name}
                    for={'display-name'}
                    label={'Name'}
                />
            </div>

            <label for={'description'}>Description:</label>
            <div class={'field'}>
                <textarea
                    name={'description'}
                    id={'description'}
                    rows={3}
                    required
                    value={props.description.value()}
                    onInput={(e) =>
                        props.description.set(e.currentTarget.value)
                    }
                    spellcheck={true}
                />
                <ResetButton
                    field={props.description}
                    for={'description'}
                    label={'Description'}
                />
            </div>

            <label for={'image-alt'}>Image Alt:</label>
            <div class={'field'}>
                <input
                    name={'imageAlt'}
                    id={'image-alt'}
                    type={'text'}
                    placeholder={props.altPlaceholder}
                    value={props.imageAlt.value()}
                    onInput={(e) => props.imageAlt.set(e.currentTarget.value)}
                />
                <ResetButton
                    field={props.imageAlt}
                    for={'image-alt'}
                    label={'Image Alt'}
                />
            </div>

            <label for={'tags'}>Tags:</label>
            <TagPicker
                id={'tags'}
                name={'tags'}
                tags={props.tags}
                knownTags={props.knownTags}
                onChange={(tags) => props.onTagsChange(tags)}
            />
        </fieldset>
    );
}
