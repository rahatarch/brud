# Rust SDK Reference (`brud-sdk`)

`brud-sdk` is a zero-dependency Rust crate (`crates/brud-sdk`) that mirrors `@brud/sdk`.

---

## `brud_sdk::core`

- **`is_valid_name(name: &str) -> bool`** — Checks that a name is dotted lowercase (e.g., `acme.notes`).
- **`exposure_key(name: &str, major: u32) -> String`** — Formats `name@major`.
- **`assert_name(name: &str, what: &str) -> Result<&str, SdkError>`** — Validates a name or returns `SDK_DEFINITION_INVALID`.
- **`assert_major(version: Option<u32>, what: &str) -> Result<u32, SdkError>`** — Validates a positive major version (`>= 1`).
- **`assert_plain_json(raw: &str) -> Result<&str, SdkError>`** — Ensures a non-empty JSON string.

---

## `brud_sdk::participant`

### `Scope`
Controls who is allowed to call an exposed API:
- `Scope::Kernel`
- `Scope::Runtime`
- `Scope::Host`
- `Scope::Any`

### `define_participant(spec: ParticipantSpec) -> Result<ParticipantSpec, SdkError>`
Validates your extension's `id`, `description`, `tier`, `requests`, and `exposes`.

```rust
use brud_sdk::{define_participant, ExposureSpec, ParticipantSpec, Scope};

let spec = define_participant(ParticipantSpec {
    id: "acme.greeter",
    description: "Says hello",
    tier: "userland",
    requests: &[("brud.db", 1)],
    exposes: &[ExposureSpec {
        name: "acme.greet",
        version: 1,
        scope: Scope::Any,
    }],
})?;
```

### `by_capability(caller, surfaces, shared)`
Grants different methods depending on the caller's permissions. Returns `None` if the caller holds none of the required capabilities.

### Response Helpers & Macro
- **`ok_response(value_json: &str) -> String`** — Returns `{"ok":true,"value":...}`.
- **`err_response(code: &str, message: &str) -> String`** — Returns `{"ok":false,"error":{"code":...,"message":...}}`.
- **`export_brud_invoke!(handler)`** — Exports the sandbox entry points for your handler.

> **Note on outbound calls (`brud.call`):** `brud-sdk` currently handles incoming requests into your Rust WASM participant; it does not yet expose an outbound `brud::call` wrapper to invoke other participants from inside WASM. If your extension must orchestrate calls to other participants (such as `@brud/db`), write a JS/TS guest (`brud.call`), an official native Rust addon, or orchestrate from a Rust host via [`brud-daemon-client`](daemon-client.md).

---

## `brud_sdk::testing`

- **`boot_kernel(config_path: &str) -> std::io::Result<KernelHandle>`** — Starts a BrudOS kernel from Rust.
- **`boot_test_kernel(config_path: &str) -> std::io::Result<KernelHandle>`** — Starts a test kernel; call `handle.shutdown()` when done.
