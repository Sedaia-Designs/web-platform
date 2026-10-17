import ShowcaseItem from './showcase-item';

export default function SoftwareShowcase() {
    return (
        <section id={'indexSoftwareShowcase'} class={'showcase-contain'}>
            <h2>Software Examples</h2>
            <p>
                These are some of my Software-related projects including
                Websites and Plugins.
            </p>
            <div class={'showcase'}>
                <ShowcaseItem
                    title="Blender Dev for Pycharm"
                    description={
                        <>
                            <p>
                                Blender Development is a PyCharm Plugin designed
                                to give Blender Extension developers integration
                                with Pycharm, including:
                            </p>
                            <ul>
                                <li>Integrated Blender Downloader</li>
                                <li>Debugger Integration</li>
                                <li>Automatic Linter Stub Setup</li>
                            </ul>
                        </>
                    }
                    imagePath="images/headers/blender-dev-thumbnail.avif"
                    action="/products/blender-development"
                    actionLabel="View Project"
                />

                <ShowcaseItem
                    title="Sakura's Character Rig"
                    description={
                        <>
                            <p>
                                SACR is an advanced, customizable, and
                                lightweight Minecraft character rig for Blender.
                            </p>
                            <ul>
                                <li>Mesh-deform based animation rig</li>
                                <li>Compatible with Blender 5.X</li>
                                <li>Runs on lower end systems</li>
                            </ul>
                        </>
                    }
                    imagePath="/images/headers/sr-gui-preview.avif"
                    action="/products/sakura-character-rig"
                    actionLabel="View Project"
                />
            </div>
        </section>
    );
}
