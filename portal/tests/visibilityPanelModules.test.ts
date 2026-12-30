import { describe, expect, it } from "vitest";
import {
  AdminVisibilityPanel,
  buildVisibilitySummary,
  inferCategoryForPackItem,
  normalizeHighlightForDirtyCheck,
  serializePackItemComparable
} from "../src/client/components/AdminVisibilityPanel";
import {
  listVisibilityModuleFiles,
  readAdminVisibilityEntrySource,
  readAdminVisibilitySource,
  readVisibilityModuleSource
} from "./helpers/readAdminVisibilitySource";

const LOCAL_IMPORT_RE = /from\s+["'](\.[^"']+)["']/g;

function resolveVisibilityImport(fromFile: string, specifier: string, fileSet: Set<string>): string | null {
  let base: string | null = null;
  if (fromFile === "AdminVisibilityPanel.tsx") {
    if (!specifier.startsWith("./visibility/")) return null;
    base = specifier.slice("./visibility/".length);
  } else {
    if (specifier === "../AdminVisibilityPanel") return "AdminVisibilityPanel.tsx";
    if (!specifier.startsWith("./")) return null;
    base = specifier.slice("./".length);
  }
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`]) {
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

describe("portal AdminVisibilityPanel modular structure", () => {
  it("references every module under src/client/components/visibility/ with zero orphan files", () => {
    const moduleFiles = listVisibilityModuleFiles();
    expect(moduleFiles.length).toBeGreaterThanOrEqual(8);

    const fileSet = new Set<string>(["AdminVisibilityPanel.tsx", ...moduleFiles]);
    const adjacency = new Map<string, string[]>();

    const sources = new Map<string, string>([
      ["AdminVisibilityPanel.tsx", readAdminVisibilityEntrySource()],
      ...moduleFiles.map((f) => [f, readVisibilityModuleSource(f)] as const)
    ]);

    for (const [file, src] of sources.entries()) {
      const deps: string[] = [];
      for (const match of src.matchAll(LOCAL_IMPORT_RE)) {
        const resolved = resolveVisibilityImport(file, match[1], fileSet);
        if (resolved) deps.push(resolved);
      }
      adjacency.set(file, [...new Set(deps)]);
    }

    // Reachability check starting from AdminVisibilityPanel.tsx
    const visited = new Set<string>();
    const stack = ["AdminVisibilityPanel.tsx"];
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

  it("enforces zero circular dependencies across AdminVisibilityPanel.tsx and components/visibility/*", () => {
    const moduleFiles = listVisibilityModuleFiles();
    const fileSet = new Set<string>(["AdminVisibilityPanel.tsx", ...moduleFiles]);
    const adjacency = new Map<string, string[]>();

    const sources = new Map<string, string>([
      ["AdminVisibilityPanel.tsx", readAdminVisibilityEntrySource()],
      ...moduleFiles.map((f) => [f, readVisibilityModuleSource(f)] as const)
    ]);

    for (const [file, src] of sources.entries()) {
      if (file !== "AdminVisibilityPanel.tsx") {
        expect(src, `${file} must not import AdminVisibilityPanel`).not.toMatch(
          /from\s+["']\.\.\/AdminVisibilityPanel["']/
        );
      }
      const deps: string[] = [];
      for (const match of src.matchAll(LOCAL_IMPORT_RE)) {
        const resolved = resolveVisibilityImport(file, match[1], fileSet);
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

  it("preserves named AdminVisibilityPanel and helper exports plus combined source helper", () => {
    expect(typeof AdminVisibilityPanel).toBe("function");
    expect(typeof buildVisibilitySummary).toBe("function");
    expect(typeof inferCategoryForPackItem).toBe("function");
    expect(typeof normalizeHighlightForDirtyCheck).toBe("function");
    expect(typeof serializePackItemComparable).toBe("function");

    const entry = readAdminVisibilityEntrySource();
    expect(entry).toContain("export function AdminVisibilityPanel(");

    const combined = readAdminVisibilitySource();
    expect(combined.length).toBeGreaterThan(150_000);
    expect(combined).toContain("RoleMessageTabs");
    expect(combined).toContain("onDirtyChange");
  });
});
