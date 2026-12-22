---
package: "@brud/filesystem"
version: "0.1.0"
status: stable
source: src/participant.ts
---

# Install `@brud/filesystem`

## Prerequisites

- **Node.js:** `>= 22.0.0`
- **BrudOS runtime:** `@brud/kernel` (`^0.1.2`) and `@brud/sdk` (`^0.1.2`) installed in your composition.

## Installation

```bash
npm install @brud/filesystem
```

Recommended companion for the workspace root:

```bash
npm install @brud/workspace
```

## Verify the Install

```bash
node --input-type=module -e '
import { BrudFileSystem, DurableNodeStorageDriver } from "@brud/filesystem";
console.log(typeof BrudFileSystem, typeof DurableNodeStorageDriver);
'
```

Expected output:

```text
function function
```
