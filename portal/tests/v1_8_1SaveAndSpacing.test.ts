import { describe, expect, it } from "vitest";
import adminSiteContentSource from "../src/client/components/AdminSiteContentPanel.tsx?raw";
import adminLauncherStatusSource from "../src/client/components/admin/AdminLauncherStatusCard.tsx?raw";
import { readAdminVisibilitySource } from "./helpers/readAdminVisibilitySource";
const adminVisibilitySource = readAdminVisibilitySource();
import appSource from "../src/client/App.tsx?raw";
import publicHomeSource from "../src/client/components/PublicHome.tsx?raw";
import { handleApiRequest } from "../src/worker/index";
import { getPackDisplaySettings } from "../src/worker/visibility";
import type { Env } from "../src/worker/types";

import { readAdminDashboardSource } from "./helpers/readAdminDashboardSource";
import { readPortalCss } from "./helpers/readPortalCss";

const adminDashboardSource = readAdminDashboardSource();
const stylesSource = readPortalCss();

class MemoryKV {
  private map = new Map<string, string>();
  async get(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  async put(key: string, value: string) {
    this.map.set(key, value);
  }
  async delete(key: string) {
    this.map.delete(key);
  }
  async list(opts?: { prefix?: string }) {
    const prefix = opts?.prefix || "";
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
    return { keys, list_complete: true, cursor: "" };
  }
}

function makeEnv(): Env {
  return {
    PORTAL_KV: new MemoryKV() as unknown as KVNamespace,
    SESSION_SECRET: "v181-test-secret-0123456789abcdef",
    ADMIN_PASSWORD: "owner-password-123",
    GITHUB_OWNER: "JustinTse257",
    GITHUB_REPO: "JustinTse257MTR",
    GITHUB_BRANCH: "main",
    GITHUB_TOKEN: "ghp_mock_v181_token"
  };
}

describe("v1.8.1 Save Buttons, Dirty State Sync, Dropdown Overflow, Alignment & Changelog Dedup", () => {
  it("binds standalone save buttons on every editable card in AdminVisibilityPanel and AdminSiteContentPanel", () => {
    // 1. Triple-OS merge lock card
    expect(adminVisibilitySource).toContain("onClick={() => void handleSaveTerminalMerge()}");
    expect(adminVisibilitySource).toContain("disabled={writeDisabled || savingTerminalMerge || !isTerminalMergeDirty}");
    expect(adminVisibilitySource).toContain("儲存合併設定");
    expect(adminVisibilitySource).toContain("Save Merge Settings");

    // 2. Suggestion board interaction rules card
    expect(adminVisibilitySource).toContain("onClick={() => void handleSaveSuggestionSettings()}");
    expect(adminVisibilitySource).toContain("disabled={writeDisabled || savingSugSettings || !isSugSettingsDirty}");
    expect(adminVisibilitySource).toContain("儲存建議板規則");
    expect(adminVisibilitySource).toContain("Save Board Rules");

    // 3. Per-section visibility cards
    expect(adminVisibilitySource).toContain("onClick={() => void handleSaveSection(item)}");
    expect(adminVisibilitySource).toContain("disabled={writeDisabled || savingKey === item.section || !isDirty}");
    expect(adminVisibilitySource).toContain("儲存此版塊");
    expect(adminVisibilitySource).toContain("Save Section");

    // 4. Per-item visibility cards & display batch save
    expect(adminVisibilitySource).toContain("onClick={() => void handleSavePackItem(entry)}");
    expect(adminVisibilitySource).toContain("totalDisplayDirtyCount = dirtyPackItems.length + (isDisplaySettingsDirty ? 1 : 0)");
    expect(adminVisibilitySource).toContain("disabled={savingDisplaySettings || writeDisabled || totalDisplayDirtyCount === 0}");

    // 5. Batch bundle save covers sections + merge + suggestionBoard and updates from server packDisplaySettings
    expect(adminVisibilitySource).toContain(
      "dirtySections.length + (isTerminalMergeDirty ? 1 : 0) + (isSugSettingsDirty ? 1 : 0)"
    );
    expect(adminVisibilitySource).toContain("const pd = res.packDisplaySettings;");

    // 6. Site content panel & launcher status cards track dirty state accurately
    expect(adminSiteContentSource).toContain("isSiteContentDirty");
    expect(adminSiteContentSource).toContain("setSavedContentSnap(serializeSiteContent(payload))");
    expect(adminSiteContentSource).toContain("disabled={writeLocked || savingContent || !isSiteContentDirty}");
    expect(adminLauncherStatusSource).toContain("dirtyLauncherIds.length > 0 ? \"vis-admin-card-dirty\" : \"\"");

    // 7. Server connection card guards preview & clean state
    expect(adminDashboardSource).toContain("disabled={srvSaving || !isOnline || isPreviewing || !isServerInfoDirty}");
  });

  it("persists mergeInstallTerminalLocks via PUT /api/admin/visibility-bundle and returns packDisplaySettings", async () => {
    const env = makeEnv();
    const loginRes = await handleApiRequest(
      new Request("https://portal.example/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.0.1" },
        body: JSON.stringify({ displayName: "Admin", password: env.ADMIN_PASSWORD })
      }),
      env
    );
    expect(loginRes.status).toBe(200);
    const cookie = (loginRes.headers.get("Set-Cookie") || "").split(";")[0];

    const res = await handleApiRequest(
      new Request("https://portal.example/api/admin/visibility-bundle", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie
        },
        body: JSON.stringify({
          packDisplay: {
            settings: {
              mergeInstallTerminalLocks: true,
              mergedInstallTerminalMessageZh: "合併測試提示",
              mergedInstallTerminalMessageEn: "Merged test notice",
              mergeInstallTerminalRoles: ["guest", "pending"],
              mergedInstallTerminalHideMessage: false,
              mergedInstallTerminalShowAuthButtons: true
            }
          }
        })
      }),
      env
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      changed: boolean;
      packDisplaySettings?: {
        mergeInstallTerminalLocks: boolean;
        mergedInstallTerminalMessageZh: string;
        mergedInstallTerminalMessageEn: string;
        mergeInstallTerminalRoles: string[];
        mergedInstallTerminalShowAuthButtons: boolean;
      };
    };
    expect(json.ok).toBe(true);
    expect(json.changed).toBe(true);
    expect(json.packDisplaySettings).toMatchObject({
      mergeInstallTerminalLocks: true,
      mergedInstallTerminalMessageZh: "合併測試提示",
      mergedInstallTerminalMessageEn: "Merged test notice",
      mergeInstallTerminalRoles: ["guest", "pending"],
      mergedInstallTerminalShowAuthButtons: true
    });

