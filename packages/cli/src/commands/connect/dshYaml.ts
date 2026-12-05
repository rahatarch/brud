export interface DshMcpEntry {
  readonly serverName: string;
  readonly transport: 'stdio' | 'streamable-http';
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly url?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface DshParsedEntry {
  readonly id?: string;
  readonly name?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly url?: string;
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

function parseDshItemSummary(blockLines: readonly string[]): DshParsedEntry {
  let id: string | undefined;
  let name: string | undefined;
  let command: string | undefined;
  let url: string | undefined;
  let args: string[] | undefined;
  let inArgs = false;

  for (const rawLine of blockLines) {
    const trimmed = rawLine.replace(/^-\s+/, '').trim();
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
    if (key === 'id' && val) id = unquoteYamlScalar(val);
    else if (key === 'name' && val) name = unquoteYamlScalar(val);
    else if (key === 'command' && val) command = unquoteYamlScalar(val);
    else if (key === 'url' && val) url = unquoteYamlScalar(val);
    else if (key === 'args') {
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
    ...(id !== undefined ? { id } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(command !== undefined ? { command } : {}),
    ...(args !== undefined ? { args } : {}),
    ...(url !== undefined ? { url } : {}),
  };
}

function splitDshList(rawYaml: string): {
  readonly before: string;
  readonly items: Array<{ rawLines: string[]; summary: DshParsedEntry }>;
} {
  const normalized = rawYaml.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const firstItemIdx = lines.findIndex((line) => /^- /.test(line));
  if (firstItemIdx < 0) {
    return { before: normalized, items: [] };
  }

  const before = lines.slice(0, firstItemIdx).join('\n');
  const items: Array<{ rawLines: string[]; summary: DshParsedEntry }> = [];
  let currentLines: string[] = [];

  const flush = () => {
    if (currentLines.length > 0) {
      while (currentLines.length > 0 && currentLines[currentLines.length - 1]!.trim() === '') {
        currentLines.pop();
      }
      items.push({
        rawLines: currentLines,
        summary: parseDshItemSummary(currentLines),
      });
    }
  };

  for (let i = firstItemIdx; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^- /.test(line)) {
      flush();
      currentLines = [line];
    } else {
      currentLines.push(line);
    }
  }
  flush();

  return { before, items };
}

function renderDshItem(entry: DshMcpEntry): string[] {
  const lines = [
    `- id: ${JSON.stringify(`mcp-${entry.serverName}`)}`,
    `  name: '@deepseek-ai/dsh-mcp-client'`,
    '  config:',
    `    serverName: ${JSON.stringify(entry.serverName)}`,
    `    transport: ${entry.transport}`,
  ];

  if (entry.transport === 'streamable-http' && entry.url !== undefined) {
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
  } else {
    lines.push('    env: {}');
  }
  return lines;
}

export function readDshMcpEntries(rawYaml: string): ReadonlyMap<string, DshParsedEntry> {
  const { items } = splitDshList(rawYaml);
  const map = new Map<string, DshParsedEntry>();
  for (const item of items) {
    if (item.summary.id) {
      map.set(item.summary.id, item.summary);
    }
  }
  return map;
}

export function mergeDshMcpEntry(
  rawYaml: string,
  entry: DshMcpEntry,
  removeId?: string,
): string {
  const targetId = `mcp-${entry.serverName}`;
  const { before, items } = splitDshList(rawYaml);

  const renderedItems: string[] = [];
  let replaced = false;
  for (const item of items) {
    const id = item.summary.id;
    if (removeId && id === removeId && removeId !== targetId) {
      continue;
    }
    if (id === targetId) {
      renderedItems.push(renderDshItem(entry).join('\n'));
      replaced = true;
    } else {
      renderedItems.push(item.rawLines.join('\n'));
    }
  }

  if (!replaced) {
    renderedItems.push(renderDshItem(entry).join('\n'));
  }

  const trimmedBefore = before.replace(/\n+$/, '');
  const listBody = renderedItems.join('\n\n');
  return trimmedBefore.length > 0 ? `${trimmedBefore}\n\n${listBody}\n` : `${listBody}\n`;
}
