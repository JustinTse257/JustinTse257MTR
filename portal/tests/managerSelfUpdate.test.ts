import { afterAll, describe, expect, it } from "vitest";
import { handleMirrorRequest, validateMirrorRawPath } from "../src/worker/mirror";
import type { Env } from "../src/worker/types";

interface NodeFs {
  readFileSync(p: string, enc: string): string;
  writeFileSync(p: string, data: string, opts?: string | { mode?: number }): void;
  mkdirSync(p: string, opts?: { recursive?: boolean }): void;
  mkdtempSync(prefix: string): string;
  statSync(p: string): { mode: number };
  rmSync(p: string, opts?: { recursive?: boolean; force?: boolean }): void;
}
interface NodeOs {
  tmpdir(): string;
}
interface NodePath {
  resolve(...segs: string[]): string;
  dirname(p: string): string;
  join(...segs: string[]): string;
}
interface HttpReq {
  url?: string;
}
interface HttpRes {
  writeHead(status: number, headers?: Record<string, string>): void;
  end(body?: string): void;
}
interface HttpServer {
  listen(port: number, host: string, cb: () => void): void;
  address(): { port: number } | string | null;
  close(cb: () => void): void;
}
interface NodeHttp {
  createServer(handler: (req: HttpReq, res: HttpRes) => void): HttpServer;
}
interface ChildProc {
  stdin: { write(s: string): void; end(): void };
  stdout: { setEncoding(enc: string): void; on(ev: "data", cb: (chunk: string) => void): void };
  stderr: { setEncoding(enc: string): void; on(ev: "data", cb: (chunk: string) => void): void };
  on(ev: "error", cb: (err: Error) => void): void;
  on(ev: "close", cb: (code: number | null) => void): void;
  kill(sig?: string): void;
}
interface NodeCp {
  spawn(cmd: string, args: string[], opts: { env: Record<string, string | undefined>; stdio: string[] }): ChildProc;
}
interface NodeProcess {
  platform: string;
  env: Record<string, string | undefined>;
}

const fsModId = "node:fs";
const osModId = "node:os";
const pathModId = "node:path";
const httpModId = "node:http";
const cpModId = "node:child_process";
const procModId = "node:process";

const fs = (await import(/* @vite-ignore */ fsModId)) as NodeFs;
const os = (await import(/* @vite-ignore */ osModId)) as NodeOs;
const path = (await import(/* @vite-ignore */ pathModId)) as NodePath;
const http = (await import(/* @vite-ignore */ httpModId)) as NodeHttp;
const cp = (await import(/* @vite-ignore */ cpModId)) as NodeCp;
const proc = ((await import(/* @vite-ignore */ procModId)) as { default?: NodeProcess } & NodeProcess).default ??
  ((await import(/* @vite-ignore */ procModId)) as NodeProcess);

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const VERSION_RE = /^[0-9]+(\.[0-9]+){1,3}(-[0-9A-Za-z.-]+)?$/;
const FALLBACK_NOTICE_ZH = "⚠ 無法自動更新桌面管理器（已繼續使用目前版本），可稍後重試或於官網複製最新安裝指令更新";
const FALLBACK_NOTICE_EN =
  "⚠ Could not auto-update Desktop Manager (continuing with current version). Retry later or run the latest install command from the website.";

function extractShellEmbeddedManager(source: string): string {
  const match = source.match(/^cat << 'MANAGER_EOF'[^\n]*\n([\s\S]*?)\nMANAGER_EOF$/m);
  expect(match, "embedded MANAGER_EOF block must exist").not.toBeNull();
  return match![1];
}

function extractWinEmbeddedManager(source: string): string {
  const match = source.match(/\$ManagerTemplate = @'\r?\n([\s\S]*?)\r?\n'@/);
  expect(match, "embedded $ManagerTemplate block must exist").not.toBeNull();
  return match![1];
}

