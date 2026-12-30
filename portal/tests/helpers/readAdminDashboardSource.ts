const fsModId = "node:fs";
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsModId)) as {
  readFileSync: (p: URL | string, enc: string) => string;
  readdirSync: (p: URL | string) => string[];
};

const ENTRY_URL = new URL("../../src/client/components/AdminDashboard.tsx", import.meta.url);
const ADMIN_DIR_URL = new URL("../../src/client/components/admin/", import.meta.url);

export function listAdminModuleFiles(): string[] {
  return readdirSync(ADMIN_DIR_URL)
    .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
    .sort();
}

export function readAdminDashboardEntrySource(): string {
  return readFileSync(ENTRY_URL, "utf8");
}

export function readAdminModuleSource(filename: string): string {
  return readFileSync(new URL(filename, ADMIN_DIR_URL), "utf8");
}

/**
 * Reads `src/client/components/AdminDashboard.tsx` and every module under
 * `src/client/components/admin/*.{ts,tsx}`, concatenated into a single string
 * for static source assertions.
 */
export function readAdminDashboardSource(): string {
  const parts: string[] = [readAdminDashboardEntrySource()];
  for (const file of listAdminModuleFiles()) {
    parts.push(readAdminModuleSource(file));
  }
  return parts.join("\n");
}
