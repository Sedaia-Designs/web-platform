import { children as resolveChildren, Show } from "solid-js";
import { JSX } from "@solidjs/web"
import {Anchor, IconBundle} from "@sedaia/ui";

const DEFAULT_NAME = "Sedaia Designs";
const DEFAULT_IMAGE = "/images/headers/about.avif";

interface HeaderProps {
  children?: JSX.Element;
  class?: string;
  title: JSX.Element | string;
  description?: JSX.Element | string;
  image?: string;
}

export default function Header({
                                 children,
                                 title = DEFAULT_NAME,
                                 description,
                                 image = DEFAULT_IMAGE,
                                 class: className,
                               }: HeaderProps) {
  const resolvedChildren = resolveChildren(() => children);

  return (
      <header class={`header__container ${className || ""}`}>
        <div
            class="header__background"
            style={image ? { "background-image": `url(${image})` } : undefined}
        />

        <div class={"header__content"}>
          <h1
              style={{
                "margin-bottom": resolvedChildren.toArray().length ? "initial" : 0,
              }}
          >
            {title}
          </h1>
          <div class={"header__children"}>
            <Show when={description !== undefined}>{description}</Show>
            <Show when={resolvedChildren.toArray().length > 0}>
              {resolvedChildren()}
            </Show>
          </div>

          <div
              class={"header__social-links"}
              style={{ "margin-top": description !== undefined ? "1rem" : "0" }}
          >
            <Anchor href={"https://youtube.com/c/SakuraSedaia"}>
              <IconBundle name={"youtube"} />{" "}
              <span class={"index__header-link-text"}>Youtube</span>
            </Anchor>
            <Anchor href={"https://codeberg.org/SakuraSedaia"}>
              <IconBundle name={"codeberg"} />{" "}
              <span class={"index__header-link-text"}>Codeberg</span>
            </Anchor>
            <Anchor href={"https://github.com/SakuraSedaia"}>
              <IconBundle name={"github"} />{" "}
              <span class={"index__header-link-text"}>Github</span>
            </Anchor>
          </div>
        </div>
      </header>
  );
}
