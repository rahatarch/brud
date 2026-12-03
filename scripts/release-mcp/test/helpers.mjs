import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** Builds a throwaway repo layout with @brud/mcp and a lockfile. */
export function makeRepo(version = '0.0.1', manifestOverride = {}, { includeLicense = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'brud-mcp-release-test-'));
  const write = (rel, content) => {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
  };
  const manifest = {
    name: '@brud/mcp',
    version,
    license: 'Apache-2.0',
    repository: { type: 'git', url: 'git+https://github.com/o/r.git' },
    engines: { node: '>=22' },
    publishConfig: { access: 'public' },
    main: 'dist/index.js',
    bin: { 'brud-mcp': 'dist/cli.js' },
    files: ['dist', '!dist/**/__tests__', '!dist/**/*.map'],
    dependencies: {},
    ...manifestOverride,
  };
  write('packages/mcp/package.json', manifest);
  write('packages/mcp/README.md', '# @brud/mcp\n');
  if (includeLicense) write('packages/mcp/LICENSE', 'Apache-2.0\n');
  write('package.json', { name: 'root', private: true, workspaces: ['packages/*'] });
  write('package-lock.json', {
    lockfileVersion: 3,
    packages: {
      '': { name: 'root' },
      'packages/mcp': { name: '@brud/mcp', version, dependencies: manifest.dependencies },
    },
  });
  return { root, write };
}
