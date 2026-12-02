use std::env;
use std::fs;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::error::DaemonError;

const HASH_LENGTH: usize = 24;
const MAX_SOCKET_PATH_BYTES: usize = 100;

/// Caller capability tier presented during `daemon.connect`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CallerTier {
    Ui,
    Ai,
}

impl CallerTier {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ui => "ui",
            Self::Ai => "ai",
        }
    }
}

/// Resolved filesystem and socket/pipe paths for a daemon home directory.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DaemonEndpoint {
    pub home: String,
    pub home_hash: String,
    pub runtime_dir: PathBuf,
    pub socket_path: String,
    pub lock_path: PathBuf,
    pub token_path: PathBuf,
    pub ai_token_path: PathBuf,
    pub meta_path: PathBuf,
    pub is_windows: bool,
}

impl DaemonEndpoint {
    /// Returns the token file path for the given caller tier.
    pub fn principal_token_path(&self, tier: CallerTier) -> &Path {
        match tier {
            CallerTier::Ui => &self.token_path,
            CallerTier::Ai => &self.ai_token_path,
        }
    }
}

/// Computes the 24-character hex hash used to key daemon runtime files.
pub fn hash_daemon_home(canonical_root: &str) -> String {
    let digest = Sha256::digest(canonical_root.as_bytes());
    let mut hex = String::with_capacity(HASH_LENGTH);
    for byte in &digest[..HASH_LENGTH / 2] {
        use std::fmt::Write;
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

/// Ensures `home` exists and returns its canonical path string.
pub fn canonicalize_daemon_home(home: impl AsRef<Path>) -> Result<String, DaemonError> {
    let home_ref = home.as_ref();
    let absolute = if home_ref.is_absolute() {
        home_ref.to_path_buf()
    } else {
        env::current_dir()
            .map_err(|e| DaemonError::EndpointResolution(format!("cannot read cwd: {e}")))?
            .join(home_ref)
    };

    fs::create_dir_all(&absolute).map_err(|e| {
        DaemonError::EndpointResolution(format!(
            "cannot create daemon home \"{}\": {e}",
            home_ref.display()
        ))
    })?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&absolute, fs::Permissions::from_mode(0o700));
    }

    let canonical = fs::canonicalize(&absolute).map_err(|e| {
        DaemonError::EndpointResolution(format!(
            "cannot canonicalize daemon home \"{}\": {e}",
            home_ref.display()
        ))
    })?;

    let s = canonical.to_string_lossy().into_owned();
    #[cfg(windows)]
    {
        // Strip Windows verbatim prefix `\\?\` if present to match Node's `realpath`.
        let trimmed = s.strip_prefix(r"\\?\").unwrap_or(&s).to_lowercase();
        Ok(trimmed)
    }
    #[cfg(not(windows))]
    {
        Ok(s)
    }
}

fn read_env(name: &str) -> Option<String> {
    env::var(name)
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

#[cfg(unix)]
fn current_uid() -> u32 {
    // Read `/proc/self/status` or `std::os::unix::fs::MetadataExt` on a temp dir?
    // Even simpler and portable across Linux/macOS without unsafe libc:
    // Use `id -u`? No, avoid spawning a subprocess on every call — check `/proc/self` on Linux
    // or fallback to owned runtime dir creation check.
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::MetadataExt;
        if let Ok(meta) = fs::metadata("/proc/self") {
            return meta.uid();
        }
    }
    0
}

#[cfg(unix)]
fn posix_runtime_dir() -> PathBuf {
    if let Some(configured) = read_env("BRUD_DAEMON_RUNTIME_DIR") {
        return PathBuf::from(configured);
    }
    if let Some(xdg) = read_env("XDG_RUNTIME_DIR") {
        return PathBuf::from(xdg).join("brud");
    }
    env::temp_dir().join(format!("brud-{}", current_uid()))
}

#[cfg(unix)]
fn ensure_posix_runtime_dir(dir: &Path) -> Result<(), DaemonError> {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    fs::create_dir_all(dir).map_err(|e| {
        DaemonError::EndpointResolution(format!(
            "cannot create runtime dir \"{}\": {e}",
            dir.display()
        ))
    })?;
    let _ = fs::set_permissions(dir, fs::Permissions::from_mode(0o700));

    let meta = fs::metadata(dir).map_err(|e| {
        DaemonError::EndpointResolution(format!(
            "cannot stat runtime dir \"{}\": {e}",
            dir.display()
        ))
    })?;

    #[cfg(target_os = "linux")]
    {
        let uid = current_uid();
        if meta.uid() != uid {
            return Err(DaemonError::EndpointResolution(format!(
                "runtime directory \"{}\" is owned by uid {}, expected {uid}",
                dir.display(),
                meta.uid()
            )));
        }
    }

    let mode = meta.mode() & 0o777;
    if (mode & 0o077) != 0 {
        return Err(DaemonError::EndpointResolution(format!(
            "runtime directory \"{}\" has insecure mode {mode:o}",
            dir.display()
        )));
    }

    Ok(())
}

#[cfg(unix)]
fn derive_posix_socket_path(runtime_dir: &Path, hash: &str) -> Result<String, DaemonError> {
    let preferred = runtime_dir.join(format!("d-{hash}.sock"));
    let preferred_str = preferred.to_string_lossy().into_owned();
    if preferred_str.len() < MAX_SOCKET_PATH_BYTES {
        return Ok(preferred_str);
    }

    let fallback = env::temp_dir().join(format!("b-{hash}.sock"));
    let fallback_str = fallback.to_string_lossy().into_owned();
    if fallback_str.len() >= MAX_SOCKET_PATH_BYTES {
        return Err(DaemonError::EndpointResolution(format!(
            "daemon socket path \"{fallback_str}\" exceeds {MAX_SOCKET_PATH_BYTES} bytes"
        )));
    }
    Ok(fallback_str)
}

#[cfg(windows)]
fn windows_runtime_dir() -> PathBuf {
    match read_env("LOCALAPPDATA") {
        Some(local) => PathBuf::from(local).join("Brud").join("runtime"),
        None => env::temp_dir().join("brud"),
    }
}

/// Resolves all runtime paths for a daemon home directory.
pub fn resolve_endpoint(home: impl AsRef<Path>) -> Result<DaemonEndpoint, DaemonError> {
    let canonical_root = canonicalize_daemon_home(home)?;
    let home_hash = hash_daemon_home(&canonical_root);

    #[cfg(windows)]
    {
        let runtime_dir = windows_runtime_dir();
        fs::create_dir_all(&runtime_dir).map_err(|e| {
            DaemonError::EndpointResolution(format!(
                "cannot create runtime dir \"{}\": {e}",
                runtime_dir.display()
            ))
        })?;
        return Ok(DaemonEndpoint {
            home: canonical_root,
            socket_path: format!(r"\\.\pipe\brud-{home_hash}"),
            lock_path: runtime_dir.join(format!("d-{home_hash}.lock")),
            token_path: runtime_dir.join(format!("d-{home_hash}.token")),
            ai_token_path: runtime_dir.join(format!("d-{home_hash}.ai.token")),
            meta_path: runtime_dir.join(format!("d-{home_hash}.json")),
            runtime_dir,
            home_hash,
            is_windows: true,
        });
    }

    #[cfg(unix)]
    {
        let runtime_dir = posix_runtime_dir();
        ensure_posix_runtime_dir(&runtime_dir)?;
        let socket_path = derive_posix_socket_path(&runtime_dir, &home_hash)?;
        Ok(DaemonEndpoint {
            home: canonical_root,
            socket_path,
            lock_path: runtime_dir.join(format!("d-{home_hash}.lock")),
            token_path: runtime_dir.join(format!("d-{home_hash}.token")),
            ai_token_path: runtime_dir.join(format!("d-{home_hash}.ai.token")),
            meta_path: runtime_dir.join(format!("d-{home_hash}.json")),
            runtime_dir,
            home_hash,
            is_windows: false,
        })
    }
}

/// Verifies on POSIX that the socket file is owned by the current user and not
/// group- or world-accessible (`mode & 0o077 == 0`).
pub fn verify_endpoint_ownership(socket_path: &str) -> Result<(), DaemonError> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let meta = fs::symlink_metadata(socket_path).map_err(|e| {
            DaemonError::Connection(format!(
                "cannot inspect daemon endpoint \"{socket_path}\": {e}"
            ))
        })?;

        #[cfg(target_os = "linux")]
        {
            let uid = current_uid();
            if meta.uid() != uid {
                return Err(DaemonError::Connection(format!(
                    "daemon endpoint \"{socket_path}\" is owned by uid {}, expected {uid}",
                    meta.uid()
                )));
            }
        }

        let mode = meta.mode() & 0o777;
        if (mode & 0o077) != 0 {
            return Err(DaemonError::Connection(format!(
                "daemon endpoint \"{socket_path}\" has insecure mode {mode:03o}"
            )));
        }
    }
    #[cfg(not(unix))]
    {
        let _ = socket_path;
    }
    Ok(())
}

/// Reads and trims the pre-shared key token for the requested caller tier.
pub fn read_daemon_token(endpoint: &DaemonEndpoint, tier: CallerTier) -> Result<String, DaemonError> {
    let token_path = endpoint.principal_token_path(tier);
    let raw = fs::read_to_string(token_path).map_err(|e| {
        DaemonError::Connection(format!(
            "unable to read daemon token at \"{}\": {e}",
            token_path.display()
        ))
    })?;
    let trimmed = raw.trim().to_string();
    if trimmed.is_empty() {
        return Err(DaemonError::Connection(format!(
            "daemon token at \"{}\" is empty",
            token_path.display()
        )));
    }
    Ok(trimmed)
}
