import { describe, expect, it } from "vitest";
import * as workerIndex from "../src/worker/index";
import {
  listImportedWorkerRouteModules,
  listWorkerRouteFiles,
  readWorkerIndexSource,
  readWorkerRouteContextSource,
  readWorkerRouteModule,
  readWorkerSource
} from "./helpers/readWorkerSource";

interface ExtractedRoute {
  file: string;
  method: string;
  pattern: string;
}

function extractRoutesFromSource(file: string, source: string): ExtractedRoute[] {
  const routes: ExtractedRoute[] = [];
  const regexVarMap = new Map<string, string>();
  const lines = source.split(/\r?\n/);

  for (const line of lines) {
    // Capture `const fooMatch = path.match(/^\/api\/...$/);`
    const matchDecl = line.match(/const\s+(\w+Match)\s*=\s*path\.match\((.+)\)\s*;/);
    if (matchDecl) {
      regexVarMap.set(matchDecl[1], matchDecl[2].trim());
      continue;
    }

    // Capture combined regex alias `const modrinthVerMatch = a || b;`
    const combinedDecl = line.match(/const\s+(\w+Match)\s*=\s*(\w+Match)\s*\|\|\s*(\w+Match)/);
    if (combinedDecl) {
      const a = regexVarMap.get(combinedDecl[2]);
      const b = regexVarMap.get(combinedDecl[3]);
      if (a && b) {
        regexVarMap.set(combinedDecl[1], `${a} || ${b}`);
      }
      continue;
    }

    // Match exact path checks (single or OR-ed)
    const exactMatch = line.match(
      /^\s*if\s*\(\s*(?:\(\s*)?(path\s*===\s*"[^"]+"(?:\s*\|\|\s*path\s*===\s*"[^"]+")*)(?:\s*\))?\s*&&\s*(method\s*===\s*"[A-Z]+"|\(method\s*===\s*"[A-Z]+"(?:\s*\|\|\s*method\s*===\s*"[A-Z]+")*\))\s*\)/
    );
    if (exactMatch) {
      const paths = [...exactMatch[1].matchAll(/path\s*===\s*"([^"]+)"/g)].map((m) => m[1]);
      const methods = [...exactMatch[2].matchAll(/method\s*===\s*"([A-Z]+)"/g)].map((m) => m[1]);
      for (const p of paths) {
        for (const m of methods) {
          routes.push({ file, method: m, pattern: p });
        }
      }
      continue;
    }

    // Match regex variable route checks
    const varRouteMatch = line.match(
      /^\s*if\s*\(\s*(\w+Match)\s*&&\s*(method\s*===\s*"[A-Z]+"|\(method\s*===\s*"[A-Z]+"(?:\s*\|\|\s*method\s*===\s*"[A-Z]+")*\))\s*\)/
    );
    if (varRouteMatch) {
      const pattern = regexVarMap.get(varRouteMatch[1]);
      if (pattern) {
        const methods = [...varRouteMatch[2].matchAll(/method\s*===\s*"([A-Z]+)"/g)].map((m) => m[1]);
        for (const m of methods) {
          routes.push({ file, method: m, pattern });
        }
      }
    }
  }

  return routes;
}

