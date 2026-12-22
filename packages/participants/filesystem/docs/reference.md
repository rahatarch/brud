---
package: "@brud/filesystem"
version: "0.1.0"
status: stable
source: src/participant.ts
---

# `@brud/filesystem` API Reference

## Public Exports (`src/index.ts`)

| Export | Kind | Description |
|:--|:--|:--|
| `createService` | Participant | `defineParticipant` module for `@brud/filesystem`. |
| `BrudFileSystem` | Class | Orchestrator for contained atomic file operations. |
| `createFileSystemDescriptor` / `FileSystemDescriptor` | Descriptor | Compatibility descriptor builders. |
| `NodeStorageDriver` / `DurableNodeStorageDriver` | Class | Storage drivers (durable variant adds fsync and EXDEV fallback). |
| `ReadOnlyFacade` / `ScopedPartitionFacade` | Class | Read-only and partitioned projections. |
| `FileMutationJournal` / `createFileMutationJournal` | Class / factory | Pull-based pre/post mutation descriptors. |
| `WorkspaceService` / `WorkspaceViolationError` | Class | Internal containment authority and its typed error. |
| `PathValidator` | Class | Lexical path validator with external rule names. |

## `IBrudFileSystem`

```ts
interface IBrudFileSystem {
  readFile(relativePath: string): Promise<Uint8Array>;
  readText(relativePath: string, encoding?: BufferEncoding): Promise<string>;
  writeAtomic(relativePath: string, data: Uint8Array | string): Promise<void>;
  createFile(relativePath: string, data: Uint8Array | string, options?: { overwrite?: boolean }): Promise<void>;
  deleteFile(relativePath: string): Promise<void>;
  rename(sourceRelativePath: string, destinationRelativePath: string): Promise<void>;
  copy(sourceRelativePath: string, destinationRelativePath: string): Promise<void>;
  createDirectory(relativePath: string): Promise<void>;
  deleteDirectory(relativePath: string): Promise<void>;
  readDirectory(relativeDirectoryPath: string): Promise<readonly DirectoryEntry[]>;
  stat(relativePath: string): Promise<FileStats | null>;
  exists(relativePath: string): Promise<boolean>;
}
```

## `BrudFileSystem` Options

| Option | Type | Default | Description |
|:--|:--|:--|:--|
| `maxFileBytes` | `number` | `67108864` (64 MiB) | Maximum payload size per write/create in bytes. |
| `maxPathLength` | `number` | `4096` | Maximum relative path length in code units. |
| `authorizedWriteScopes` | `readonly string[]` | `[]` | Trusted scopes for projections; never widens A10 policy. |
| `mutationJournal` | `IFileMutationJournal` | private journal | Sink for mutation descriptors. |
| `root` | `string` | — | Standalone root hint. |
| `flavor` | `'posix' \| 'win32'` | host platform | Path flavor for standalone construction. |

## Error Codes

| Error | Code / Rule | Meaning |
|:--|:--|:--|
| `FileSystemError` | `FILE_TOO_LARGE` | Payload exceeds `maxFileBytes`. |
| `FileSystemError` | `CANNOT_WRITE_DIRECTORY`, `CONFLICT`, `FILE_NOT_FOUND`, `PARENT_NOT_FOUND`, `EACCES`, `STAGING_CONFLICT`, `UNSUPPORTED` | Domain failures. |
| `FileAlreadyExistsError` | `FILE_ALREADY_EXISTS` | `createFile({ overwrite: false })` lost the race. |
| `CommittedWithDurabilityWarningError` | `COMMITTED_WITH_DURABILITY_WARNING` | Mutation committed but directory flush failed. |
| `WorkspaceViolationError` | `WORKSPACE_PATH_VIOLATION` | Rule `TRAVERSAL`, `OUTSIDE_ROOT`, `SIBLING_PREFIX`, `SYMLINK_ESCAPE`, `PROTECTED_PATH_DENIED`, `PATH_IGNORED_BY_USER`, `PATH_VIOLATION`. |
| `ReadOnlyViolationError` | `READ_ONLY_VIOLATION` | Mutation through `ReadOnlyFacade`. |
| `ReadOnlyProjectionViolationError` | `VALIDATION_ERROR` / `INPUT.READ_ONLY_PROJECTION` | Mutation through a read-only partition facade. |
