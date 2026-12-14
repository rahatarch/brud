 <div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/brudos-lockup-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/brudos-lockup.svg" />
    <img src="assets/brand/brudos-lockup.svg" height="56" alt="BrudOS" />
  </picture>
</div>

# BrudOS

**An embeddable runtime for building agent-native software.**

BrudOS gives applications a kernel for composing independent software components called **participants**. Embed it in your Node.js application or run it as a local daemon, then build agent systems from reusable participants instead of implementing every capability from scratch.

Think of BrudOS as a runtime in the spirit of Node.js, with an ecosystem in the spirit of npm: **BrudOS provides the foundation; participants provide the capabilities.**

Build an agent engine in hours, not weeks or months.

[Documentation](docs-next/) · [Getting Started](docs-next/) · [Contributing](CONTRIBUTING.md)

---

## Why BrudOS?

Building an AI agent is not just about connecting a model to a collection of tools. You also need an execution environment, reusable capabilities, clear ownership, and rules governing how components interact.

Without a shared foundation, every agent project ends up rebuilding much of the same infrastructure.

BrudOS approaches this as a software composition problem.

Instead of building one large agent application, you compose independent participants into a system. Each participant has an identity, owns its APIs, and defines who may call them. The BrudOS kernel coordinates those interactions and enforces the rules.

This gives developers a common foundation for building applications that are designed to work with AI agents.

## What can you build?

BrudOS is infrastructure, not a single finished agent. You decide what to compose on top of it.

### Coding-agent engines

Compose participants such as:

- **FileSystem** — file and directory operations.
- **TerminalService** — command execution and terminal interaction.
- **CodeIndexer** — codebase indexing and discovery.
- **Workspace** — project context and workspace configuration.
- **History** — operation history and recovery workflows.

Together, these capabilities can form the foundation of a coding-agent engine. Instead of implementing every service yourself, you can assemble an agent runtime from reusable building blocks.

### AI-native applications

Expose application capabilities through participants and compose them into systems that AI agents can interact with.

### Extensible software

Build applications from independent services, tools, and extensions without making every component depend directly on another component's implementation.

> **These are only examples, not limitations.** BrudOS is designed to let developers build beyond the use cases mentioned here. The architecture is intentionally general-purpose: what you build depends on the participants you create and compose.

## Core architecture

BrudOS is organized around three ideas:

| Layer | Responsibility |
|---|---|
| **BrudOS Kernel** | Boots participants, assigns identities, routes calls, and enforces interaction rules. |
| **Participants** | Independent components that provide APIs, own operation kinds, emit events, and interact through declared interfaces. |
| **Applications** | Compositions of participants that implement a complete application or agent system. |

### The kernel

The kernel is deliberately small in responsibility.

It does not provide application capabilities such as file access, networking, or command execution itself. Instead, it coordinates participants and enforces the rules governing their interactions.

### Participants

A participant is an independent unit of software in a BrudOS composition.

A participant can:

- Expose APIs for other participants to use.
- Own operation kinds that define its supported operations.
- Emit events.
- Intercept calls where the applicable rules permit it.
- Call other participants through declared APIs.

Participants do not need to share implementation internals. They interact through interfaces managed by the kernel.

### Composition

A BrudOS application is assembled from a composition that declares the participants it needs.

The kernel boots that composition, establishes participant identities, validates the configuration, and routes interactions while enforcing the applicable rules.

## The participant ecosystem

The relationship is intentionally familiar to Node.js developers:

- Node.js provides the runtime.
- npm provides a package ecosystem.
- BrudOS provides the kernel and composition model.
- Participants provide reusable application and agent capabilities.

A participant can be developed independently and reused in different compositions. This means capabilities do not have to be tied to one particular agent or application.

The long-term direction is an ecosystem where developers can assemble agent systems from existing building blocks, then focus their own engineering effort on the parts that make their application different.

## Running BrudOS

BrudOS supports two integration modes.

### 1. Embedded kernel

Embed BrudOS directly inside your Node.js application.

Your application boots the kernel and uses it within its own process. This is useful when the application itself owns the runtime and its composition.

Install:

```bash
npm install @brud/kernel @brud/sdk
```

Requires Node.js 22 or newer.

Start with the [Getting Started documentation](docs-next/).

### 2. Standalone daemon

Run BrudOS as a local background process.

The daemon hosts kernels and allows other programs—such as editors, AI agents, and scripts—to connect through an authenticated local connection.

Install:

```bash
npm install @brud/daemon
```

Run:

```bash
npx brud-daemon --home ~/.brud --foreground
```

See the [daemon documentation](docs-next/).

## Supported languages

BrudOS supports development across multiple languages and JavaScript module formats.

