# Build a Host App in Rust (`brud-daemon-client`)

You can write a host application (such as a Tauri desktop app, CLI, or backend service) completely in Rust using `brud-daemon-client` (`crates/brud-daemon-client`).

Your Rust host talks to `brud-daemon` over an encrypted local socket (`Noise_NNpsk0_25519_ChaChaPoly_SHA256`), which means it can boot and call **both** Rust/WebAssembly participants and existing JavaScript/TypeScript participants (such as `@brud/db` and `@brud/workspace`) without writing any Node.js code.

---

## 1. Add the dependency

```toml
[dependencies]
brud-daemon-client = "0.0.2"
serde_json = "1"
```

---

## 2. Connect, boot, and call

```rust,no_run
use brud_daemon_client::{connect_to_daemon, CallerTier, ConnectOptions};
use serde_json::json;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut opts = ConnectOptions::new("~/.brud", CallerTier::Ui);
    opts.spawn_if_missing = true;
    opts.tie_lifetime_to_client = true;

    let mut client = connect_to_daemon(opts)?;

    let ping = client.ping()?;
    println!("daemon ping: {ping}");

    let booted = client.kernel_boot(None)?;
    let instance_id = booted["instance"]["instanceId"]
        .as_str()
        .ok_or("missing instanceId")?;

    let result = client.kernel_route(instance_id, "notes.list", Some(json!({})))?;
    println!("route result: {result}");

    client.kernel_dispose(instance_id)?;
    client.close();
    Ok(())
}
```

---

## 3. Key Options & Methods

### `ConnectOptions`
- **`home`** — Path to the daemon home directory (containing `daemon.json`).
- **`tier`** — `CallerTier::Ui` (human-facing host) or `CallerTier::Ai` (autonomous caller).
- **`spawn_if_missing`** — Automatically launches `brud-daemon` if it is not already running.
- **`tie_lifetime_to_client`** — Passes `--parent-pid <pid>` so the daemon exits cleanly if your Rust process terminates unexpectedly.
- **`daemon_bin`** — Optional explicit path to a `brud-daemon` binary or script (can also be set via `BRUD_DAEMON_BIN`).

### `DaemonClient`
- `client.handshake()` — Returns `DaemonHandshakeResult` (`connection_id`, `protocol_version`, `tier`, `capabilities`, `server`).
- `client.ping()` / `client.info()` — Health check and daemon process metadata.
- `client.kernel_requirements()` — Lists composition startup fields.
- `client.kernel_boot(options)` / `client.kernel_list()` / `client.kernel_status(instance_id)` / `client.kernel_dispose(instance_id)` — Manage kernel instances.
- `client.kernel_kinds(instance_id)` / `client.kernel_route(instance_id, method, params)` — Inspect registered kinds and invoke exposed capabilities.
- `client.call(method, params)` — Send any raw JSON-RPC request over the encrypted channel.
- `client.close()` — Close the encrypted channel.
