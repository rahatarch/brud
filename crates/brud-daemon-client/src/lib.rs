//! Rust client for connecting to and calling BrudOS daemon instances over
//! `Noise_NNpsk0_25519_ChaChaPoly_SHA256` encrypted local sockets.

pub mod channel;
pub mod client;
pub mod endpoint;
pub mod error;
pub mod noise;
pub mod spawn;

pub use channel::{channel_prologue, ClientIdentity, ServerIdentity};
pub use client::{
    connect_to_daemon, ConnectOptions, DaemonCapabilities, DaemonClient, DaemonHandshakeResult,
    DAEMON_PROTOCOL_VERSION,
};
pub use endpoint::{
    canonicalize_daemon_home, hash_daemon_home, read_daemon_token, resolve_endpoint,
    verify_endpoint_ownership, CallerTier, DaemonEndpoint,
};
pub use error::DaemonError;
pub use noise::{derive_psk, NOISE_PROTOCOL_NAME};
pub use spawn::{spawn_daemon, SpawnOptions};
