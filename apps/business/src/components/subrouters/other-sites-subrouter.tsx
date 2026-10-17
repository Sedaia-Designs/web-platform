import SubRouter from '~/components/sections/shared/subrouter';
import { socialLinks } from '~/components/sections/shared/social-links';

export default function OtherSitesSubrouter(props: { onClose: () => void }) {
    return (
        <SubRouter
            onClose={props.onClose}
            baseRoute={'/explore'}
            baseLabel={'Explore'}
            routes={{
                Documentation: {
                    href: 'https://docs.sedaia-designs.org',
                    previewPane: (
                        <div>
                            <h3>Documentation</h3>
                            <p>
                                Read setup guides, product references, and
                                release notes for Blender Development and Sakura
                                Character Rig.
                            </p>
                        </div>
                    ),
                },
                ...Object.fromEntries(
                    socialLinks.map((social) => [
                        social.label,
                        {
                            href: social.href,
                            previewPane: (
                                <div>
                                    <h3>{social.label}</h3>
                                    <p>{social.description}</p>
                                </div>
                            ),
                        },
                    ]),
                ),
            }}
            hoverPreview={
                <div class="subrouter-feature">
                    <div>
                        <h3>Explore Sedaia Designs</h3>
                        <p>
                            Visit related Sedaia Designs sites for product
                            guides, artwork, videos, and source code.
                        </p>
                    </div>
                    <div class="subrouter-feature__images subrouter-feature__images--logo">
                        <img
                            src="https://docs.sedaia-designs.org/favicon.svg"
                            alt="Sedaia Designs documentation logo"
                        />
                    </div>
                </div>
            }
        />
    );
}
