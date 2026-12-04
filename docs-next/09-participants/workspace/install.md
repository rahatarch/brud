---
package: "@brud/workspace"
version: "0.1.0"
status: stable
source: src/index.ts
---

# Install `@brud/workspace`

## Prerequisites

- **Node.js:** `>= 22.0.0`
- **BrudOS runtime:** `@brud/kernel` (`^0.1.0`) and `@brud/sdk` (`^0.1.0`) installed in your composition.

## Installation

Install `@brud/workspace` into your BrudOS application:

```bash
npm install @brud/workspace
```

Or add it through the Brud CLI:

```bash
npx brud add @brud/workspace
```

## Verify the Install

Run a quick Node.js check to verify the package exports load and `WorkspaceAuthority` normalizes a workspace path:

```bash
node --input-type=module -e '
import { WorkspaceAuthority } from "@brud/workspace";
const ws = new WorkspaceAuthority("/tmp/my-app/");
console.log({ path: ws.getWorkspacePath(), roots: ws.getRoots() });
'
```

Expected output:

```text
{ path: '/tmp/my-app', roots: [ '/tmp/my-app' ] }
```
