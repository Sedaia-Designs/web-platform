# @sedaia/ui

Shared SolidJS 2 components for the Sedaia applications. The package exports
`Button`, `Href`, `ImageModal`, `Markdown`, `Switch`, and
`parseMarkdown` with their public prop and token types.

```tsx
import { Button, Href, Markdown, Switch } from '@sedaia/ui';

<Button type="button" onClick={() => alert('Clicked')}>
    Click me
</Button>;
<Href href="https://example.com">Example</Href>;
<Markdown content="**Bold text**" />;
<Switch id="preview" label="Show preview" />;
```

Icons come from `@sedaia/icons`: import `IconBundle` and the `IconName` type
from `@sedaia/icons/solid`. `GridItemWithIcon` uses it internally, and the
library build leaves it external so each app compiles the icon source once.

Components expose class names for each site's own styles. The optional
`@sedaia/ui/styles.css` positions `ImageModal` over the page and keeps
`IconBundle` inline at the surrounding text size. Sites supply colors and all
other visual styling.

## Building

Run `pnpm nx build ui` to build the library.

## Running unit tests

Run `pnpm nx test ui` to execute the unit tests via [Vitest](https://vitest.dev/).
