import { Title } from '@solidjs/meta';
import { Loading } from 'solid-js';
import './App.scss';
import { paths, Router } from '~/router';
import { RouteContainer, RouteItem } from '@sedaia/ui';

export default function App() {
  return (
    <Router>
      {(props) => (
        <>
          <Title>Sedaia Business</Title>
          <RouteContainer>
            <RouteItem name="Home" href={paths()} />
            <RouteItem name="Users" href={paths.users()} />
          </RouteContainer>
          <Loading fallback={<main>Loading…</main>}>{props.children}</Loading>
        </>
      )}
    </Router>
  );
}
