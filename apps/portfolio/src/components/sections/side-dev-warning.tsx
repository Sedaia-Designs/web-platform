import { Anchor } from '@sedaia/ui';

export default function SiteDevWarning() {
  return (
    <aside class="site-moved">
      <h2>There's been a shakeup!</h2>
      <p>
        This new portfolio is taking over the domain. The previous Sedaia
        Designs website has moved to{' '}
        <Anchor href="https://sedaia-designs.org" target={'_self'}>
          sedaia-designs.org
        </Anchor>
        .
      </p>
    </aside>
  );
}
