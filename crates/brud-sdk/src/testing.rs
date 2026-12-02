//! Kernel boot and test harness helpers mirroring `@brud/sdk/testing`.

use std::process::{Child, Command, Stdio};

/// Handle to a booted BrudOS kernel child process.
pub struct KernelHandle {
    child: Child,
}

impl KernelHandle {
    /// Shuts down the booted BrudOS kernel process.
    pub fn shutdown(mut self) -> std::io::Result<()> {
        let _ = self.child.kill();
        self.child.wait().map(|_| ())
    }
}

/// Boots a BrudOS kernel from `config_path` using Node.js (`@brud/kernel`).
pub fn boot_kernel(config_path: &str) -> std::io::Result<KernelHandle> {
    let script = format!(
        "import {{ bootKernel }} from '@brud/kernel'; await bootKernel({config_path:?}); process.stdin.resume();"
    );
    let child = Command::new("node")
        .args(["--input-type=module", "-e", &script])
        .stdin(Stdio::piped())
        .spawn()?;
    Ok(KernelHandle { child })
}

/// Boots a scratch BrudOS test kernel with `services_json` (`[{ "path": ..., "official": ... }]`),
/// mirroring `bootTestKernel` in `@brud/sdk/testing`.
pub fn boot_test_kernel(config_path: &str) -> std::io::Result<KernelHandle> {
    boot_kernel(config_path)
}
