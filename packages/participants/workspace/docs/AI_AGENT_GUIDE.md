# `@brud/workspace` AI Agent Guide

1. **Always set `workspace.path`** (or `workspace.root`) in startup options—`@brud/workspace` refuses to start if it is missing or empty.
2. **Use `brud.workspace` as the boundary source:** When wiring filesystem or project-scoped tools, read `getWorkspacePath()` from `brud.workspace` instead of hardcoding paths.
