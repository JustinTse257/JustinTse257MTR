const fsModId = "node:fs";
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsModId)) as {
  readFileSync: (p: URL | string, enc: string) => string;
  readdirSync: (p: URL | string) => string[];
};

const ENTRY_URL = new URL("../../src/client/styles.css", import.meta.url);
const STYLES_DIR_URL = new URL("../../src/client/styles/", import.meta.url);
const IMPORT_RE = /^@import\s+["'](\.\/[^"']+)["']\s*;\s*$/;

export function listImportedStyleFiles(): string[] {
  const entry = readFileSync(ENTRY_URL, "utf8");
  const imported: string[] = [];
  for (const line of entry.split(/\r?\n/)) {
    const match = line.trim().match(IMPORT_RE);
    if (match) {
      imported.push(match[1]);
    }
  }
  return imported;
}

export function listStyleModuleFiles(): string[] {
  return readdirSync(STYLES_DIR_URL)
    .filter((name) => name.endsWith(".css"))
    .sort();
}

export function readPortalCss(): string {
  const entry = readFileSync(ENTRY_URL, "utf8");
  const parts: string[] = [];
  for (const line of entry.split(/\r?\n/)) {
    const match = line.trim().match(IMPORT_RE);
    if (match) {
      const targetUrl = new URL(match[1], ENTRY_URL);
      parts.push(readFileSync(targetUrl, "utf8"));
    } else if (line.length > 0) {
      parts.push(line);
    }
  }
  return parts.join("\n");
}
