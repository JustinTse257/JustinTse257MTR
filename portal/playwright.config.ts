import { defineConfig } from "@playwright/test";
import fs from "node:fs";

const systemChromeCandidates = [
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser"
];
const detectedChrome = systemChromeCandidates.find((p) => fs.existsSync(p));

export default defineConfig({
  testDir: "./tests",
  testMatch: /e2e\.spec\.ts$/,
  timeout: 45_000,
  expect: {
    timeout: 10_000
  },
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    headless: true,
    serviceWorkers: "block",
    launchOptions: detectedChrome ? { executablePath: detectedChrome } : undefined,
    trace: "retain-on-failure"
  },
  webServer: {
    command: "npx vite preview --host 127.0.0.1 --port 4173 --strictPort",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000
  }
});
