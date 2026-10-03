import { Title } from '@solidjs/meta';
import HeroHeader from "~/components/sections/shared/hero-header";

export default function Home() {
  return (
    <main>
      <Title>Home - Sedaia Designs</Title>
      <HeroHeader
          title={"Sedaia Designs"}
          image={"/images/headers/about.avif"}
          description=
              {
                <p>
                  Sedaia Designs, more commonly known as Sakura is a freelance
                  software developer and Voxel 3D Artist specialising in Minecraft
                  style 3D art, SolidJS websites, and Blender extension development.
                </p>
              }
          class={"index__header"}
      />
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
