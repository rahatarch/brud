---
package: "@brud/cli"
version: "0.1.0"
status: stable
source: src/commands/doctor/index.ts
---

# Troubleshooting

Real error messages, each with its exact cause and fix.

## Daemon Not Running / Socket Connection Failure

### Error

```
brud run --daemon: route failed: MCP_DAEMON_SETUP_ERROR: daemon startup failed: connect ECONNREFUSED 127.0.0.1:3456
```

Or from `brud doctor`:

```
Daemon home ~/.brud exists          pass
Daemon config                       fail  cause: composition /home/user/brud.config.json does not exist (relative paths resolve from the daemon.json folder)
```

### Cause

- The daemon is not running, or the operator config (`daemon.json` in daemon home) points to a non-existent composition.
- `brud run --daemon` starts the daemon in-process; a separate `brud` process cannot connect to it.
- The daemon's `daemon.json` must have a valid `composition` path (relative to the daemon home folder).

### Fix

1. **Ensure composition exists and path is correct**:

   ```bash
   # From your project root
   brud doctor
   # Check "Daemon config" finding
   ```

2. **Run `brud run --daemon` from the project root** (it writes a safe `daemon.json` if missing):

   ```bash
   brud run --daemon
   ```

3. **If using a custom daemon home**, ensure `daemon.json` exists there with correct `composition`:

   ```json
   {
     "composition": "../../brud.config.json",
     "fixedOptions": {},
     "clientOptions": {},
     "principals": {},
     "reuseIdenticalBoots": true
   }
   ```

   Path is relative to the daemon home folder.

4. **Token file permissions** (Linux/macOS):

   ```bash
   chmod 600 ~/.brud/*.token
   ```

---

## Client Config Conflict (`CONNECT_CONFLICT`)

### Error

```
brud connect cursor: CONNECT_CONFLICT: MCP server "brud" already exists in /home/user/.cursor/mcp.json and points to a different app. Re-run with --name <other> to avoid overwriting it.
```

### Cause

An MCP server entry with the same name (`brud` by default) already exists in the target config file, but it points to a different daemon home, HTTP URL, or stdio command. `connect` refuses to overwrite silently to avoid breaking another project's configuration.

### Fix

**Option A: Force overwrite (with backup)**

```bash
brud connect cursor --force
```

Creates a timestamped `.bak` backup, then overwrites the entry.

**Option B: Use a different server name**

```bash
brud connect cursor --name my-project
```

Writes a new entry `my-project` alongside the existing `brud` entry.

**Option C: Target a different config file**

```bash
brud connect cursor --config-file ./project.mcp.json
```

---

## Peer Dependency Requirements

### Error

```
brud check: PACKAGE_NOT_FOUND: @brud/kernel is not installed here. Run `npm install @brud/kernel @brud/sdk` in your project.
```

Or from `brud doctor`:

```
@brud/kernel was not found from here  fail  cause: this project has a composition but no kernel installed
```

### Cause

Execution commands (`check`, `run`, `call`, `kinds`, `inspect`, `add`, `pack`, `seal`, `mcp`) require `@brud/kernel` and `@brud/sdk` installed in the project. The CLI loads these from the project, never from a private copy.

### Fix

```bash
npm install @brud/kernel @brud/sdk
# For daemon-backed commands:
npm install @brud/daemon
```

Then re-run the command.

---

## Version Mismatch (Kernel vs SDK/Daemon)

### Warning from `brud doctor`

```
@brud/sdk 0.1.1 matches the installed kernel  warn  cause: @brud/sdk wants @brud/kernel ^0.1.0 but 0.1.1 is installed
```

### Cause

The peer dependency range in `@brud/sdk` or `@brud/daemon` does not include the installed `@brud/kernel` version.

### Fix

```bash
npm install @brud/kernel@latest @brud/sdk@latest @brud/daemon@latest
```

Align all Brud packages to the same release line.

---

## WASM Cage Binary Missing

### Error from `brud doctor`

```
A WASM cage binary exists for linux-x64  fail  cause: WASM_CAGE_NATIVE_UNAVAILABLE: this kernel install ships no cage binary for this platform
```

### Cause

The `@brud/kernel` package does not include a prebuilt native binary (`.node`) for the current platform (OS/arch combination).

### Fix

- Reinstall `@brud/kernel` on this machine (may download platform-specific binary):
  ```bash
  npm install @brud/kernel@latest
  ```
- If your platform is unsupported, native official participants still run, but **caged participants (WASM) cannot run**.
- Check supported platforms in `@brud/kernel` release notes.

---

## Hardcore Service Verification Failed

### Error from `brud doctor`

```
Every hardcore service verifies against its pinned content hash  fail  cause: HARDCORE_VERIFY_FAILED: service X content hash mismatch
```

### Cause

A built-in kernel service (hardcoded in `@brud/kernel`) fails its content hash verification. This indicates a corrupted or tampered kernel install.

### Fix

```bash
npm uninstall @brud/kernel
npm install @brud/kernel@latest
```

If it persists, report a supply-chain issue.

---

## Composition Boot Failure (from `brud check` / `brud run` / `brud call`)

### Error

```
brud check: route failed: KIND_COLLISION: kind "note" is owned by multiple participants
```

Or:

```
UNMET_REQUIREMENT: participant X requires official but is not declared official
```

Or:

```
PACKAGE_NOT_FOUND: participant Y listed in composition but not installed
```

### Cause

The composition (`brud.config.json`) has a structural problem:
- Multiple participants own the same kind
- A participant requires `official: true` but is declared `official: false` (or missing)
- A participant path in `services` does not resolve to an installed package

