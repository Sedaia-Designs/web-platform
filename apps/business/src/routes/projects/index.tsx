import ProjectHeader from '~/components/sections/projects/project-header';
import StandardHeader from '~/components/sections/shared/standard-header';
import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { Title } from '@solidjs/meta';

export default function Projects() {
    return (
        <main>
            <Title>Projects - Sedaia Designs</Title>
            <StandardHeader
                title={'Sedaia Designs'}
                image={resolveCdnPath(
                    '/creations/2025/renders/birthday-overlook/preview.webp',
                )}
                class={'index__header'}
            />
        </main>
    );
}
