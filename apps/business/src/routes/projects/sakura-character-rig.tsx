import ProjectHeader from '~/components/sections/projects/project-header';

export default function SacrPage() {
    return (
        <main>
            <ProjectHeader
                title={"Sakura's Character Rig"}
                description={
                    <p>
                        An Advanced, Customizable, and Lightweight Minecraft
                        character rig for Blender.
                    </p>
                }
                image={'/images/headers/sr-gui.avif'}
            />
        </main>
    );
}
