import { Title } from '@solidjs/meta';
import StandardHeader from '~/components/sections/shared/standard-header';
import { IconBundle } from '@sedaia/icons/solid';
import { Anchor } from '@sedaia/ui';
import { resolveCdnPath } from '@sedaia/cdnHelpers';

export default function Contact() {
    return (
        <main>
            <Title>Contact - Sedaia Designs</Title>
            <StandardHeader
                title={'Contact me'}
                image={resolveCdnPath(
                    '/images/headers/commissions-preview.avif',
                )}
            />

            <section class={'contact__me'}>
                <h2 id={'contactMethods'}>Contact Methods</h2>
                <p class={'contact__me__intro'}>
                    Reach out directly through email or Discord.
                </p>
                <ul class={'contact__me__methods'}>
                    <li class={'contact__me__method'}>
                        <IconBundle name={'envelope'} />
                        <span class={'contact__me__label'}>Email:</span>
                        <a href={'mailto:email@sakura-sedaia.com'}>
                            email@sakura-sedaia.com
                        </a>
                    </li>
                    <li class={'contact__me__method'}>
                        <IconBundle name={'discord'} />
                        <span class={'contact__me__label'}>Discord:</span>
                        <Anchor href={'https://discord.com/invite/Qk4pfbG7Pf'}>
                            discord.com/invite/Qk4pfbG7Pf
                        </Anchor>
                    </li>
                </ul>
            </section>
        </main>
    );
}
