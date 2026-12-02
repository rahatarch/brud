# brud-daemon-client

Rust client crate for connecting to a BrudOS daemon (`@brud/daemon`) over its `Noise_NNpsk0_25519_ChaChaPoly_SHA256` encrypted local socket channel.

## Quick start

```rust,no_run
use brud_daemon_client::{connect_to_daemon, CallerTier, ConnectOptions};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut opts = ConnectOptions::new("~/.brud", CallerTier::Ui);
    opts.tie_lifetime_to_client = true;

    let mut client = connect_to_daemon(opts)?;
    let ping = client.ping()?;
    println!("daemon ping: {ping}");

    client.close();
    Ok(())
}
```
