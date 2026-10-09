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
                    previewPane: <BlenderDevPreview />,
                },
            }}
            hoverPreview={
                <div>
                    <h3>Projects</h3>
                    <p>Select a project to see its summary.</p>
                </div>
            }
        />
    );
}

export function BlenderDevPreview() {
    return (
        <div>
            <h3>Blender Development</h3>
            <p>Explore Blender development projects.</p>
        </div>
    );
}
