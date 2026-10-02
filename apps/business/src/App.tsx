import {Link, Title} from '@solidjs/meta';
import { Loading } from 'solid-js';
import { paths, Router } from '~/router';
import '~/styles/apps.scss';
import { RouteContainer, RouteItem } from '@sedaia/ui';

// noinspection JSUnusedGlobalSymbols -- SolidJS uses this default export as the app entry point.
export default function App() {
  return (
    <Router>
      {(props) => (
        <>
          <Title>Sedaia Business</Title>
          <Link rel={"icon"} href={"images/icon/favicon.ico"} />
          <RouteContainer>
            <RouteItem name={"Home"} href={paths()} />
            <RouteItem name={"Users"} href={paths.users()} />
            <RouteItem name={"Portfolio"} href={"https://sakura-sedaia.com"} />
          </RouteContainer>
          <Loading fallback={<main>Loading…</main>}>{props.children}</Loading>
        </>
      )}
    </Router>
  );
}
