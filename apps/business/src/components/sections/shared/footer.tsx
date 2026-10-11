import { Anchor } from '@sedaia/ui';

export default function Footer() {
    return (
        <footer>
            <div class={'grid-container'}>
                <div class={'grid-item'}>
                    <ul>
                        <h2>Standard</h2>
                        <li>
                            <Anchor href={'/'}>Home</Anchor>
                        </li>
                        <li>
                            <Anchor href={'/contact'}>Contact</Anchor>
                        </li>
                    </ul>
                </div>
                <div class={'grid-item'}>
                    <ul>
                        <h2>Projects</h2>
                        <li>
                            <Anchor href={'/projects/blender-development'}>
                                Blender Development
                            </Anchor>
                        </li>
                        <li>
                            <Anchor href={'/projects/sakura-character-rig'}>
                                Sakura Character Rig
                            </Anchor>
                        </li>
                    </ul>
                </div>

                <div class={'grid-item'}>
                    <ul>
                        <h2>Creations</h2>
                        <li>
                            <Anchor href={'/creations/renders'}>Renders</Anchor>
                        </li>
                    </ul>
                </div>
            </div>
            <div class={'license'}>
                <div>
                    Copyright &copy; 2026 Sedaia Designs, All Rights Reserved,{' '}
                    <Anchor href={'/terms-and-conditions'}>
                        Terms and Conditions
                    </Anchor>
                    ,{' '}
                    <Anchor href={'/privacy-policy/web'}>Privacy Policy</Anchor>
                </div>
            </div>
        </footer>
    );
}
