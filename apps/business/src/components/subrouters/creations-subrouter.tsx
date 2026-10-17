import SubRouter from '~/components/sections/shared/subrouter';
import { paths } from '~/router';
import { resolveCdnPath } from '@sedaia/cdnHelpers';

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
        <div class="subrouter-feature">
            <div>
                <h3>Creations</h3>
                <p>
                    Browse finished artwork and visual projects, including a
                    gallery of Minecraft inspired 3D renders.
                </p>
            </div>
            <div class="subrouter-feature__images">
                <img
                    src={resolveCdnPath(
                        '/creations/2025/renders/birthday-overlook/preview.webp',
                    )}
                    alt="Birthday Overlook render showing Minecraft style artwork"
                />
            </div>
        </div>
    );
}

export function RenderPreview() {
    return (
        <div>
            <h3>Render Gallery</h3>
            <p>Explore a gallery of all of my Renders.</p>
        </div>
    );
}
