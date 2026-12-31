import { describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const panelSource = readAdminVisibilitySource();
import overlaySource from "../src/client/components/VisibilityNoticeOverlay.tsx?raw";
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";

describe("v1.6.2 Dark Frosted Terminal Lock Cards", () => {
  it("supports dark theme and compact terminal skeleton inside VisibilityNoticeOverlay while keeping blank hideMessage mode", () => {
    expect(overlaySource).toContain('theme?: "light" | "dark"');
    expect(overlaySource).toContain('"terminal"');
    expect(overlaySource).toContain("vis-lock-shell-dark");
    expect(overlaySource).toContain("vis-glass-card-dark");
    expect(overlaySource).toContain("vis-skel-terminal");
    expect(overlaySource).toContain("vis-glass-card-blank");
    // Decorative skeleton must remain hidden from assistive tech & non-interactive
    expect(overlaySource).toContain('aria-hidden="true"');
    expect(overlaySource).toContain("inert");
  });

  it("keeps dark .cmd-card container & OS header bar when locked, replaces Copy button with Locked badge, and styles merged lock card dark", () => {
    // Merged card uses dark container + dark commands overlay
    expect(publicHomeSource).toContain('className="cmd-card-locked-merged"');
    expect(publicHomeSource).toMatch(
      /cmd-card-locked-merged[\s\S]{0,220}theme="dark"[\s\S]{0,320}variant="commands"/
    );

    // Unified OS-driven locked card keeps cmd-card dark shell + OS title, shows Locked badge, omits Copy button
    const lockedBlocks = publicHomeSource.split('className="cmd-card cmd-card-locked"').slice(1);
    expect(lockedBlocks.length).toBeGreaterThanOrEqual(1);

    const lockedTpl = lockedBlocks[0].split("if (!o.cmd)")[0];
    expect(lockedTpl).toContain("o.label");
    expect(lockedTpl).toContain("cmd-locked-badge");
    expect(lockedTpl).toContain("已鎖定");
    expect(lockedTpl).not.toContain("t.copy");
    expect(lockedTpl).not.toContain("onCopy(");
    expect(publicHomeSource).toContain("t.macInstallLabel");
    expect(publicHomeSource).toContain("t.winInstallLabel");
    expect(publicHomeSource).toContain("t.linuxInstallLabel");
    expect(lockedTpl).toContain('theme="dark"');
    expect(lockedTpl).toContain('variant="terminal"');
    expect(lockedTpl).toContain("hideMessage={o.notice.hideMessage}");

      });
});

describe("v1.6.2 Strict View As / Offline Read-Only Locking", () => {
  it("disables batch save, fieldsets, and every mutator when isPreviewing or isOffline is true", () => {
    expect(panelSource).toContain("const writeDisabled = isOffline || isPreviewing;");

    // Sticky bundle save button must be disabled under writeDisabled and show read-only label in preview
    expect(panelSource).toContain("disabled={writeDisabled || totalSectionsBundleDirty === 0 || bundleSaving}");
    expect(panelSource).toContain("預覽中（已停用）");
    expect(panelSource).toContain("Preview (Read-Only)");

    // All four editable form zones wrapped in disabled fieldsets
    const fieldsetCount = (panelSource.match(/<fieldset className="vis-fieldset" disabled=\{writeDisabled\}>/g) || []).length;
    expect(fieldsetCount).toBeGreaterThanOrEqual(4);

    // Every local mutator guards early on writeDisabled so dirtySections cannot change during preview/offline
    expect(panelSource).toMatch(/const patchLocal[\s\S]{0,160}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const toggleRole[\s\S]{0,120}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const addUserException[\s\S]{0,180}if \(writeDisabled \|\| !userId\) return;/);
    expect(panelSource).toMatch(/const removeUserException[\s\S]{0,180}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const updateRoleMessageField[\s\S]{0,200}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const handleResetMessages[\s\S]{0,100}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const handleCopyTerminalSettings[\s\S]{0,300}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const patchPackItemLocal[\s\S]{0,180}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const addCategory[\s\S]{0,60}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const renameCategory[\s\S]{0,120}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const moveCategoryOrder[\s\S]{0,80}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const removeCategory[\s\S]{0,60}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const moveItemOrder[\s\S]{0,100}if \(writeDisabled\) return;/);
  });
});

describe("v1.6.2 Copy Terminal Settings to Other OS & Compliance", () => {
  it("provides one-click Copy to Windows / Copy to macOS copying all mask fields and marking target unsaved", () => {
    expect(panelSource).toContain("複製設定至 ${osNames[k]}");
    expect(panelSource).toContain("一鍵複製至其餘兩個系統");
    expect(panelSource).toContain("Copy to ${osNames[k]}");
    expect(panelSource).toContain("Copy to the other two OSes");
    expect(panelSource).toContain("handleCopyTerminalSettings");

    const fnStart = panelSource.indexOf("const handleCopyTerminalSettings");
    const fnBody = panelSource.slice(fnStart, fnStart + 1700);
    expect(fnBody).toContain("enabled: src.enabled");
    expect(fnBody).toContain("displayMode: src.displayMode");
    expect(fnBody).toContain("hideMessage: Boolean(src.hideMessage)");
    expect(fnBody).toContain("allowedRoles: [...(src.allowedRoles || [])]");
    expect(fnBody).toContain("allowUserIds: [...(src.allowUserIds || [])]");
    expect(fnBody).toContain("denyUserIds: [...(src.denyUserIds || [])]");
    expect(fnBody).toContain("messageZh: src.messageZh");
    expect(fnBody).toContain("messageEn: src.messageEn");
    expect(fnBody).toContain("roleMessages: clonedRoleMessages");
    expect(fnBody).toContain("未儲存");
  });

  it("bumps changelog to v1.6.2 and stays zero-CDN / zero-Google-Fonts / zero-Turnstile", () => {
    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(PORTAL_CHANGELOG[0].version).toBe(CURRENT_PORTAL_VERSION);
    const v162 = PORTAL_CHANGELOG.find((r) => r.version === "v1.6.2");
    expect(v162).toBeDefined();
    expect(v162!.itemsZh.length).toBeGreaterThanOrEqual(3);
    expect(v162!.itemsEn.length).toBeGreaterThanOrEqual(3);
    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|turnstile|unpkg\.com|jsdelivr\.net/i);
  });
});
