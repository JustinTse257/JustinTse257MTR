// @ts-expect-error -- Node built-in module used only at Vite build time (portal tsconfig targets browser/Workers)
import { execSync } from "node:child_process";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

function resolveCommitShortSha(): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const envSha = (proc?.env?.CF_PAGES_COMMIT_SHA || proc?.env?.GITHUB_SHA || "").trim();
  if (envSha) return envSha.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim()
      .slice(0, 12);
  } catch {
    return "";
  }
}

const COMMIT_SHORT_SHA = resolveCommitShortSha();

export default defineConfig({
  plugins: [react()],
  define: {
    __PORTAL_COMMIT_SHA__: JSON.stringify(COMMIT_SHORT_SHA)
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8787"
    }
  }
});
