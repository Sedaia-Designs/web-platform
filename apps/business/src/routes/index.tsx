import { Title } from '@solidjs/meta';
import Counter from '../components/Counter';
import Header from "../components/layouts/Standard";

export default function Home() {
  return (
    <main>
      <Title>Home - Solid App</Title>
      <Header
          title={"Sedaia Designs"}
          description={
            <p>
              Sedaia Designs, more commonly known as Sakura is a freelance
              software developer and Voxel 3D Artist specialising in Minecraft
              style 3D art, SolidJS websites, and Blender extension development.
            </p>
          }
          class={"index__header"}
          image={"/images/renders/char-env/hylian_sakura_in_rito.avif"}
      />
      <Counter />
      <p>
        Edit <code>src/routes/index.tsx</code> and save to reload.
      </p>
      <a
        href="https://v2.solidjs.com/"
        target="_blank"
        rel="noopener noreferrer"
      >
        Learn Solid
      </a>
    </main>
  );
}
