use std::path::PathBuf;
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::channel::{
    ClientIdentity, SecureChannel, ServerIdentity, RECORD_ERROR, RECORD_NOTIFICATION,
    RECORD_REQUEST, RECORD_SUCCESS,
};
use crate::endpoint::{
    canonicalize_daemon_home, read_daemon_token, resolve_endpoint, verify_endpoint_ownership,
    CallerTier, DaemonEndpoint,
};
use crate::error::DaemonError;
use crate::noise::derive_psk;
use crate::spawn::{spawn_daemon, SpawnOptions, DEFAULT_SPAWN_TIMEOUT_MS};

pub const DAEMON_PROTOCOL_VERSION: &str = "1.0.0";
pub const DEFAULT_HANDSHAKE_TIMEOUT_MS: u64 = 5_000;
pub const DEFAULT_REQUEST_TIMEOUT_MS: u64 = 30_000;

/// Options for connecting to (and optionally spawning) a BrudOS daemon.
#[derive(Debug, Clone)]
pub struct ConnectOptions {
    pub home: PathBuf,
    pub tier: CallerTier,
    pub spawn_if_missing: bool,
    pub tie_lifetime_to_client: bool,
    pub timeout_ms: Option<u64>,
    pub handshake_timeout_ms: Option<u64>,
    pub client_info: Option<ClientIdentity>,
    pub capabilities: Option<Vec<String>>,
    pub daemon_bin: Option<PathBuf>,
}

