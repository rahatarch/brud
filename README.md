<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/brudos-lockup-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/brudos-lockup.svg" />
    <img src="assets/brand/brudos-lockup.svg" height="56" alt="BrudOS" />
  </picture>
</h1>

### Let AI use your app. Safely. Without rewriting it.

**Your code stays. BrudOS lets any AI model use your app's features—and stops it from doing what you didn't allow.**

[![GitHub release](https://img.shields.io/github/v/release/rahatarch/brud?style=flat-square&label=release)](https://github.com/rahatarch/brud/releases)
[![npm version](https://img.shields.io/npm/v/@brud/kernel?style=flat-square&logo=npm&label=%40brud%2Fkernel)](https://www.npmjs.com/package/@brud/kernel)
[![crates.io](https://img.shields.io/crates/v/brud-sdk?style=flat-square&logo=rust&label=brud-sdk)](https://crates.io/crates/brud-sdk)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-f4c430?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-brightgreen?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Supported platforms: Linux, macOS, and Windows](https://img.shields.io/badge/Linux%20%7C%20macOS%20%7C%20Windows-4493F8?style=flat-square)](#packages)
[![Status: beta](https://img.shields.io/badge/status-beta-orange?style=flat-square)](https://github.com/rahatarch/brud/releases)

[Quick start](#quick-start) · [How it works](#how-it-works) · [Why BrudOS](#why-brudos) · [See it in action](#see-it-in-action) · [Ready-made pieces](#ready-made-pieces) · [Where it's going](#where-brudos-is-going) · [Discord](#builders-discord) · [FAQ](#faq) · [Docs](#documentation)

<code>npm install @brud/kernel @brud/sdk @brud/mcp</code>

</div>

---

You built an app that works. Now you want an AI assistant that can actually **do things** in it—create an invoice, edit a file, look up a customer.

Doing that yourself means building a lot: teaching the AI what your app can do, reading its replies, running the right function, and—the hard part—making sure it never does something it shouldn't.

**BrudOS is that whole layer, ready-made.** Your functions stay exactly as they are. You choose which ones the AI may use and how careful to be with each. Bring any AI model through its API key, and BrudOS handles the rest.

## How it works

```text
  You:   "Create an invoice for Rahim, 5,000 taka"
            │
            ▼
  AI model (any provider) ── replies with a simple command
            │
            ▼
  BrudOS ── Is the AI allowed to do this?
            │        ✅ yes → runs YOUR existing function
            │        ⛔ no  → blocked, and logged
            ▼
  Your app: invoice created. Done.
```

1. **Pick the features** the AI may use. Your existing code is reused, not copied or rewritten.
2. **Set the rules** for each one: allowed, or not allowed.
3. **Connect any AI model.** BrudOS teaches it how to ask for those features, checks every request, and runs only what you allowed.

## Why BrudOS

- **No rewrite.** Your existing functions are reused as they are.
- **You stay in control.** Every feature has rules, and they are checked on every single request—not just once.
- **Works with any AI model.** Big providers, cheap models or local ones. No special model features required.
- **A clear record.** Every action shows who asked for it: a person, the AI, or a plugin. Nobody can pretend to be someone else.
- **Safe plugins.** Code you didn't write runs in a locked box with no access to your files, network or system—only what you hand it.
- **Runs on your machine.** No cloud service, nothing sent anywhere.

### Why this matters

Giving an AI raw access to your app is risky. One bad prompt or one mistake can delete data, leak private information, or trigger something you never meant. Building your own safety layer takes months, and one missed case leaves you exposed. BrudOS gives you that safety from day one.

## Quick start

You don't need to read docs or write setup code. Your AI coding assistant (Cursor, Claude Code, Windsurf or ChatGPT) does it for you. Copy one prompt and replace the part in brackets.

### Option A: Add AI to an app you already have

```text
Download and extract https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip
into a temporary folder. Read docs-next/10-mcp/for-agents.md and follow its guide.
Install @brud/kernel, @brud/sdk, and @brud/mcp.
Make [my feature, e.g. "creating invoices and managing orders"] usable by an AI through BrudOS.
Reuse my existing code—do not copy or rewrite it.
Configure brud.mcp.json with safe risk rules (reads: allow, mutations: ask, deletes: block).
Connect my client with `npx brud connect claude` (or cursor / windsurf).
Then tell me in plain, everyday words:
1. What the AI can now do freely.
2. What will ask for my confirmation in chat.
3. What is strictly blocked.
4. The exact prompt I should send to Claude right now to test it live!
```

### Option B: Build a new AI app from scratch

```text
Download and extract https://github.com/rahatarch/brud/releases/download/docs-latest/brud-docs.zip
into a temporary folder. Read AI-AGENT-GUIDE.md and docs-next/10-mcp/for-agents.md and follow their guides.
Then create a new Node.js 22+ project with @brud/kernel, @brud/sdk, and @brud/mcp and build
[my idea, e.g. "a mini Cursor in the browser where I enter my own AI key, model and prompt,
and the AI can read and write files in a project folder"].
Configure brud.mcp.json with safe risk rules and connect Claude or Cursor via `npx brud connect`.
Show a live activity feed of every action the AI tried, marked allowed or blocked.
Test it end to end, start the app, give me the link, and explain it in plain, everyday words.
```

Your assistant will install BrudOS, connect your feature, test it, and show you the result.

Prefer to do it by hand? Follow the [step-by-step tutorials](docs-next/02-getting-started).

## See it in action

- **[Cresco](docs/built-with-brudos.md#cresco)** — A full finance and project app (accounts, invoices, projects, savings, BDT & USD). It was built as a normal web app first; BrudOS then let its AI assistant use the same features from plain chat, within set limits. Built by [Rahat Hasan](https://github.com/rahatarch) · [Try the live demo →](https://cresco.akkharlabs.com/) · [Full story →](docs/built-with-brudos.md)
- **[Finance](docs/community-builds.md#finance)** — A personal finance app that runs on your own computer, with a browser UI, Claude access and Telegram recaps. Built by [@twaseenmustafa](https://github.com/twaseenmustafa) · [Code →](https://github.com/twaseenmustafa/Finance) · [Full story →](docs/community-builds.md)

[More apps built with BrudOS →](docs/built-with-brudos.md) · [More community builds →](docs/community-builds.md)

## Ready-made pieces

Common parts you don't need to build yourself. Install only what you need.

| Package | What it does | Docs |
|:--|:--|:--|
| [`@brud/mcp`](packages/mcp/README.md) | Exposes your app's features to Claude, Cursor, and Windsurf with risk rules and in-chat confirmations | [`@brud/mcp` docs](packages/mcp/docs/README.md) |
| [`@brud/db`](packages/participants/db/README.md) | Stores your app's data and secrets safely (in memory, in files, or SQLite) | [`@brud/db` docs](packages/participants/db/docs/README.md) |
| [`@brud/workspace`](packages/participants/workspace/README.md) | Keeps track of project folders and settings in one place | [`@brud/workspace` docs](packages/participants/workspace/docs/README.md) |

After installing one, paste this into your AI assistant:

```text
Read the docs inside node_modules/@brud/ for the package I just installed,
connect it to my app, and test that it works end to end.
```

## Builders Discord

A small, hand-picked Discord (~50 active builders) for people building apps, plugins, or helping improve BrudOS. Working builds shared in `#showcase` get featured in [Community builds](docs/community-builds.md).

To join, message [**`rahatarch`**](https://discord.com/users/1198275131152285698) on Discord (or [open an issue](https://github.com/rahatarch/brud/issues)) with a short note on what you're building.

## For developers

### Run BrudOS in the background

BrudOS can also run as a background service on your computer, so editors, AI tools and scripts can reach your app's features over an encrypted local connection. People and AI tools get separate permission levels, so the AI can be given less power than a person.

```bash
npm install @brud/daemon
npx brud-daemon --home ~/.brud --foreground
```

Setup: [Run the background service](docs-next/05-daemon/run-the-daemon.md) · [Connect to it](docs-next/05-daemon/connect-a-client.md)

### Supported languages

| Language | What you can build | Packages | Guide |
|:--|:--|:--|:--|
| **TypeScript / JavaScript** | Apps, trusted add-ons, and sandboxed plugins | `@brud/kernel`, `@brud/sdk`, `@brud/daemon`, `@brud/cli` | [Getting started](docs-next/02-getting-started/README.md) |
| **Rust** | Apps, trusted add-ons, and sandboxed plugins | `brud-sdk`, `brud-daemon-client` | [Build with Rust](docs-next/08-rust/README.md) |
| **AssemblyScript** | Sandboxed plugins (experimental) | `npx brud init --guest --lang assemblyscript` | [CLI docs](packages/cli/README.md) |

### Packages

**npm (`@brud/*`)**

| Package | What it does |
|:--|:--|
| [`@brud/kernel`](https://www.npmjs.com/package/@brud/kernel) | The core: runs your features and checks the rules on every request |
| [`@brud/sdk`](https://www.npmjs.com/package/@brud/sdk) | Helps you connect and test your existing features |
| [`@brud/mcp`](https://www.npmjs.com/package/@brud/mcp) | MCP bridge exposing BrudOS features to AI clients with risk rules and in-chat confirmations |
| [`@brud/cli`](https://www.npmjs.com/package/@brud/cli) | Creates projects, checks your setup, and packages features |
| [`@brud/daemon`](https://www.npmjs.com/package/@brud/daemon) | Runs BrudOS in the background for AI tools and editors |
| [`@brud/protocol`](https://www.npmjs.com/package/@brud/protocol) | Shared message formats for talking to the background service |

**crates.io (Rust)**

| Crate | What it does |
|:--|:--|
| [`brud-sdk`](https://crates.io/crates/brud-sdk) | Rust toolkit for sandboxed plugins and trusted add-ons, with no extra dependencies |
| [`brud-daemon-client`](https://crates.io/crates/brud-daemon-client) | Lets Rust apps talk to the background service over an encrypted local connection |

Ready-to-use sandbox files are included for Linux (x64, arm64), macOS (x64, arm64) and Windows (x64).

## Where BrudOS is going

Letting AI use your app safely is where BrudOS starts, not where it ends.

Under the hood, BrudOS is a small core for building software out of pieces that don't have to trust each other. Every piece proves who it is, follows its owner's rules, and can't reach what it wasn't given. AI is just one of the callers it keeps in check.

- **Today:** your app's features, safely usable by any AI model.
- **Next:** a growing set of ready-made pieces (files, terminal, search, memory), built by us and the community, so you can put together an AI agent in hours instead of months.
- **The bigger picture:** a trusted foundation for any software made of parts from different people: editors, agent platforms, plugin marketplaces. Untrusted pieces stay in a locked box, and nothing gets power unless you grant it.

Want to help build it? [Join the Builders Discord](#builders-discord).

## FAQ

<details>
<summary><strong>Do I have to rebuild my app around AI?</strong></summary>

No. Your features stay as they are. You only choose which ones the AI may use.

</details>

<details>
<summary><strong>Which AI models work with it?</strong></summary>

Any model you can reach with an API key, including cheaper and local models. BrudOS uses simple text commands, so the model doesn't need any special features.

</details>

<details>
<summary><strong>Do I need to be a security expert?</strong></summary>

No. BrudOS checks who is asking, enforces your rules, and isolates untrusted plugins for you. You only decide what's allowed.

</details>

<details>
<summary><strong>Does BrudOS send my code or data anywhere?</strong></summary>

No. BrudOS runs on your own machine. Your AI provider only sees what your app sends it. See [PRIVACY.md](PRIVACY.md).

</details>

<details>
<summary><strong>What do I need to run it?</strong></summary>

Node.js 22 or newer on Linux (x64, arm64), macOS (x64, arm64) or Windows (x64).

</details>

## Documentation

- [Full documentation](docs-next): introduction, tutorials, guides, background service, security and reference
- [What is BrudOS?](docs-next/01-introduction/what-is-brudos.md) and [Core ideas](docs-next/01-introduction/core-ideas.md)
- [How BrudOS keeps you safe](docs-next/06-security/security-model.md)
- [ARCHITECTURE.md](ARCHITECTURE.md): how the pieces fit together
- [PRIVACY.md](PRIVACY.md): what stays on your machine
- [CONTRIBUTING.md](CONTRIBUTING.md): how to help
- [Releases](https://github.com/rahatarch/brud/releases) and the [changelog](CHANGELOG.md)

## License

[Apache License 2.0](LICENSE)