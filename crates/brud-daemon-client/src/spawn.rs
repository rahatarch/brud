use std::env;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use crate::endpoint::{resolve_endpoint, CallerTier};
use crate::error::DaemonError;

pub const DEFAULT_SPAWN_TIMEOUT_MS: u64 = 10_000;

/// Options for spawning a detached `brud-daemon` process.
#[derive(Debug, Clone, Default)]
pub struct SpawnOptions {
    /// Maximum time to wait for the daemon socket and token file to appear.
    pub timeout_ms: Option<u64>,
    /// When `true`, passes `--parent-pid <pid>` so the daemon exits if this process exits.
    pub tie_lifetime_to_client: bool,
    /// Optional explicit path to the `brud-daemon` executable or Node CLI script.
    pub daemon_bin: Option<PathBuf>,
}

fn spawn_command(home: &str, options: &SpawnOptions) -> Command {
    let explicit_bin = options
        .daemon_bin
        .clone()
        .or_else(|| env::var_os("BRUD_DAEMON_BIN").map(PathBuf::from));

    let mut cmd = if let Some(bin) = explicit_bin {
        if bin.extension().and_then(|e| e.to_str()) == Some("js") {
            let mut c = Command::new("node");
            c.arg(bin);
            c
        } else {
            Command::new(bin)
        }
    } else if cfg!(windows) {
        let mut c = Command::new("cmd");
        c.args(["/C", "npx", "brud-daemon"]);
        c
    } else {
        let mut c = Command::new("npx");
        c.arg("brud-daemon");
        c
    };

    cmd.arg("--home").arg(home).arg("--foreground");
    if options.tie_lifetime_to_client {
        cmd.arg("--parent-pid").arg(std::process::id().to_string());
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd
}

/// Spawns `brud-daemon` for `home` and waits until its socket and token file exist.
pub fn spawn_daemon(home: impl AsRef<Path>, options: SpawnOptions) -> Result<(), DaemonError> {
    let endpoint = resolve_endpoint(home)?;
    let timeout_ms = options.timeout_ms.unwrap_or(DEFAULT_SPAWN_TIMEOUT_MS).max(1);

    let mut cmd = spawn_command(&endpoint.home, &options);
    let _child = cmd.spawn().map_err(|e| {
        DaemonError::Spawn(format!("failed to launch brud-daemon: {e}"))
    })?;

    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    let token_path = endpoint.principal_token_path(CallerTier::Ui).to_path_buf();

    loop {
        let socket_ready = if endpoint.is_windows {
            true
        } else {
            Path::new(&endpoint.socket_path).exists()
        };
        if socket_ready && token_path.exists() {
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err(DaemonError::StartupTimeout {
                home: endpoint.home,
                timeout_ms,
                cause: format!(
                    "socket \"{}\" or token \"{}\" did not become ready",
                    endpoint.socket_path,
                    token_path.display()
                ),
            });
        }
        thread::sleep(Duration::from_millis(50));
    }
}