impl ConnectOptions {
    pub fn new(home: impl Into<PathBuf>, tier: CallerTier) -> Self {
        Self {
            home: home.into(),
            tier,
            spawn_if_missing: true,
            tie_lifetime_to_client: false,
            timeout_ms: None,
            handshake_timeout_ms: None,
            client_info: None,
            capabilities: None,
            daemon_bin: None,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct DaemonCapabilities {
    #[serde(rename = "protocolVersion")]
    pub protocol_version: String,
    pub methods: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DaemonHandshakeResult {
    #[serde(rename = "connectionId")]
    pub connection_id: String,
    #[serde(rename = "protocolVersion")]
    pub protocol_version: String,
    pub tier: String,
    pub capabilities: DaemonCapabilities,
    pub server: ServerIdentity,
}

#[derive(Serialize)]
struct RpcRequest<'a, P: Serialize> {
    jsonrpc: &'static str,
    id: u64,
    method: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    params: Option<P>,
}

#[derive(Deserialize)]
struct RpcErrorBody {
    code: i64,
    message: String,
    data: Option<Value>,
}

#[derive(Deserialize)]
struct RpcResponse {
    id: Option<Value>,
    result: Option<Value>,
    error: Option<RpcErrorBody>,
}

/// Synchronous RPC client connected to a BrudOS daemon over a Noise-encrypted channel.
pub struct DaemonClient {
    channel: SecureChannel,
    next_id: u64,
    handshake: DaemonHandshakeResult,
    request_timeout: Duration,
}

impl DaemonClient {
    /// Returns the `daemon.connect` handshake metadata returned by the daemon.
    pub fn handshake(&self) -> &DaemonHandshakeResult {
        &self.handshake
    }

    /// Sends a JSON-RPC request and waits for its matching response.
    pub fn call<P: Serialize>(
        &mut self,
        method: &str,
        params: Option<P>,
    ) -> Result<Value, DaemonError> {
        let id = self.next_id;
        self.next_id += 1;

        self.channel.set_io_timeout(self.request_timeout)?;

        let payload = serde_json::to_vec(&RpcRequest {
            jsonrpc: "2.0",
            id,
            method,
            params,
        })
        .map_err(|e| DaemonError::Protocol(format!("failed serializing RPC request: {e}")))?;

        self.channel.send_record(RECORD_REQUEST, &payload)?;

        let deadline = Instant::now() + self.request_timeout;
        loop {
            if Instant::now() >= deadline {
                return Err(DaemonError::RequestTimeout {
                    method: method.to_string(),
                    timeout_ms: self.request_timeout.as_millis() as u64,
                });
            }

            let (record_type, raw) = self.channel.read_record()?;
            if record_type == RECORD_NOTIFICATION {
                continue;
            }
            if record_type != RECORD_SUCCESS && record_type != RECORD_ERROR {
                return Err(DaemonError::Protocol(format!(
                    "unexpected record type {record_type} waiting for response"
                )));
            }

            let resp: RpcResponse = serde_json::from_slice(&raw).map_err(|e| {
                DaemonError::Protocol(format!("invalid JSON-RPC response payload: {e}"))
            })?;

            let resp_id = resp.id.as_ref().and_then(|v| v.as_u64());
            if resp_id != Some(id) {
                continue;
            }

            if let Some(err) = resp.error {
                return Err(DaemonError::Rpc {
                    code: err.code,
                    message: err.message,
                    data: err.data,
                });
            }

            return Ok(resp.result.unwrap_or(Value::Null));
        }
    }

    pub fn ping(&mut self) -> Result<Value, DaemonError> {
        self.call::<Value>("daemon.ping", None)
    }

    pub fn info(&mut self) -> Result<Value, DaemonError> {
        self.call::<Value>("daemon.info", None)
    }

    pub fn kernel_requirements(&mut self) -> Result<Value, DaemonError> {
        self.call::<Value>("kernel.requirements", None)
    }

    pub fn kernel_boot(&mut self, options: Option<Value>) -> Result<Value, DaemonError> {
        self.call("kernel.boot", Some(json!({ "options": options.unwrap_or_else(|| json!({})) })))
    }

    pub fn kernel_list(&mut self) -> Result<Value, DaemonError> {
        self.call::<Value>("kernel.list", None)
    }

    pub fn kernel_status(&mut self, instance_id: &str) -> Result<Value, DaemonError> {
        self.call("kernel.status", Some(json!({ "instanceId": instance_id })))
    }

    pub fn kernel_dispose(&mut self, instance_id: &str) -> Result<Value, DaemonError> {
        self.call("kernel.dispose", Some(json!({ "instanceId": instance_id })))
    }

    pub fn kernel_kinds(&mut self, instance_id: &str) -> Result<Value, DaemonError> {
        self.call("kernel.kinds", Some(json!({ "instanceId": instance_id })))
    }

    pub fn kernel_route(
        &mut self,
        instance_id: &str,
        method: &str,
        params: Option<Value>,
    ) -> Result<Value, DaemonError> {
        self.call(
            "kernel.route",
            Some(json!({
                "instanceId": instance_id,
                "method": method,
                "params": params.unwrap_or(Value::Null),
            })),
        )
    }

    /// Closes the underlying encrypted channel.
    pub fn close(self) {
        self.channel.close();
    }
}

fn open_client(endpoint: &DaemonEndpoint, options: &ConnectOptions) -> Result<DaemonClient, DaemonError> {
    let token = read_daemon_token(endpoint, options.tier)?;
    verify_endpoint_ownership(&endpoint.socket_path)?;

    let handshake_timeout = Duration::from_millis(
        options
            .handshake_timeout_ms
            .unwrap_or(DEFAULT_HANDSHAKE_TIMEOUT_MS)
            .max(1),
    );
    let default_identity = ClientIdentity {
        name: "brud-daemon-client".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    };
    let client_info = options.client_info.as_ref().unwrap_or(&default_identity);
    let caps = options
        .capabilities
        .clone()
        .unwrap_or_else(|| vec!["daemon".to_string(), "kernel".to_string()]);

    let psk = derive_psk(&token);
    let (channel, _server) = SecureChannel::connect(
        &endpoint.socket_path,
        psk,
        options.tier,
        &endpoint.home,
        Some(client_info),
        Some(&caps),
        handshake_timeout,
    )?;

    let mut client = DaemonClient {
        channel,
        next_id: 1,
        handshake: DaemonHandshakeResult {
            connection_id: String::new(),
            protocol_version: DAEMON_PROTOCOL_VERSION.to_string(),
            tier: options.tier.as_str().to_string(),
            capabilities: DaemonCapabilities {
                protocol_version: DAEMON_PROTOCOL_VERSION.to_string(),
                methods: Vec::new(),
            },
            server: ServerIdentity {
                name: String::new(),
                version: String::new(),
                pid: 0,
            },
        },
        request_timeout: Duration::from_millis(DEFAULT_REQUEST_TIMEOUT_MS),
    };

    let result = client.call(
        "daemon.connect",
        Some(json!({
            "protocolVersion": DAEMON_PROTOCOL_VERSION,
            "clientInfo": client_info,
            "capabilities": caps,
        })),
    )?;

    let handshake: DaemonHandshakeResult = serde_json::from_value(result).map_err(|e| {
        DaemonError::Auth(format!("invalid daemon.connect response: {e}"))
    })?;
    client.handshake = handshake;
    Ok(client)
}

/// Connects to a BrudOS daemon for `options.home`, spawning it if `spawn_if_missing` is true.
pub fn connect_to_daemon(options: ConnectOptions) -> Result<DaemonClient, DaemonError> {
    let canonical = canonicalize_daemon_home(&options.home)?;
    let endpoint = resolve_endpoint(&canonical)?;
    let timeout_ms = options.timeout_ms.unwrap_or(DEFAULT_SPAWN_TIMEOUT_MS).max(1);

    match open_client(&endpoint, &options) {
        Ok(client) => Ok(client),
        Err(first_err) => {
            if !matches!(
                first_err,
                DaemonError::Connection(_) | DaemonError::Disconnected(_) | DaemonError::RequestTimeout { .. }
            ) {
                return Err(first_err);
            }
            if !options.spawn_if_missing {
                return Err(DaemonError::NotRunning {
                    home: endpoint.home,
                    socket_path: endpoint.socket_path,
                });
            }

            spawn_daemon(
                &endpoint.home,
                SpawnOptions {
                    timeout_ms: Some(timeout_ms),
                    tie_lifetime_to_client: options.tie_lifetime_to_client,
                    daemon_bin: options.daemon_bin.clone(),
                },
            )?;

            let deadline = Instant::now() + Duration::from_millis(timeout_ms);
            loop {
                let err = match open_client(&endpoint, &options) {
                    Ok(client) => return Ok(client),
                    Err(e) => {
                        if !matches!(
                            e,
                            DaemonError::Connection(_) | DaemonError::Disconnected(_) | DaemonError::RequestTimeout { .. }
                        ) {
                            return Err(e);
                        }
                        e
                    }
                };
                if Instant::now() >= deadline {
                    return Err(DaemonError::StartupTimeout {
                        home: endpoint.home,
                        timeout_ms,
                        cause: err.to_string(),
                    });
                }
                thread::sleep(Duration::from_millis(50));
            }
        }
    }
}
