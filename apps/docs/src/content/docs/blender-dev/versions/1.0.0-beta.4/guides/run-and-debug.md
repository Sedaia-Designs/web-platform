---
title: Run and debug in Blender
description: Launch Blender from PyCharm, attach the debugger, and control an active runtime session.
sidebar:
    order: 2
---

Blender Development provides a **Blender** run configuration for lightweight launches and full debug sessions.

## Prerequisites

- PyCharm 2026.1 or newer
- Blender 4.2 or newer
- A project configured in **Project Blender Manager**

## Configure a launch

1. Open **Project Blender Manager**.
2. Select a detected Blender installation, or enable **Use a custom installation path** and choose the executable or
   application bundle.
3. Under **Run and Debug**, confirm the project source folder and add-on symlink name.
4. Set optional Blender arguments, log level, environment variables, and extra script directories.
5. Open **Run > Edit Configurations** and add a **Blender** configuration.

Project Blender Manager saves changes as you edit. Project environment variables override application-level variables with
the same name. Additional Blender arguments are appended to the generated launch command.

## Run or debug

- **Run** starts Blender and attempts to refresh and enable the configured add-on or extension. This is useful for testing, but does not have Hot Reloading or advanced debug features attached.
- **Debug** starts the bundled runtime, loads the configured add-on roots, starts `debugpy`, and asks PyCharm to attach automatically.

Enable **Reload on Save** in **Project Blender Manager** to reload the configured add-on after saving files during a Debug session.

:::caution
The debug attach workflow requires PyCharm 2026.1 or newer. Older versions do not provide the required Python DAP/debugpy integration.

Future versions may include integration of the pydev debugger.
:::

## Runtime commands

While a Debug runtime session is active, use these commands from the Tools menu or plugin tool window:

- **Run Script** sends the selected Python file to Blender. It is also available from the Python editor context menu.
- **Reload Add-on** reloads the configured add-on or extension.
- **Stop Blender** ends the active Blender process.

The generated bootstrap script and runtime session state are removed when Blender exits. Stale scripts are cleaned on a later IDE startup.
