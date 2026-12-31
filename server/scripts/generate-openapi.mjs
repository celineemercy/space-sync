import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SRC_DIR = resolve(process.cwd(), 'src');
const OUT_FILE = resolve(process.cwd(), '..', 'docs', 'openapi.json');

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'generated') continue;
      files.push(...walk(full));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')) {
      files.push(full);
    }
  }
  return files;
}

function joinPath(prefix, sub) {
  const clean = [prefix, sub]
    .map((segment) => (segment ?? '').replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
  const withPrefix = `/api/v1${clean ? `/${clean}` : ''}`;
  return withPrefix.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

const paths = {};
for (const file of walk(SRC_DIR)) {
  const content = readFileSync(file, 'utf8');
  const controllerMatches = [
    ...content.matchAll(/@Controller\((?:'([^']*)'|"([^"]*)")?\)/g),
  ];
  if (!controllerMatches.length) continue;

  for (let i = 0; i < controllerMatches.length; i++) {
    const match = controllerMatches[i];
    const start = match.index ?? 0;
    const end =
      i + 1 < controllerMatches.length
        ? (controllerMatches[i + 1].index ?? content.length)
        : content.length;
    const segment = content.slice(start, end);
    const baseRoute = match[1] ?? match[2] ?? '';
    const classMatch = segment.match(/export\s+class\s+([A-Za-z0-9_]+)/);
    const tag = classMatch?.[1]?.replace(/Controller$/, '') ?? 'API';

    const routeRegex =
      /@(Get|Post|Put|Patch|Delete)\((?:'([^']*)'|"([^"]*)")?\)[\s\S]{0,240}?(?:async\s+)?([A-Za-z0-9_]+)\s*\(/g;
    for (const r of segment.matchAll(routeRegex)) {
      const method = r[1].toLowerCase();
      const subPath = r[2] ?? r[3] ?? '';
      const operationId = `${tag}_${r[4]}`;
      const fullPath = joinPath(baseRoute, subPath);
      const paramNames = [...fullPath.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(
        (m) => m[1],
      );
      paths[fullPath] ??= {};
      paths[fullPath][method] = {
        tags: [tag],
        operationId,
        ...(paramNames.length
          ? {
              parameters: paramNames.map((name) => ({
                name,
                in: 'path',
                required: true,
                schema: { type: 'string' },
              })),
            }
          : {}),
        responses: {
          200: { description: 'Success' },
        },
      };
    }
  }
}

const sortedPaths = Object.fromEntries(
  Object.entries(paths).sort(([a], [b]) => a.localeCompare(b)),
);

const doc = {
  openapi: '3.1.0',
  info: {
    title: 'space-sync API',
    version: '1.6.2',
    description:
      'Campus room reservation, waitlist, check-in, and facility management API.',
  },
  servers: [{ url: '/' }],
  paths: sortedPaths,
};

mkdirSync(resolve(process.cwd(), '..', 'docs'), { recursive: true });
writeFileSync(OUT_FILE, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
console.log(
  `Generated OpenAPI spec (${Object.keys(sortedPaths).length} paths) -> ${OUT_FILE}`,
);
