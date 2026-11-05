import { NoHydration } from '@solidjs/web';
import { IconBundle } from '@sedaia/icons/solid';
import { Anchor } from '@sedaia/ui';

export default function GetInTouch() {
    return (
        <NoHydration>
            <section id={'indexContact'}>
                <h2>Get in touch</h2>
                <p>
                    Like what you see and want to work with me? Feel free to
                    shoot me an email or message me on Discord!
                </p>
                <div class={'contact-buttons'}>
                    <Anchor href="mailto:email@sakura-sedaia.com" emboss={true}>
                        <IconBundle name={'envelope'} /> Email
                    </Anchor>
                    <Anchor
                        href={'https://discord.com/users/705154478382252053'}
                        emboss={true}
                    >
                        <IconBundle name={'discord'} /> Direct Message
                    </Anchor>
                    <Anchor
                        href={'https://discord.com/invite/Qk4pfbG7Pf'}
                        emboss={true}
                    >
                        <IconBundle name={'discord'} /> Server
                    </Anchor>
                </div>
            </section>
        </NoHydration>
    );
}
