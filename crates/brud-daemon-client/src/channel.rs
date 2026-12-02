use std::io::{Read, Write};
use std::time::Duration;

#[cfg(unix)]
use std::os::unix::net::UnixStream;

use serde::{Deserialize, Serialize};

use crate::endpoint::CallerTier;
use crate::error::DaemonError;
use crate::noise::{NoiseCipherState, NoiseInitiator};

pub const MAX_HANDSHAKE_BYTES: usize = 8 * 1024;
pub const MAX_RECORD_PLAINTEXT_BYTES: usize = 8 * 1024 * 1024;
const TAGLEN: usize = 16;
const MAX_RECORD_BYTES: usize = 1 + MAX_RECORD_PLAINTEXT_BYTES + TAGLEN;

pub const CHANNEL_PROLOGUE_PREFIX: &str = "brud-daemon-channel-v1";

pub const RECORD_REQUEST: u8 = 1;
pub const RECORD_NOTIFICATION: u8 = 2;
pub const RECORD_SUCCESS: u8 = 3;
pub const RECORD_ERROR: u8 = 4;

/// Binds a Noise handshake to the endpoint path both peers believe they are using.
pub fn channel_prologue(socket_path: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(CHANNEL_PROLOGUE_PREFIX.len() + 1 + socket_path.len());
    out.extend_from_slice(CHANNEL_PROLOGUE_PREFIX.as_bytes());
    out.push(0);
    out.extend_from_slice(socket_path.as_bytes());
    out
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientIdentity {
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ServerIdentity {
    pub name: String,
    pub version: String,
    pub pid: u64,
}

#[derive(Serialize)]
struct HandshakeClientPayload<'a> {
    v: u8,
    principal: &'a str,
    home: &'a str,
    #[serde(rename = "clientInfo", skip_serializing_if = "Option::is_none")]
    client_info: Option<&'a ClientIdentity>,
    #[serde(skip_serializing_if = "Option::is_none")]
    capabilities: Option<&'a [String]>,
}

#[derive(Deserialize)]
struct HandshakeServerPayload {
    v: u8,
    server: ServerIdentity,
}

#[cfg(unix)]
type Stream = UnixStream;

#[cfg(windows)]
type Stream = std::fs::File;

fn open_stream(socket_path: &str, timeout: Duration) -> Result<Stream, DaemonError> {
    #[cfg(unix)]
    {
        let stream = UnixStream::connect(socket_path).map_err(|e| {
            DaemonError::Connection(format!("cannot connect to daemon socket \"{socket_path}\": {e}"))
        })?;
        let _ = stream.set_read_timeout(Some(timeout));
        let _ = stream.set_write_timeout(Some(timeout));
        Ok(stream)
    }
    #[cfg(windows)]
    {
        let _ = timeout;
        std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(socket_path)
            .map_err(|e| {
                DaemonError::Connection(format!(
                    "cannot connect to daemon pipe \"{socket_path}\": {e}"
                ))
            })
    }
}

fn read_frame(stream: &mut Stream, max_bytes: usize) -> Result<Vec<u8>, DaemonError> {
    let mut len_buf = [0u8; 4];
    stream.read_exact(&mut len_buf).map_err(|e| {
        DaemonError::Disconnected(format!("failed reading frame length: {e}"))
    })?;
    let len = u32::from_be_bytes(len_buf) as usize;
    if len == 0 || len > max_bytes {
        return Err(DaemonError::Protocol(format!(
            "frame length {len} outside valid bounds (1..={max_bytes})"
        )));
    }
    let mut buf = vec![0u8; len];
    stream.read_exact(&mut buf).map_err(|e| {
        DaemonError::Disconnected(format!("failed reading frame body: {e}"))
    })?;
    Ok(buf)
}

fn write_frame(stream: &mut Stream, payload: &[u8]) -> Result<(), DaemonError> {
    let len = u32::try_from(payload.len())
        .map_err(|_| DaemonError::Protocol("frame exceeds u32 length".to_string()))?;
    stream.write_all(&len.to_be_bytes()).map_err(|e| {
        DaemonError::Disconnected(format!("failed writing frame length: {e}"))
    })?;
    stream.write_all(payload).map_err(|e| {
        DaemonError::Disconnected(format!("failed writing frame body: {e}"))
    })?;
    stream.flush().map_err(|e| {
        DaemonError::Disconnected(format!("failed flushing frame: {e}"))
    })?;
    Ok(())
}

/// Authenticated, AEAD-encrypted record channel over a local daemon socket.
pub struct SecureChannel {
    stream: Stream,
    send_state: NoiseCipherState,
    receive_state: NoiseCipherState,
    handshake_hash: [u8; 32],
}

impl SecureChannel {
    pub fn connect(
        socket_path: &str,
        psk: [u8; 32],
        tier: CallerTier,
        canonical_home: &str,
        client_info: Option<&ClientIdentity>,
        capabilities: Option<&[String]>,
        handshake_timeout: Duration,
    ) -> Result<(Self, ServerIdentity), DaemonError> {
        let mut stream = open_stream(socket_path, handshake_timeout)?;
        let prologue = channel_prologue(socket_path);
        let mut initiator = NoiseInitiator::new(psk, &prologue);

        let payload = serde_json::to_vec(&HandshakeClientPayload {
            v: 1,
            principal: tier.as_str(),
            home: canonical_home,
            client_info,
            capabilities,
        })
        .map_err(|e| DaemonError::Protocol(format!("failed serializing handshake payload: {e}")))?;

        let msg1 = initiator.write_message_1(&payload)?;
        if msg1.len() > MAX_HANDSHAKE_BYTES {
            return Err(DaemonError::Protocol(
                "noise handshake message exceeds size limit".to_string(),
            ));
        }
        write_frame(&mut stream, &msg1)?;

        let msg2 = read_frame(&mut stream, MAX_HANDSHAKE_BYTES)?;
        let (server_raw, transport) = initiator.read_message_2_and_split(&msg2)?;
        let server_payload: HandshakeServerPayload = serde_json::from_slice(&server_raw)
            .map_err(|e| DaemonError::Auth(format!("invalid server handshake payload: {e}")))?;
        if server_payload.v != 1 {
            return Err(DaemonError::Auth(format!(
                "unsupported handshake payload version {}",
                server_payload.v
            )));
        }

        Ok((
            Self {
                stream,
                send_state: transport.send,
                receive_state: transport.receive,
                handshake_hash: transport.handshake_hash,
            },
            server_payload.server,
        ))
    }

    pub fn set_io_timeout(&self, timeout: Duration) -> Result<(), DaemonError> {
        #[cfg(unix)]
        {
            self.stream
                .set_read_timeout(Some(timeout))
                .map_err(|e| DaemonError::Connection(format!("set_read_timeout failed: {e}")))?;
            self.stream
                .set_write_timeout(Some(timeout))
                .map_err(|e| DaemonError::Connection(format!("set_write_timeout failed: {e}")))?;
        }
        #[cfg(not(unix))]
        {
            let _ = timeout;
        }
        Ok(())
    }

    pub fn handshake_hash(&self) -> &[u8; 32] {
        &self.handshake_hash
    }

    pub fn send_record(&mut self, record_type: u8, plaintext: &[u8]) -> Result<(), DaemonError> {
        if plaintext.len() > MAX_RECORD_PLAINTEXT_BYTES {
            return Err(DaemonError::Protocol(
                "record plaintext exceeds size limit".to_string(),
            ));
        }
        let ciphertext = self.send_state.encrypt(&[record_type], plaintext)?;
        let mut body = Vec::with_capacity(1 + ciphertext.len());
        body.push(record_type);
        body.extend_from_slice(&ciphertext);
        write_frame(&mut self.stream, &body)
    }

    pub fn read_record(&mut self) -> Result<(u8, Vec<u8>), DaemonError> {
        let frame = read_frame(&mut self.stream, MAX_RECORD_BYTES)?;
        let record_type = frame[0];
        if !matches!(
            record_type,
            RECORD_REQUEST | RECORD_NOTIFICATION | RECORD_SUCCESS | RECORD_ERROR
        ) {
            return Err(DaemonError::Protocol(format!(
                "invalid record type {record_type}"
            )));
        }
        let plaintext = self.receive_state.decrypt(&[record_type], &frame[1..])?;
        Ok((record_type, plaintext))
    }

    pub fn close(self) {
        #[cfg(unix)]
        {
            let _ = self.stream.shutdown(std::net::Shutdown::Both);
        }
    }
}
