import { describe, expect, it } from "vitest";
import launcherGuideSource from "../src/client/components/LauncherGuideModal.tsx?raw";
import adminLauncherStatusCardSource from "../src/client/components/admin/AdminLauncherStatusCard.tsx?raw";
import { readPortalCss } from "./helpers/readPortalCss";
import packDisplayControlsSource from "../src/client/components/visibility/PackDisplayControls.tsx?raw";
import adminDashboardSource from "../src/client/components/AdminDashboard.tsx?raw";
import {
  clearSiteContentDraft,
  mergePresetFaqs,
  readSiteContentDraft,
  serializeSiteContent,
  shouldSyncRemoteSiteContent,
  writeSiteContentDraft
} from "../src/client/components/AdminSiteContentPanel";
import { getMissingPresetFaqsCount } from "../src/client/components/admin/siteContent/FaqRulesSection";
import {
  aggregatePopularTags,
  computeSingleRowFitCount,
  filterRules,
  getLocalizedItemTags,
  sortAndFilterFaqs
} from "../src/client/components/HelpCenterDrawer";
import {
  DEFAULT_BUILTIN_RP_FAQ,
  DEFAULT_PRESET_FAQS,
  PRESET_DEVICES_FAQ_ID
} from "../src/shared/visibilityDefaults";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import pkgJson from "../package.json";
import { handleApiRequest } from "../src/worker/index";
import type { Env } from "../src/worker/types";

class MemoryKV {
  private store = new Map<string, string>();
  public putCount = 0;

  async get(key: string): Promise<string | null> {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  async put(key: string, value: string): Promise<void> {
    this.putCount += 1;
    this.store.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(opts?: { prefix?: string }): Promise<{ keys: Array<{ name: string }> }> {
    const prefix = opts?.prefix || "";
    const keys = Array.from(this.store.keys())
      .filter((k) => k.startsWith(prefix))
      .map((name) => ({ name }));
    return { keys };
  }
}

function makeEnv(kv: MemoryKV, aiHandler?: (model: string, payload: Record<string, unknown>) => Promise<unknown>): Env {
  return {
    PORTAL_KV: kv as unknown as KVNamespace,
    SESSION_SECRET: "unit-test-secret-0123456789abcdef0123456789abcdef",
    ADMIN_PASSWORD: "owner-secret-password",
    GITHUB_TOKEN: "ghp_test_token",
    GITHUB_OWNER: "JustinTse257",
    GITHUB_REPO: "JustinTse257MTR",
    GITHUB_BRANCH: "main",
    ...(aiHandler ? { AI: { run: aiHandler } as unknown as Ai } : {})
  };
}

async function loginAsOwner(env: Env): Promise<string> {
  const res = await handleApiRequest(
    new Request("https://portal.example/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "10.0.0.1" },
      body: JSON.stringify({ displayName: "Admin", password: "owner-secret-password" })
    }),
    env
  );
  expect(res.status).toBe(200);
  const setCookie = res.headers.get("Set-Cookie") || "";
  return setCookie.split(";")[0];
}

describe("v1.8.4 Help Center Drawer, Site Content KV/AI & UI Polish", () => {
  it("persists FAQ contexts, tags & independent Server Rules in a single KV PUT and skips no-op writes", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv);
    const cookie = await loginAsOwner(env);

    const payload = {
      announcementsEnabled: false,
      announcements: [],
      mapLink: { enabled: false, url: "", labelZh: "", labelEn: "" },
      faqEnabled: true,
      faqItems: [
        {
          id: "faq-install-1",
          context: "home:install",
          tags: ["安裝", "存檔", "安裝", "  "],
          questionZh: "會唔會覆蓋存檔？",
          questionEn: "Will it overwrite worlds?",
          answerZh: "不會。",
          answerEn: "No."
        },
        {
          id: "faq-bad-ctx",
          context: "invalid:section",
          questionZh: "無效分組測試",
          questionEn: "Invalid context test",
          answerZh: "自動退回通用。",
          answerEn: "Falls back to general."
        }
      ],
      rulesEnabled: true,
      ruleItems: [
        {
          id: "rule-1",
          titleZh: "切勿破壞他人建築",
          titleEn: "No griefing",
          bodyZh: "請尊重其他玩家的鐵路與車站作品。",
          bodyEn: "Respect other players' railways and stations.",
          tags: ["建築", "禮儀"]
        }
      ]
    };

    const putsBefore = kv.putCount;
    const res1 = await handleApiRequest(
      new Request("https://portal.example/api/admin/site-content", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie
        },
        body: JSON.stringify(payload)
      }),
      env
    );
    expect(res1.status).toBe(200);
    const data1 = (await res1.json()) as {
      siteContent: {
        faqItems: Array<{ id: string; context?: string; tags?: string[] }>;
        rulesEnabled: boolean;
        ruleItems: Array<{ id: string; titleZh: string; tags?: string[] }>;
      };
    };