### Fix

1. Run `brud check --json` for machine-readable findings.
2. Run `brud inspect` to see all participants, kinds, and requirements.
3. Edit `brud.config.json`:
   - Remove duplicate kind ownership
   - Set `"official": true` for participants that require it (after code review)
   - Fix or remove invalid service paths
4. Run `brud add <package> --write` for caged packages (auto-adds as not-official).
5. Re-run `brud check`.

---

## `brud add` Inspection Failures

### Error

```
brud add @brud/db: NOT_A_PARTICIPANT: package does not contain a valid brud.participant.json
```

Or:

```
KERNEL_RANGE_MISMATCH: package requires @brud/kernel ^0.2.0 but 0.1.1 is installed
```

Or:

```
EXPOSURE_COLLISION: exposure "note.create" collides with existing composition
```

### Cause

The package fails one of the pre-install inspection checks:
- Not a valid Brud participant (missing `brud.participant.json`)
- Kernel version range incompatible
- Exposure name collides with current composition

### Fix

- **Not a participant**: Only add Brud participant packages.
- **Kernel mismatch**: Align kernel versions or find a compatible package version.
- **Exposure collision**: Rename the exposure in the package, or remove the conflicting participant from your composition first.

---

## `brud pack` Failures (Experimental)

### Error

```
PACK_COMPILE_FAILED: importing Node built-in 'fs' is not allowed in the cage
```

Or:

```
PACK_REQUIRES_OFFICIAL: package declares requires.official but pack only supports caged packages
```

### Cause

- JavaScript/TypeScript guest imports Node built-ins (`fs`, `path`, `crypto`, etc.) — the cage has no Node modules.
- Guest declares `requires.official` — `pack` only builds caged (sandboxed) packages.

### Fix

- **Node imports**: Remove all Node built-in imports. Use only cage-allowed APIs (manifest-declared exposures, `brud.call`).
- **Requires official**: Remove `requires` from `brud.participant.src.json`, or build as an official native participant outside `pack`.

---

## `brud mcp` Relay Exits Immediately

### Symptom

```bash
brud mcp --url http://127.0.0.1:3456/mcp
# Exits immediately with code 0, no output
```

### Cause

The stdio-to-HTTP relay (`startStdioHttpRelay`) detects that stdin is not a terminal (e.g., run in a script without a client attached) and exits immediately (`exitedImmediately: true`).

### Fix

Run the relay only when a stdio MCP client (e.g., Claude Desktop) is actually connecting. For testing, use `brud mcp` without `--url` (stdio bridge) or run the HTTP server directly:

```bash
# Terminal 1: HTTP server
brud mcp --config ./brud.mcp.json --home ~/.brud  # serveMcpHttp on random port

# Terminal 2: Relay (when client connects)
brud mcp --url http://127.0.0.1:<port>/mcp
```

---

## `brud init --finish` Fails

### Error

```
PACKAGE_NOT_FOUND: npm install finished but @brud/kernel is not in /path/to/project. Check the project's package.json, run `npm install`, then `npx brud init --finish` there to write brud.config.json
```

### Cause

`npm install` completed but `@brud/kernel` is not in the project's dependencies (e.g., network error, wrong registry, `package.json` not updated).

### Fix

```bash
cd /path/to/project
npm install @brud/kernel @brud/sdk
brud init --finish
```

---

## Permission Denied on Token Files (Windows)

### Symptom

`brud doctor` reports:

```
Token files are owner-only  info  cause: Token file permissions are managed by Windows ACLs and were not checked
```

### Cause

On Windows, file permissions are managed by ACLs, not POSIX mode bits. The check is skipped.

### Fix

No action needed. Ensure the daemon home folder (`%USERPROFILE%\.brud`) is only accessible by your user account (standard Windows profile isolation).

---

## `brud seal` Kernel Too Old

### Error

```
PACKAGE_NOT_FOUND: The installed @brud/kernel is too old to generate a build seal.
```

### Cause

The installed `@brud/kernel` does not export `createSeal` (added in a later version).

### Fix

```bash
npm install @brud/kernel@latest
```

---

## JSON Output Parsing Errors

### Symptom

`brud <command> --json` produces invalid JSON or mixed output.

### Cause

- Non-JSON output (errors, warnings) written to stdout instead of stderr.
- Brand/logo output at terminal (when `--json` not used).

### Fix

- Always use `--json` for machine consumption.
- Read stdout for JSON, stderr for diagnostics.
- In scripts, avoid TTY allocation (pipe or redirect stdin).

---

## `brud connect` Finds No BrudOS App

### Error

```
No BrudOS app found in this folder. Run `npx -y @brud/cli init` to create one, then run connect again.
```

### Cause

`connect` requires a BrudOS app in the current folder (detected by `brud.config.json` or `brud.mcp.json`) unless `--home` or `--config` is explicitly given and exists.

### Fix

```bash
# Option 1: Run from project root
cd /path/to/brud/project
brud connect claude

# Option 2: Explicit daemon home
brud connect claude --home /path/to/.brud

# Option 3: Explicit MCP config
brud connect claude --config ./brud.mcp.json
```

---

## Exit Code 2 (Usage Error)

### Error

```
brud: unknown command "docter"
usage: brud doctor [config] [--option key=value]
```

Or:

```
brud call: brud call needs Brud text: `brud call "<text>"`, `brud call -` (stdin) or `--file <path>`
```

### Cause

Invalid command line: unknown command, missing required argument, unknown flag, or flag used incorrectly.

### Fix

Run `brud --help` or `brud <command> --help` for correct usage.
