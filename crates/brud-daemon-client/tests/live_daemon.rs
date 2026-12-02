use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use brud_daemon_client::{
    canonicalize_daemon_home, channel_prologue, connect_to_daemon, derive_psk, hash_daemon_home,
    resolve_endpoint, CallerTier, ConnectOptions,
};

fn repo_daemon_cli() -> PathBuf {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest_dir
        .join("..")
        .join("..")
        .join("packages")
        .join("daemon")
        .join("dist")
        .join("cli.js")
}

fn scratch_home(label: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!(
        "brud-rust-client-{label}-{}-{nanos}",
        std::process::id()
    ))
}

#[test]
fn endpoint_hash_and_prologue_match_protocol() {
    let home = scratch_home("hash");
    let canonical = canonicalize_daemon_home(&home).expect("canonicalize");
    let hash = hash_daemon_home(&canonical);
    assert_eq!(hash.len(), 24);
    assert!(hash.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));

    let ep = resolve_endpoint(&home).expect("resolve_endpoint");
    assert_eq!(ep.home, canonical);
    assert_eq!(ep.home_hash, hash);
    assert_eq!(
        ep.principal_token_path(CallerTier::Ui),
        ep.token_path.as_path()
    );
    assert_eq!(
        ep.principal_token_path(CallerTier::Ai),
        ep.ai_token_path.as_path()
    );

    let psk = derive_psk("test-secret");
    assert_eq!(psk.len(), 32);

    let prologue = channel_prologue(&ep.socket_path);
    assert!(prologue.starts_with(b"brud-daemon-channel-v1\0"));
    assert!(prologue.ends_with(ep.socket_path.as_bytes()));

    let _ = std::fs::remove_dir_all(&home);
}

#[test]
fn live_daemon_handshake_ping_and_info() {
    let daemon_cli = repo_daemon_cli();
    assert!(
        daemon_cli.exists(),
        "packages/daemon/dist/cli.js must be built before running live integration test: {}",
        daemon_cli.display()
    );

    let home = scratch_home("live");
    std::fs::create_dir_all(&home).expect("create scratch home");
    let comp_path = home.join("composition.json");
    std::fs::write(&comp_path, r#"{"services":[]}"#).expect("write composition.json");
    let daemon_cfg = serde_json::json!({
        "composition": comp_path.to_string_lossy()
    });
    std::fs::write(home.join("daemon.json"), daemon_cfg.to_string()).expect("write daemon.json");

    let mut opts = ConnectOptions::new(&home, CallerTier::Ui);
    opts.spawn_if_missing = true;
    opts.tie_lifetime_to_client = true;
    opts.daemon_bin = Some(daemon_cli);
    opts.timeout_ms = Some(10_000);

    let mut client = connect_to_daemon(opts).expect("connect_to_daemon");
    assert_eq!(client.handshake().tier, "ui");
    assert_eq!(client.handshake().protocol_version, "1.0.0");

    let ping = client.ping().expect("daemon.ping");
    assert_eq!(
        ping.get("connectionId").and_then(|v| v.as_str()),
        Some(client.handshake().connection_id.as_str())
    );
    assert!(ping.get("timestamp").and_then(|v| v.as_u64()).is_some());

    let info = client.info().expect("daemon.info");
    assert!(info.get("pid").and_then(|v| v.as_u64()).is_some());

    let reqs = client.kernel_requirements().expect("kernel.requirements");
    assert!(reqs.get("fields").and_then(|v| v.as_array()).is_some());

    let listed = client.kernel_list().expect("kernel.list");
    assert_eq!(
        listed.get("instances").and_then(|v| v.as_array()).map(|a| a.len()),
        Some(0)
    );

    // Empty composition triggers HARDCORE_VERIFICATION (-32603), proving RECORD_ERROR decryption & Rpc mapping.
    let boot_err = client.kernel_boot(None).expect_err("empty composition should fail kernel.boot");
    assert!(matches!(
        boot_err,
        brud_daemon_client::DaemonError::Rpc { code: -32603, .. }
    ));

    client.close();
    let _ = std::fs::remove_dir_all(&home);
}
