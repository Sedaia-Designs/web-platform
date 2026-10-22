import SubRouter from '~/components/sections/shared/subrouter';
import { paths } from '~/router';
import { resolveCdnPath } from '@sedaia/cdnHelpers';
import {
    ImageHeaderPreview,
    TextOnlyPreview,
} from './previews/subroute-preview';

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
                    previewPane: <CharacterRigRoutePreview />,
                },
            }}
            hoverPreview={<IndexPreview />}
        />
    );
}

function IndexPreview() {
    return (
        <TextOnlyPreview
            title="Products"
            aside={
                <p>
                    Find development tools, animation assets, features, and
                    releases.
                </p>
            }
        >
            <p>
                Download tools and assets for Blender development and Minecraft
                animation. Explore the PyCharm plugin or Sakura's Character Rig
                to find features and releases.
            </p>
        </TextOnlyPreview>
    );
}

export function BlenderDevPreview() {
    return (
        <ImageHeaderPreview
            title="Blender Development"
            headerImage={{
                src: resolveCdnPath(
                    '/images/graphics/blend-dev-prototype.avif',
                ),
                alt: 'Blender Development graphic',
            }}
            image={{
                src: resolveCdnPath(
                    '/images/headers/blend-dev-prototype-screenshot-preview.avif',
                ),
                alt: 'Blender Development interface preview',
            }}
        >
            <p>Explore Blender development projects.</p>
        </ImageHeaderPreview>
    );
}

export function CharacterRigRoutePreview() {
    return (
        <ImageHeaderPreview
            title="Sakura's Character Rig"
            headerImage={{
                src: resolveCdnPath(
                    '/images/graphics/character-rig-7-thumbnail.avif',
                ),
                alt: 'Sakura Character Rig graphic',
            }}
            image={{
                src: resolveCdnPath('/images/headers/sr-gui-preview.avif'),
                alt: 'Sakura Character Rig interface preview',
            }}
        >
            <p>Explore the Sakura Character Rig project.</p>
        </ImageHeaderPreview>
    );
}
