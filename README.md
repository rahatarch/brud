 <div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/brudos-lockup-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/brudos-lockup.svg" />
    <img src="assets/brand/brudos-lockup.svg" height="56" alt="BrudOS" />
  </picture>
</div>

<h3 align="center">An embeddable runtime for building agent-native software.</h3>

<p align="center">
  <strong>Build an agent engine in hours, not weeks or months.</strong>
</p>

<p align="center">
  <a href="docs-next/">Documentation</a> ·
  <a href="docs-next/">Getting Started</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

---

## ⚡ What is BrudOS?

BrudOS gives your application a kernel for composing independent software components called **Participants**.

Embed it directly into your Node.js application or run it as a local daemon. Then assemble agent systems from reusable capabilities instead of building every service and tool-calling mechanism yourself.

Think of it like this:

| Ecosystem | What it provides |
|---|---|
| Node.js | Runtime |
| npm | Package ecosystem |
| **BrudOS** | **Kernel and composition runtime** |
| Participants | Reusable capabilities |

**BrudOS provides the foundation. Participants provide the capabilities.**

## 🚀 What can you build?

BrudOS is infrastructure, not a finished agent. You decide what to build on top of it.

**Coding-agent engines**
- 📁 FileSystem — file and directory operations.
- 💻 TerminalService — command execution.
- 🔎 CodeIndexer — codebase discovery.
- 🗂️ Workspace — project context.
- 📜 History — operation history and recovery.

**AI-native applications**

Expose your existing application capabilities through Participants, allowing AI agents to interact with functionality your application already provides.

**Extensible software**

Compose independent services and extensions without coupling every component to another component's implementation.

> These are examples, not limitations. BrudOS is designed as a general-purpose runtime.

---

## 🧩 How does it work?

BrudOS is built around a kernel, Participants, and Compositions.

### 1. Participants

A Participant is an independent unit of software hosted by BrudOS.

It can provide APIs, own operations, emit events, admit interceptors, and communicate with other Participants.

Imagine a coding agent composed of FileSystem, TerminalService, CodeIndexer, and History. Each service has its own responsibility, but they work together as one application.

### 2. Givers & Exposures — Internal communication

A **Giver** is a Participant that provides an API. That API is called an **Exposure**.

Participants communicate through these kernel-managed APIs instead of directly accessing each other's internals.

**Example:** A coding agent requests a file-reading API from FileSystem. The kernel resolves the API and enforces the applicable access rules before the operation is handled.

The API owner controls access. The kernel manages the interaction boundaries.

### 3. Kinds & Brud Syntax — Built-in tool calling

**Kinds** define the operations Participants provide. **Brud syntax** gives AI models a readable and writable way to express those operations.

Think of it as a ready-made tool-calling engine.

**Example:** An AI model wants to create a file. It expresses the operation using Brud syntax. The kernel parses the request, routes it to the FileSystem Participant, and the Participant executes the operation subject to its access rules.

You don't have to build your own parser and operation-routing infrastructure from scratch.

### 4. Events — React to what happens

Participants can declare events that other Participants are allowed to subscribe to.

This is similar to event hooks in systems like WordPress.

**Example:** FileSystem creates a file and emits an event. History subscribes to that event, retrieves the notification, and records the operation. FileSystem doesn't need to know that History exists.

Events use pull-based delivery.

### 5. Interception — Extend existing interactions

A Participant can open designated interception points in its own APIs and admit other Participants as interceptors.

**Example:** A logging Participant intercepts an allowed file-reading interaction and appends metadata to the result without replacing the original result.

The original API owner remains in control of which interception points are available and who can use them.

### 6. Identity & Call Chains — Know who's calling

The kernel issues identities to Participants and maintains call-chain context.

**Example:** If a coding agent calls FileSystem, which then calls another Participant, the receiving Participant can evaluate the actual caller and the origin of the request.

An identity does not automatically grant authority.

### 7. Compositions & Lifecycle — Bring everything together

A Composition declares the Participants that make up an application.

BrudOS has three participant layers:

| Layer | Purpose |
|---|---|
| **Hardcore** | Mandatory services compiled into the kernel. |
| **Composed** | The application builder's declared and sealed Participants. |
| **Loaded** | End-user additions running inside the WASM Cage. |

The kernel validates the composition, initializes Participants in dependency order, and manages their lifecycle.

---

## ⚙️ The seven hardcore services

Every BrudOS kernel includes seven mandatory foundational services. They are compiled into the Kernel release and pinned by content hash.

| Service | What it does |
|---|---|
| `identityRegistry` | Manages Participant identities. |
| `exposedApiRegistry` | Registers and resolves APIs. |
| `parser` | Parses Brud syntax. |
| `router` | Routes operations to their owners. |
| `wasmCage` | Isolates unofficial Participants. |
| `events` | Coordinates event subscriptions and delivery. |
| `interception` | Evaluates permitted interception. |

These aren't optional plugins. Composition owners cannot remove, replace, or re-pin them. If a required hardcore service fails, the kernel refuses to boot.

## 🔐 Security & WASM Cage

BrudOS distinguishes between two trust levels:

- **Official:** Runs directly as native Node.js code. The composition owner explicitly trusts this Participant.
- **Unofficial:** Runs inside the **WASM Cage**, rather than as native code.

