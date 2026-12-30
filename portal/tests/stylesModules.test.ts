import { describe, expect, it } from "vitest";
import { listImportedStyleFiles, listStyleModuleFiles, readPortalCss } from "./helpers/readPortalCss";

describe("portal styles.css modular imports", () => {
  it("imports every CSS module under src/client/styles/ in styles.css without missing or duplicate entries", () => {
    const moduleFiles = listStyleModuleFiles();
    const importedPaths = listImportedStyleFiles();

    expect(moduleFiles.length).toBeGreaterThanOrEqual(6);
    expect(importedPaths.length).toBe(new Set(importedPaths).size);

    const expectedPaths = moduleFiles.map((file) => `./styles/${file}`);
    expect([...importedPaths].sort()).toEqual([...expectedPaths].sort());

    const expandedCss = readPortalCss();
    expect(expandedCss).toContain("scrollbar-gutter: stable;");
    expect(expandedCss.length).toBeGreaterThan(100_000);
  });
});
