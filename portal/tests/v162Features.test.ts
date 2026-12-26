import { describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";
import panelSource from "../src/client/components/AdminVisibilityPanel.tsx?raw";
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

    // Individual locked cards (macOS & Windows) keep cmd-card dark shell + title, show Locked badge, omit Copy button
    const lockedBlocks = publicHomeSource.split('className="cmd-card cmd-card-locked"').slice(1);
    expect(lockedBlocks).toHaveLength(2);

    // macOS locked block
    const macLocked = lockedBlocks[0].split(/\)\s*:\s*(?:config\.macInstallCmd\s*\?\s*)?\(/)[0];
    expect(macLocked).toContain("t.macInstallLabel");
    expect(macLocked).toContain("cmd-locked-badge");
    expect(macLocked).toContain("已鎖定");
    expect(macLocked).not.toContain("t.copy");
    expect(macLocked).not.toContain("onCopy(");
    expect(macLocked).toContain('theme="dark"');
    expect(macLocked).toContain('variant="terminal"');
    expect(macLocked).toContain("hideMessage={macNotice.hideMessage}");

    // Windows locked block
    const winLocked = lockedBlocks[1].split(/\)\s*:\s*(?:config\.winInstallCmd\s*\?\s*)?\(/)[0];
    expect(winLocked).toContain("t.winInstallLabel");
    expect(winLocked).toContain("cmd-locked-badge");
    expect(winLocked).toContain("已鎖定");
    expect(winLocked).not.toContain("t.copy");
    expect(winLocked).not.toContain("onCopy(");
    expect(winLocked).toContain('theme="dark"');
    expect(winLocked).toContain('variant="terminal"');
    expect(winLocked).toContain("hideMessage={winNotice.hideMessage}");
  });
});

describe("v1.6.2 Strict View As / Offline Read-Only Locking", () => {
  it("disables batch save, fieldsets, and every mutator when isPreviewing or isOffline is true", () => {
    expect(panelSource).toContain("const writeDisabled = isOffline || isPreviewing;");

    // Top & bottom batch save button must be disabled under writeDisabled and show read-only label in preview
    expect(panelSource).toContain("disabled={writeDisabled || dirtySections.length === 0 || batchSaving}");
    expect(panelSource).toContain("預覽中（已停用）");
    expect(panelSource).toContain("Preview (Read-Only)");

    // All four editable form zones wrapped in disabled fieldsets
    const fieldsetCount = (panelSource.match(/<fieldset className="vis-fieldset" disabled=\{writeDisabled\}>/g) || []).length;
    expect(fieldsetCount).toBe(4);

    // Every local mutator guards early on writeDisabled so dirtySections cannot change during preview/offline
    expect(panelSource).toMatch(/const patchLocal[\s\S]{0,160}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const toggleRole[\s\S]{0,120}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const addUserException[\s\S]{0,180}if \(writeDisabled \|\| !userId\) return;/);
    expect(panelSource).toMatch(/const removeUserException[\s\S]{0,180}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const updateRoleMessageField[\s\S]{0,200}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const handleResetMessages[\s\S]{0,100}if \(writeDisabled\) return;/);
    expect(panelSource).toMatch(/const handleCopyTerminalSettings[\s\S]{0,180}if \(writeDisabled\) return;/);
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
    expect(panelSource).toContain("複製設定至 Windows");
    expect(panelSource).toContain("複製設定至 macOS");
    expect(panelSource).toContain("Copy to Windows");
    expect(panelSource).toContain("Copy to macOS");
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
    expect(CURRENT_PORTAL_VERSION).toBe("v1.6.4");
    const v162 = PORTAL_CHANGELOG.find((r) => r.version === "v1.6.2");
    expect(v162).toBeDefined();
    expect(v162!.itemsZh.length).toBeGreaterThanOrEqual(3);
    expect(v162!.itemsEn.length).toBeGreaterThanOrEqual(3);
    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|turnstile|unpkg\.com|jsdelivr\.net/i);
  });
});
