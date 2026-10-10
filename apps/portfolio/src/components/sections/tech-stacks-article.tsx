import { Anchor } from '@sedaia/ui';

export default function TechStacksArticle() {
  return (
    <article id="tech-stacks">
      <h2>Technical Expertise</h2>
      <div class="tech-container">
        <div class="tech-list">
          <h3>Web Dev</h3>
          <ul id="web-frameworks">
            <li>
              <Anchor href="https://developer.mozilla.org/en-US/docs/Web/">
                HTML/CSS
              </Anchor>
              {' - Document structure and styling.'}
            </li>
            <li>
              <Anchor href="https://sass-lang.com/">SCSS</Anchor>
              {' - Advanced styling.'}
            </li>
            <li>
              <Anchor href="https://www.solidjs.com/">SolidJS</Anchor>
              {' - Reactive web framework.'}
            </li>
            <li>
              <Anchor href="https://www.typescriptlang.org/docs/">
                TypeScript
              </Anchor>
              {' - Interactive logic.'}
            </li>
          </ul>
        </div>
        <div class="tech-list">
          <h3>Other</h3>
          <ul id="other-expertise">
            <li>
              <Anchor href="https://kotlinlang.org/">Kotlin</Anchor>
              {
                ' - General-purpose JVM and multiplatform application development.'
              }
            </li>
            <li>
              <Anchor href="https://ktor.io/">Ktor</Anchor>
              {' - Backend APIs and server application development.'}
            </li>
            <li>
              <Anchor href="https://docs.blender.org/api/current/index.html">
                Blender Python API
              </Anchor>
              {' - 3D automation and tool scripting in Python.'}
            </li>
            <li>
              <Anchor href="https://www.python.org/">Python 3</Anchor>
              {' - General purpose software development.'}
            </li>
          </ul>
        </div>
      </div>
    </article>
  );
}
