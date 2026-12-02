# `@brud/db` Developer Documentation

`@brud/db` is the official storage and secrets participant for BrudOS. It provides per-caller isolated key-value storage (`brud.db`) and AES-256-GCM encrypted secrets storage (`brud.secrets`) across three storage backends (`memory`, `file`, `sqlite`).

## Contents

- **[API Reference](API_REFERENCE.md)** — Exact methods, TypeScript types, and behavior for `brud.db` and `brud.secrets`.
- **[AI Agent Guide](AI_AGENT_GUIDE.md)** — Concise rules and patterns for AI coding assistants integrating `@brud/db`.
- **[Benchmarks](../BENCHMARKS.md)** — Measured throughput, latency, scale, and reliability results.

## Configuration

Configure `@brud/db` via participant options or boot options:

| Option | Values | Default | Description |
|:--|:--|:--|:--|
| `db.driver` | `'memory' \| 'file' \| 'sqlite'` | `'memory'` | Storage backend |
| `db.path` | `string` | `'./.brud-data'` (file) / `':memory:'` (sqlite) | Directory for `file` or database file path for `sqlite` |
| `db.encryptionKey` | `string` | `process.env.BRUD_DB_SECRET_KEY` | **Required.** Master key for encrypting secrets |

> **Security requirement:** `@brud/db` refuses to start if neither `db.encryptionKey` nor `BRUD_DB_SECRET_KEY` is provided.

## Quick Example (Inside a BrudOS Participant)

```ts
import { defineParticipant } from '@brud/sdk/participant';
import type { DbExposure, SecretsExposure } from '@brud/db';

class NotesService {
  constructor(
    private readonly db: DbExposure,
    private readonly secrets: SecretsExposure,
  ) {}

  async saveNote(id: string, text: string) {
    await this.db.set(`note:${id}`, { text, updatedAt: Date.now() });
  }

  getNote(id: string) {
    return this.db.get(`note:${id}`);
  }

  listNotes() {
    return this.db.list('note:');
  }

  saveApiKey(key: string) {
    return this.secrets.set('external-api', key);
  }

  getApiKey() {
    return this.secrets.get('external-api');
  }
}

export const createService = defineParticipant({
  id: 'acme.notes',
  description: 'Notes service backed by @brud/db',
  requests: [
    { api: 'brud.db', version: 1 },
    { api: 'brud.secrets', version: 1 },
  ],
  create: (ctx) =>
    new NotesService(
      ctx.getApi<DbExposure>('brud.db'),
      ctx.getApi<SecretsExposure>('brud.secrets'),
    ),
  exposes: {
    'acme.notes': {
      version: 1,
      scope: 'any',
      handle: (_caller, ctx) => ({
        saveNote: (id: string, text: string) => ctx.instance.saveNote(id, text),
        getNote: (id: string) => ctx.instance.getNote(id),
        listNotes: () => ctx.instance.listNotes(),
        saveApiKey: (key: string) => ctx.instance.saveApiKey(key),
        getApiKey: () => ctx.instance.getApiKey(),
      }),
    },
  },
});
```
