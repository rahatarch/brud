import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function isAllowedLocalhostHost(host: string | undefined, port: number): boolean {
  if (!host) {
    return false;
  }
  return host === `127.0.0.1:${port}`
    || host === `localhost:${port}`
    || host === `[::1]:${port}`;
}

export function isAllowedLocalhostOrigin(origin: string | undefined, port: number): boolean {
  if (!origin) {
    return true;
  }
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

export function hasBearerToken(authHeader: string | undefined, expectedToken: string): boolean {
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return false;
  }
  return constantTimeEquals(authHeader.slice('Bearer '.length).trim(), expectedToken);
}

export function writeOwnerTokenFile(tokenPath: string): string {
  const token = randomBytes(32).toString('hex');
  mkdirSync(dirname(tokenPath), { recursive: true, mode: 0o700 });
  writeFileSync(tokenPath, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  chmodSync(tokenPath, 0o600);
  return token;
}

/**
 * Reuses an existing non-empty `0600` token file across restarts, or creates one.
 */
export function loadOrCreateOwnerTokenFile(tokenPath: string): string {
  if (existsSync(tokenPath)) {
    const existing = readFileSync(tokenPath, 'utf8').trim();
    if (existing.length > 0) {
      chmodSync(tokenPath, 0o600);
      return existing;
    }
  }
  return writeOwnerTokenFile(tokenPath);
}

/**
 * Explicitly rotates the bearer token at `tokenPath` (`0600`).
 */
export function rotateOwnerTokenFile(tokenPath: string): string {
  return writeOwnerTokenFile(tokenPath);
}
