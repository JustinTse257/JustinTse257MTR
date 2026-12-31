import { describe, expect, it } from "vitest";
import { AdminDashboard } from "../src/client/components/AdminDashboard";
import {
  listAdminModuleFiles,
  readAdminDashboardEntrySource,
  readAdminDashboardSource,
  readAdminModuleSource
} from "./helpers/readAdminDashboardSource";

const LOCAL_IMPORT_RE = /from\s+["'](\.[^"']+)["']/g;

function resolveAdminImport(fromFile: string, specifier: string, fileSet: Set<string>): string | null {
  let base: string | null = null;
  if (fromFile === "AdminDashboard.tsx") {
    if (!specifier.startsWith("./admin/")) return null;
    base = specifier.slice("./admin/".length);
  } else {
    if (specifier === "../AdminDashboard") return "AdminDashboard.tsx";
    if (!specifier.startsWith("./")) return null;
    base = specifier.slice("./".length);
  }
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`]) {
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

describe("portal AdminDashboard modular structure", () => {
  it("references every module under src/client/components/admin/ with zero orphan files", () => {
    const moduleFiles = listAdminModuleFiles();
    expect(moduleFiles.length).toBeGreaterThanOrEqual(8);

    const fileSet = new Set<string>(["AdminDashboard.tsx", ...moduleFiles]);
    const adjacency = new Map<string, string[]>();

    const sources = new Map<string, string>([
      ["AdminDashboard.tsx", readAdminDashboardEntrySource()],
      ...moduleFiles.map((f) => [f, readAdminModuleSource(f)] as const)
    ]);

    for (const [file, src] of sources.entries()) {
      const deps: string[] = [];
      for (const match of src.matchAll(LOCAL_IMPORT_RE)) {
        const resolved = resolveAdminImport(file, match[1], fileSet);
        if (resolved) deps.push(resolved);
      }
      adjacency.set(file, [...new Set(deps)]);
    }

    // Reachability check starting from AdminDashboard.tsx
    const visited = new Set<string>();
    const stack = ["AdminDashboard.tsx"];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const dep of adjacency.get(cur) || []) {
        if (!visited.has(dep)) stack.push(dep);
      }
    }

    const orphans = moduleFiles.filter((f) => !visited.has(f));
    expect(orphans).toEqual([]);
  });

  it("enforces zero circular dependencies across AdminDashboard.tsx and components/admin/*", () => {
    const moduleFiles = listAdminModuleFiles();
    const fileSet = new Set<string>(["AdminDashboard.tsx", ...moduleFiles]);
    const adjacency = new Map<string, string[]>();

    const sources = new Map<string, string>([
      ["AdminDashboard.tsx", readAdminDashboardEntrySource()],
      ...moduleFiles.map((f) => [f, readAdminModuleSource(f)] as const)
    ]);

    for (const [file, src] of sources.entries()) {
      // No submodule may import back from ../AdminDashboard
      if (file !== "AdminDashboard.tsx") {
        expect(src, `${file} must not import AdminDashboard`).not.toMatch(/from\s+["']\.\.\/AdminDashboard["']/);
      }
      const deps: string[] = [];
      for (const match of src.matchAll(LOCAL_IMPORT_RE)) {
        const resolved = resolveAdminImport(file, match[1], fileSet);
        if (resolved) deps.push(resolved);
      }
      adjacency.set(file, [...new Set(deps)]);
    }

    // Standard 3-color DFS cycle detection (0=unvisited, 1=visiting, 2=done)
    const color = new Map<string, number>();
    const cycles: string[] = [];

    function dfs(node: string, trail: string[]): void {
      color.set(node, 1);
      for (const next of adjacency.get(node) || []) {
        const state = color.get(next) || 0;
        if (state === 1) {
          const idx = trail.indexOf(next);
          cycles.push([...trail.slice(idx), next].join(" -> "));
        } else if (state === 0) {
          dfs(next, [...trail, next]);
        }
      }
      color.set(node, 2);
    }

    for (const node of fileSet) {
      if ((color.get(node) || 0) === 0) {
        dfs(node, [node]);
      }
    }

    expect(cycles).toEqual([]);
  });

  it("preserves the named AdminDashboard export and combined source helper", () => {
    expect(typeof AdminDashboard).toBe("function");
    const entry = readAdminDashboardEntrySource();
    expect(entry).toContain("export function AdminDashboard(");

    const combined = readAdminDashboardSource();
    expect(combined.length).toBeGreaterThan(200_000);
    expect(combined).toContain("add-tablist");
    expect(combined).toContain("isServerInfoDirty");
  });

  it("places Auto-Fill Missing Descriptions in PackItemsManagementPanel alongside Auto-Infer Categories and keeps AdminPackToolsPanel to two scan buttons", () => {
    const toolsSrc = readAdminModuleSource("AdminPackToolsPanel.tsx");
    const panelBody = toolsSrc.slice(toolsSrc.indexOf("export function AdminPackToolsPanel("));
    expect(panelBody).toContain("t.checkUpdatesBtn");
    expect(panelBody).toContain("t.scanCustomFilesBtn");
    expect(panelBody).not.toContain("一鍵補齊缺少簡介");
    expect(panelBody).not.toContain("handleBackfillMissingDescriptions");
    expect(panelBody).not.toContain("SparklesIcon");
    expect(panelBody).not.toContain("backfillLabel");

    const dashboardEntry = readAdminDashboardEntrySource();
    expect(dashboardEntry).toContain("onBackfillMissingDescriptions=");
    expect(dashboardEntry).toContain("onStopBackfill={packToolsState.handleStopBackfill}");
  });
});
