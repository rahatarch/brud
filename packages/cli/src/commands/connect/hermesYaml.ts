export interface HermesServerEntry {
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly url?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseServerSummary(blockLines: readonly string[]): HermesServerEntry {
  let command: string | undefined;
  let url: string | undefined;
  let args: string[] | undefined;
  let inArgs = false;

  for (const line of blockLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (inArgs) {
      if (trimmed.startsWith('- ')) {
        args!.push(unquoteYamlScalar(trimmed.slice(2)));
        continue;
      }
      inArgs = false;
    }

    const kv = /^([a-zA-Z0-9_-]+):\s*(.*)$/.exec(trimmed);
    if (!kv) continue;
    const [, key, val] = kv;
    if (key === 'command' && val) {
      command = unquoteYamlScalar(val);
    } else if (key === 'url' && val) {
      url = unquoteYamlScalar(val);
    } else if (key === 'args') {
      if (val.startsWith('[') && val.endsWith(']')) {
        try {
          const parsed = JSON.parse(val) as unknown;
          if (Array.isArray(parsed)) {
            args = parsed.map((v) => String(v));
          }
        } catch {
          args = [];
        }
      } else {
        args = [];
        inArgs = true;
      }
    }
  }

  return {
    ...(command !== undefined ? { command } : {}),
    ...(args !== undefined ? { args } : {}),
    ...(url !== undefined ? { url } : {}),
  };
}

function splitMcpServersSection(rawYaml: string): {
  readonly before: string;
  readonly sectionLines: string[];
  readonly after: string;
} {
  const normalized = rawYaml.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const startIdx = lines.findIndex((line) => /^mcp_servers:\s*(?:#.*)?$/.test(line));
  if (startIdx < 0) {
    return { before: normalized, sectionLines: [], after: '' };
  }

  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.length > 0 && !line.startsWith(' ') && !line.startsWith('\t') && !line.startsWith('#')) {
      endIdx = i;
      break;
    }
  }

  return {
    before: lines.slice(0, startIdx).join('\n'),
    sectionLines: lines.slice(startIdx + 1, endIdx),
    after: lines.slice(endIdx).join('\n'),
  };
}

function parseServerBlocks(sectionLines: readonly string[]): Map<string, { rawLines: string[]; summary: HermesServerEntry }> {
  const blocks = new Map<string, { rawLines: string[]; summary: HermesServerEntry }>();
  let currentName: string | undefined;
  let currentLines: string[] = [];

  const flush = () => {
    if (currentName !== undefined) {
      while (currentLines.length > 0 && currentLines[currentLines.length - 1]!.trim() === '') {
        currentLines.pop();
      }
      blocks.set(currentName, {
        rawLines: currentLines,
        summary: parseServerSummary(currentLines),
      });
    }
  };

  for (const line of sectionLines) {
    const serverHeader = /^  ([a-zA-Z0-9_-]+):\s*(?:#.*)?$/.exec(line);
    if (serverHeader) {
      flush();
      currentName = serverHeader[1];
      currentLines = [line];
    } else if (currentName !== undefined) {
      currentLines.push(line);
    }
  }
  flush();
  return blocks;
}

function renderHermesEntry(name: string, entry: HermesServerEntry): string[] {
  const lines = [`  ${name}:`];
  if (entry.url !== undefined) {
    lines.push(`    url: ${JSON.stringify(entry.url)}`);
    if (entry.headers && Object.keys(entry.headers).length > 0) {
      lines.push('    headers:');
      for (const [k, v] of Object.entries(entry.headers)) {
        lines.push(`      ${k}: ${JSON.stringify(v)}`);
      }
    }
    return lines;
  }

  if (entry.command !== undefined) {
    lines.push(`    command: ${JSON.stringify(entry.command)}`);
  }
  if (entry.args && entry.args.length > 0) {
    lines.push('    args:');
    for (const arg of entry.args) {
      lines.push(`      - ${JSON.stringify(arg)}`);
    }
  }
  if (entry.env && Object.keys(entry.env).length > 0) {
    lines.push('    env:');
    for (const [k, v] of Object.entries(entry.env)) {
      lines.push(`      ${k}: ${JSON.stringify(v)}`);
    }
  }
  return lines;
}

export function readHermesMcpServers(rawYaml: string): Record<string, HermesServerEntry> {
  const { sectionLines } = splitMcpServersSection(rawYaml);
  const blocks = parseServerBlocks(sectionLines);
  const out: Record<string, HermesServerEntry> = {};
  for (const [name, block] of blocks.entries()) {
    out[name] = block.summary;
  }
  return out;
}

export function mergeHermesMcpServer(
  rawYaml: string,
  serverName: string,
  entry: HermesServerEntry,
  removeKey?: string,
): string {
  const { before, sectionLines, after } = splitMcpServersSection(rawYaml);
  const blocks = parseServerBlocks(sectionLines);
  if (removeKey && removeKey !== serverName) {
    blocks.delete(removeKey);
  }

  const renderedSection: string[] = ['mcp_servers:'];
  for (const [name, block] of blocks.entries()) {
    if (name === serverName) continue;
    renderedSection.push(...block.rawLines);
  }
  renderedSection.push(...renderHermesEntry(serverName, entry));

  const parts: string[] = [];
  const trimmedBefore = before.replace(/\n+$/, '');
  if (trimmedBefore.length > 0) {
    parts.push(trimmedBefore);
  }
  parts.push(renderedSection.join('\n'));
  const trimmedAfter = after.replace(/^\n+/, '').replace(/\n+$/, '');
  if (trimmedAfter.length > 0) {
    parts.push(trimmedAfter);
  }

  return `${parts.join('\n\n')}\n`;
}
