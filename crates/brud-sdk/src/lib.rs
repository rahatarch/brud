//! Minimal, zero-dependency Rust SDK for BrudOS participants.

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
///
/// The handler receives the raw JSON request `&str` and returns a JSON response `String`
/// (typically built with `brud_sdk::ok_response` or `brud_sdk::err_response`).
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_ok_response() {
        assert_eq!(ok_response(r#""hello""#), r#"{"ok":true,"value":"hello"}"#);
    }

    #[test]
    fn formats_and_escapes_err_response() {
        assert_eq!(
            err_response("BAD_INPUT", "line1\n\"quoted\""),
            r#"{"ok":false,"error":{"code":"BAD_INPUT","message":"line1\n\"quoted\""}}"#
        );
    }
}