describe("portal worker modular routes", () => {
  it("mounts every route module under src/worker/routes/ in index.ts without missing or duplicate imports", () => {
    const routeFiles = listWorkerRouteFiles();
    const importedModules = listImportedWorkerRouteModules();
    const indexSrc = readWorkerIndexSource();

    expect(routeFiles.length).toBeGreaterThanOrEqual(5);
    expect(importedModules.length).toBe(new Set(importedModules).size);

    const expectedImportPaths = routeFiles.map((file) => `./routes/${file.replace(/\.ts$/, "")}`);
    expect([...importedModules].sort()).toEqual([...expectedImportPaths].sort());

    // Every exported handle*Routes function in routes/*.ts must be invoked inside index.ts
    for (const file of routeFiles) {
      const src = readWorkerRouteModule(file);
      const exportedHandlers = [...src.matchAll(/export\s+async\s+function\s+(handle\w+Routes)\s*\(/g)].map(
        (m) => m[1]
      );
      expect(exportedHandlers.length).toBeGreaterThanOrEqual(1);
      for (const handlerName of exportedHandlers) {
        expect(indexSrc).toContain(`${handlerName}(`);
      }
    }
  });

  it("has zero duplicate routes across modules and covers all core API endpoints", () => {
    const routeFiles = listWorkerRouteFiles();
    const allRoutes: ExtractedRoute[] = [];

    for (const file of routeFiles) {
      allRoutes.push(...extractRoutesFromSource(file, readWorkerRouteModule(file)));
    }

    // Verify no duplicate (method, pattern) pairs across all route modules
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const route of allRoutes) {
      const key = `${route.method} ${route.pattern}`;
      const existing = seen.get(key);
      if (existing) {
        duplicates.push(`${key} (in ${existing} and ${route.file})`);
      } else {
        seen.set(key, route.file);
      }
    }
    expect(duplicates).toEqual([]);

    // Verify core endpoints across every domain are present
    const expectedKeys = [
      "POST /api/installer-report",
      "POST /api/internal/packwiz-callback",
      "GET /api/health",
      "GET /api/config",
      "GET /api/bootstrap",
      "GET /api/server-status",
      "GET /api/pack",
      "GET /api/server-info",
      "GET /api/modrinth/search",
      "GET /api/changelog",
      "GET /api/auth/me",
      "POST /api/auth/register",
      "POST /api/auth/login",
      "POST /api/auth/relay/create",
      "POST /api/auth/relay/redeem",
      "PATCH /api/auth/profile",
      "POST /api/auth/change-password",
      "POST /api/auth/forgot-password",
      "POST /api/auth/logout",
      "GET /api/suggestions",
      "POST /api/suggestions",
      "POST /api/suggestions/attachments",
      "POST /api/suggestions/upload",
      "GET /api/draft-polls",
      "GET /api/admin/audit-logs",
      "PATCH /api/admin/server-info",
      "GET /api/admin/users",
      "POST /api/admin/users",
      "PUT /api/admin/launcher-status",
      "PUT /api/admin/site-content",
      "GET /api/admin/visibility",
      "PUT /api/admin/visibility-bundle",
      "PUT /api/admin/visibility/batch",
      "GET /api/admin/suggestion-settings",
      "PUT /api/admin/descriptions",
      "POST /api/admin/generate-description",
      "POST /api/admin/descriptions/backfill-missing",
      "GET /api/admin/pending-queue",
      "PUT /api/admin/pending-queue",
      "DELETE /api/admin/pending-queue",
      "GET /api/admin/check-updates",
      "POST /api/admin/modrinth-lookup-batch",
      "POST /api/admin/modrinth-lookup",
      "GET /api/admin/scan-custom-files",
      "POST /api/admin/upload-release",
      "POST /api/admin/batch-sync",
      "GET /api/admin/trash",
      "POST /api/admin/trash/purge-expired",
      "GET /api/admin/pack-display",
      "PATCH /api/admin/pack-display/settings",
      "PUT /api/admin/pack-display/batch",
      "PUT /api/admin/pack-display/items",
      "GET /api/admin/drafts",
      "POST /api/admin/drafts/upload",
      "POST /api/admin/drafts",
      "POST /api/admin/import-external"
    ];
    for (const key of expectedKeys) {
      expect(seen.has(key), `Missing route: ${key}`).toBe(true);
    }

    // Verify expanded combined source helper works properly
    const combined = readWorkerSource();
    expect(combined.length).toBeGreaterThan(150_000);
    expect(combined).toContain("/api/internal/packwiz-callback");
    expect(combined).toContain("/api/admin/import-external");
  });

  it("enforces zero circular dependencies and preserves all public exports on worker/index.ts", () => {
    const routeContextSrc = readWorkerRouteContextSource();
    expect(routeContextSrc).not.toMatch(/from\s+["']\.\/routes\//);
    expect(routeContextSrc).not.toMatch(/from\s+["']\.\/index["']/);

    for (const file of listWorkerRouteFiles()) {
      const src = readWorkerRouteModule(file);
      expect(src).not.toMatch(/from\s+["']\.\.\/index["']/);
      expect(src).not.toMatch(/from\s+["']\.\/[^"']+["']/);
    }

    expect(typeof workerIndex.handleApiRequest).toBe("function");
    expect(typeof workerIndex.injectDynamicOriginMeta).toBe("function");
    expect(typeof workerIndex.parseMcStatusPayload).toBe("function");
    expect(typeof workerIndex.isAllowedWriteOrigin).toBe("function");
    expect(typeof workerIndex.isAllowedRelayTargetOrigin).toBe("function");
    expect(typeof workerIndex.applySecurityHeaders).toBe("function");
    expect(typeof workerIndex.default?.fetch).toBe("function");
  });
});
