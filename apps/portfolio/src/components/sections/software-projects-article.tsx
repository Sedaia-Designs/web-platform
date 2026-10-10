import { ProgrammingResponse } from '~/lib/types.ts';
import { For, Loading } from 'solid-js';
import { Markdown } from '@sedaia/ui';
import { Anchor } from '@sedaia/ui';

export default function SoftwareProjectsArticle(props: {
  content: ProgrammingResponse[];
}) {
  function ProjectLink(props: { href?: string; children: Element | string }) {
    return (
      <div class={'project-link'}>
        <Anchor href={props.href}>{props.children}</Anchor>
      </div>
    );
  }

  return (
    <article id={'software-projects'}>
      <h2>Software Projects</h2>
      <p>
        A collection of technical achievements in software engineering, custom
        tooling, and workflow automation designed to solve real-world pipeline
        challenges and provide practical utility to designers and developers.
      </p>

      <Loading fallback={<span>Loading...</span>}>
        <For each={props.content}>
          {(project) => (
            <div class={'project-container'}>
              <h3>{project.title}</h3>
              <div class={'router left'}>
                <ProjectLink href={project.projectPage}>
                  Project Page
                </ProjectLink>
                <ProjectLink href={project.sourceCode}>Source</ProjectLink>
                <ProjectLink href={project.documentation}>
                  Documentation
                </ProjectLink>
              </div>

              <Markdown content={project.description} />
            </div>
          )}
        </For>
      </Loading>
    </article>
  );
}
