import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { Show } from 'solid-js';
import { renderDateString } from '@sedaia/ui';

export default function PlaceholderSection(props: { releaseDate?: Date }) {
    const path = location.pathname;
    const routeText = `${path.charAt(1).toUpperCase()}${path.slice(2)}`;

    return (
        <section id={'placeholderSection'}>
            <h1>Sorry, the {routeText} page is still under construction</h1>
            <Show
                when={props.releaseDate}
                fallback={
                    <p>
                        It is unknown when this page will be completed, please
                        check back again later!
                    </p>
                }
                keyed={true}
            >
                {(key) => (
                    <p>
                        This page is planned for publishing on{' '}
                        <strong>{renderDateString(key)}</strong>
                    </p>
                )}
            </Show>
            <img
                src={resolveCdnPath('images/sakuraworking.avif')}
                alt={'Sakura building the site'}
                style={'width: 80%;'}
            />
        </section>
    );
}
