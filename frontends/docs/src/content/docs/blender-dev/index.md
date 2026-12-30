---
title: Blender Dev
description: Development status and release history for Blender Dev.
sidebar:
    label: Overview
---

Blender Dev is still in development and has no stable release.

Blender Dev is a pre-release PyCharm plugin for creating, configuring, running, and debugging Blender add-ons and
extensions. It can discover, install, and remove compatible Blender versions, generate Blender project files, install
version-matched API stubs, and launch or debug projects through PyCharm.

The current release line focuses on making these workflows more reliable and easier to navigate. Project Blender Manager
keeps project launch settings synchronized with persisted state, restores cached Blender installations when a project opens,
and groups executable, run/debug, and environment controls by task.

:::caution[Pre-release software]
The plugin is under active development and is not yet production-hardened. Review release notes and known limitations before using it for critical work.
:::

## Project links

- [Product page](https://www.sedaia-designs.org/products/blender-development) — overview and downloads.
- [GitHub repository](https://github.com/Sedaia-Designs/blender_pycharm) — source code and development history.
- [Support Discord](https://discord.com/invite/Qk4pfbG7Pf) — community support.

## In development

[Blender Dev 1.0.0-beta.4](/blender-dev/versions/1.0.0-beta.4/) tracks the next beta release and its planned changes. Its [getting started guide](/blender-dev/versions/1.0.0-beta.4/getting-started/) covers installation and the development workflow.

## Development

Notes for people working on the plugin itself, independent of a release:

- [Contributing](/blender-dev/development/contributing/) — build, run, validate, and submit plugin changes.
- [Architecture overview](/blender-dev/development/architecture/) — learn how the plugin's services, state, and bundled runtime fit together.
- [Legacy feature-gap audit](/blender-dev/development/legacy-feature-gap-audit/) — review legacy capabilities that have not yet been reintroduced.
- [Sakura's notes and plans](/blender-dev/development/lead-notes-and-plans/) — the lead developer's notes, plans, and works in progress.

## Historical documentation

The [historical archive](/blender-dev/historical/) contains changelogs for earlier beta, snapshot, and alpha releases. These are release records, not setup or reference guides.
