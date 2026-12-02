use chacha20poly1305::aead::{Aead, Payload};
use chacha20poly1305::{ChaCha20Poly1305, KeyInit, Nonce};
use hmac::{Hmac, Mac};
use rand_core::OsRng;
use sha2::{Digest, Sha256};
use x25519_dalek::{EphemeralSecret, PublicKey};

use crate::error::DaemonError;

type HmacSha256 = Hmac<Sha256>;

pub const NOISE_PROTOCOL_NAME: &str = "Noise_NNpsk0_25519_ChaChaPoly_SHA256";
const HASHLEN: usize = 32;
const DHLEN: usize = 32;
const TAGLEN: usize = 16;

/// Derives the 32-byte Noise PSK from the on-disk UTF-8 token string.
pub fn derive_psk(secret: &str) -> [u8; 32] {
    let digest = Sha256::digest(secret.as_bytes());
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

fn sha256_concat(a: &[u8], b: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(a);
    hasher.update(b);
    let digest = hasher.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

fn hmac_sha256(key: &[u8], data: &[u8]) -> Result<[u8; 32], DaemonError> {
    let mut mac = <HmacSha256 as Mac>::new_from_slice(key)
        .map_err(|e| DaemonError::Protocol(format!("hmac init error: {e}")))?;
    mac.update(data);
    let bytes = mac.finalize().into_bytes();
    let mut out = [0u8; 32];
    out.copy_from_slice(&bytes);
    Ok(out)
}

fn hkdf2(chaining_key: &[u8; 32], ikm: &[u8]) -> Result<([u8; 32], [u8; 32]), DaemonError> {
    let temp = hmac_sha256(chaining_key, ikm)?;
    let out1 = hmac_sha256(&temp, &[0x01])?;
    let mut buf2 = [0u8; 33];
    buf2[..32].copy_from_slice(&out1);
    buf2[32] = 0x02;
    let out2 = hmac_sha256(&temp, &buf2)?;
    Ok((out1, out2))
}

type Hkdf3Outputs = ([u8; 32], [u8; 32], [u8; 32]);

fn hkdf3(
    chaining_key: &[u8; 32],
    ikm: &[u8],
) -> Result<Hkdf3Outputs, DaemonError> {
    let temp = hmac_sha256(chaining_key, ikm)?;
    let out1 = hmac_sha256(&temp, &[0x01])?;
    let mut buf2 = [0u8; 33];
    buf2[..32].copy_from_slice(&out1);
    buf2[32] = 0x02;
    let out2 = hmac_sha256(&temp, &buf2)?;
    let mut buf3 = [0u8; 33];
    buf3[..32].copy_from_slice(&out2);
    buf3[32] = 0x03;
    let out3 = hmac_sha256(&temp, &buf3)?;
    Ok((out1, out2, out3))
}

fn nonce_bytes(nonce: u64) -> Nonce {
    let mut bytes = [0u8; 12];
    bytes[4..12].copy_from_slice(&nonce.to_le_bytes());
    *Nonce::from_slice(&bytes)
}

/// Stateful ChaCha20-Poly1305 cipher state matching `packages/daemon/src/security/noise.ts`.
pub struct NoiseCipherState {
    key: Option<[u8; 32]>,
    counter: u64,
}

impl NoiseCipherState {
    fn new(key: Option<[u8; 32]>) -> Self {
        Self { key, counter: 0 }
    }

    pub fn encrypt(&mut self, ad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>, DaemonError> {
        let Some(key) = self.key else {
            return Ok(plaintext.to_vec());
        };
        if self.counter == u64::MAX {
            return Err(DaemonError::Protocol("noise nonce exhausted".to_string()));
        }
        let cipher = ChaCha20Poly1305::new((&key).into());
        let nonce = nonce_bytes(self.counter);
        self.counter += 1;
        cipher
            .encrypt(&nonce, Payload { msg: plaintext, aad: ad })
            .map_err(|e| DaemonError::Protocol(format!("aead encrypt failed: {e}")))
    }

    pub fn decrypt(&mut self, ad: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>, DaemonError> {
        let Some(key) = self.key else {
            return Ok(ciphertext.to_vec());
        };
        if ciphertext.len() < TAGLEN {
            return Err(DaemonError::Protocol(
                "noise ciphertext shorter than authentication tag".to_string(),
            ));
        }
        if self.counter == u64::MAX {
            return Err(DaemonError::Protocol("noise nonce exhausted".to_string()));
        }
        let cipher = ChaCha20Poly1305::new((&key).into());
        let nonce = nonce_bytes(self.counter);
        self.counter += 1;
        cipher
            .decrypt(&nonce, Payload { msg: ciphertext, aad: ad })
            .map_err(|_| DaemonError::Auth("noise AEAD authentication failed".to_string()))
    }
}

struct SymmetricState {
    chaining_key: [u8; 32],
    handshake_hash: [u8; 32],
    cipher: NoiseCipherState,
}

impl SymmetricState {
    fn new(protocol_name: &[u8]) -> Self {
        let h = if protocol_name.len() <= HASHLEN {
            let mut padded = [0u8; HASHLEN];
            padded[..protocol_name.len()].copy_from_slice(protocol_name);
            padded
        } else {
            let digest = Sha256::digest(protocol_name);
            let mut out = [0u8; 32];
            out.copy_from_slice(&digest);
            out
        };
        Self {
            chaining_key: h,
            handshake_hash: h,
            cipher: NoiseCipherState::new(None),
        }
    }

    fn mix_hash(&mut self, data: &[u8]) {
        self.handshake_hash = sha256_concat(&self.handshake_hash, data);
    }

    fn mix_key(&mut self, ikm: &[u8]) -> Result<(), DaemonError> {
        let (ck, k) = hkdf2(&self.chaining_key, ikm)?;
        self.chaining_key = ck;
        self.cipher = NoiseCipherState::new(Some(k));
        Ok(())
    }

    fn mix_key_and_hash(&mut self, ikm: &[u8]) -> Result<(), DaemonError> {
        let (ck, temp_h, k) = hkdf3(&self.chaining_key, ikm)?;
        self.chaining_key = ck;
        self.mix_hash(&temp_h);
        self.cipher = NoiseCipherState::new(Some(k));
        Ok(())
    }

    fn encrypt_and_hash(&mut self, plaintext: &[u8]) -> Result<Vec<u8>, DaemonError> {
        let ct = self.cipher.encrypt(&self.handshake_hash, plaintext)?;
        self.mix_hash(&ct);
        Ok(ct)
    }

    fn decrypt_and_hash(&mut self, ciphertext: &[u8]) -> Result<Vec<u8>, DaemonError> {
        let pt = self.cipher.decrypt(&self.handshake_hash, ciphertext)?;
        self.mix_hash(ciphertext);
        Ok(pt)
    }

    fn split(&self) -> Result<(NoiseCipherState, NoiseCipherState, [u8; 32]), DaemonError> {
        let (k1, k2) = hkdf2(&self.chaining_key, &[])?;
        Ok((
            NoiseCipherState::new(Some(k1)),
            NoiseCipherState::new(Some(k2)),
            self.handshake_hash,
        ))
    }
}

/// Completed Noise transport cipher states for the initiator.
pub struct NoiseTransport {
    pub send: NoiseCipherState,
    pub receive: NoiseCipherState,
    pub handshake_hash: [u8; 32],
}

/// Initiator state for `Noise_NNpsk0_25519_ChaChaPoly_SHA256`.
pub struct NoiseInitiator {
    psk: [u8; 32],
    symmetric: SymmetricState,
    ephemeral: Option<EphemeralSecret>,
}

impl NoiseInitiator {
    pub fn new(psk: [u8; 32], prologue: &[u8]) -> Self {
        let mut symmetric = SymmetricState::new(NOISE_PROTOCOL_NAME.as_bytes());
        symmetric.mix_hash(prologue);
        Self {
            psk,
            symmetric,
            ephemeral: None,
        }
    }

    /// Generates message 1 (`-> psk, e`) with an encrypted handshake payload.
    pub fn write_message_1(&mut self, payload: &[u8]) -> Result<Vec<u8>, DaemonError> {
        self.symmetric.mix_key_and_hash(&self.psk)?;
        let secret = EphemeralSecret::random_from_rng(OsRng);
        let public = PublicKey::from(&secret);
        let pub_bytes = public.as_bytes();

        self.symmetric.mix_hash(pub_bytes);
        self.symmetric.mix_key(pub_bytes)?;
        let encrypted_payload = self.symmetric.encrypt_and_hash(payload)?;

        self.ephemeral = Some(secret);

        let mut msg = Vec::with_capacity(DHLEN + encrypted_payload.len());
        msg.extend_from_slice(pub_bytes);
        msg.extend_from_slice(&encrypted_payload);
        Ok(msg)
    }

    /// Processes message 2 (`<- e, ee`) and splits into transport cipher states.
    pub fn read_message_2_and_split(
        mut self,
        message: &[u8],
    ) -> Result<(Vec<u8>, NoiseTransport), DaemonError> {
        if message.len() < DHLEN + TAGLEN {
            return Err(DaemonError::Auth(
                "noise handshake response is too short".to_string(),
            ));
        }

        let mut remote_pub_bytes = [0u8; DHLEN];
        remote_pub_bytes.copy_from_slice(&message[..DHLEN]);
        let payload = &message[DHLEN..];

        self.symmetric.mix_hash(&remote_pub_bytes);
        self.symmetric.mix_key(&remote_pub_bytes)?;

        let ephemeral = self.ephemeral.take().ok_or_else(|| {
            DaemonError::Protocol("noise initiator missing ephemeral secret".to_string())
        })?;
        let remote_pub = PublicKey::from(remote_pub_bytes);
        let shared = ephemeral.diffie_hellman(&remote_pub);
        self.symmetric.mix_key(shared.as_bytes())?;

        let plaintext = self.symmetric.decrypt_and_hash(payload)?;
        let (send, receive, handshake_hash) = self.symmetric.split()?;

        Ok((
            plaintext,
            NoiseTransport {
                send,
                receive,
                handshake_hash,
            },
        ))
    }
}
