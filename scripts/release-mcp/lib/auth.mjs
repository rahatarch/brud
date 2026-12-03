// Smart auth selection for @brud/mcp publishing (fail-closed):
// - Query succeeds and returns `@brud/mcp` -> OIDC trusted publishing (--provenance, NPM_TOKEN never read).
// - Query fails with explicit npm E404 error code -> one-time bootstrap using NPM_TOKEN via NODE_AUTH_TOKEN (fail if empty).
// - Any other outcome (network error, timeout, 5xx, empty/unexpected output, non-E404 failure) -> fail closed, never read NPM_TOKEN.

const EXPLICIT_E404_RE = /(?:^|\r?\n)\s*npm\s+(?:error|ERR!)\s+code\s+E404\b/;

/**
 * Queries npm (read-only) to determine whether `pkgName` already exists on the registry.
 * Returns `true` if published, `false` ONLY on an explicit npm E404 code, and throws on everything else.
 */
export function packageExistsOnNpm(pkgSpec, runFn) {
  const expectedName = pkgSpec.replace(/(?<=.)@[^@]+$/, '');
  const r = runFn('npm', ['view', pkgSpec, 'name', '--prefer-online'], { check: false });
  const stdout = (r.stdout ?? '').trim();
  const stderr = (r.stderr ?? '').trim();

  if (r.status === 0) {
    if (stdout === expectedName) return true;
    throw new Error(
      `Unexpected response from npm while checking ${pkgSpec} (expected "${expectedName}", got ${stdout ? `"${stdout}"` : 'empty output'}). Refusing to publish.`,
    );
  }

  const combined = `${stderr}\n${stdout}`;
  if (EXPLICIT_E404_RE.test(combined)) return false;

  throw new Error(
    `npm existence check for ${pkgSpec} failed (exit ${r.status}) without an explicit E404 code. Refusing to fall back to token bootstrap.\n${combined.trim()}`,
  );
}

/**
 * Resolves the publish auth mode without reading or leaking secret values on OIDC runs.
 * Throws immediately if `existsOnNpm` is false and `token` is missing/empty.
 */
export function resolvePublishAuth({ pkgName, existsOnNpm, token, getToken, inCi = true }) {
  if (existsOnNpm) {
    return {
      mode: 'oidc',
      useProvenance: Boolean(inCi),
      readToken: false,
      reason: `${pkgName} already exists on npm; using OIDC trusted publishing (--provenance, no token read).`,
    };
  }
  const rawToken = typeof getToken === 'function' ? getToken() : token;
  const trimmed = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!trimmed) {
    throw new Error(
      `${pkgName} does not exist on npm yet (one-time bootstrap path), but NPM_TOKEN is missing or empty. Refusing to fall back silently.`,
    );
  }
  return {
    mode: 'token',
    useProvenance: false,
    readToken: true,
    nodeAuthToken: trimmed,
    reason: `${pkgName} does not exist on npm yet (confirmed E404); using one-time NPM_TOKEN bootstrap via NODE_AUTH_TOKEN.`,
  };
}

/**
 * End-to-end auth selection: queries npm first and only invokes `getToken()` on confirmed E404.
 */
export function selectPublishAuth({ pkgName, runFn, getToken, inCi = true }) {
  const existsOnNpm = packageExistsOnNpm(pkgName, runFn);
  return resolvePublishAuth({ pkgName, existsOnNpm, getToken, inCi });
}
