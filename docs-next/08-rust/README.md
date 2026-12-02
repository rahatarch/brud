# Build with Rust

BrudOS supports Rust as a first-class language. You can build sandboxed WebAssembly extensions, native high-speed extensions, and even boot BrudOS from Rust.

## Pages in this section

- **[Build a Host App in Rust (`brud-daemon-client`)](daemon-client.md)** — Connect to `brud-daemon`, manage kernel instances, and call JS/TS or WASM participants from Rust.
- **[Rust SDK Reference](sdk-reference.md)** — Every module, type, and helper in `brud-sdk`.
- **[Sandboxed WebAssembly vs. Native](native-and-wasm.md)** — How both modes work and when to choose each.

---

## Quick start (5 minutes)

### 1. Add the WebAssembly target

```bash
rustup target add wasm32-unknown-unknown
```

### 2. Create a Rust project

```bash
npx brud init my-tool --guest --lang rust
cd my-tool
```

This creates:
- `Cargo.toml` (configured with `brud-sdk`)
- `src/lib.rs` (your Rust handler)
- `brud.participant.src.json` (your permissions and limits)

### 3. Write your handler (`src/lib.rs`)

```rust
fn handle(_req: &str) -> String {
    brud_sdk::ok_response(r#""hello from rust""#)
}

brud_sdk::export_brud_invoke!(handle);
```

### 4. Package and verify

```bash
npx brud pack --verify
```

`brud pack` compiles your Rust crate in release mode, computes the integrity hash, and verifies it boots inside BrudOS.
