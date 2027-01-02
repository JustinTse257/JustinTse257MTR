import { describe, expect, it } from "vitest";
import { listStyleModuleFiles, readPortalCss } from "./helpers/readPortalCss";

const fsModId = "node:fs";
const { readFileSync } = (await import(/* @vite-ignore */ fsModId)) as {
  readFileSync: (p: URL | string, enc: string) => string;
};

const stylesSource = readPortalCss();

describe("v1.8.3 Spacing Audit, Smooth Press/Release Motion & Touch Sticky-Hover Guardrails", () => {
  it("gives .launcher-entry-card, .pack-filter-panel, and .compact-changelog-list explicit >= 8px vertical spacing", () => {
    expect(stylesSource).toMatch(/\.launcher-entry-card\s*\{[^}]*margin-top:\s*0\.95rem;/);
    expect(stylesSource).toMatch(/\.pack-filter-panel\s*\{[^}]*margin-bottom:\s*0\.85rem;/);
    expect(stylesSource).toMatch(/\.compact-changelog-list\s*\{[^}]*gap:\s*0\.55rem;/);
    expect(stylesSource).toMatch(/\.launcher-acc-list\s*\{[^}]*gap:\s*0\.55rem;/);
  });

  it("wraps 100% of :hover selectors across all style modules inside @media (hover: hover) and (pointer: fine)", () => {
    const unguardedHovers: string[] = [];

    for (const file of listStyleModuleFiles()) {
      const css = readFileSync(new URL(`../src/client/styles/${file}`, import.meta.url), "utf8");
      const lines = css.split("\n");
      let depth = 0;
      let inHoverMedia = false;
      let hoverMediaDepth = -1;
      let selectorBuf = "";

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (trimmed.startsWith("/*")) continue;
        if (trimmed.includes("@media (hover: hover) and (pointer: fine)")) {
          inHoverMedia = true;
          hoverMediaDepth = depth;
        }
        if (line.includes("{")) {
          const sel = `${selectorBuf} ${line.split("{")[0]}`.trim();
          if (sel.includes(":hover") && !inHoverMedia) {
            unguardedHovers.push(`${file}:${i + 1} -> ${sel}`);
          }
          selectorBuf = "";
        } else if (!line.includes("}") && !line.includes(";")) {
          selectorBuf += ` ${trimmed}`;
        } else {
          selectorBuf = "";
        }
        for (const ch of line) {
          if (ch === "{") depth++;
          if (ch === "}") {
            depth--;
            if (inHoverMedia && depth === hoverMediaDepth) {
              inHoverMedia = false;
              hoverMediaDepth = -1;
            }
          }
        }
      }
    }

    expect(unguardedHovers).toEqual([]);
  });

  it("never declares transition inside :active blocks, omits press-scale transform animations, and keeps touch press feedback", () => {
    const activeTransitions: string[] = [];

    for (const file of listStyleModuleFiles()) {
      const css = readFileSync(new URL(`../src/client/styles/${file}`, import.meta.url), "utf8");
      const lines = css.split("\n");
      let depth = 0;
      let inActiveRule = false;
      let activeDepth = -1;
      let selectorBuf = "";

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (trimmed.startsWith("/*")) continue;
        if (line.includes("{")) {
          const sel = `${selectorBuf} ${line.split("{")[0]}`.trim();
          if (sel.includes(":active")) {
            inActiveRule = true;
            activeDepth = depth;
          }
          selectorBuf = "";
        } else if (!line.includes("}") && !line.includes(";")) {
          selectorBuf += ` ${trimmed}`;
        } else {
          selectorBuf = "";
        }
        if (inActiveRule && /\btransition(?:-property|-duration)?\s*:/.test(line)) {
          activeTransitions.push(`${file}:${i + 1} -> ${trimmed}`);
        }
        for (const ch of line) {
          if (ch === "{") depth++;
          if (ch === "}") {
            depth--;
            if (inActiveRule && depth === activeDepth) {
              inActiveRule = false;
              activeDepth = -1;
            }
          }
        }
      }
    }

    expect(activeTransitions).toEqual([]);
    expect(stylesSource).not.toContain("scale(0.97)");
    expect(stylesSource).not.toContain("transform 140ms cubic-bezier(0.2, 0.8, 0.2, 1)");
    expect(stylesSource).toContain("filter: brightness(0.92);");
    expect(stylesSource).toContain("background-color: #e2ecf7;");
    expect(stylesSource).toContain("background-color: rgba(255, 255, 255, 0.14);");
    expect(stylesSource).toMatch(/\.nav-btn:not\(\.active\):hover/);
  });

  it("allows text selection on summary titles while preserving user-select: none on decorative & drag-handle elements", () => {
    expect(stylesSource).not.toMatch(/\.install-help-summary\s*\{[^}]*user-select:\s*none/);
    expect(stylesSource).not.toMatch(/\.faq-summary\s*\{[^}]*user-select:\s*none/);
    expect(stylesSource).not.toMatch(/\.dismissed-summary\s*\{[^}]*user-select:\s*none/);
    expect(stylesSource).not.toMatch(/\.vis-accordion-summary[^{]*\{[^}]*user-select:\s*none/);
    expect(stylesSource).toMatch(/\.brand-logo\s*\{[^}]*user-select:\s*none/);
    expect(stylesSource).toMatch(/\.initials-avatar\s*\{[^}]*user-select:\s*none/);
    expect(stylesSource).toMatch(/\.vis-skel-backdrop\s*\{[^}]*user-select:\s*none/);
    expect(stylesSource).toMatch(/\.footer-sep\s*\{[^}]*user-select:\s*none/);
    expect(stylesSource).toMatch(/\.vis-drag-handle\s*\{[^}]*user-select:\s*none/);
    expect(stylesSource).toMatch(/\.avatar-crop-canvas\s*\{[^}]*user-select:\s*none/);
  });
});