| Language / Format | Support |
|---|---|
| **TypeScript** | Supported |
| **JavaScript** | Supported |
| **JavaScript ESM (`.mjs`)** | Supported |
| **JavaScript CommonJS (`.cjs`)** | Supported |
| **Rust** | Supported |
| **AssemblyScript** | Supported |

Use the language and tooling that best fit the application or participant you're building.

See the [documentation](docs-next/) for language-specific guides and integration details.

## Interaction and trust model

BrudOS treats component identity and authority as separate concerns.

- **Kernel-issued identity:** participants receive their identity from the kernel.
- **API ownership:** the participant exposing an API decides who may use it.
- **Declared interfaces:** participants interact through exposed APIs rather than importing each other's internals.
- **Enforced rules:** the kernel checks interactions instead of relying on participants to enforce one another's policies.
- **Composition boundaries:** participants are declared as part of the composition, and the kernel validates the composition before running it.

A participant's identity does not automatically grant it authority. What it can do depends on the rules and capabilities governing the interaction.

## Security and WASM Cage

BrudOS has two participant trust tiers:

- **Official:** Runs directly as native Node.js code. You must trust the participant not to misuse its access or intentionally harm the host environment.
- **Unofficial:** Runs inside the **WASM Cage** rather than as native code. It has no direct access to host resources and can interact with other components only through APIs explicitly made available to it.

The cage enforces execution limits, including bounded memory and fuel, and rejects violations. It does not automatically grant filesystem, network, or process access.

**The kernel enforces isolation; API-owning participants control capabilities.** If a participant exposes sensitive data or functionality to an unofficial guest, the cage cannot prevent misuse of what that API provides. Security therefore also depends on the APIs participants expose and the permissions their owners grant.

The WASM Cage is a verified isolation primitive in the current beta, not a finished plugin-management system.

For more details, see the [Security Model](docs-next/06-security/security-model.md) and [WASM Cage reference](docs/kernel-api/reference/services/WasmCage.md).

## Local-first architecture

**Local-first describes where BrudOS runs, not what it can reach.** The agent engine you build with BrudOS is shipped with each copy of your product and runs independently on the machine where it is installed. It does not need a BrudOS-operated service to work.

Local does not mean offline. A local engine can use the network like any other application: it can call external APIs, reach remote services, and talk to hosted models.

This is different from centrally hosted execution, where the engine runs on the vendor's servers and your product is a thin client. A hosted mode is planned for BrudOS v0.2. Local execution is the default today.

- No telemetry.
- No required cloud account.
- No cloud proxy between an application and its users.
- The application builder remains responsible for the application's UX, privacy, and trust decisions.

BrudOS provides the runtime foundation; it does not take ownership of the application built on top of it.

## Packages

| Package | Purpose |
|---|---|
| [`@brud/kernel`](https://www.npmjs.com/package/@brud/kernel) | Embed the kernel and run participants. |
| [`@brud/sdk`](https://www.npmjs.com/package/@brud/sdk) | Develop and test participants. |
| [`@brud/daemon`](https://www.npmjs.com/package/@brud/daemon) | Host kernels as a local background process. |
| [`@brud/protocol`](https://www.npmjs.com/package/@brud/protocol) | Shared message types for daemon clients. |

The repository and documentation describe the broader architecture and its evolving ecosystem.

## Documentation

The documentation is organized around understanding, building, and operating BrudOS.

| Topic | Start here |
|---|---|
| Introduction | [What is BrudOS?](docs-next/01-introduction/what-is-brudos.md) |
| Core concepts | [Core Ideas](docs-next/01-introduction/core-ideas.md) |
| Tutorials and guides | [Documentation](docs-next/) |
| Architecture and implementation | Repository documentation |
| Contribution workflow | [CONTRIBUTING.md](CONTRIBUTING.md) |

For package-specific documentation, start with the documentation shipped alongside the relevant package.

## Contributing

BrudOS is an open-source engineering project. Contributions to the kernel, SDKs, daemon, participants, documentation, and examples are welcome.

Before contributing:

1. Read [CONTRIBUTING.md](CONTRIBUTING.md).
2. Open an issue before proposing code or workflow changes.
3. Work on a dedicated branch.
4. Add or update tests where appropriate.
5. Submit a pull request referencing the issue.

Please keep contributions focused, maintainable, and consistent with the project's architecture and conventions.

For security-sensitive reports, follow the private reporting process described in the repository.

## Project status

**Beta** — BrudOS is currently in beta. Its APIs are largely stable and extensively documented, and the project is more mature than the typical beta label might suggest. However, some APIs and interfaces may still change as development continues. While breaking changes are possible, the current foundation is already suitable for serious development and experimentation.

## License

BrudOS is licensed under the [Apache License 2.0](LICENSE).