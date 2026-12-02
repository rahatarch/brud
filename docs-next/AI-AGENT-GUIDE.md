# Guide for AI agents

You are about to write code on BrudOS. Read this first, it is short.

## Read in this order

1. [What is BrudOS](01-introduction/what-is-brudos.md) and [Core ideas](01-introduction/core-ideas.md)
2. [Your first participant](02-getting-started/your-first-participant.md)
3. [Concepts](03-concepts/README.md), at least pages 1 to 6
4. [Cheat sheet](07-reference/cheat-sheet.md)

## Facts that prevent mistakes

- Every API belongs to a **giver**, who decides who gets it. Never assume access.
- `resolve` returns `null` for both "missing" and "refused". Handle both.
- Use handles inside the call that produced them.
- Never mark something `official` on your own initiative. Only the owner decides.
- Do not invent exposure names or manifest keys. The valid keys are `requests`, `exposures`, `events`, `interceptions`, `interceptionPoints`, `kinds`. Each kind in `manifest.kinds` must declare `operations` (an object or `'open'`) and a `permission`.
- `caller.capabilities` is a read-only view (`.has()`, `.size`, iteration), not an array or a mutable `Set`.
- Interceptors default to `stages: ['output']`; specify `stages: ['input']` explicitly to inspect or modify call arguments.
- Startup options belong in your own single-segment namespace (`acme`), with dotted field names (`acme.greeting`). Raw descriptors read them from `context.options`. Missing required options refuse boot with a typed error.
- **Scope:** This guide covers the `v0.1.0` core npm packages (`@brud/kernel`, `@brud/protocol`, `@brud/sdk`, `@brud/daemon`, `@brud/cli`), the Rust crates (`brud-sdk`, `brud-daemon-client`), and **when to reuse [Pre-Built Components](01-introduction/prebuilt-components.md)** (`@brud/db`, `@brud/workspace`) instead of re-implementing them. When using a pre-built participant, read its docs directly from the downloaded package (`node_modules/@brud/<name>/README.md` and `dist/*.d.ts`).

## When to Use What (Decision Matrix)

Before writing new code, pick the exact primitive that fits your requirement:

| Decision | Use this | When & Why |
|---|---|---|
| **Storage / Secrets** | `@brud/db` (pre-built) | You need persistent JSON collections, atomic updates, query/indexing, or encrypted vault storage. Never build a custom file-backed DB in a participant. |
| **Workspace State** | `@brud/workspace` (pre-built) | You need project/workspace registration, state, or settings managed through the kernel. |
| **Expose a structured API** | `exposes` (RPC) | Callers invoke typed methods (`brud.call(name, method, args)` or host RPC) and receive structured JSON values/errors. |
| **Route plain text / commands** | `kinds` & `operations` (`[BRUD]` blocks) | Input comes from chat/LLM/CLI text blocks and needs kernel-routed text dispatch. Declare `manifest.kinds.<kind>` with `operations` (an explicit `{ op: { ... } }` map or `'open'`) and a `permission`. |
| **Untrusted / third-party plugin** | Sandboxed WASM (`--guest`) | Default choice for sandboxed extensions (`--lang as|js|ts|rust`). Runs isolated without host OS access. |
| **Trusted OS / I/O service** | Official Native (`official: true`) | You need host filesystem, processes, sockets, or native speed (JS/TS or Rust native addon). Declare `requires: { official: true, powers: [...] }` in `brud.participant.src.json`. |
| **Single-process app / tests** | `bootKernel()` (`@brud/kernel`) | Embedding BrudOS directly inside one Node.js process or test suite. |
| **Multi-client / background OS** | `@brud/daemon` or `brud-daemon-client` | Persistent background kernel shared across CLI, UI, or Rust apps over encrypted Noise IPC. |
| **Observe activity** | `events` | Pull-based notifications after something happens (audit logs, UI refresh); cannot block or mutate the call. |
| **Validate / rewrite calls** | `interceptionPoints` | Synchronous `input` or `output` hooks that inspect, transform, or reject a call in flight. |

## Verified examples

Everything in [`examples/`](examples/README.md) runs as written. Copy from there rather than from memory. Test with `bootTestKernel` ([guide](02-getting-started/test-your-participant.md)).

## Exact API listings

Generated API reference: available in the full GitHub repository at `docs/kernel-api/README.md` (not included inside the standalone `brud-docs.zip` bundle). When reading standalone, prefer [the cheat sheet](07-reference/cheat-sheet.md) and source types over guessing signatures.