The cage provides execution isolation and enforces limits such as bounded memory and fuel. Unofficial Participants cannot directly access host resources; they interact through APIs made available to them.

**The kernel enforces isolation. API owners control capabilities.**

The cage cannot prevent misuse of functionality that another Participant explicitly exposes. Security also depends on the APIs and permissions application builders provide.

The WASM Cage is a verified isolation primitive in the current beta, not a finished plugin-management system.

→ [Security Model](docs-next/06-security/security-model.md)

---

## 🖥️ Running BrudOS

Two integration modes are available.

### Embedded Kernel

Run BrudOS inside your own Node.js application.

```bash
npm install @brud/kernel @brud/sdk
```

Requires Node.js 22 or newer.

### Standalone Daemon

Run BrudOS as a local background process and connect other applications through an authenticated local connection.

```bash
npm install @brud/daemon
```

```bash
npx brud-daemon --home ~/.brud --foreground
```

→ [Getting Started](docs-next/)

## 🌐 Local-first doesn't mean offline

**Local-first describes where BrudOS runs, not what it can reach.**

The agent engine built with BrudOS is shipped with each copy of your product and runs independently on the machine where it is installed.

It can still:
- Access the internet.
- Call external APIs.
- Communicate with remote services.
- Connect to hosted AI models.

The difference is that execution doesn't depend on a single centrally hosted agent engine.

A centrally hosted deployment mode is planned for **BrudOS v0.2**. Local execution is the default today.

- No telemetry.
- No required cloud account.
- No cloud proxy between an application and its users.

You own the runtime. You choose its connectivity.

## 🌍 Supported languages

| Language / Format | Support |
|---|---|
| TypeScript | ✅ |
| JavaScript | ✅ |
| JavaScript ESM (`.mjs`) | ✅ |
| JavaScript CommonJS (`.cjs`) | ✅ |
| Rust | ✅ |
| AssemblyScript | ✅ |

## 📦 Packages

| Package | Purpose |
|---|---|
| [`@brud/kernel`](https://www.npmjs.com/package/@brud/kernel) | Embed and run the kernel. |
| [`@brud/sdk`](https://www.npmjs.com/package/@brud/sdk) | Develop and test Participants. |
| [`@brud/daemon`](https://www.npmjs.com/package/@brud/daemon) | Host kernels as a local daemon. |
| [`@brud/protocol`](https://www.npmjs.com/package/@brud/protocol) | Shared daemon message types. |

## 🌟 Showcase

### Cresco — Built with BrudOS

> *"We built it once—the way we always built software. BrudOS made it AI-compatible."*

**Built by:** [Rahat Hasan](https://github.com/rahatarch)  
**Live Demo:** <https://cresco.akkharlabs.com/>

[![Cresco Financial Dashboard](docs/assets/cresco-ui.png)](https://cresco.akkharlabs.com/)

Cresco is a full multi-user, multi-currency (**BDT** & **USD**) financial and project management platform. Its business logic was written once as a standard web application, and BrudOS made the entire application AI-compatible automatically—letting an AI Financial Assistant operate the same features with built-in security and boundaries.

→ [Full story](docs/built-with-brudos.md#cresco)

### Finance — Community Build

**Built by:** [@twaseenmustafa](https://github.com/twaseenmustafa)  
**Repository:** <https://github.com/twaseenmustafa/Finance>

[![Finance interface](docs/assets/finance-ui.jpg)](https://github.com/twaseenmustafa/Finance)

Finance is a local-first personal finance application that runs on your own computer. You can manage your accounts and budgets in the browser, let Claude access your finances over MCP, and receive recaps on Telegram.

- **Shared Human & AI Access:** The browser UI and Claude (via MCP) operate on the same budgets, wallets, projects, and activity tracking through BrudOS.
- **Local-First Control:** Financial data stays on your own machine, and permissions are enforced on every AI call.

→ [Full story](docs/community-builds.md#finance) · [More community builds](docs/community-builds.md)

## 📚 Documentation

| Topic | Resource |
|---|---|
| Introduction | [What is BrudOS?](docs-next/01-introduction/what-is-brudos.md) |
| Core concepts | [Core Ideas](docs-next/01-introduction/core-ideas.md) |
| Tutorials | [Documentation](docs-next/) |
| Contributions | [CONTRIBUTING.md](CONTRIBUTING.md) |

For package-specific documentation, see the documentation shipped alongside the relevant package.

## 🛠️ Contributing

BrudOS is an open-source engineering project. Contributions to the kernel, SDK, daemon, Participants, documentation, and examples are welcome.

1. Read [CONTRIBUTING.md](CONTRIBUTING.md).
2. Open an issue before proposing changes.
3. Work on a dedicated branch.
4. Add or update tests where appropriate.
5. Submit a pull request referencing the issue.

For security-sensitive reports, follow the private reporting process described in the repository.

## 📍 Project status

<sub>**Beta**</sub>

BrudOS is currently in beta. Its APIs are largely stable and extensively documented. The current foundation is suitable for serious development and experimentation, although some APIs and interfaces may still change as development continues.

## 📄 License

BrudOS is licensed under the [Apache License 2.0](LICENSE).