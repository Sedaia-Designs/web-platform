# @sedaia/ui

Shared SolidJS 2 components for the Sedaia applications. The package exports
`Button`, `Href`, `IconBundle`, `ImageModal`, `Markdown`, `Switch`, and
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

`IconBundle` uses external SVG symbols. Copy the 27 files in
`packages/ui/assets/vectors` into an application's `public/images/vectors`
directory, or pass `assetBasePath` to point it at another served directory.
For example, `<IconBundle name="github" assetBasePath="/icons" />` requests
`/icons/github.svg#github`. Supported names are available as the exported
`IconBundleName` type or as `keyof IconNames`.

Components expose class names for each site's own styles. The optional
`@sedaia/ui/styles.css` positions `ImageModal` over the page and keeps
`IconBundle` inline at the surrounding text size. Sites supply colors and all
other visual styling.

## Building

Run `pnpm nx build ui` to build the library.

## Running unit tests

Run `pnpm nx test ui` to execute the unit tests via [Vitest](https://vitest.dev/).
