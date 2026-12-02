<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/brudos-lockup-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/brudos-lockup.svg" />
    <img src="assets/brand/brudos-lockup.svg" height="56" alt="BrudOS" />
  </picture>
</h1>

### Turn existing application features into AI-ready capabilities—without rebuilding your app.

**Keep your existing code. Let AI agents use it safely.**

[![GitHub release](https://img.shields.io/github/v/release/rahatarch/brud?style=flat-square&label=release)](https://github.com/rahatarch/brud/releases)
[![npm version](https://img.shields.io/npm/v/@brud/kernel?style=flat-square&logo=npm&label=%40brud%2Fkernel)](https://www.npmjs.com/package/@brud/kernel)
[![crates.io](https://img.shields.io/crates/v/brud-sdk?style=flat-square&logo=rust&label=brud-sdk)](https://crates.io/crates/brud-sdk)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-f4c430?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-brightgreen?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Supported platforms: Linux, macOS, and Windows](https://img.shields.io/badge/Linux%20%7C%20macOS%20%7C%20Windows-4493F8?style=flat-square)](#packages)
[![Status: beta](https://img.shields.io/badge/status-beta-orange?style=flat-square)](https://github.com/rahatarch/brud/releases)

[Quick start](#quick-start) · [Why BrudOS](#why-brudos) · [Supported languages](#supported-languages) · [Pre-built capabilities](#pre-built-capabilities) · [Built with BrudOS](#built-with-brudos) · [Community builds](#community-builds) · [Run in the background](#run-in-the-background) · [Packages](#packages) · [FAQ](#faq) · [Documentation](#documentation)

<code>npm install @brud/kernel @brud/sdk</code>

</div>

---

Have an app that already works, and want AI agents to use its features safely?

**BrudOS turns existing application features into agentic-native capabilities without requiring developers to rebuild their application around AI.** You wrap the features you already have, decide exactly who is allowed to use them, and let BrudOS enforce those rules on every call.

You don't need to be a security expert or rewrite your codebase. BrudOS runs locally on Node.js 22+ and gives you a safe, structured way to connect your app to AI agents, plugins, and scripts.

### Why this matters

Giving an AI raw access to your app is risky: a single mistake or bad prompt can delete data, expose private information, or trigger actions you never intended. Building your own AI tool-calling and permission system from scratch takes months of security work—and one missed edge case leaves your app vulnerable. BrudOS gives you that safety boundary out of the box, so you can connect AI to your app without betting your security on custom glue code.

## Why BrudOS

- **Keep your existing code.** Wrap the features you already have instead of starting over or rebuilding your app around AI.
- **You decide what AI can do.** Every feature has an owner that controls who can call it and what they receive. BrudOS enforces those rules automatically.
- **Untrusted code stays isolated.** Third-party or untrusted extensions run inside a locked-down sandbox with no access to your files, network, or system commands. They can only access resources that you explicitly provide or grant, within boundaries you control.
- **Know who did what.** Every action is tied to a verified identity, so you always have a clear record of what ran and who asked for it.
- **Lightweight and local-first.** Runs directly in your Node.js app or as a local background service with zero external cloud dependencies.

## Quick start

Get a working result in minutes—without downloading files, installing packages, or writing boilerplate yourself.

Just copy and paste one of the prompts below into your AI assistant (Cursor, Claude, Windsurf, or ChatGPT), replacing the bracketed part with your own idea:

### Option A: Add AI to an existing app

```text
Download and extract https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip
into a temporary folder and read the BrudOS documentation (read ALL of 02-getting-started,
especially own-a-kind-and-route-text.md).
Then install @brud/kernel and @brud/sdk, and wrap [my existing feature, e.g. "my user-lookup function"]
directly by importing/reusing it—do NOT duplicate its logic into a new file.
Define a Brud Kind and Operation so an AI agent can discover and route commands to it
(not just programmatic JS exposure), verify it by routing a real command through BrudOS,
and explain the result to me in plain English—with zero internal jargon.
```

### Option B: Build a new AI-ready project from scratch

```text
Download and extract https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip
into a temporary folder and read the BrudOS documentation (read ALL of 02-getting-started,
especially own-a-kind-and-route-text.md).
Initialize a new Node.js 22+ project, install @brud/kernel and @brud/sdk, and build
[what I want to build, e.g. "a mini Cursor / Copilot local web app where I can enter my own API Key, Provider, Model, and Prompt"].
Wire up real agentic capabilities (like reading/writing workspace files and running safe actions)
as Brud Kinds and Operations behind BrudOS permission boundaries, and show a live activity feed
of every action allowed or blocked.
Verify that commands route through BrudOS end-to-end.
Build the UI and explain the result in plain, everyday language—do not use internal jargon—so the value is immediately clear.
Start the app and give me the URL so I can try it right away.
```

Your AI will fetch the docs, install BrudOS, wire up your feature behind a safe permission boundary, and show you the verified result.

Want to see the manual walkthrough? Check the [getting-started tutorials](docs-next/02-getting-started).

## Pre-built capabilities

Official, ready-to-use building blocks maintained by the BrudOS team—install only what your app needs:

| Package | What it does | How to use |
|:--|:--|:--|
| [`@brud/db`](packages/participants/db/README.md) | Safe, private data and encrypted secrets storage (Memory, File, or SQLite) | `npm install @brud/db` — see the [`@brud/db` docs](packages/participants/db/docs/README.md) |
| [`@brud/workspace`](packages/participants/workspace/README.md) | Single-source project folder configuration shared safely across your app | `npm install @brud/workspace` — see the [`@brud/workspace` docs](packages/participants/workspace/docs/README.md) |

> **Tip:** Every official pre-built package includes its own documentation inside `node_modules/@brud/<package>/docs/` once installed.

You can paste this prompt into your AI assistant to wire up any installed pre-built package:

```text
Read the documentation inside node_modules/@brud/ for the pre-built package I just installed,
then wire it into my app following its AI Agent Guide and verify it works end-to-end.
```

## Built with BrudOS

<table>
  <tr>
    <td width="320" align="center" valign="top">
      <a href="https://cresco.akkharlabs.com/">
        <img src="docs/assets/cresco-ui.png" width="300" alt="Cresco Financial Dashboard" />
      </a>
    </td>
    <td valign="top">
      <h3><a href="https://cresco.akkharlabs.com/">Cresco</a></h3>
      <p><em>"We built it once—the way we always built software. BrudOS made it AI-compatible."</em></p>
      <p>A full multi-user, multi-currency (<strong>BDT</strong> &amp; <strong>USD</strong>) financial and project management platform built by the BrudOS creator (<a href="https://github.com/rahatarch">Rahat Hasan</a>).</p>
      <p><strong>Includes:</strong> Multi-currency accounts and transfers, income and expense tracking with customizable public/private splits, client directory and multi-channel contacts, milestone-tracked projects, PDF invoicing, savings goals, and CSV/JSON ledger exports.</p>
      <p><strong>Powered by BrudOS:</strong> An AI Financial Assistant streams answers and logs earnings, expenses, clients, projects, and invoices from natural language—while BrudOS enforces strict multi-user isolation, private income split rules, custom AI preset keys, and per-user AI usage limits.</p>
      <a href="https://cresco.akkharlabs.com/">Try live demo →</a>
    </td>
  </tr>
</table>

## Community builds

Projects built with BrudOS by the community:

<table>
  <tr>
    <td width="240" align="center" valign="top">
      <a href="https://github.com/twaseenmustafa/Finance">
        <img src="docs/assets/finance-ui.jpg" width="220" alt="Finance interface" />
      </a>
    </td>
    <td valign="top">
      <h3><a href="https://github.com/twaseenmustafa/Finance">Finance</a></h3>
      <p>A local-first personal finance app that runs on your own computer—use it in the browser, let Claude access it over MCP, and get recaps on Telegram.</p>
      <p><strong>Demonstrates:</strong> Shared human (browser UI) and AI (Claude via MCP) access to budgets, wallets, projects, and activity tracking.</p>
      <p>Built by <a href="https://github.com/twaseenmustafa">@twaseenmustafa</a></p>
      <a href="https://github.com/twaseenmustafa/Finance">View repository →</a>
    </td>
  </tr>
</table>

## Run in the background

You can also run BrudOS as a local background service so editors, AI agents, and scripts can connect to your app's features over an encrypted local connection. Human-facing UIs and AI agents get separate permission levels, so an agent can be given less authority than a person.

```bash
npm install @brud/daemon
npx brud-daemon --home ~/.brud --foreground
```

See [Run the daemon](docs-next/05-daemon/run-the-daemon.md) and [Connect a client](docs-next/05-daemon/connect-a-client.md) for setup details.

## Supported languages

| Language | What you can build | Packages | Guide |
|:--|:--|:--|:--|
| **TypeScript / JavaScript** | Host apps, official extensions, and sandboxed WebAssembly extensions | `@brud/kernel`, `@brud/sdk`, `@brud/daemon`, `@brud/cli` | [Getting started](docs-next/02-getting-started/README.md) |
| **Rust** | Host apps, official native extensions, and sandboxed WebAssembly extensions | `brud-sdk`, `brud-daemon-client` | [Build with Rust](docs-next/08-rust/README.md) |
| **AssemblyScript** | Sandboxed WebAssembly extensions (experimental) | `npx brud init --guest --lang assemblyscript` | [CLI docs](packages/cli/README.md) |

## Packages

### npm (`@brud/*`)

| Package | What it does |
|:--|:--|
| [`@brud/kernel`](https://www.npmjs.com/package/@brud/kernel) | Runs your features and enforces permissions on every call |
| [`@brud/sdk`](https://www.npmjs.com/package/@brud/sdk) | Helps you wrap and test existing features |
| [`@brud/cli`](https://www.npmjs.com/package/@brud/cli) | Creates new projects, checks setups, and packages features |
| [`@brud/daemon`](https://www.npmjs.com/package/@brud/daemon) | Runs BrudOS as a local background service for agents and editors |
| [`@brud/protocol`](https://www.npmjs.com/package/@brud/protocol) | Shared message types used to talk to the background service |

### crates.io (`Rust`)

| Crate | What it does |
|:--|:--|
| [`brud-sdk`](https://crates.io/crates/brud-sdk) | Zero-dependency Rust SDK for sandboxed WebAssembly and native extensions |
| [`brud-daemon-client`](https://crates.io/crates/brud-daemon-client) | Encrypted local socket client for building Rust host applications |

Prebuilt sandbox binaries are included for Linux (x64, arm64), macOS (x64, arm64), and Windows (x64).

## FAQ

<details>
<summary><strong>Do I need to rebuild my app around AI to use BrudOS?</strong></summary>

No. BrudOS is designed to wrap the features you already have. Your existing application features stay as they are, and you expose only the ones you want AI agents or plugins to use.

</details>

<details>
<summary><strong>Do I need to be a security expert?</strong></summary>

No. BrudOS handles identity verification, permission enforcement, and sandboxing for you. You only decide which features to expose and who is allowed to call them.

</details>

<details>
<summary><strong>Does BrudOS send my code or data to the cloud?</strong></summary>

No. BrudOS runs locally on your machine. See [PRIVACY.md](PRIVACY.md) for details on local-first data handling.

</details>

<details>
<summary><strong>What platforms are supported?</strong></summary>

Node.js 22 or newer on Linux (x64, arm64), macOS (x64, arm64), and Windows (x64).

</details>

## Documentation

- [BrudOS documentation](docs-next): introduction, tutorials, concepts, guides, daemon, security, and reference.
- [What is BrudOS?](docs-next/01-introduction/what-is-brudos.md) and [Core ideas](docs-next/01-introduction/core-ideas.md)
- [Security model](docs-next/06-security/security-model.md)
- [ARCHITECTURE.md](ARCHITECTURE.md): how the layers and call routing work.
- [PRIVACY.md](PRIVACY.md): local-first guarantees and data handling.
- [CONTRIBUTING.md](CONTRIBUTING.md): repository layout, tests, and pull requests.
- [Releases](https://github.com/rahatarch/brud/releases) and the [changelog](CHANGELOG.md)

## License

[Apache License 2.0](LICENSE)
