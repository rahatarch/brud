import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { SecretMetadata, SecretRecord, StorageDriver, StorageRecord } from '../contracts/types.js';

export class FileDriver implements StorageDriver {
  public readonly name = 'file';
  private readonly rootDir: string;
  private readonly keyLocks = new Map<string, Promise<void>>();

  constructor(rootDir: string) {
    this.rootDir = rootDir;
  }

  public async initialize(): Promise<void> {
    await mkdir(this.rootDir, { recursive: true, mode: 0o700 });
  }

  public async shutdown(): Promise<void> {
    // No explicit connection to close for file driver.
  }

  private hashKey(key: string): string {
    return createHash('sha256').update(key, 'utf8').digest('hex');
  }

  private entryFile(namespace: string, key: string): string {
    return join(this.rootDir, namespace, 'entries', `${this.hashKey(key)}.json`);
  }

  private secretFile(namespace: string, key: string): string {
    return join(this.rootDir, namespace, 'secrets', `${this.hashKey(key)}.json`);
  }

  private async withKeyLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.keyLocks.get(lockKey) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.keyLocks.set(lockKey, next);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.keyLocks.get(lockKey) === next) {
        this.keyLocks.delete(lockKey);
      }
    }
  }

  private async readJson<T>(filePath: string): Promise<T | null> {
    try {
      const raw = await readFile(filePath, 'utf8');
      return JSON.parse(raw) as T;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  private async writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
    const tempFile = `${filePath}.${process.pid}.${Date.now()}.${randomUUID().slice(0, 8)}.tmp`;
    try {
      await writeFile(tempFile, JSON.stringify(data), { encoding: 'utf8', mode: 0o600 });
      await rename(tempFile, filePath);
    } catch (err: unknown) {
      try {
        await unlink(tempFile);
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }
  }

  private async deleteFile(filePath: string): Promise<boolean> {
    try {
      await unlink(filePath);
      return true;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw error;
    }
  }

  public async get(namespace: string, key: string): Promise<unknown | null> {
    const record = await this.readJson<StorageRecord>(this.entryFile(namespace, key));
    return record !== null ? record.value : null;
  }

  public async set(namespace: string, key: string, value: unknown): Promise<void> {
    const filePath = this.entryFile(namespace, key);
    await this.withKeyLock(`e:${namespace}:${key}`, async () => {
      const record: StorageRecord = { key, value, updatedAt: Date.now() };
      await this.writeJsonAtomic(filePath, record);
    });
  }

  public async delete(namespace: string, key: string): Promise<boolean> {
    const filePath = this.entryFile(namespace, key);
    return this.withKeyLock(`e:${namespace}:${key}`, () => this.deleteFile(filePath));
  }

  public async has(namespace: string, key: string): Promise<boolean> {
    const record = await this.readJson<StorageRecord>(this.entryFile(namespace, key));
    return record !== null;
  }

  public async list(namespace: string, prefix?: string): Promise<string[]> {
    const dir = join(this.rootDir, namespace, 'entries');
    let files: string[];
    try {
      files = await readdir(dir);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
    const keys: string[] = [];
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      const rec = await this.readJson<StorageRecord>(join(dir, f));
      if (rec && (!prefix || rec.key.startsWith(prefix))) {
        keys.push(rec.key);
      }
    }
    return keys.sort();
  }

  public async getSecret(namespace: string, key: string): Promise<SecretRecord | null> {
    return this.readJson<SecretRecord>(this.secretFile(namespace, key));
  }

  public async setSecret(namespace: string, record: SecretRecord): Promise<void> {
    const filePath = this.secretFile(namespace, record.key);
    await this.withKeyLock(`s:${namespace}:${record.key}`, async () => {
      await this.writeJsonAtomic(filePath, record);
    });
  }

  public async deleteSecret(namespace: string, key: string): Promise<boolean> {
    const filePath = this.secretFile(namespace, key);
    return this.withKeyLock(`s:${namespace}:${key}`, () => this.deleteFile(filePath));
  }

  public async hasSecret(namespace: string, key: string): Promise<boolean> {
    const rec = await this.readJson<SecretRecord>(this.secretFile(namespace, key));
    return rec !== null;
  }

  public async listSecrets(namespace: string): Promise<SecretMetadata[]> {
    const dir = join(this.rootDir, namespace, 'secrets');
    let files: string[];
    try {
      files = await readdir(dir);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
    const metas: SecretMetadata[] = [];
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      const rec = await this.readJson<SecretRecord>(join(dir, f));
      if (rec) {
        metas.push({
          key: rec.key,
          version: rec.version,
          createdAt: rec.createdAt,
          ...(rec.metadata !== undefined ? { metadata: rec.metadata } : {}),
        });
      }
    }
    return metas.sort((a, b) => a.key.localeCompare(b.key));
  }
}
