# TODO Log

Track each task with a **Status**: `To do`, `In progress`, `Blocked`, or `Done`. Update the status as work moves forward; use the notes below to record the outcome or what remains.

Statuses checked against `apps/business-svelte` on 2026-12-05.

| Task                                                                                            | Status      | Priority | Area     |
| ----------------------------------------------------------------------------------------------- | ----------- | -------- | -------- |
| [Complete the Render Gallery](#complete-the-render-gallery)                                     | Done        | High     | Business |
| [Improve Styling Consistency](#improve-styling-consistency)                                     | To do       | High     | Business |
| [Complete Products and Creations landing pages](#complete-products-and-creations-landing-pages) | In progress | Medium   | Business |
| [Complete all Sub router summaries](#complete-all-sub-router-summaries)                         | In progress | High     | Business |
| [Space the buttons in the Contact section](#space-the-buttons-in-the-contact-section)           | Done        | High     | Business |
| [Add scroll controls to the Showcase sections](#add-scroll-controls-to-the-showcase-sections)   | To do       | High     | Business |

## Task notes

### Complete the Render Gallery

The render gallery will be the home for all of my renders where they can be viewed and downloaded publicly, populated by `/v1/creations/renders` which contains all the data necessary for each render.

**Release gates:** Renders are shown in a mosaic grid making use of the Image Modal component. The actual on-site images that the user sees initially are the smaller thumbnail images to facilitate quick loading. When the Image Modal is opened, the preview image is selected and shown on the Image modal itself, and the download will download the original high resolution file.

**Outcome:** `/creations/renders` shows a grid of thumbnails; opening one shows its preview in `RenderModal`, whose download link fetches the original image. It moves to `/v2/creations/renders` after the admin panel is published (see `Render Panel Issues.md`).

### Improve Styling Consistency

The current styling for the business website is inconsistent and has a few glaring issues that need to be addressed, as well as incomplete styling on the Asset download pages.

### Complete Products and Creations landing pages

The `/products/` and `/creations/` routes currently show a standard header followed by a placeholder section. Build landing-page content that introduces the available work and links to the existing Blender Development and Sakura Character Rig product pages and the Renders creation page.

**Remaining:** `/products` is built. `/creations` still shows `PlaceholderPage`.

### Complete all Sub router summaries

The Products subrouter links to Blender Development and Sakura Character Rig, while the Creations subrouter links to Renders. Their preview panes currently use brief generic text, and each parent preview asks visitors to select a project. Replace these with useful summaries of each destination so the navigation explains what visitors will find before they open a page.

**Remaining:** the Products and Creations group previews have real summaries now (`packages/ui/src/svelte/components/routing/navbar/subroutes.ts`). The link previews are still one-liners: "Explore Blender development projects.", "Explore the Sakura Character Rig project." and "Explore a gallery of all of my Renders."

### Space the buttons in the Contact section

Alongside spacing the buttons so they're not grouped together, I added some extra styling to improve the distinctness of the section.

### Add scroll controls to the Showcase sections

Convert the two Showcase sections in the index with a special carousel that allows users to scroll. The Styling already sets the section up to scroll horizontally, I just need to add in the actual controls to make scrolling easier.

**Remaining:** `RenderShowcase.svelte` scroll-snaps horizontally but has no controls yet.
