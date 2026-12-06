/** Kernel-relative path helpers.
 *
 * The kernel filesystem speaks workspace-relative POSIX-style paths. These
 * helpers keep that contract deterministic on every host platform.
 */

/** Trims every trailing `/` in one pass, without backtracking. */
function trimTrailingSlashes(value: string): string {
  let end = value.length;

  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }

  return end === value.length ? value : value.slice(0, end);
}

/** Trims every leading and trailing `/` in one pass, without backtracking. */
function trimSlashes(value: string): string {
  let start = 0;
  let end = value.length;

  while (start < end && value[start] === '/') {
    start += 1;
  }

  while (end > start && value[end - 1] === '/') {
    end -= 1;
  }

  return start === 0 && end === value.length ? value : value.slice(start, end);
}

export function normalizeRelativePath(input: string): string {
  let value = input.replace(/\\/g, '/');

  while (value.startsWith('./')) {
    value = value.slice(2);
  }

  value = trimTrailingSlashes(value);

  return value === '.' ? '' : value;
}

export function joinRelativePath(...segments: readonly string[]): string {
  const joined = segments
    .map((segment) => trimSlashes(segment))
    .filter((segment) => segment.length > 0)
    .join('/');

  return normalizeRelativePath(joined);
}

export function baseNameRelativePath(input: string): string {
  const normalized = normalizeRelativePath(input);
  if (normalized === '') {
    return '';
  }

  const index = normalized.lastIndexOf('/');
  return index === -1 ? normalized : normalized.slice(index + 1);
}

/** Lower-case extension including the dot, or an empty string. */
export function extensionOf(fileName: string): string {
  const index = fileName.lastIndexOf('.');
  return index <= 0 ? '' : fileName.slice(index).toLowerCase();
}