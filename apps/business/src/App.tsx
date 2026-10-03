import {Link, Title} from '@solidjs/meta';
import { Loading } from 'solid-js';
import { paths, Router } from '~/router';
import '~/styles/apps.scss';
import {IconBundle, RouteContainer, RouteItem} from '@sedaia/ui';

// noinspection JSUnusedGlobalSymbols -- SolidJS uses this default export as the app entry point.
export default function App() {
  return (
    <Router>
      {(props) => (
        <>
          <Title>Sedaia Business</Title>
          <Link rel={"icon"} href={"images/icon/favicon.ico"} />
          <div class={"nav-ribbon"}>
            <a class={"logo-link"} href={"/"}>
              <div class={"logo-link__text"}>
                <img src={"/images/icon/sedaia-logo.svg"} alt={"Logo"} />
              </div>
            </a>
            <RouteContainer>
              <RouteItem href={paths()}>Home</RouteItem>
              <RouteItem href={paths.users()}>Users</RouteItem>
              <RouteItem href={"https://sakura-sedaia.com"} class={"portfolio-link"}>
                <div class={"portfolio-link__text"}>
                  Portfolio
                  <IconBundle name={"heart-book"} />
                </div>
              </RouteItem>
            </RouteContainer>
          </div>

          <Loading fallback={<main>Loading…</main>}>{props.children}</Loading>
        </>
      )}
    </Router>
  );
}