    // Confirm KV persisted the updated settings directly
    const persisted = await getPackDisplaySettings(env.PORTAL_KV);
    expect(persisted.mergeInstallTerminalLocks).toBe(true);
    expect(persisted.mergedInstallTerminalMessageZh).toBe("合併測試提示");
    expect(persisted.mergedInstallTerminalMessageEn).toBe("Merged test notice");
    expect(persisted.mergeInstallTerminalRoles).toEqual(["guest", "pending"]);
    expect(persisted.mergedInstallTerminalShowAuthButtons).toBe(true);
  });

  it("enforces scrollable account dropdown, tightened View As scroll, aligned MC ID banner, custom select chevron & site-content spacing", () => {
    expect(stylesSource).toMatch(
      /\.account-dropdown\s*\{[\s\S]*max-height:\s*calc\(100dvh - 76px\);[\s\S]*overflow-y:\s*auto;[\s\S]*overscroll-behavior:\s*contain;/
    );
    expect(stylesSource).toMatch(/\.view-as-member-scroll\s*\{[\s\S]*max-height:\s*8\.5rem;/);
    expect(stylesSource).toMatch(
      /\.mcid-prompt-inner\s*\{[\s\S]*max-width:\s*1168px;[\s\S]*width:\s*calc\(100% - 2rem\);[\s\S]*padding:\s*0\.48rem 0;/
    );
    expect(appSource).not.toContain('className="container mcid-prompt-inner"');
    expect(appSource).toContain('className="mcid-prompt-inner"');
    expect(stylesSource).toMatch(
      /select\.input\s*\{[\s\S]*appearance:\s*none;[\s\S]*background-position:\s*right 0\.65rem center;[\s\S]*padding-right:\s*2\.1rem;/
    );
    expect(stylesSource).toContain(".site-content-block");
    expect(stylesSource).toContain(".site-content-row");
    expect(stylesSource).toContain(".launcher-status-admin-row > div");
  });

  it("deduplicates short changelog previews and compact expanded body text", () => {
    expect(publicHomeSource).toContain("const isShortDuplicate =");
    expect(publicHomeSource).toContain("const previewText = isShortDuplicate ? \"\" : rawPreview;");
    expect(publicHomeSource).toMatch(/detailsList && detailsList\.length > 0 \? \(\s*<ul className="changelog-modal-bullets">/);
  });
});
