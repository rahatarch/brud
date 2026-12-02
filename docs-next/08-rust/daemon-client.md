# Build a Host App in Rust (`brud-daemon-client`)

You can write a host application (such as a Tauri desktop app, CLI, or backend service) completely in Rust using `brud-daemon-client`.

Your Rust host talks to `brud-daemon` over an encrypted local socket (`Noise_NNpsk0_25519_ChaChaPoly_SHA256`), which means it can boot and call **both** Rust/WebAssembly participants and existing JavaScript/TypeScript participants (such as `@brud/db` and `@brud/workspace`) without writing any Node.js code.

---

## 1. Add the dependencies

```toml
[dependencies]
brud-daemon-client = "0.0.2"
serde_json = "1"
```

---

## 2. Prepare the daemon home (`daemon.json`)

The daemon home directory (`~/.brud` or your app's state directory) must contain a `daemon.json` operator config pointing to your kernel composition file:

```json
{
  "composition": "./composition.json"
}
```

And `composition.json` lists the participants your host boots (for example, `@brud/db` or your packed `dist/brud.participant.json`).

---

## 3. Connect, Boot, Handle Errors, and Route Calls

```rust,no_run
use brud_daemon_client::{connect_to_daemon, CallerTier, ConnectOptions, DaemonError};
use serde_json::json;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut opts = ConnectOptions::new("~/.brud", CallerTier::Ui);
    opts.spawn_if_missing = true;
    opts.tie_lifetime_to_client = true;

    let mut client = connect_to_daemon(opts)?;

    // Verify daemon health
    let ping = client.ping()?;
    println!("connected to daemon: {ping}");

    // Boot a kernel instance from daemon.json
    let booted = client.kernel_boot(None)?;
    let instance_id = booted["instance"]["instanceId"]
        .as_str()
        .ok_or("missing instanceId")?
        .to_string();

    // Route a call to any participant (JS/TS or Rust/WASM)
    match client.kernel_route(&instance_id, "notes.list", Some(json!({}))) {
        Ok(value) => println!("notes: {value}"),
        Err(DaemonError::Rpc { code, message, data }) => {
            eprintln!("participant/kernel error ({code}): {message} ({data:?})");
        }
        Err(err) => return Err(err.into()),
    }

    client.kernel_dispose(&instance_id)?;
    client.close();
    Ok(())
}
```

---

## 4. Production Configuration & Lifecycle

### `ConnectOptions`
- **`home`** — Path to the daemon home directory containing `daemon.json`.
- **`tier`** — `CallerTier::Ui` (human-facing host, reads `d-<hash>.token`) or `CallerTier::Ai` (autonomous caller, reads `d-<hash>.ai.token`).
- **`spawn_if_missing`** — When `true`, spawns `brud-daemon` automatically if no healthy daemon is listening. When `false`, returns `DaemonError::NotRunning`.
- **`tie_lifetime_to_client`** — Passes `--parent-pid <pid>` so `brud-daemon` exits cleanly if your Rust host crashes or exits unexpectedly. Recommended for desktop/sidecar hosts.
- **`daemon_bin`** — Optional explicit path to the `brud-daemon` executable or `cli.js` script. Can also be configured via the `BRUD_DAEMON_BIN` environment variable.
- **`timeout_ms` / `handshake_timeout_ms`** — Optional connection/spawn and Noise handshake deadlines.

### `DaemonClient` Methods
- `client.handshake()` — Returns `DaemonHandshakeResult` (`connection_id`, `protocol_version`, `tier`, `capabilities`, `server`).
- `client.ping()` / `client.info()` — Health check and daemon process metadata (`pid`, `uptimeMs`, `version`).
- `client.kernel_requirements()` — Lists composition startup fields.
- `client.kernel_boot(options)` / `client.kernel_list()` / `client.kernel_status(instance_id)` / `client.kernel_dispose(instance_id)` — Manage kernel instances.
- `client.kernel_kinds(instance_id)` / `client.kernel_route(instance_id, method, params)` — Inspect registered kinds and invoke exposed capabilities.
- `client.call(method, params)` — Send any raw JSON-RPC request over the encrypted channel.
- `client.close()` — Close the encrypted channel cleanly.

---

## 5. Error Handling (`DaemonError`)

`brud-daemon-client` never panics on wire or runtime errors; every failure is returned as `DaemonError`:

| Variant | Meaning | Typical Action |
|:--|:--|:--|
| `DaemonError::NotRunning` | No daemon listening and `spawn_if_missing` is `false` | Start `brud-daemon` or enable `spawn_if_missing` |
| `DaemonError::StartupTimeout` | Spawned daemon did not open its socket/token in time | Check `daemon.json` and `brud-daemon` logs |
| `DaemonError::Auth` | Token mismatch or Noise handshake rejection | Verify tier token permissions and home path |
| `DaemonError::Connection` | Socket missing, unreachable, or failed POSIX UID/`0o600` ownership check | Check runtime dir ownership (`BRUD_DAEMON_RUNTIME_DIR` / `XDG_RUNTIME_DIR`) |
| `DaemonError::Rpc { code, message, data }` | Daemon or kernel returned a JSON-RPC error | Handle application-level error cleanly |
| `DaemonError::Disconnected` / `RequestTimeout` | Channel closed or RPC exceeded timeout | Reconnect via `connect_to_daemon` |

---

## 6. Runtime Prerequisites
- **Daemon runtime:** `brud-daemon` (`@brud/daemon` on Node.js 22+) must be available on `PATH` (via `npx brud-daemon`), or specified explicitly via `ConnectOptions.daemon_bin` / `BRUD_DAEMON_BIN`.
- **Security:** On POSIX systems (`Linux` / `macOS`), `brud-daemon-client` verifies that the runtime directory and Unix socket are owned by the current user and inaccessible to group/world (`mode & 0o077 == 0`) before sending credentials.
