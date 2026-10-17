import SubRouter from '~/components/sections/shared/subrouter';
import { paths } from '~/router';
import { resolveCdnPath } from '@sedaia/cdnHelpers';

interface ProjectsSubRouterProps {
    onClose: () => void;
}

export default function ProductsSubrouter(props: ProjectsSubRouterProps) {
    return (
        <SubRouter
            onClose={() => props.onClose()}
            baseRoute={paths.products()}
            routes={{
                'Blender Dev': {
                    href: '/blender-development',
                    previewPane: <BlenderDevPreview />,
                },
                SACR: {
                    href: '/sakura-character-rig',
                    previewPane: (
                        <div>
                            <h3>Sakura's Character Rig</h3>
                            <p>Explore the Sakura Character Rig project.</p>
                        </div>
                    ),
                },
            }}
            hoverPreview={
                <div class="subrouter-feature">
                    <div>
                        <h3>Products</h3>
                        <p>
                            Download tools and assets for Blender development
                            and Minecraft animation. Explore the PyCharm plugin
                            or Sakura's Character Rig to find features and
                            releases.
                        </p>
                    </div>
                    <div class="subrouter-feature__images">
                        <img
                            src={resolveCdnPath(
                                '/images/graphics/blend-dev-prototype.avif',
                            )}
                            alt="Blender Development plugin preview"
                        />
                        <img
                            src={resolveCdnPath(
                                '/images/graphics/character-rig-7.4.avif',
                            )}
                            alt="Sakura Character Rig interface preview"
                        />
                    </div>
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