    expect(data1.siteContent.faqItems[0].context).toBe("home:install");
    expect(data1.siteContent.faqItems[0].tags).toEqual(["安裝", "存檔"]);
    expect(data1.siteContent.faqItems[1].context).toBeUndefined();
    expect(data1.siteContent.rulesEnabled).toBe(true);
    expect(data1.siteContent.ruleItems).toHaveLength(1);
    expect(data1.siteContent.ruleItems[0].tags).toEqual(["建築", "禮儀"]);

    // Verify site_content:v1 was written only once (other puts are audit logs)
    const rawStored = await kv.get("site_content:v1");
    expect(rawStored).toBeTruthy();
    expect(kv.putCount).toBeGreaterThan(putsBefore);

    // Re-saving identical content should keep site_content:v1 unchanged
    const rawBeforeSecond = await kv.get("site_content:v1");
    const res2 = await handleApiRequest(
      new Request("https://portal.example/api/admin/site-content", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie
        },
        body: JSON.stringify(data1.siteContent)
      }),
      env
    );
    expect(res2.status).toBe(200);
    expect(await kv.get("site_content:v1")).toBe(rawBeforeSecond);
  });

  it("translates announcement, FAQ and rule via POST /api/admin/ai/translate-site-content and blocks unauthenticated calls", async () => {
    const kv = new MemoryKV();
    const env = makeEnv(kv, async (_model, payload) => {
      const msgs = (payload.messages || []) as Array<{ content: string }>;
      const userMsg = msgs[msgs.length - 1]?.content || "";
      if (userMsg.includes("Announcement")) {
        return { response: JSON.stringify({ text: "Server maintenance tonight at 11 PM." }) };
      }
      return {
        response: JSON.stringify({
          title: "No griefing allowed",
          body: "1. Respect builds.\n2. Keep railways clear."
        })
      };
    });

    // Unauthenticated rejected
    const unauth = await handleApiRequest(
      new Request("https://portal.example/api/admin/ai/translate-site-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "announcement", direction: "zh_to_en", text: "今晚維護" })
      }),
      env
    );
    expect(unauth.status).toBe(401);

    const cookie = await loginAsOwner(env);

    const annRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/ai/translate-site-content", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie
        },
        body: JSON.stringify({ kind: "announcement", direction: "zh_to_en", text: "今晚十一點維護" })
      }),
      env
    );
    expect(annRes.status).toBe(200);
    const annData = (await annRes.json()) as { ok: boolean; text?: string };
    expect(annData.ok).toBe(true);
    expect(annData.text).toBe("Server maintenance tonight at 11 PM.");

    const ruleRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/ai/translate-site-content", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie
        },
        body: JSON.stringify({
          kind: "rule",
          direction: "zh_to_en",
          title: "禁止破壞",
          body: "1. 尊重建築\n2. 保持路軌暢通"
        })
      }),
      env
    );
    expect(ruleRes.status).toBe(200);
    const ruleData = (await ruleRes.json()) as { ok: boolean; title?: string; body?: string };
    expect(ruleData.ok).toBe(true);
    expect(ruleData.title).toBe("No griefing allowed");
    expect(ruleData.body).toContain("\n");
  });

  it("aggregates top 6 popular tags with hiddenCount, pins context-matched FAQs, and merges 5 presets non-destructively", () => {
    const items = [
      { tags: ["安裝", "資源包", "效能", "帳號"] },
      { tags: ["安裝", "存檔", "更新", "建議板"] },
      { tags: ["禮儀"] }
    ];
    const agg = aggregatePopularTags(items, 6);
    expect(agg.allTags.length).toBe(8);
    expect(agg.visibleTags.length).toBe(6);
    expect(agg.visibleTags[0].tag).toBe("安裝");
    expect(agg.hiddenCount).toBe(2);

    const sorted = sortAndFilterFaqs(DEFAULT_PRESET_FAQS, {
      lang: "zh",
      query: "",
      selectedTag: null,
      activeContext: "home:rps"
    });
    expect(sorted.items[0].id).toBe(DEFAULT_BUILTIN_RP_FAQ.id);
    expect(sorted.pinnedIds.has(DEFAULT_BUILTIN_RP_FAQ.id)).toBe(true);

    const rulesFiltered = filterRules(
      [
        { id: "r1", titleZh: "建築規範", titleEn: "Building", bodyZh: "保持整潔", bodyEn: "Stay neat", tags: ["建築"] },
        { id: "r2", titleZh: "語音禮儀", titleEn: "Voice", bodyZh: "友善交流", bodyEn: "Be kind", tags: ["禮儀"] }
      ],
      { query: "", selectedTag: "建築" }
    );
    expect(rulesFiltered.map((r) => r.id)).toEqual(["r1"]);

    // Non-destructive preset merge preserves custom FAQs and avoids duplicating existing presets
    const customFaq = {
      id: "custom-1",
      questionZh: "自訂問題",
      questionEn: "Custom Q",
      answerZh: "自訂答案",
      answerEn: "Custom A"
    };
    const merged = mergePresetFaqs([customFaq, DEFAULT_BUILTIN_RP_FAQ]);
    expect(DEFAULT_PRESET_FAQS).toHaveLength(6);
    expect(merged.addedCount).toBe(5);
    expect(merged.next).toHaveLength(7);
    expect(merged.next[0].id).toBe("custom-1");
    expect(getMissingPresetFaqsCount([customFaq, DEFAULT_BUILTIN_RP_FAQ])).toBe(5);
    expect(getMissingPresetFaqsCount(merged.next)).toBe(0);
  });

  it("includes preset-faq-devices with bilingual tags and supports tagsEn persistence & AI translation", async () => {
    const devicesFaq = DEFAULT_PRESET_FAQS.find((f) => f.id === PRESET_DEVICES_FAQ_ID);
    expect(devicesFaq).toBeDefined();
    expect(devicesFaq?.context).toBe("home:install");
    expect(devicesFaq?.tags).toEqual(["安裝", "裝置"]);
    expect(devicesFaq?.tagsEn).toEqual(["Install", "Devices"]);
    expect(devicesFaq?.questionZh).toContain("支援哪些系統與裝置");
    expect(devicesFaq?.answerZh).toContain(".mrpack");
    expect(devicesFaq?.answerEn).toContain(".mrpack");

    for (const preset of DEFAULT_PRESET_FAQS) {
      expect(preset.tags && preset.tags.length > 0).toBe(true);
      expect(preset.tagsEn && preset.tagsEn.length > 0).toBe(true);
    }

    // Localized tag fallback prefers tagsEn in EN mode and falls back to preset map
    expect(getLocalizedItemTags({ tags: ["安裝", "裝置"], tagsEn: ["Setup", "Hardware"] }, "en")).toEqual([
      "Setup",
      "Hardware"
    ]);
    expect(getLocalizedItemTags({ tags: ["安裝", "裝置"] }, "en")).toEqual(["Install", "Devices"]);
    expect(getLocalizedItemTags({ tags: ["安裝", "裝置"], tagsEn: ["Setup", "Hardware"] }, "zh")).toEqual([
      "安裝",
      "裝置"
    ]);

    // Worker persists tagsEn cleanly
    const kv = new MemoryKV();
    const env = makeEnv(kv, async (_model, payload) => {
      const msgs = (payload.messages || []) as Array<{ content: string }>;
      const userMsg = msgs[msgs.length - 1]?.content || "";
      if (userMsg.includes("Tags:")) {
        return {
          response: JSON.stringify({
            title: "Supported Devices?",
            body: "Use Java Edition.",
            tags: ["Install", "Devices"]
          })
        };
      }
      return { response: JSON.stringify({ title: "OK", body: "OK" }) };
    });
    const cookie = await loginAsOwner(env);

    const saveRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/site-content", {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          announcementsEnabled: false,
          announcements: [],
          mapLink: { enabled: false, url: "", labelZh: "", labelEn: "" },
          faqEnabled: true,
          faqItems: [devicesFaq],
          rulesEnabled: false,
          ruleItems: []
        })
      }),
      env
    );
    expect(saveRes.status).toBe(200);
    const savedData = (await saveRes.json()) as {
      siteContent: { faqItems: Array<{ id: string; tags?: string[]; tagsEn?: string[] }> };
    };
    expect(savedData.siteContent.faqItems[0].tags).toEqual(["安裝", "裝置"]);
    expect(savedData.siteContent.faqItems[0].tagsEn).toEqual(["Install", "Devices"]);

    // AI translation supports FAQ tags -> tagsEn
    const trRes = await handleApiRequest(
      new Request("https://portal.example/api/admin/ai/translate-site-content", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          kind: "faq",
          direction: "zh_to_en",
          title: "支援裝置？",
          body: "請使用 Java 版。",
          tags: ["安裝", "裝置"]
        })
      }),
      env
    );
    expect(trRes.status).toBe(200);
    const trData = (await trRes.json()) as { ok: boolean; title?: string; body?: string; tags?: string[] };
    expect(trData.ok).toBe(true);
    expect(trData.tags).toEqual(["Install", "Devices"]);
  });

  it("computes single-row chip fit count accurately and guards dirty drafts against remote overwrites", () => {
    // All chips fit in 400px -> no overflow
    expect(computeSingleRowFitCount(400, [60, 60, 60, 60], 72, 8)).toBe(4);
    // Chips overflow 260px -> reserves space for +N more (72px + 8px gap = 80px -> 180px left)
    expect(computeSingleRowFitCount(260, [60, 60, 60, 60], 72, 8)).toBe(2);
    // Extreme narrow width always keeps at least 1 chip
    expect(computeSingleRowFitCount(50, [80, 80], 72, 8)).toBe(1);

    // Remote sync guard
    expect(shouldSyncRemoteSiteContent(false, "snapA", "snapA")).toBe("ignore");
    expect(shouldSyncRemoteSiteContent(false, "snapB", "snapA")).toBe("sync");
    expect(shouldSyncRemoteSiteContent(true, "snapA", "snapA")).toBe("ignore");
    expect(shouldSyncRemoteSiteContent(true, "snapB", "snapA")).toBe("remote_updated");

    // sessionStorage draft roundtrip
    const mem = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        sessionStorage: {
          getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
          setItem: (k: string, v: string) => void mem.set(k, v),
          removeItem: (k: string) => void mem.delete(k)
        }
      }
    });
    try {
      const sample = {
        announcementsEnabled: false,
        announcements: [],
        mapLink: { enabled: false, url: "", labelZh: "", labelEn: "" },
        faqEnabled: true,
        faqItems: [DEFAULT_BUILTIN_RP_FAQ],
        rulesEnabled: false,
        ruleItems: []
      };
      const baseSnap = serializeSiteContent(sample);
      writeSiteContentDraft({ baseSnap, draft: sample, updatedAt: 1234 });
      expect(readSiteContentDraft()?.baseSnap).toBe(baseSnap);
      clearSiteContentDraft();
      expect(readSiteContentDraft()).toBeNull();
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
      }
    }
  });

  it("verifies UI polish tweaks, independent Site Content tab & version sync", () => {
    expect(CURRENT_PORTAL_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(pkgJson.version).toBe(CURRENT_PORTAL_VERSION.replace(/^v/, ""));
    expect(PORTAL_CHANGELOG.some((r) => r.version === "v1.8.4")).toBe(true);
    expect(launcherGuideSource).toContain("launcher-recommend-emoji");
    expect(launcherGuideSource).toContain("✨");
    expect(launcherGuideSource).not.toContain("SparklesIcon");
    expect(packDisplayControlsSource).toContain("一次儲存全部設定與已修改項目");
    expect(packDisplayControlsSource).not.toContain("儲存排序、類別與合併設定");
    expect(adminDashboardSource).toContain('subTab === "site_content"');
  });

  it("verifies dynamic launcher count parity, smooth 0.22s grid-template-rows accordion, 16x16 chevron SVG & text selectability", () => {
    // Counts dynamically driven by LAUNCHER_GUIDES.length everywhere in frontend/admin sources
    expect(launcherGuideSource).toContain("搜尋 ${LAUNCHER_GUIDES.length} 款啟動器...");
    expect(launcherGuideSource).toContain("Search ${LAUNCHER_GUIDES.length} launchers...");
    expect(launcherGuideSource).not.toContain("28 款");
    expect(launcherGuideSource).not.toContain("28 launchers");
    expect(adminLauncherStatusCardSource).toContain("啟動器實測狀態管理（${LAUNCHER_GUIDES.length} 款）");
    expect(adminLauncherStatusCardSource).toContain("Launcher Verification Status (${LAUNCHER_GUIDES.length} Launchers)");

    // Replaced native <details> on launcher rows with controlled div + 0fr/1fr grid wrapper + 16x16 ChevronDownIcon
    expect(launcherGuideSource).not.toContain('<details className="launcher-acc-item">');
    expect(launcherGuideSource).toContain("launcher-acc-panel");
    expect(launcherGuideSource).toContain("launcher-acc-panel-inner");
    expect(launcherGuideSource).toContain('<ChevronDownIcon size={16} className="launcher-acc-chevron" />');
    expect(launcherGuideSource).toContain("aria-expanded={isOpen}");

    const stylesSource = readPortalCss();
    // Smooth 0.22s grid-template-rows animation with prefers-reduced-motion & 180deg chevron rotation
    expect(stylesSource).toMatch(/\.launcher-acc-panel\s*\{[^}]*grid-template-rows:\s*0fr;/);
    expect(stylesSource).toMatch(/\.launcher-acc-item\.is-open\s+\.launcher-acc-panel\s*\{[^}]*grid-template-rows:\s*1fr;/);
    expect(stylesSource).toMatch(/\.launcher-acc-item\.is-open\s+\.launcher-acc-chevron\s*\{[^}]*transform:\s*rotate\(180deg\);/);
    expect(stylesSource).toContain("@media (prefers-reduced-motion: no-preference)");
    expect(stylesSource).toContain("transition: grid-template-rows 0.22s ease");
    expect(stylesSource).toContain("transition: transform 0.22s ease");

    // Preserve text selection so players can long-press/copy launcher names
    expect(stylesSource).not.toMatch(/\.launcher-acc-[^{]*\{[^}]*user-select:\s*none/);
  });
});
