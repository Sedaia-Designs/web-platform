import { Anchor } from '@sedaia/ui';

// The business site's policies cover the whole web platform, portfolio included.
export default function SiteFootnote() {
  return (
    <footer class="site-footnote">
      <p>
        This site is covered by the Sedaia Designs{' '}
        <Anchor href="https://www.sedaia-designs.org/privacy-policy/web">
          Privacy Policy
        </Anchor>{' '}
        and{' '}
        <Anchor href="https://www.sedaia-designs.org/terms-and-conditions">
          Terms and Conditions
        </Anchor>
        .
      </p>
    </footer>
  );
}
