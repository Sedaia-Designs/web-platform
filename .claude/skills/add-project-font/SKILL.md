---
name: add-project-font
description: Add or update fonts, including Google Fonts, as project-local assets with licenses and font-face declarations. Use when installing a font, changing font files, or replacing an external font CDN.
---

# add-project-font

## Description
Add or update fonts, including Google Fonts, as project-local assets with licenses and font-face declarations. Use when installing a font, changing font files, or replacing an external font CDN.

## Usage
When the user wants to add or update a font:
1. Download the font files to `assets/fonts`
2. Generate font-face declarations in the appropriate CSS/Sass file
3. Update the project's font configuration
4. Preserve required licenses and attribution

## Example
User: "Add Roboto font to the project"
Skill: Downloads Roboto from Google Fonts, places files in `assets/fonts/roboto/`, adds declarations to `src/styles/fonts.css`, and updates the project configuration