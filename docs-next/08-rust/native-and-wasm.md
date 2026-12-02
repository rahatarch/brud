# Sandboxed WebAssembly vs. Native Rust

BrudOS supports two ways to run Rust code:

| Mode | Best for | Access | How it builds |
|:--|:--|:--|:--|
| **Sandboxed WebAssembly** | Untrusted or third-party extensions | Zero OS access (fully isolated) | `cargo build --target wasm32-unknown-unknown --release` via `brud pack` |
| **Native Addon** | Official, trusted extensions needing full OS/hardware speed | Full native OS access | `cargo build --release` via `brud pack` |

## Choosing the Right Mode

- Use **Sandboxed WebAssembly** by default. Your Rust code runs at near-native speed inside a strict memory and CPU budget, and cannot touch files, network, or environment variables unless explicitly granted.
- Use **Native Addon** only for official extensions that genuinely need direct OS access or multi-threaded native libraries.

## Building an Official Native Addon (`brud pack`)

1. **Declare `requires.official` in `brud.participant.src.json`:**
   ```json
   {
     "id": "acme.native_fs",
     "requires": {
       "official": true,
       "powers": ["filesystem", "native-addon"]
     }
   }
   ```
   If a composition imports a package that declares `requires.official: true` without setting `"official": true` on that entry in `brud.config.json`, the kernel refuses to boot with `PARTICIPANT_REQUIRES_OFFICIAL`.

2. **Export `exposes` from your Rust `napi-rs` crate:**
   `brud pack` compiles your crate with `cargo build --release`, copies the compiled `.node` / `.so` / `.dylib` / `.dll` artifact to `dist/native.node`, and generates `dist/index.mjs` using `defineParticipant` (`@brud/sdk/participant`) with `exposes: native.exposes ?? {}`.

3. **Seal the composition:**
   Official participants must be included in the composition's build seal (`brud seal`) before booting in production.
