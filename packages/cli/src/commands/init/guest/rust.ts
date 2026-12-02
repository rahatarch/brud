/** Scaffolds a Rust WASM guest participant project. */
export function rustFiles(name: string): Record<string, string> {
  const crateName = name.replace(/[^a-zA-Z0-9_-]/g, '-');
  return {
    'Cargo.toml': `[package]
name = "${crateName}"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["cdylib"]

[dependencies]
brud-sdk = "0.0.1"
`,
    'src/lib.rs': `fn handle(_req: &str) -> String {
    brud_sdk::ok_response(r#""hello from rust""#)
}

brud_sdk::export_brud_invoke!(handle);
`,
    'brud.participant.src.json': JSON.stringify(
      {
        id: name,
        manifest: {
          exposes: [
            {
              name: `${name}.greet`,
              version: 1,
              scope: 'any',
              policy: { policyVersion: 2 },
            },
          ],
        },
        limits: {
          fuel: 10_000_000,
          maxMemoryBytes: 8 * 1024 * 1024,
        },
        guest: {
          language: 'rust',
          source: 'Cargo.toml',
        },
      },
      null,
      2,
    ),
  };
}
