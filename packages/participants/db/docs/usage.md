---
package: "@brud/db"
version: "0.1.0"
status: stable
source: src/participant.ts
---

# Using `@brud/db`

## 1. Boot in a BrudOS Composition

Register `@brud/db` in `brud.config.json` (or pass `createService` when booting programmatically) and configure the driver options:

```json
{
  "services": [
    {
      "package": "@brud/db",
      "official": true,
      "options": {
        "db.driver": "sqlite",
        "db.path": "./data/app.db",
        "db.encryptionKey": "replace-with-high-entropy-secret"
      }
    }
  ]
}
```

For production, omit `db.encryptionKey` from config files and supply `BRUD_DB_SECRET_KEY` in the process environment instead.

## 2. Key-Value Document Store (`brud.db`)

Resolve `brud.db@1` inside a participant or host call:

```ts
import type { DbExposure } from '@brud/db';

const db = registry.resolve<DbExposure>('brud.db');
if (!db) {
  throw new Error('brud.db is not available');
}

// Create or overwrite a document
await db.set('user:42', { name: 'Ada', role: 'admin', logins: 1 });

// Read a document
const user = await db.get<{ name: string; role: string; logins: number }>('user:42');

// Check existence and list keys by prefix
const exists = await db.has('user:42');
const userKeys = await db.list('user:');

// Atomically patch an existing object (serialized per namespace:key)
const updated = await db.update<{ name: string; role: string; logins: number }>('user:42', {
  logins: (user?.logins ?? 0) + 1,
});

// Delete a document
const removed = await db.delete('user:42');
```

## 3. Encrypted Secrets Vault (`brud.secrets`)

`brud.secrets` has `scope: 'runtime'` and is available to authorized internal runtime participants:

```ts
import type { SecretsExposure } from '@brud/db';

const secrets = registry.resolve<SecretsExposure>('brud.secrets');
if (!secrets) {
  throw new Error('brud.secrets is not available');
}

// Store an encrypted secret with optional non-secret metadata
await secrets.set('stripe.apiKey', 'sk_live_example', { env: 'production' });

// Retrieve decrypted plaintext (returns null if missing)
const apiKey = await secrets.get('stripe.apiKey');

// Check existence and list metadata (never returns plaintext or ciphertext)
const hasKey = await secrets.has('stripe.apiKey');
const entries = await secrets.list();
// [{ key: 'stripe.apiKey', version: 1, createdAt: 1733300000000, metadata: { env: 'production' } }]

// Delete a secret
await secrets.delete('stripe.apiKey');
```
