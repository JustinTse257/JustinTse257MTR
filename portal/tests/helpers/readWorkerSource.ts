const fsModId = "node:fs";
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsModId)) as {
  readFileSync: (p: URL | string, enc: string) => string;
  readdirSync: (p: URL | string) => string[];
};

const INDEX_URL = new URL("../../src/worker/index.ts", import.meta.url);
const ROUTE_CONTEXT_URL = new URL("../../src/worker/routeContext.ts", import.meta.url);
const ROUTES_DIR_URL = new URL("../../src/worker/routes/", import.meta.url);
const ROUTE_IMPORT_RE = /from\s+["'](\.\/routes\/[^"']+)["']/g;

export function listWorkerRouteFiles(): string[] {
  return readdirSync(ROUTES_DIR_URL)
    .filter((name) => name.endsWith(".ts"))
    .sort();
}

export function listImportedWorkerRouteModules(): string[] {
  const entry = readFileSync(INDEX_URL, "utf8");
  const imported: string[] = [];
  for (const match of entry.matchAll(ROUTE_IMPORT_RE)) {
    imported.push(match[1]);
  }
  return imported;
}

export function readWorkerIndexSource(): string {
  return readFileSync(INDEX_URL, "utf8");
}

export function readWorkerRouteContextSource(): string {
  return readFileSync(ROUTE_CONTEXT_URL, "utf8");
}

export function readWorkerRouteModule(filename: string): string {
  return readFileSync(new URL(filename, ROUTES_DIR_URL), "utf8");
}

/**
 * Reads `src/worker/index.ts`, `src/worker/routeContext.ts`, and every route module under
 * `src/worker/routes/*.ts`, concatenated into a single string for static source assertions.
 */
export function readWorkerSource(): string {
  const parts: string[] = [readWorkerIndexSource(), readWorkerRouteContextSource()];
  for (const file of listWorkerRouteFiles()) {
    parts.push(readWorkerRouteModule(file));
  }
  return parts.join("\n");
}
