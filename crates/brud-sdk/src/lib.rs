//! Full Rust mirror of `@brud/sdk` (core, participant, and testing).

pub mod core;
pub mod participant;
pub mod testing;

pub use core::{
    assert_major, assert_name, assert_plain_json, exposure_key, is_valid_name, SdkError,
};
pub use participant::{
    by_capability, define_participant, err_response, ok_response, CallerContext, ExposureSpec,
    ParticipantSpec, Scope,
};
pub use testing::{boot_kernel, boot_test_kernel, KernelHandle};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_dotted_names_and_majors() {
        assert!(is_valid_name("acme.notes"));
        assert!(is_valid_name("brud.settings.reader"));
        assert!(!is_valid_name("notes"));
        assert!(!is_valid_name("Acme.Notes"));
        assert_eq!(exposure_key("acme.notes", 2), "acme.notes@2");
        assert_eq!(assert_major(None, "test").unwrap(), 1);
        assert!(assert_major(Some(0), "test").is_err());
    }

    #[test]
    fn defines_and_validates_participant_spec() {
        let spec = define_participant(ParticipantSpec {
            id: "acme.greeter",
            description: "Says hello",
            tier: "userland",
            requests: &[("brud.db", 1)],
            exposes: &[ExposureSpec {
                name: "acme.greet",
                version: 1,
                scope: Scope::Any,
            }],
        });
        assert!(spec.is_ok());

        let bad = define_participant(ParticipantSpec {
            id: "invalid",
            description: "Bad id",
            tier: "userland",
            requests: &[],
            exposes: &[],
        });
        assert_eq!(bad.unwrap_err().code, "SDK_DEFINITION_INVALID");
    }

    #[test]
    fn gates_surfaces_by_capability() {
        fn read_surface(_: &CallerContext) -> &'static str {
            "read"
        }
        fn write_surface(_: &CallerContext) -> &'static str {
            "write"
        }

        let no_caps = CallerContext {
            identity: "a.b".into(),
            caller_class: "participant".into(),
            official: false,
            capabilities: vec![],
        };
        assert!(by_capability(&no_caps, &[("notes:write", write_surface)], Some(read_surface)).is_none());

        let with_cap = CallerContext {
            identity: "a.b".into(),
            caller_class: "participant".into(),
            official: false,
            capabilities: vec!["notes:write".into()],
        };
        assert_eq!(
            by_capability(&with_cap, &[("notes:write", write_surface)], Some(read_surface)),
            Some(vec!["read", "write"])
        );
    }

    #[test]
    fn formats_ok_and_escaped_err_responses() {
        assert_eq!(ok_response(r#""hello""#), r#"{"ok":true,"value":"hello"}"#);
        assert_eq!(
            err_response("BAD_INPUT", "line1\n\"quoted\""),
            r#"{"ok":false,"error":{"code":"BAD_INPUT","message":"line1\n\"quoted\""}}"#
        );
    }
}
