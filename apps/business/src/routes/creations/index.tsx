import { Title } from '@solidjs/meta';
import StandardHeader from '~/components/sections/shared/standard-header';
import { resolveCdnPath } from '@sedaia/cdnHelpers';
import PlaceholderSection from '~/components/sections/shared/placeholder';

export default function Renders() {
    return (
        <main>
            <Title>Creations - Sedaia Designs</Title>
            <StandardHeader
                title={'Sedaia Designs'}
                image={resolveCdnPath(
                    '/creations/2025/renders/birthday-overlook/preview.webp',
                )}
                description={
                    <p>
                        Sedaia Designs, more commonly known as Sakura is a
                        freelance software developer and Voxel 3D Artist
                        specialising in Minecraft style 3D art, SolidJS
                        websites, and Blender extension development.
                    </p>
                }
                class={'index__header'}
            />
            <PlaceholderSection releaseDate={new Date(2026, 10, 30)} />
        </main>
    );
}
