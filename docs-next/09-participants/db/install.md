---
package: "@brud/db"
version: "0.1.0"
status: stable
source: src/index.ts
---

# Install `@brud/db`

## Prerequisites

- **Node.js:** `>= 22.0.0` (required for built-in `node:sqlite` support in `SQLiteDriver` and `node:crypto`).
- **BrudOS runtime:** `@brud/kernel` (`^0.1.0`) and `@brud/sdk` (`^0.1.0`) installed in your composition.

## Installation

Install `@brud/db` into your BrudOS application:

```bash
npm install @brud/db
```

Or add it through the Brud CLI:

```bash
npx brud add @brud/db
```

## Verify the Install

Run a quick Node.js check to verify the package exports load and `DatabaseService` initializes cleanly:

```bash
node --input-type=module -e '
import { DatabaseService } from "@brud/db";
const db = new DatabaseService({ driver: "memory", encryptionKey: "verify-install-key" });
await db.initialize();
const ns = db.getNamespace("verify-caller");
await db.set(ns, "ping", { ok: true });
console.log(await db.get(ns, "ping"));
await db.shutdown();
'
```

Expected output:

```text
{ ok: true }
```
