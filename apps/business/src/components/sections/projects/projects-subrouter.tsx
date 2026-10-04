import SubRouter from '~/components/sections/shared/subrouter';
import { paths } from '~/router';

interface ProjectsSubRouterProps {
    onClose: () => void;
}

export default function ProjectsSubRouter(props: ProjectsSubRouterProps) {
    return (
        <SubRouter
            onClose={() => props.onClose()}
            baseRoute={paths.projects()}
            routes={{
                'Blender Dev': {
                    href: '/blender-development',
                    previewPane: <BlenderDevPreview />,
                },
                'Sakura Character Rig': {
                    href: '/sakura-character-rig',
                    previewPane: (
                        <div>
                            <h3>Sakura Character Rig</h3>
                            <p>Explore the Sakura Character Rig project.</p>
                        </div>
                    ),
                },
                'Web Platform': {
                    href: '/web-platform',
                    previewPane: (
                        <div>
                            <h3>Web Platform</h3>
                            <p>Explore the Sedaia web platform.</p>
                        </div>
                    ),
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
