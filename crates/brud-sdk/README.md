# `brud-sdk`

**Rust SDK for building BrudOS extensions and booting BrudOS from Rust.**

`brud-sdk` mirrors `@brud/sdk` with zero external crate dependencies, supporting:
- **Core validation (`brud_sdk::core`):** Dotted-name validation, major-version checks, and JSON payload guards.
- **Participant authoring (`brud_sdk::participant`):** `define_participant`, `Scope` (`Kernel`, `Runtime`, `Host`, `Any`), `by_capability`, `ok_response`, `err_response`, and `export_brud_invoke!` for sandboxed WebAssembly.
- **Kernel booting & testing (`brud_sdk::testing`):** `boot_kernel` and `boot_test_kernel`.

See the [BrudOS Rust documentation](https://github.com/rahatarch/brud/tree/main/docs-next/08-rust) for setup and examples.
