# Build with Rust

BrudOS supports Rust as a first-class language for both **sandboxed extensions (participants)** and **host applications**.

## Pages in this section

- **[Build a Host App in Rust (`brud-daemon-client`)](daemon-client.md)** — Connect to `brud-daemon`, manage kernel instances, and call JS/TS or WASM participants from Rust.
- **[Rust SDK Reference](sdk-reference.md)** — Every module, type, and helper in `brud-sdk`.
- **[Sandboxed WebAssembly vs. Native](native-and-wasm.md)** — How both modes work and when to choose each.

---

## 1. Quick start: Rust Extension (`brud-sdk`)

### Prerequisites
- Rust toolchain (`rustup`) with the WebAssembly target:
  ```bash
  rustup target add wasm32-unknown-unknown
  ```
- Node.js 22+ (used by the `brud` CLI to pack and verify your `.wasm` artifact).

### Scaffold a project
```bash
npx brud init my-tool --guest --lang rust
cd my-tool
```

This creates:
- `Cargo.toml` — configured as `crate-type = ["cdylib"]` with `brud-sdk`
- `src/lib.rs` — your Rust handler exported via `brud_sdk::export_brud_invoke!`
- `brud.participant.src.json` — your identity, exposed APIs, requested capabilities, and sandbox limits

---

## 2. Real-World Request Handling & Routing

When the sandbox invokes your participant, your handler receives a UTF-8 JSON object:

```json
{
  "kind": "invoke",
  "exposure": "acme.notes@1",
  "method": "create",
  "args": [{ "title": "Hello" }],
  "caller": {
    "identity": "host.ui",
    "callerClass": "userland",
    "official": false,
    "capabilities": ["notes.write"],
    "origin": "daemon"
  }
}
```

Your handler must return `{"ok":true,"value":...}` or `{"ok":false,"error":{"code":"...","message":"..."}}` using `brud_sdk::ok_response` and `brud_sdk::err_response`:

```rust
use serde_json::{json, Value};

fn handle(req: &str) -> String {
    let Ok(parsed) = serde_json::from_str::<Value>(req) else {
        return brud_sdk::err_response("INVALID_REQUEST", "request must be valid JSON");
    };

    let method = parsed.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let args = parsed.get("args").and_then(|v| v.as_array());
    let caps = parsed
        .pointer("/caller/capabilities")
        .and_then(|v| v.as_array());

    match method {
        "ping" => brud_sdk::ok_response(r#"{"pong":true}"#),
        "create" => {
            let can_write = caps.is_some_and(|list| {
                list.iter().any(|c| c.as_str() == Some("notes.write"))
            });
            if !can_write {
                return brud_sdk::err_response("FORBIDDEN", "missing notes.write capability");
            }

            let title = args
                .and_then(|a| a.first())
                .and_then(|v| v.get("title"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if title.is_empty() {
                return brud_sdk::err_response("INVALID_ARGS", "title is required");
            }

            let value = json!({ "created": true, "title": title });
            brud_sdk::ok_response(&value.to_string())
        }
        other => brud_sdk::err_response("METHOD_NOT_FOUND", &format!("unknown method: {other}")),
    }
}

brud_sdk::export_brud_invoke!(handle);
```

---

## 3. Production `brud.participant.src.json`

Declare your participant's ID, exposed APIs, capability requests, and sandbox resource limits:

```json
{
  "id": "acme.notes",
  "manifest": {
    "exposes": [
      {
        "name": "acme.notes",
        "version": 1,
        "scope": "any",
        "policy": { "policyVersion": 2 }
      }
    ],
    "requests": [
      { "name": "brud.db", "version": 1 }
    ]
  },
  "limits": {
    "fuel": 10000000,
    "maxMemoryBytes": 8388608
  },
  "guest": {
    "language": "rust",
    "source": "Cargo.toml"
  }
}
```

- `limits.fuel`: CPU instruction budget per invocation.
- `limits.maxMemoryBytes`: Linear memory ceiling (8 MiB above).
- `manifest.exposes[].scope`: `"any"`, `"host"`, `"runtime"`, or `"kernel"`.

---

## 4. Package, Test, and Troubleshoot

### Build and verify the WASM package
```bash
npx brud pack --verify
```
This compiles `--target wasm32-unknown-unknown --release`, generates `dist/participant.wasm` and `dist/brud.participant.json`, computes integrity hashes, and verifies the artifact boots inside BrudOS.

### Unit & kernel integration tests in Rust
```bash
cargo test
```
You can run fast unit tests directly on `handle(...)` in Rust, and use `brud_sdk::testing::boot_test_kernel` (requires Node.js and `@brud/kernel`) when testing full kernel boot flows.

### Common issues
- **`target 'wasm32-unknown-unknown' may not be installed`**: run `rustup target add wasm32-unknown-unknown`.
- **Response rejected by kernel**: ensure your handler always returns valid JSON produced by `brud_sdk::ok_response` or `brud_sdk::err_response`, and stays under the 1 MiB response limit.
- **Fuel exhausted**: increase `limits.fuel` in `brud.participant.src.json` or avoid heavy allocations inside hot loops.
- **Calling another participant from Rust WASM**: `brud-sdk` handles incoming requests and does not yet expose an outbound `brud::call` host import; use a JS/TS guest (`brud.call`), a native addon, or [`brud-daemon-client`](daemon-client.md) when you need outbound calls.
