# Sandboxed WebAssembly vs. Native Rust

BrudOS supports two ways to run Rust code:

| Mode | Best for | Access | How it builds |
|:--|:--|:--|:--|
| **Sandboxed WebAssembly** | Untrusted or third-party extensions | Zero OS access (fully isolated) | `cargo build --target wasm32-unknown-unknown --release` via `brud pack` |
| **Native Addon** | Official, trusted extensions needing full OS/hardware speed | Full native OS access | `cargo build --release` via `compileRustNative` |

## Choosing the Right Mode

- Use **Sandboxed WebAssembly** by default. Your Rust code runs at near-native speed inside a strict memory and CPU budget, and cannot touch files, network, or environment variables unless explicitly granted.
- Use **Native Addon** only for official extensions that genuinely need direct OS access or multi-threaded native libraries.