function spawnAsync(
  command: string,
  args: string[],
  options: { env: Record<string, string | undefined>; input?: string; timeoutMs?: number }
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = cp.spawn(command, args, { env: options.env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Command timed out: ${command} ${args.join(" ")}`));
    }, options.timeoutMs ?? 15000);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (err: Error) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code: number | null) => {
      clearTimeout(timer);
      resolve({ status: code, stdout, stderr });
    });
    if (options.input !== undefined) {
      child.stdin.write(options.input);
    }
    child.stdin.end();
  });
}

describe("desktop manager auto self-update guardrails", () => {
  it("keeps manager-version.txt synced across all 3 installers & embedded managers and listed in .packwizignore", () => {
    const versionRaw = fs.readFileSync(path.join(REPO_ROOT, "manager-version.txt"), "utf8");
    const lines = versionRaw.replace(/\r/g, "").replace(/\n+$/, "").split("\n");
    expect(lines).toHaveLength(1);
    const expectedVersion = lines[0];
    expect(expectedVersion).toMatch(VERSION_RE);

    const packwizIgnore = fs.readFileSync(path.join(REPO_ROOT, ".packwizignore"), "utf8");
    const ignoreEntries = packwizIgnore
      .split(/\r?\n/)
      .map((l: string) => l.trim())
      .filter(Boolean);
    expect(ignoreEntries).toContain("manager-version.txt");

    const winRaw = fs.readFileSync(path.join(REPO_ROOT, "install-win.ps1"), "utf8");
    expect(winRaw.charCodeAt(0), "install-win.ps1 must retain UTF-8 BOM for PS 5.1").toBe(0xfeff);
    const winSrc = winRaw.slice(1);
    const macSrc = fs.readFileSync(path.join(REPO_ROOT, "install-mac.sh"), "utf8");
    const linuxSrc = fs.readFileSync(path.join(REPO_ROOT, "install-linux.sh"), "utf8");

    // PowerShell 5.1 irm | iex safety: top-level header before first function must start with #Requires and have no top-level param()
    const firstFuncIdx = winSrc.search(/^function\s+/m);
    expect(firstFuncIdx).toBeGreaterThan(0);
    const winTopHeader = winSrc.slice(0, firstFuncIdx);
    expect(winTopHeader.startsWith("#Requires -Version 5.1")).toBe(true);
    expect(winTopHeader).not.toMatch(/^\s*param\s*\(/m);

    // Top-level MANAGER_VERSION constants
    expect(winSrc.match(/^\$MANAGER_VERSION\s*=\s*"([^"]+)"/m)?.[1]).toBe(expectedVersion);
    expect(macSrc.match(/^MANAGER_VERSION="([^"]+)"/m)?.[1]).toBe(expectedVersion);
    expect(linuxSrc.match(/^MANAGER_VERSION="([^"]+)"/m)?.[1]).toBe(expectedVersion);

    // Embedded manager scripts MANAGER_VERSION constants & bilingual non-blocking failure notice
    const winMgr = extractWinEmbeddedManager(winSrc);
    const macMgr = extractShellEmbeddedManager(macSrc);
    const linuxMgr = extractShellEmbeddedManager(linuxSrc);

    expect(winMgr.match(/^\$MANAGER_VERSION\s*=\s*"([^"]+)"/m)?.[1]).toBe(expectedVersion);
    expect(macMgr.match(/^MANAGER_VERSION="([^"]+)"/m)?.[1]).toBe(expectedVersion);
    expect(linuxMgr.match(/^MANAGER_VERSION="([^"]+)"/m)?.[1]).toBe(expectedVersion);

    for (const [name, body] of [
      ["win manager.ps1", winMgr],
      ["mac manager.sh", macMgr],
      ["linux manager.sh", linuxMgr]
    ] as const) {
      expect(body, `${name} missing zh fallback notice`).toContain(FALLBACK_NOTICE_ZH);
      expect(body, `${name} missing en fallback notice`).toContain(FALLBACK_NOTICE_EN);
    }
  });

  it("allows manager-version.txt on /mirror/raw with short 60s cache-control", async () => {
    expect(validateMirrorRawPath("manager-version.txt")).toBe("manager-version.txt");

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("2026.12.30-1\n", {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      })) as typeof fetch;

    try {
      const env = {
        GITHUB_OWNER: "JustinTse257",
        GITHUB_REPO: "JustinTse257MTR",
        GITHUB_BRANCH: "main"
      } as unknown as Env;
      const resp = await handleMirrorRequest(
        new Request("https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw/manager-version.txt"),
        env
      );
      expect(resp.status).toBe(200);
      expect(resp.headers.get("Cache-Control")).toBe("public, max-age=60");
      expect((await resp.text()).trim()).toBe("2026.12.30-1");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

const describeLinux = proc.platform === "linux" ? describe : describe.skip;

describeLinux("Linux installer manager-only update & auto self-update E2E", () => {
  const tempDirs: string[] = [];

  function makeTempHome(): {
    home: string;
    mcDir: string;
    instDir: string;
    managerPath: string;
    sentinelFiles: Record<string, string>;
  } {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "jtmtr-selfupdate-"));
    tempDirs.push(home);
    const mcDir = path.join(home, ".minecraft");
    const instDir = path.join(mcDir, "instances", "JustinTse257MTR");
    fs.mkdirSync(instDir, { recursive: true });
    fs.mkdirSync(path.join(home, "Desktop"), { recursive: true });

    const sentinelFiles: Record<string, string> = {
      [path.join(mcDir, "launcher_profiles.json")]: '{"profiles":{"vanilla":{"javaArgs":"-Xmx2G"}}}\n',
      [path.join(instDir, "options.txt")]: "lang:zh_hk\nfov:0.7\n",
      [path.join(instDir, "servers.dat")]: "USER_SERVERS_DATA",
      [path.join(instDir, "unsup.ini")]: "version=1\nsource=https://example.invalid/pack.toml\n",
      [path.join(instDir, "last_target.txt")]: `${instDir}\n`,
      [path.join(instDir, "last_target_meta.json")]:
        JSON.stringify({ kind: "standalone", key: "JustinTse257MTR", targetDir: instDir, ram: "4G", lang: "zh" }, null, 2) + "\n"
    };
    for (const [filePath, content] of Object.entries(sentinelFiles)) {
      fs.writeFileSync(filePath, content, "utf8");
    }
    return { home, mcDir, instDir, managerPath: path.join(instDir, "manager.sh"), sentinelFiles };
  }

  function assertSentinelsUntouched(sentinelFiles: Record<string, string>): void {
    for (const [filePath, expected] of Object.entries(sentinelFiles)) {
      expect(fs.readFileSync(filePath, "utf8"), `${filePath} must remain untouched`).toBe(expected);
    }
  }

  async function startLocalServer(
    handler: (req: HttpReq, res: HttpRes) => void
  ): Promise<{ baseUrl: string; close: () => Promise<void> }> {
    const server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    return {
      baseUrl: `http://127.0.0.1:${port}`,
      close: () => new Promise<void>((resolve) => server.close(() => resolve()))
    };
  }

  afterAll(() => {
    for (const d of tempDirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("updates only manager.sh via JTMTR_UPDATE_MANAGER_ONLY=1 and --update-manager-only without prompts or touching game files", async () => {
    const { home, managerPath, sentinelFiles } = makeTempHome();
    fs.writeFileSync(managerPath, "#!/bin/bash\necho OLD_MANAGER\n", { mode: 0o644 });

    // 1. Trigger via env JTMTR_UPDATE_MANAGER_ONLY=1 (with empty stdin, no CI=1)
    const resEnv = await spawnAsync("bash", [path.join(REPO_ROOT, "install-linux.sh")], {
      env: {
        PATH: proc.env.PATH || "/usr/bin:/bin",
        HOME: home,
        TMPDIR: home,
        JTMTR_UPDATE_MANAGER_ONLY: "1",
        JTMTR_SKIP_LOCK: "1"
      },
      input: ""
    });
    expect(resEnv.status, resEnv.stderr).toBe(0);
    expect(resEnv.stdout).not.toContain("[1] 繁體中文");
    expect(fs.statSync(managerPath).mode & 0o111).toBeGreaterThan(0);
    const updated1 = fs.readFileSync(managerPath, "utf8");
    expect(updated1).toContain("check_and_self_update_manager");
    assertSentinelsUntouched(sentinelFiles);

    // 2. Trigger via CLI flag --update-manager-only
    fs.writeFileSync(managerPath, "#!/bin/bash\necho STALE_AGAIN\n", { mode: 0o644 });
    const resFlag = await spawnAsync("bash", [path.join(REPO_ROOT, "install-linux.sh"), "--update-manager-only"], {
      env: {
        PATH: proc.env.PATH || "/usr/bin:/bin",
        HOME: home,
        TMPDIR: home,
        JTMTR_SKIP_LOCK: "1"
      },
      input: ""
    });
    expect(resFlag.status, resFlag.stderr).toBe(0);
    expect(resFlag.stdout).not.toContain("[1] 繁體中文");
    expect(fs.statSync(managerPath).mode & 0o111).toBeGreaterThan(0);
    expect(fs.readFileSync(managerPath, "utf8")).toContain("check_and_self_update_manager");
    assertSentinelsUntouched(sentinelFiles);
  });

  it("distinguishes silent check failures vs yellow non-blocking update failure notice, reloads once on upgrade, and skips on JTMTR_MANAGER_RELOADED=1", async () => {
    const { home, managerPath, sentinelFiles } = makeTempHome();
    const expectedVersion = fs.readFileSync(path.join(REPO_ROOT, "manager-version.txt"), "utf8").trim();
    const newVersion = "2099.01.01-9";
    const realInstallerSrc = fs.readFileSync(path.join(REPO_ROOT, "install-linux.sh"), "utf8");
    const bumpedInstallerSrc = realInstallerSrc
      .replaceAll(`MANAGER_VERSION="${expectedVersion}"`, `MANAGER_VERSION="${newVersion}"`)
      .replace(
        '=== JustinTse257MTR 管理器 v${SCRIPT_VERSION} (Linux) ===',
        '=== JustinTse257MTR 管理器 v${SCRIPT_VERSION} [UPGRADED-2099] (Linux) ==='
      );

    // Seed initial manager.sh using update-manager-only
    const seed = await spawnAsync("bash", [path.join(REPO_ROOT, "install-linux.sh"), "--update-manager-only"], {
      env: { PATH: proc.env.PATH || "/usr/bin:/bin", HOME: home, TMPDIR: home, JTMTR_SKIP_LOCK: "1" }
    });
    expect(seed.status).toBe(0);

    let mode: "upgrade" | "html" | "download_500" | "corrupt" | "exec_fail" = "upgrade";
    let versionHits = 0;
    let installerHits = 0;

    const srv = await startLocalServer((req, res) => {
      if (req.url === "/manager-version.txt") {
        versionHits += 1;
        if (mode === "html") {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end("<!DOCTYPE html><html><body>502 Bad Gateway</body></html>");
          return;
        }
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(`${newVersion}\n`);
        return;
      }
      if (req.url === "/install-linux.sh") {
        installerHits += 1;
        if (mode === "download_500") {
          res.writeHead(500, { "Content-Type": "text/plain" });
          res.end("Internal Server Error");
          return;
        }
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
        if (mode === "corrupt") {
          res.end("#!/bin/bash\n# JTMTR_UPDATE_MANAGER_ONLY MANAGER_VERSION=bad\nif [ ; then\n");
          return;
        }
        if (mode === "exec_fail") {
          res.end("#!/bin/bash\n# JTMTR_UPDATE_MANAGER_ONLY\nMANAGER_VERSION=\"2099.01.01-9\"\nexit 1\n");
          return;
        }
        res.end(bumpedInstallerSrc);
        return;
      }
      res.writeHead(404);
      res.end("not found");
    });

    try {
      const baseEnv = {
        PATH: proc.env.PATH || "/usr/bin:/bin",
        HOME: home,
        TMPDIR: home,
        JTMTR_MIRROR_PRIMARY: srv.baseUrl,
        JTMTR_MIRROR_BACKUP: srv.baseUrl
      };

      // 1. JTMTR_MANAGER_RELOADED=1 skips remote version check completely (0 hits)
      const resReloaded = await spawnAsync("bash", [managerPath], {
        env: { ...baseEnv, JTMTR_MANAGER_RELOADED: "1" },
        input: "q\n"
      });
      expect(resReloaded.status, resReloaded.stderr).toBe(0);
      expect(versionHits).toBe(0);
      expect(installerHits).toBe(0);
      expect(resReloaded.stdout).toContain("JustinTse257MTR 管理器");
      expect(resReloaded.stdout).not.toContain(FALLBACK_NOTICE_ZH);

      // 2. HTML error page returned with HTTP 200 -> SILENT skip (zero notice), enters menu normally
      mode = "html";
      const resHtml = await spawnAsync("bash", [managerPath], { env: baseEnv, input: "q\n" });
      expect(resHtml.status, resHtml.stderr).toBe(0);
      expect(versionHits).toBe(1);
      expect(installerHits).toBe(0);
      expect(resHtml.stdout).not.toContain("發現桌面管理器新版");
      expect(resHtml.stdout).not.toContain(FALLBACK_NOTICE_ZH);
      expect(resHtml.stdout).not.toContain(FALLBACK_NOTICE_EN);
      expect(resHtml.stdout).toContain("JustinTse257MTR 管理器");

      // 3. Offline / unreachable mirror -> SILENT skip (zero notice), enters menu normally
      const resOffline = await spawnAsync("bash", [managerPath], {
        env: {
          ...baseEnv,
          JTMTR_MIRROR_PRIMARY: "http://127.0.0.1:1",
          JTMTR_MIRROR_BACKUP: "http://127.0.0.1:1"
        },
        input: "q\n"
      });
      expect(resOffline.status, resOffline.stderr).toBe(0);
      expect(resOffline.stdout).not.toContain("發現桌面管理器新版");
      expect(resOffline.stdout).not.toContain(FALLBACK_NOTICE_ZH);
      expect(resOffline.stdout).not.toContain(FALLBACK_NOTICE_EN);
      expect(resOffline.stdout).toContain("JustinTse257MTR 管理器");

      // 4a. Newer version detected, installer download fails (HTTP 500) -> enters menu + yellow zh fallback notice at top
      mode = "download_500";
      versionHits = 0;
      installerHits = 0;
      const resDownFail = await spawnAsync("bash", [managerPath], { env: baseEnv, input: "q\n" });
      expect(resDownFail.status, resDownFail.stderr).toBe(0);
      expect(versionHits).toBe(1);
      expect(installerHits).toBe(1);
      expect(resDownFail.stdout).toContain(`\x1b[33m${FALLBACK_NOTICE_ZH}\x1b[0m`);
      expect(resDownFail.stdout).toContain("JustinTse257MTR 管理器");

      // 4b. Corrupt remote installer fails bash -n -> local manager untouched, enters menu + yellow en fallback notice when JTMTR_LANG=en
      mode = "corrupt";
      versionHits = 0;
      installerHits = 0;
      const beforeCorrupt = fs.readFileSync(managerPath, "utf8");
      const resCorrupt = await spawnAsync("bash", [managerPath], {
        env: { ...baseEnv, JTMTR_LANG: "en" },
        input: "q\n"
      });
      expect(resCorrupt.status, resCorrupt.stderr).toBe(0);
      expect(installerHits).toBe(1);
      expect(fs.readFileSync(managerPath, "utf8")).toBe(beforeCorrupt);
      expect(resCorrupt.stdout).toContain(`\x1b[33m${FALLBACK_NOTICE_EN}\x1b[0m`);
      expect(resCorrupt.stdout).toContain("JustinTse257MTR Manager");

      // 4c. Valid syntax installer fails during JTMTR_UPDATE_MANAGER_ONLY=1 execution (exit 1) -> re-acquires lock, enters menu + yellow fallback notice
      mode = "exec_fail";
      versionHits = 0;
      installerHits = 0;
      const resExecFail = await spawnAsync("bash", [managerPath], { env: baseEnv, input: "q\n" });
      expect(resExecFail.status, resExecFail.stderr).toBe(0);
      expect(installerHits).toBe(1);
      expect(resExecFail.stdout).toContain(`\x1b[33m${FALLBACK_NOTICE_ZH}\x1b[0m`);
      expect(resExecFail.stdout).toContain("JustinTse257MTR 管理器");

      // 5. Valid newer remote installer -> auto-updates & reloads in-place exactly once (no infinite loop, no failure notice)
      mode = "upgrade";
      versionHits = 0;
      installerHits = 0;
      const resUpgrade = await spawnAsync("bash", [managerPath], { env: baseEnv, input: "q\n" });
      expect(resUpgrade.status, resUpgrade.stderr).toBe(0);
      expect(versionHits).toBe(1);
      expect(installerHits).toBe(1);
      expect(resUpgrade.stdout).toContain("發現桌面管理器新版");
      expect(resUpgrade.stdout).toContain("[UPGRADED-2099]");
      expect(resUpgrade.stdout).not.toContain(FALLBACK_NOTICE_ZH);
      expect(fs.readFileSync(managerPath, "utf8")).toContain(`MANAGER_VERSION="${newVersion}"`);
      assertSentinelsUntouched(sentinelFiles);
    } finally {
      await srv.close();
    }
  }, 30000);
});
