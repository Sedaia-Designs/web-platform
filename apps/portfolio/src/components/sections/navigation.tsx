import { Anchor } from '@sedaia/ui';

export default function Navigation() {
  return (
    <div id={'navigation'}>
      <Anchor href={'https://www.sakura-sedaia.com'} class={'navigation-logo'}>
        Portfolio
      </Anchor>
      <nav class="router right">
        <div class="nav-item">
          <Anchor href="https://www.sedaia-designs.org">Sedaia Designs</Anchor>
        </div>
        <div class="nav-item">
          <Anchor href="https://gitlab.com/SakuraSedaia">Gitlab</Anchor>
        </div>
      </nav>
    </div>
  );
}
