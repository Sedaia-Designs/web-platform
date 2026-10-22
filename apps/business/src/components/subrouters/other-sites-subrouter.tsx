import SubRouter from '~/components/sections/shared/subrouter';
import { socialLinks } from '~/components/sections/shared/social-links';
import { TextOnlyPreview } from './previews/subroute-preview';

function DocumentationPreview() {
    return (
        <TextOnlyPreview title="Documentation ↗">
            <p>
                Read setup guides, product references, and release notes for
                Blender Development and Sakura Character Rig.
            </p>
        </TextOnlyPreview>
    );
}

function SocialPreview(props: { label: string; description: string }) {
    return (
        <TextOnlyPreview title={props.label}>
            <p>{props.description}</p>
        </TextOnlyPreview>
    );
}

function IndexPreview() {
    return (
        <TextOnlyPreview
            title="Explore Sedaia Designs"
            aside={
                <p>
                    Find product documentation, creative work, videos, and
                    source code.
                </p>
            }
        >
            <p>
                Visit related Sedaia Designs sites for product guides, artwork,
                videos, and source code.
            </p>
        </TextOnlyPreview>
    );
}

export default function OtherSitesSubrouter(props: { onClose: () => void }) {
    return (
        <SubRouter
            onClose={props.onClose}
            baseRoute={'/explore'}
            baseLabel={'Explore'}
            routes={{
                Documentation: {
                    href: 'https://docs.sedaia-designs.org',
                    previewPane: <DocumentationPreview />,
                },
                ...Object.fromEntries(
                    socialLinks.map((social) => [
                        social.label,
                        {
                            href: social.href,
                            previewPane: (
                                <SocialPreview
                                    label={social.label}
                                    description={social.description}
                                />
                            ),
                        },
                    ]),
                ),
            }}
            hoverPreview={<IndexPreview />}
        />
    );
}
