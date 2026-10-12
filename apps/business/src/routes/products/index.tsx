import StandardHeader from '~/components/sections/shared/standard-header';
import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { Title } from '@solidjs/meta';
import PlaceholderSection from '~/components/sections/shared/placeholder';

export default function Products() {
    return (
        <main>
            <Title>Products - Sedaia Designs</Title>
            <StandardHeader
                title={'Sedaia Designs'}
                image={resolveCdnPath(
                    '/creations/2025/renders/birthday-overlook/preview.webp',
                )}
                class={'index__header'}
            />
            <PlaceholderSection releaseDate={new Date(2026, 10, 30)} />
        </main>
    );
}
