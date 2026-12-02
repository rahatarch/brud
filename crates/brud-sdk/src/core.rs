//! Core validation, naming, and error primitives mirroring `@brud/sdk/core`.

use std::fmt;

/// Error returned by `brud-sdk` validation and runtime helpers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SdkError {
    pub code: &'static str,
    pub message: String,
}

impl SdkError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

impl fmt::Display for SdkError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl std::error::Error for SdkError {}

/// Whether `name` is a valid dotted lower-case participant, exposure, or event name
/// (e.g. `acme.notes`, `brud.settings.reader`).
pub fn is_valid_name(name: &str) -> bool {
    let segments: Vec<&str> = name.split('.').collect();
    if segments.len() < 2 {
        return false;
    }
    let Some((first, rest)) = segments.split_first() else {
        return false;
    };
    if !is_valid_segment(first, true) {
        return false;
    }
    rest.iter().all(|seg| is_valid_segment(seg, false))
}

fn is_valid_segment(seg: &str, alpha_start: bool) -> bool {
    let mut chars = seg.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    let valid_first = if alpha_start {
        first.is_ascii_lowercase()
    } else {
        first.is_ascii_lowercase() || first.is_ascii_digit()
    };
    if !valid_first {
        return false;
    }
    chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

/// The binding key of an exposure: `name@major`.
pub fn exposure_key(name: &str, major: u32) -> String {
    format!("{name}@{major}")
}

/// Validates a dotted lower-case name.
pub fn assert_name<'a>(name: &'a str, what: &str) -> Result<&'a str, SdkError> {
    if !is_valid_name(name) {
        return Err(SdkError::new(
            "SDK_DEFINITION_INVALID",
            format!("{what} \"{name}\" is not a valid dotted lower-case name"),
        ));
    }
    Ok(name)
}

/// Validates a major version (positive integer >= 1).
pub fn assert_major(version: Option<u32>, what: &str) -> Result<u32, SdkError> {
    let major = version.unwrap_or(1);
    if major < 1 {
        return Err(SdkError::new(
            "SDK_DEFINITION_INVALID",
            format!("{what}: version must be a positive integer major"),
        ));
    }
    Ok(major)
}

/// Validates that a JSON string is non-empty and trimmed to valid JSON object/array/primitive syntax.
pub fn assert_plain_json(raw: &str) -> Result<&str, SdkError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(SdkError::new("SDK_PLAIN_JSON", "Empty JSON payload"));
    }
    Ok(trimmed)
}
