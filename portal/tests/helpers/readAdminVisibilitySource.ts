const fsModId = "node:fs";
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsModId)) as {
  readFileSync: (p: URL | string, enc: string) => string;
  readdirSync: (p: URL | string) => string[];
};

const ENTRY_URL = new URL("../../src/client/components/AdminVisibilityPanel.tsx", import.meta.url);
const VISIBILITY_DIR_URL = new URL("../../src/client/components/visibility/", import.meta.url);

export function listVisibilityModuleFiles(): string[] {
  return readdirSync(VISIBILITY_DIR_URL)
    .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
    .sort();
}

export function readAdminVisibilityEntrySource(): string {
  return readFileSync(ENTRY_URL, "utf8");
}

export function readVisibilityModuleSource(filename: string): string {
  return readFileSync(new URL(filename, VISIBILITY_DIR_URL), "utf8");
}

/**
 * Reads `src/client/components/AdminVisibilityPanel.tsx` and every module under
 * `src/client/components/visibility/*.{ts,tsx}`, concatenated into a single string
 * for static source assertions.
 */
export function readAdminVisibilitySource(): string {
  const parts: string[] = [readAdminVisibilityEntrySource()];
  for (const file of listVisibilityModuleFiles()) {
    parts.push(readVisibilityModuleSource(file));
  }
  return parts.join("\n");
}
