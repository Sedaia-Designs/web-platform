---
title: SACR 7.4.1 Changelog
description: SACR 7.4.1 release notes.
sidebar:
    label: Changelog
    order: 3
---

**Released:** 2025-12-20

> Blender 5.0 (stated)

### Fixed

- Corrected inverted pupil opacity, where `0` enabled the pupil and `1` caused a blackout.
- Prevented iris and sclera colors from reverting to white when the emission mask is enabled.
- Made the Hidden Stuff bone collection hidden by default.

### Lite Rig

- Removed all objects in the Accessories collection.
- Simplified mesh geometry.
- Removed supporting bones for the hair rig.
- Removed properties and materials associated with removed meshes.
- Removed eye sparkles and lattices.
- Removed all bevel and subdivision modifiers.
- Disabled the face rig by default.
- Dissolved the Mesh collection.
- Disabled selection of all meshes.
