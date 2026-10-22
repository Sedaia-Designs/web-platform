import SubRouter from '~/components/sections/shared/subrouter';
import { paths } from '~/router';
import { resolveCdnPath } from '@sedaia/cdnHelpers';
import {
    TextHeaderImagePreview,
    TextOnlyPreview,
} from './previews/subroute-preview';

interface ProjectsSubRouterProps {
    onClose: () => void;
}

export default function CreationsSubRouter(props: ProjectsSubRouterProps) {
    return (
        <SubRouter
            onClose={() => props.onClose()}
            baseRoute={paths.creations()}
            routes={{
                Renders: {
                    href: '/renders',
                    previewPane: <RenderPreview />,
                },
            }}
            hoverPreview={<IndexPreview />}
        />
    );
}

function IndexPreview() {
    return (
        <TextOnlyPreview
            title="Creations"
            aside={<p>Explore artwork, visual projects, and 3D renders.</p>}
        >
            <p>
                Browse finished artwork and visual projects, including a gallery
                of Minecraft inspired 3D renders.
            </p>
        </TextOnlyPreview>
    );
}

export function RenderPreview() {
    return (
        <TextHeaderImagePreview
            title="Render Gallery"
            image={{
                src: resolveCdnPath(
                    '/creations/2025/renders/birthday-overlook/preview.webp',
                ),
                alt: 'Birthday Overlook render showing Minecraft style artwork',
            }}
        >
            <p>Explore a gallery of all of my Renders.</p>
        </TextHeaderImagePreview>
    );
}
