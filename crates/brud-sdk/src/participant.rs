//! Participant definition, capability routing, and WASM ABI helpers mirroring `@brud/sdk/participant`.

use crate::core::{assert_major, assert_name, SdkError};

/// Scope of an exposed API, mirroring `ExposureScope` in `@brud/sdk/participant`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    Kernel,
    Runtime,
    Host,
    Any,
}

/// Caller metadata passed into exposure/capability checks.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CallerContext {
    pub identity: String,
    pub caller_class: String,
    pub official: bool,
    pub capabilities: Vec<String>,
}

impl CallerContext {
    pub fn has_capability(&self, capability: &str) -> bool {
        self.capabilities.iter().any(|c| c == capability)
    }
}

/// Exposure metadata for a participant API.
#[derive(Debug, Clone)]
pub struct ExposureSpec {
    pub name: &'static str,
    pub version: u32,
    pub scope: Scope,
}

/// Participant specification mirroring `defineParticipant(...)` in `@brud/sdk/participant`.
#[derive(Debug, Clone)]
pub struct ParticipantSpec {
    pub id: &'static str,
    pub description: &'static str,
    pub tier: &'static str,
    pub requests: &'static [(&'static str, u32)],
    pub exposes: &'static [ExposureSpec],
}

/// Validates and returns a `ParticipantSpec`, mirroring `defineParticipant(...)`.
pub fn define_participant(spec: ParticipantSpec) -> Result<ParticipantSpec, SdkError> {
    assert_name(spec.id, "participant id")?;
    for exp in spec.exposes {
        assert_name(exp.name, "exposure name")?;
        assert_major(Some(exp.version), exp.name)?;
    }
    for (req_name, req_ver) in spec.requests {
        assert_name(req_name, "requested api")?;
        assert_major(Some(*req_ver), req_name)?;
    }
    Ok(spec)
}

/// Capability-gated handle resolver mirroring `byCapability(...)` in `@brud/sdk/participant`.
///
/// Evaluates `surfaces` against `caller.capabilities`; returns `None` if the caller
/// holds none of the listed capabilities, or merges the matching surfaces (plus optional `shared`).
pub fn by_capability<T>(
    caller: &CallerContext,
    surfaces: &[(&str, fn(&CallerContext) -> T)],
    shared: Option<fn(&CallerContext) -> T>,
) -> Option<Vec<T>> {
    let mut granted: Vec<T> = surfaces
        .iter()
        .filter(|(cap, _)| caller.has_capability(cap))
        .map(|(_, build)| build(caller))
        .collect();

    if granted.is_empty() {
        return None;
    }

    if let Some(shared_fn) = shared {
        granted.insert(0, shared_fn(caller));
    }
    Some(granted)
}

/// Formats a successful `brud_invoke` JSON response: `{"ok":true,"value":<value_json>}`.
pub fn ok_response(value_json: &str) -> String {
    format!(r#"{{"ok":true,"value":{value_json}}}"#)
}

/// Formats an error `brud_invoke` JSON response: `{"ok":false,"error":{"code":"...","message":"..."}}`.
pub fn err_response(code: &str, message: &str) -> String {
    let esc_code = escape_json(code);
    let esc_msg = escape_json(message);
    format!(r#"{{"ok":false,"error":{{"code":"{esc_code}","message":"{esc_msg}"}}}}"#)
}

fn escape_json(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c => out.push(c),
        }
    }
    out
}

/// Exports `brud_alloc`, `brud_free`, and `brud_invoke` for the BrudOS WASM cage.
#[macro_export]
macro_rules! export_brud_invoke {
    ($handler:path) => {
        #[no_mangle]
        pub extern "C" fn brud_alloc(len: usize) -> *mut u8 {
            let mut buf = Vec::<u8>::with_capacity(len);
            let ptr = buf.as_mut_ptr();
            std::mem::forget(buf);
            ptr
        }

        #[no_mangle]
        pub unsafe extern "C" fn brud_free(ptr: *mut u8, len: usize) {
            if !ptr.is_null() && len > 0 {
                drop(Vec::from_raw_parts(ptr, 0, len));
            }
        }

        #[no_mangle]
        pub unsafe extern "C" fn brud_invoke(ptr: *const u8, len: usize) -> u64 {
            let slice = std::slice::from_raw_parts(ptr, len);
            let req = std::str::from_utf8(slice).unwrap_or("");
            let resp: String = $handler(req);
            let bytes = resp.into_bytes();
            let out_len = bytes.len() as u64;
            let out_ptr = bytes.as_ptr() as u64;
            std::mem::forget(bytes);
            (out_ptr << 32) | (out_len & 0xffff_ffff)
        }
    };
}
