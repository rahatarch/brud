use std::fmt;

/// Structured errors returned by `brud-daemon-client`.
#[derive(Debug)]
pub enum DaemonError {
    /// Failed to resolve or validate the daemon home or runtime directory.
    EndpointResolution(String),
    /// Failed to connect to or verify ownership of the daemon socket/pipe.
    Connection(String),
    /// Noise handshake or `daemon.connect` authentication failed.
    Auth(String),
    /// Daemon is not running and `spawn_if_missing` was disabled.
    NotRunning { home: String, socket_path: String },
    /// Timed out waiting for a newly spawned daemon to accept connections.
    StartupTimeout { home: String, timeout_ms: u64, cause: String },
    /// The encrypted channel or underlying socket closed unexpectedly.
    Disconnected(String),
    /// A JSON-RPC request exceeded its configured timeout.
    RequestTimeout { method: String, timeout_ms: u64 },
    /// The daemon returned a JSON-RPC error payload.
    Rpc {
        code: i64,
        message: String,
        data: Option<serde_json::Value>,
    },
    /// Wire framing, cryptographic state, or JSON serialization failure.
    Protocol(String),
    /// Failed to spawn or monitor the `brud-daemon` child process.
    Spawn(String),
}

impl fmt::Display for DaemonError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::EndpointResolution(msg) => write!(f, "endpoint resolution error: {msg}"),
            Self::Connection(msg) => write!(f, "daemon connection error: {msg}"),
            Self::Auth(msg) => write!(f, "daemon authentication error: {msg}"),
            Self::NotRunning { home, socket_path } => {
                write!(f, "daemon is not running for home \"{home}\" (socket \"{socket_path}\")")
            }
            Self::StartupTimeout {
                home,
                timeout_ms,
                cause,
            } => write!(
                f,
                "timed out waiting {timeout_ms} ms for daemon at \"{home}\": {cause}"
            ),
            Self::Disconnected(msg) => write!(f, "daemon disconnected: {msg}"),
            Self::RequestTimeout { method, timeout_ms } => {
                write!(f, "daemon request \"{method}\" timed out after {timeout_ms} ms")
            }
            Self::Rpc { code, message, .. } => {
                write!(f, "daemon RPC error ({code}): {message}")
            }
            Self::Protocol(msg) => write!(f, "daemon protocol error: {msg}"),
            Self::Spawn(msg) => write!(f, "daemon spawn error: {msg}"),
        }
    }
}

impl std::error::Error for DaemonError {}
