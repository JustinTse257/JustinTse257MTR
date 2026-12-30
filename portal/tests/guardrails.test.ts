import { describe, expect, it } from "vitest";
import { DECLINE_PRESETS, getDict, MTR3_LOCKED_WARNING, SAFE_RESOURCE_SITES, SITE_NAMES } from "../src/client/i18n";
import { listWorkerRouteFiles, readWorkerIndexSource, readWorkerRouteModule } from "./helpers/readWorkerSource";

const fsModId = "node:fs";
const { readFileSync, readdirSync, statSync } = (await import(/* @vite-ignore */ fsModId)) as {
  readFileSync: (p: URL | string, enc: string) => string;
  readdirSync: (p: URL | string) => string[];
  statSync: (p: URL | string) => { isDirectory(): boolean };
};

const CLIENT_DIR_URL = new URL("../src/client/", import.meta.url);
const CLIENT_API_URL = new URL("../src/client/api.ts", import.meta.url);

interface ClientApiCall {
  method: string;
  rawPath: string;
  samplePath: string;
  normalizedPattern: string;
}

interface WorkerRegisteredRoute {
  file: string;
  method: string;
  matcher: (samplePath: string) => boolean;
  label: string;
}

function collectFilesRecursively(dirUrl: URL, exts: string[]): Array<{ relPath: string; url: URL }> {
  const out: Array<{ relPath: string; url: URL }> = [];
  function walk(currentUrl: URL, prefix: string): void {
    for (const entry of readdirSync(currentUrl).sort()) {
      const childUrl = new URL(entry, currentUrl);
      const rel = prefix ? `${prefix}/${entry}` : entry;
      if (statSync(childUrl).isDirectory()) {
        walk(new URL(`${entry}/`, currentUrl), rel);
      } else if (exts.some((ext) => entry.endsWith(ext))) {
        out.push({ relPath: rel, url: childUrl });
      }
    }
  }
  walk(dirUrl, "");
  return out;
}

