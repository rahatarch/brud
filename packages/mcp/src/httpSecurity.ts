import { execFileSync } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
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

export function restrictOwnerFilePermissions(filePath: string): void {
  if (process.platform === 'win32') {
    const username = process.env.USERNAME || userInfo().username;
    const principal = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${username}` : username;
    execFileSync(
      'icacls',
      [
        filePath,
        '/inheritance:r',
        '/remove', '*S-1-5-18', // NT AUTHORITY\SYSTEM
        '/remove', '*S-1-5-32-544', // BUILTIN\Administrators
        '/remove', '*S-1-5-32-545', // BUILTIN\Users
        '/remove', '*S-1-1-0', // Everyone
        '/remove', '*S-1-5-11', // Authenticated Users
        '/grant:r', `${principal}:(R,W)`,
      ],
      { stdio: 'ignore' },
    );
    return;
  }
  chmodSync(filePath, 0o600);
}

export function writeOwnerTokenFile(tokenPath: string): string {
  const token = randomBytes(32).toString('hex');
  mkdirSync(dirname(tokenPath), { recursive: true, mode: 0o700 });
  writeFileSync(tokenPath, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  restrictOwnerFilePermissions(tokenPath);
  return token;
}

/**
 * Reuses an existing non-empty owner-only token file across restarts, or creates one.
 */
export function loadOrCreateOwnerTokenFile(tokenPath: string): string {
  if (existsSync(tokenPath)) {
    const existing = readFileSync(tokenPath, 'utf8').trim();
    if (existing.length > 0) {
      restrictOwnerFilePermissions(tokenPath);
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
