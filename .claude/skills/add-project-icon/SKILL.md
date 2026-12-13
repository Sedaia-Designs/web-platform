---
name: add-project-icon
description: Add SVG icons or brand logos to the @sedaia/icons package used by the Svelte and Solid IconBundle components. Use when adding, downloading, registering, or normalizing icons in packages/icons/src/assets/<category>/ or packages/icons/src/registry.ts.
---

# add-project-icon

## Description
Add SVG icons or brand logos to the @sedaia/icons package used by the Svelte and Solid IconBundle components. Use when adding, downloading, registering, or normalizing icons in packages/icons/src/assets/<category>/ or packages/icons/src/registry.ts.

## Usage
When the user wants to add or manage icons:
1. Download SVG files to `packages/icons/src/assets/<category>/`
2. Register the icon in `packages/icons/src/registry.ts`
3. Create or update the IconBundle component
4. Ensure proper licensing and attribution

## Example
User: "Add the sedaia logo to the icon registry"
Skill: Downloads the SVG, adds it to `packages/icons/src/assets/brand/sedaia.svg`, registers it in `registry.ts`, and updates the IconBundle component