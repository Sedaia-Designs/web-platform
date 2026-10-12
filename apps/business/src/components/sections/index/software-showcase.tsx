import ShowcaseItem from './showcase-item';

export default function SoftwareShowcase() {
    return (
        <section id={'indexSoftwareShowcase'} class={"showcase-contain"}>
            <h2>Software Examples</h2>
            <p>These are some of my Software-related projects including Websites and Plugins.</p>
            <div class={"showcase"}>
                <ShowcaseItem title="Project 1" description="Project 1 Description" imagePath="/images/headers/frostlight-studios-org-preview-preview.avif" href="/creations" linkLabel="View Project" />

                <ShowcaseItem title="Project 2" description="Project 2 Description" imagePath="/images/headers/frostlight-studios-org-preview-preview.avif" href="/creations" linkLabel="View Project" />

                <ShowcaseItem title="Project 3" description="Project 3 Description" imagePath="/images/headers/frostlight-studios-org-preview-preview.avif" href="/creations" linkLabel="View Project" />
            </div>
        </section>
    )
}
