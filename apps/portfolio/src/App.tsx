import { createSignal } from 'solid-js';
import { inject } from '@vercel/analytics';
import './app.scss';
import BackgroundArticle from './components/sections/background-article';
import BackupSoftwareProjectsArticle from './components/sections/backup-software-projects-article.tsx';
import RenderProjectsArticle from './components/sections/render-projects-article';
import TechStacksArticle from './components/sections/tech-stacks-article';
import Header from './components/sections/header';
import Navigation from './components/sections/navigation';
import CollageButton from './components/collage-button';
import SiteDevWarning from './components/sections/side-dev-warning';
import Contact from '~/components/sections/get-in-touch.tsx';
import SiteFootnote from '~/components/sections/site-footnote';
import { resolveCdnPath } from '@sedaia/cdnHelpers';

// Production only: in development, inject() loads its debug script from
// va.vercel-scripts.com, which the public asset rules do not allow.
if (import.meta.env.PROD) inject({ mode: 'production' });

// The app root: the central content component — the document shell lives in
// src/Document.tsx.
export default function App() {
  const [blur, setBlur] = createSignal(true);
  let main: HTMLElement | undefined;

  return (
    <main
      ref={main}
      class={{ 'blur-backdrop': blur() }}
      style={{
        'background-image': `url(${resolveCdnPath('/images/portfolio/render-collage.avif')})`,
      }}
    >
      <CollageButton
        onClick={() => setBlur((isBlurred) => !isBlurred)}
        b={blur()}
      />

      <div class="container" id="portfolio-content" inert={!blur()}>
        <SiteDevWarning />
        <Navigation />
        <Header />
        <BackgroundArticle />
        <TechStacksArticle />
        <BackupSoftwareProjectsArticle />
        <RenderProjectsArticle />
        <Contact />
        <SiteFootnote />
      </div>
    </main>
  );
}
