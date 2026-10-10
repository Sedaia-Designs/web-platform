import SubRouter from '~/components/sections/shared/subrouter';
import { paths } from '~/router';

interface ProjectsSubRouterProps {
    onClose: () => void;
}

export default function CreationsSubRouter(props: ProjectsSubRouterProps) {
    return (
        <SubRouter
            onClose={() => props.onClose()}
            baseRoute={paths.creations()}
            routes={{
                'Renders': {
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
        <div>
            <h3>Creations</h3>
            <p>Select a project to see its summary.</p>
        </div>
    )
}

export function RenderPreview() {
    return (
        <div>
            <h3>Render Gallery</h3>
            <p>Explore a gallery of all of my Renders.</p>
        </div>
    );
}
