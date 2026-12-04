---
package: "@brud/db"
version: "0.1.0"
status: stable
source: src/index.ts
---

# `@brud/db` Guide for AI Agents

## Checklist to Connect `@brud/db`

1. **Install:** Run `npm install @brud/db`.
2. **Set secret key:** Ensure `BRUD_DB_SECRET_KEY` is set in the environment (or `db.encryptionKey` in config) before booting.
3. **Configure composition:** Add `@brud/db` to `brud.config.json` with `db.driver` (`"sqlite"` or `"file"` for persistence, `"memory"` for tests) and `db.path`.
4. **Resolve via registry:** Never import `DatabaseService` inside another participant. Resolve `'brud.db'` (`scope: 'any'`) or `'brud.secrets'` (`scope: 'runtime'`) from `ExposedApiRegistry`.
5. **Never pass `callerId` manually:** The kernel supplies `caller.identity` automatically on the resolved handle.

## Copyable TypeScript Snippet

```ts
import { defineParticipant } from '@brud/sdk/participant';
import type { DbExposure, SecretsExposure } from '@brud/db';

export const createNotesService = defineParticipant({
  id: 'app.notes',
  description: 'Notes service backed by @brud/db',
  tier: 'userland',
  requests: ['brud.db', 'brud.secrets'],

  create: () => ({}),

  onRunning: async (ctx) => {
    const db = ctx.registry.resolve<DbExposure>('brud.db');
    if (!db) {
      throw new Error('brud.db exposure refused or missing');
    }
    await db.set('note:1', { title: 'Hello', done: false });
    const saved = await db.get<{ title: string; done: boolean }>('note:1');
    return saved;
  },
});
```

## Verification Command

```bash
npm test --workspace @brud/db
```

## Runtime Error Decision Tree

- **`SecretsVault requires an explicit encryption key`** -> Set `BRUD_DB_SECRET_KEY` in the environment or `db.encryptionKey` in `options`.
- **`Failed to decrypt secret`** -> Verify `BRUD_DB_SECRET_KEY` matches the key used when writing the secret; do not overwrite with a new key without re-encrypting.
- **`Verified caller identity is required`** -> Confirm the caller resolved `brud.db` / `brud.secrets` through the kernel registry rather than invoking `DatabaseService` directly without a namespace.
- **`Storage key must be a non-empty string`** -> Ensure all storage and secret keys are non-empty strings.
- **`registry.resolve('brud.secrets')` returns `null`** -> Check that the caller is a `runtime` participant (`brud.secrets` has `scope: 'runtime'`, not `host`).
