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
                    title="Project 2"
                    description="Project 2 Description"
                    imagePath="/images/headers/frostlight-studios-org-preview-preview.avif"
                    action="/creations"
                    actionLabel="View Project"
                />
            </div>
        </section>
    );
}