function stripJsComments(source: string): string {
  // Remove JSX comments `{/* ... */}`, block comments `/* ... */`, and full-line / trailing `// ...` comments
  // while preserving `http://` and `https://` URLs.
  return source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function extractClientApiCalls(apiSource: string): ClientApiCall[] {
  const calls: ClientApiCall[] = [];
  const reqRe = /req\s*<[\s\S]*?>\s*\(\s*(`[^`]+`|"[^"]+")(?:\s*,\s*\{([\s\S]*?)\})?\s*\)/g;
  for (const match of apiSource.matchAll(reqRe)) {
    const rawPath = match[1].slice(1, -1);
    const initBlock = match[2] || "";
    const methodMatch = initBlock.match(/method\s*:\s*"([A-Z]+)"/);
    const method = methodMatch ? methodMatch[1] : "GET";

    // Remove conditional query expressions like `${refresh ? "?refresh=1" : ""}` before splitting `?`
    const withoutConditionalQuery = rawPath.replace(/\$\{[^}]*\?[^}]*\}/g, "");
    const pathnameTemplate = withoutConditionalQuery.split("?")[0];
    const normalizedPattern = pathnameTemplate.replace(/\$\{[^}]+\}/g, ":param");
    // Use numeric placeholder "123" so it satisfies both `([^/]+)` and `(\d+)` worker route regexes
    const samplePath = pathnameTemplate.replace(/\$\{[^}]+\}/g, "123");

    calls.push({ method, rawPath, samplePath, normalizedPattern });
  }
  return calls;
}

function extractWorkerRoutes(file: string, source: string): WorkerRegisteredRoute[] {
  const routes: WorkerRegisteredRoute[] = [];
  const regexVarMap = new Map<string, RegExp[]>();

  for (const line of source.split(/\r?\n/)) {
    const matchDecl = line.match(/const\s+(\w+Match)\s*=\s*path\.match\((.+)\)\s*;/);
    if (matchDecl) {
      const literal = matchDecl[2].trim();
      const litParts = literal.match(/^\/(.+)\/([a-z]*)$/);
      if (litParts) {
        regexVarMap.set(matchDecl[1], [new RegExp(litParts[1], litParts[2])]);
      }
      continue;
    }

    const combinedDecl = line.match(/const\s+(\w+Match)\s*=\s*(\w+Match)\s*\|\|\s*(\w+Match)/);
    if (combinedDecl) {
      const a = regexVarMap.get(combinedDecl[2]);
      const b = regexVarMap.get(combinedDecl[3]);
      if (a && b) {
        regexVarMap.set(combinedDecl[1], [...a, ...b]);
      }
      continue;
    }

    const exactMatch = line.match(
      /^\s*if\s*\(\s*(?:\(\s*)?(path\s*===\s*"[^"]+"(?:\s*\|\|\s*path\s*===\s*"[^"]+")*)(?:\s*\))?\s*&&\s*(method\s*===\s*"[A-Z]+"|\(method\s*===\s*"[A-Z]+"(?:\s*\|\|\s*method\s*===\s*"[A-Z]+")*\))\s*\)/
    );
    if (exactMatch) {
      const paths = [...exactMatch[1].matchAll(/path\s*===\s*"([^"]+)"/g)].map((m) => m[1]);
      const methods = [...exactMatch[2].matchAll(/method\s*===\s*"([A-Z]+)"/g)].map((m) => m[1]);
      for (const p of paths) {
        for (const method of methods) {
          routes.push({
            file,
            method,
            matcher: (sample) => sample === p,
            label: `${method} ${p}`
          });
        }
      }
      continue;
    }

    const varRouteMatch = line.match(
      /^\s*if\s*\(\s*(\w+Match)\s*&&\s*(method\s*===\s*"[A-Z]+"|\(method\s*===\s*"[A-Z]+"(?:\s*\|\|\s*method\s*===\s*"[A-Z]+")*\))\s*\)/
    );
    if (varRouteMatch) {
      const regexes = regexVarMap.get(varRouteMatch[1]);
      if (regexes) {
        const methods = [...varRouteMatch[2].matchAll(/method\s*===\s*"([A-Z]+)"/g)].map((m) => m[1]);
        for (const method of methods) {
          routes.push({
            file,
            method,
            matcher: (sample) => regexes.some((re) => re.test(sample)),
            label: `${method} ${regexes.map((r) => r.toString()).join(" || ")}`
          });
        }
      }
    }
  }

  return routes;
}

describe("portal guardrails", () => {
  it("keeps zh-HK and en i18n dictionaries 100% symmetric with non-empty translations", () => {
    const zhDict = getDict("zh");
    const enDict = getDict("en");

    const zhKeys = Object.keys(zhDict).sort();
    const enKeys = Object.keys(enDict).sort();

    expect(zhKeys.length).toBeGreaterThan(150);
    expect(zhKeys).toEqual(enKeys);

    const emptyEntries: string[] = [];
    for (const key of zhKeys) {
      const k = key as keyof typeof zhDict;
      if (!String(zhDict[k] ?? "").trim()) emptyEntries.push(`zh.${key}`);
      if (!String(enDict[k] ?? "").trim()) emptyEntries.push(`en.${key}`);
    }
    expect(emptyEntries).toEqual([]);

    // Also verify top-level bilingual exports in i18n.ts
    expect(SITE_NAMES.zh.trim().length).toBeGreaterThan(0);
    expect(SITE_NAMES.en.trim().length).toBeGreaterThan(0);
    expect(MTR3_LOCKED_WARNING.zh.trim().length).toBeGreaterThan(0);
    expect(MTR3_LOCKED_WARNING.en.trim().length).toBeGreaterThan(0);
    for (const preset of DECLINE_PRESETS) {
      expect(preset.zh.trim().length, `empty preset.zh for ${preset.id}`).toBeGreaterThan(0);
      expect(preset.en.trim().length, `empty preset.en for ${preset.id}`).toBeGreaterThan(0);
      expect(preset.bilingual.trim().length, `empty preset.bilingual for ${preset.id}`).toBeGreaterThan(0);
    }
    for (const site of SAFE_RESOURCE_SITES) {
      expect(site.tagZh.trim().length, `empty tagZh for ${site.name}`).toBeGreaterThan(0);
      expect(site.tagEn.trim().length, `empty tagEn for ${site.name}`).toBeGreaterThan(0);
    }
  });

  it("aligns every /api/* call in client/api.ts with a registered Worker route", () => {
    const apiSource = readFileSync(CLIENT_API_URL, "utf8");
    const clientCalls = extractClientApiCalls(apiSource);

    // Sanity check: every `/api/` literal inside api.ts should be captured by extractClientApiCalls
    const totalApiLiterals = [...apiSource.matchAll(/["'`]\/api\//g)].length;
    expect(clientCalls.length).toBe(totalApiLiterals);
    expect(clientCalls.length).toBeGreaterThan(50);

    const workerRoutes: WorkerRegisteredRoute[] = [
      ...extractWorkerRoutes("index.ts", readWorkerIndexSource())
    ];
    for (const file of listWorkerRouteFiles()) {
      workerRoutes.push(...extractWorkerRoutes(file, readWorkerRouteModule(file)));
    }

    const unmatched: string[] = [];
    for (const call of clientCalls) {
      const matched = workerRoutes.some((r) => r.method === call.method && r.matcher(call.samplePath));
      if (!matched) {
        unmatched.push(`${call.method} ${call.normalizedPattern} (raw: ${call.rawPath})`);
      }
    }

    expect(unmatched).toEqual([]);
  });

  it("blocks retired URLs, deprecated terminology across client code, and internal jargon in player-facing UI", () => {
    const allClientFiles = collectFilesRecursively(CLIENT_DIR_URL, [".ts", ".tsx"]);
    expect(allClientFiles.length).toBeGreaterThan(10);

    // 1) Global client-wide checks: retired domains and banned terminology (100% parity across all client files)
    const globalForbiddenRules: Array<{ name: string; regex: RegExp }> = [
      { name: "retired .workers.dev URL", regex: /\.workers\.dev\b/i },
      { name: "legacy GitHub Pages URL", regex: /justintse257\.github\.io\/JustinTse257MTR/i },
      { name: "deprecated term 端點", regex: /端點/ },
      { name: "deprecated term 僅伺服器端", regex: /僅伺服器端/ },
      { name: "deprecated heading 安全搵資源網站", regex: /安全搵資源網站/ }
    ];

    const globalViolations: string[] = [];
    for (const { relPath, url } of allClientFiles) {
      const stripped = stripJsComments(readFileSync(url, "utf8"));
      for (const rule of globalForbiddenRules) {
        if (rule.regex.test(stripped)) {
          globalViolations.push(`${relPath}: matched ${rule.name}`);
        }
      }
    }
    expect(globalViolations).toEqual([]);

    // 2) Player-facing UI files: never leak internal infra jargon (KV, Webhook, GraphQL, Cloudflare)
    const playerFacingFiles = [
      "i18n.ts",
      "App.tsx",
      "components/PublicHome.tsx",
      "components/SuggestionsView.tsx",
      "components/LauncherGuideModal.tsx",
      "components/AnnouncementBar.tsx",
      "components/ProfileSettingsModal.tsx",
      "components/VisibilityNoticeOverlay.tsx"
    ];

    const playerJargonRules: Array<{ name: string; regex: RegExp }> = [
      // Case-sensitive `\bKV\b` avoids internal code checks like `s.source === "kv"` while catching any player-facing "KV" copy
      { name: "internal jargon KV", regex: /\bKV\b/ },
      { name: "internal jargon Webhook", regex: /\bwebhook\b/i },
      { name: "internal jargon GraphQL", regex: /\bgraphql\b/i },
      { name: "internal jargon Cloudflare", regex: /\bcloudflare\b/i }
    ];

    const playerViolations: string[] = [];
    for (const relPath of playerFacingFiles) {
      const raw = readFileSync(new URL(relPath, CLIENT_DIR_URL), "utf8");
      const stripped = stripJsComments(raw);
      for (const rule of playerJargonRules) {
        if (rule.regex.test(stripped)) {
          playerViolations.push(`${relPath}: matched ${rule.name}`);
        }
      }
    }
    expect(playerViolations).toEqual([]);
  });
});
