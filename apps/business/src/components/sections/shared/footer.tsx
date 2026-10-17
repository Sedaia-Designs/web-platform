import { Anchor } from '@sedaia/ui';
import { For } from 'solid-js';
import { socialLinks } from './social-links';

export default function Footer() {
    return (
        <footer>
            <div class={'grid-container'}>
                <div class={'grid-item'}>
                    <h2>Site</h2>
                    <ul>
                        <li>
                            <Anchor href={'/'}>Home</Anchor>
                        </li>
                        <li>
                            <Anchor href={'/contact'}>Contact</Anchor>
                        </li>
                    </ul>
                </div>
                <div class={'grid-item'}>
                    <h2>Products</h2>
                    <ul>
                        <li>
                            <Anchor href={'/products'}>All products</Anchor>
                        </li>
                        <li>
                            <Anchor href={'/products/blender-development'}>
                                Blender Development
                            </Anchor>
                        </li>
                        <li>
                            <Anchor href={'/products/sakura-character-rig'}>
                                Sakura Character Rig
                            </Anchor>
                        </li>
                    </ul>
                </div>

                <div class={'grid-item'}>
                    <h2>Creations</h2>
                    <ul>
                        <li>
                            <Anchor href={'/creations'}>All creations</Anchor>
                        </li>
                        <li>
                            <Anchor href={'/creations/renders'}>Renders</Anchor>
                        </li>
                    </ul>
                </div>
                <div class={'grid-item'}>
                    <h2>Explore</h2>
                    <ul>
                        <li>
                            <Anchor href={'/explore'}>Explore</Anchor>
                        </li>
                        <li>
                            <Anchor href={'https://docs.sedaia-designs.org'}>
                                Documentation
                            </Anchor>
                        </li>
                    </ul>
                </div>
                <div class={'grid-item'}>
                    <h2>Social</h2>
                    <ul>
                        <For each={socialLinks}>
                            {(social) => (
                                <li>
                                    <Anchor href={social.href}>
                                        {social.label}
                                    </Anchor>
                                </li>
                            )}
                        </For>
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
