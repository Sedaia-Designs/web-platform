import { Title } from '@solidjs/meta';
import StandardHeader from '~/components/sections/shared/standard-header';

export default function TermsAndConditions() {
    return (
        <main>
            <Title>Terms and Conditions</Title>
            <StandardHeader title={'Terms and Conditions'} />
            <article id={'terms-and-conditions'}>
                <h1>Render Use Terms</h1>
                <p>
                    Sedaia Designs reserves all rights in its original creative
                    contributions to the renders displayed on this website,
                    including original character rigs, environment design and
                    arrangement, lighting, effects, and compositing, except
                    where a render states otherwise.
                </p>
                <p>
                    Minecraft textures and other Minecraft assets remain the
                    property of Mojang and Microsoft. Other third-party
                    materials remain the property of their respective owners.
                    These terms grant no rights in those materials.
                </p>
                <p>
                    You may view these renders, share links to their pages, and
                    repost or redistribute the renders for noncommercial
                    purposes. When sharing a render, credit Sedaia Designs by
                    name, link to its original page when sharing online, and do
                    not present the work as your own. Keep any existing credits
                    and notices with the render.
                </p>
                <p>
                    This permission does not include selling a render, placing
                    it behind paid access, licensing it to others, using it in
                    advertising or paid promotion, or incorporating it into a
                    commercial product or service. Those uses require prior
                    written permission from Sedaia Designs and any other
                    applicable rights holder.
                </p>
                <p>
                    Sedaia Designs does not grant permission to collect these
                    renders for AI datasets or to use them to train or fine-tune
                    machine-learning or generative AI models. This restriction
                    applies to rights Sedaia Designs controls and does not limit
                    uses permitted by applicable law.
                </p>
                <p>
                    Commissioned renders may be subject to separate written
                    terms.
                </p>
                <p>
                    NOT AN OFFICIAL MINECRAFT PRODUCT OR SERVICE. NOT APPROVED
                    BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
                </p>

                <section aria-labelledby="gallery-notice-heading">
                    <h2 id="gallery-notice-heading">Gallery Notice</h2>
                    <p>
                        Original creative elements of these renders © Sedaia
                        Designs. Noncommercial sharing is permitted with credit
                        to Sedaia Designs and a link to the original page when
                        shared online. Selling, commercial use, AI training, and
                        dataset use are not authorized by Sedaia Designs.
                        Minecraft assets belong to Mojang and Microsoft. See the
                        Render Use Terms.
                    </p>
                    <p>
                        NOT AN OFFICIAL MINECRAFT PRODUCT OR SERVICE. NOT
                        APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
                    </p>
                </section>

                <section aria-labelledby="curated-notice-heading">
                    <h2 id="curated-notice-heading">Curated Section Notice</h2>
                    <p>
                        This collection features renders created by Sedaia
                        Designs using original rigs, composition, lighting, and
                        effects alongside Minecraft environment textures. Rights
                        in the original creative elements are reserved by Sedaia
                        Designs; Minecraft assets remain with Mojang and
                        Microsoft. You may share these renders for noncommercial
                        purposes with credit to Sedaia Designs and a link to the
                        original page when shared online. Selling, commercial
                        use, AI training, and dataset use are not authorized by
                        Sedaia Designs. See the Render Use Terms.
                    </p>
                    <p>
                        NOT AN OFFICIAL MINECRAFT PRODUCT OR SERVICE. NOT
                        APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.
                    </p>
                </section>
            </article>
        </main>
    );
}
