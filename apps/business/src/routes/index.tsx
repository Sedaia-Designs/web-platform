import { Title } from '@solidjs/meta';
import StandardHeader from '~/components/sections/shared/standard-header';
import { JSX } from '@solidjs/web';
import { IconBundle, IconNames } from '@sedaia/ui';
import { resolveCdnPath } from '@sedaia/cdnHelpers';

function IndexServiceGrid(props: { children: JSX.Element }) {
    return <div class={'grid-container'}>{props.children}</div>;
}

function IndexServiceCard(props: {
    title: string;
    icon: IconNames;
    description: JSX.Element;
}) {
    return (
        <div class={'grid-item'}>
            <IconBundle name={props.icon} />
            <h3>
                {props.title}
            </h3>
            {props.description}
        </div>
    );
}

export default function Home() {
    return (
        <main>
            <Title>Home - Sedaia Designs</Title>
            <StandardHeader
                title={'Sedaia Designs'}
                image={resolveCdnPath('/creations/2025/renders/birthday-overlook/preview.webp')}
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
            <section id={'indexServices'}>
                <h2>Services</h2>
                <p>
                    I can assist with a variety of tasks, ranging from simple
                    asset creation, render making, and website design using my
                    favorite technologies, and will do my best to meet you at
                    your needs.
                </p>
                <IndexServiceGrid>
                    <IndexServiceCard
                        title={'Frontend Web Components'}
                        icon={'skin-downloader'}
                        description={
                            <p>
                                I can help create smaller, reactive components
                                in whatever framework you need
                            </p>
                        }
                    />
                    <IndexServiceCard
                        title={'Full Frontend Development'}
                        icon={'quick-access'}
                        description={
                            <p>
                                I can perform work creating a bespoke, web
                                frontend for your project
                            </p>
                        }
                    />
                    <IndexServiceCard
                        title={'Blender Assets'}
                        icon={'rig-renaming'}
                        description={<p>Create beautiful, optimized Voxel assets for Blender, exportable to other softwares</p>}
                    />
                    <IndexServiceCard
                        title={'Renders'}
                        icon={'blender-bw'}
                        description={
                            <p>
                                I can render your ideas with Minecraft as a base
                                medium
                            </p>
                        }
                    />
                </IndexServiceGrid>
            </section>
            <section id={'indexShowcase'}></section>
            <section id={'indexBlog'}></section>
            <section id={'indexContact'}></section>
        </main>
    );
}
