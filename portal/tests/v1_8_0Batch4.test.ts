import { describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";
import pkgJson from "../package.json";
import appSource from "../src/client/App.tsx?raw";
import viewAsSelectSource from "../src/client/components/ViewAsSelect.tsx?raw";
import { getDict } from "../src/client/i18n";
import { CURRENT_PORTAL_VERSION, PORTAL_CHANGELOG } from "../src/shared/portalChangelog";
import {
  getPreviewMemberBadge,
  getPreviewPresetLabel,
  resolvePreviewDisplayLabel
} from "../src/shared/previewLabel";
import { handleApiRequest, injectDynamicOriginMeta } from "../src/worker/index";
import type { Env } from "../src/worker/types";

const fsModId = "node:fs";
const { readFileSync } = (await import(/* @vite-ignore */ fsModId)) as {
  readFileSync: (p: URL | string, enc: string) => string;
};
const stylesSource = readFileSync(new URL("../src/client/styles.css", import.meta.url), "utf8");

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
    SESSION_SECRET: "batch4-test-secret-0123456789abcdef",
    ADMIN_PASSWORD: "owner-password-123",
    GITHUB_OWNER: "JustinTse257",
    GITHUB_REPO: "JustinTse257MTR",
    GITHUB_BRANCH: "main",
    GITHUB_TOKEN: "ghp_mock_batch4_token"
  };
}

describe("v1.8.0 Batch 4 — Final Polish, Custom View As, Version & API Parity", () => {
  it("uses ?v=ftr5 cache-busted transparent favicons and absolute primary domain OG/Twitter meta tags", async () => {
    const expectedLinks = [
      'href="/manifest.webmanifest?v=ftr5"',
      'href="/icon-192.png?v=ftr5"',
      'href="/icon-512.png?v=ftr5"',
      'href="/favicon-32x32.png?v=ftr5"',
      'href="/favicon.ico?v=ftr5"',
      'href="/apple-touch-icon.png?v=ftr5"',
      'href="/ftr-icon.svg?v=ftr5"'
    ];
    for (const link of expectedLinks) {
      expect(indexHtml).toContain(link);
    }
    expect(indexHtml).not.toMatch(/\?v=ftr[1-4]\b/);

    expect(indexHtml).toContain('property="og:url" content="https://justintse257mtr-server-web.jt257.is-a.dev/"');
    expect(indexHtml).toContain(
      'property="og:image" content="https://justintse257mtr-server-web.jt257.is-a.dev/og-cover.png"'
    );
    expect(indexHtml).toContain(
      'name="twitter:image" content="https://justintse257mtr-server-web.jt257.is-a.dev/og-cover.png"'
    );

    // Dynamic origin rewrite works on both primary and backup (.pages.dev) domains
    const backupRes = await injectDynamicOriginMeta(
      new Response(indexHtml, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
      "https://justintse257mtr-server-web.pages.dev/suggestions"
    );
    const backupHtml = await backupRes.text();
    expect(backupHtml).toContain(
      '<meta property="og:url" content="https://justintse257mtr-server-web.pages.dev/suggestions" />'
    );
    expect(backupHtml).toContain(
      '<meta property="og:image" content="https://justintse257mtr-server-web.pages.dev/og-cover.png" />'
    );
    expect(backupHtml).toContain(
      '<meta name="twitter:image" content="https://justintse257mtr-server-web.pages.dev/og-cover.png" />'
    );
  });

  it("enforces scrollbar-gutter: stable, 3-column desktop topbar grid, and custom View As local scroll CSS", () => {
    expect(stylesSource).toMatch(/html\s*\{\s*scrollbar-gutter:\s*stable;/);
    expect(stylesSource).toMatch(/\.topbar-inner\s*\{[\s\S]*display:\s*grid;[\s\S]*grid-template-columns:\s*1fr auto 1fr;/);
    expect(stylesSource).toContain(".view-as-member-scroll");
    expect(stylesSource).toContain("overscroll-behavior: contain;");
    expect(stylesSource).toContain(".view-as-pill-admin");
    expect(stylesSource).toContain(".view-as-pill-approved");
    expect(stylesSource).toContain(".view-as-pill-pending");
  });

  it("replaces native View As <select> with custom bilingual ViewAsSelect and enforces strict zh/en labels", () => {
    expect(appSource).not.toContain('<select\n                              id="view-as-select"');
    expect(appSource).not.toContain("預覽視角 (View As)");
    expect(appSource).toContain("<ViewAsSelect");
    expect(viewAsSelectSource).toContain('role="combobox"');
    expect(viewAsSelectSource).toContain('role="listbox"');
    expect(viewAsSelectSource).toContain('role="option"');
    expect(viewAsSelectSource).toContain('case "ArrowDown":');
    expect(viewAsSelectSource).toContain('case "Escape":');
    expect(viewAsSelectSource).toContain("pointerdown");

    const zh = getDict("zh");
    const en = getDict("en");

    // Exact Traditional Chinese labels (no redundant English parentheses)
    expect(zh.viewAsTitle).toBe("預覽視角");
    expect(zh.viewAsOff).toBe("關閉預覽視角");
    expect(zh.viewAsAdmin).toBe("管理員");
    expect(zh.viewAsApproved).toBe("已批核會員");
    expect(zh.viewAsPending).toBe("待批核會員");
    expect(zh.viewAsGuest).toBe("訪客");
    expect(zh.viewAsSpecificMembers).toBe("指定成員");

    expect(getPreviewPresetLabel("", "zh")).toBe("關閉預覽視角");
    expect(getPreviewPresetLabel("admin", "zh")).toBe("管理員");
    expect(getPreviewPresetLabel("approved", "zh")).toBe("已批核會員");
    expect(getPreviewPresetLabel("pending", "zh")).toBe("待批核會員");
    expect(getPreviewPresetLabel("guest", "zh")).toBe("訪客");

    // Exact English labels (zero CJK characters)
    expect(en.viewAsTitle).toBe("View As");
    expect(en.viewAsOff).toBe("Preview Off");
    expect(en.viewAsAdmin).toBe("Admin");
    expect(en.viewAsApproved).toBe("Approved Member");
    expect(en.viewAsPending).toBe("Pending Member");
    expect(en.viewAsGuest).toBe("Guest");
    expect(en.viewAsSpecificMembers).toBe("Specific Members");

    expect(getPreviewPresetLabel("", "en")).toBe("Preview Off");
    expect(getPreviewPresetLabel("admin", "en")).toBe("Admin");
    expect(getPreviewPresetLabel("approved", "en")).toBe("Approved Member");
    expect(getPreviewPresetLabel("pending", "en")).toBe("Pending Member");
    expect(getPreviewPresetLabel("guest", "en")).toBe("Guest");

    // Specific member pills in both languages
    expect(getPreviewMemberBadge({ role: "admin", status: "approved" }, "zh")).toEqual({
      label: "管理員",
      tone: "admin"
    });
    expect(getPreviewMemberBadge({ role: "member", status: "approved" }, "zh")).toEqual({
      label: "已批核",
      tone: "approved"
    });
    expect(getPreviewMemberBadge({ role: "member", status: "pending" }, "zh")).toEqual({
      label: "待批核",
      tone: "pending"
    });
    expect(getPreviewMemberBadge({ role: "admin", status: "approved" }, "en")).toEqual({
      label: "Admin",
      tone: "admin"
    });
    expect(getPreviewMemberBadge({ role: "member", status: "approved" }, "en")).toEqual({
      label: "Approved",
      tone: "approved"
    });
    expect(getPreviewMemberBadge({ role: "member", status: "pending" }, "en")).toEqual({
      label: "Pending",
      tone: "pending"
    });

    // Dynamic language switch resolves preset cleanly without leaking zh into en
    expect(resolvePreviewDisplayLabel("guest", "en", { fallbackLabel: "訪客" })).toBe("Guest");
    expect(resolvePreviewDisplayLabel("pending", "zh", { fallbackLabel: "Pending Member" })).toBe("待批核會員");
  });

  it("synchronizes v1.8.0 version across package.json, changelog, /api/health, /api/config, and /api/bootstrap", async () => {
    expect(pkgJson.version).toBe("1.8.0");
    expect(CURRENT_PORTAL_VERSION).toBe("v1.8.0");
    expect(PORTAL_CHANGELOG[0].version).toBe("v1.8.0");

    // Player-facing changelog must never expose internal technical jargon
    const latestText = [
      PORTAL_CHANGELOG[0].titleZh,
      PORTAL_CHANGELOG[0].titleEn,
      ...PORTAL_CHANGELOG[0].itemsZh,
      ...PORTAL_CHANGELOG[0].itemsEn
    ].join("\n");
    expect(latestText).not.toMatch(/\b(KV|GitHub|GraphQL|Cloudflare|Webhook)\b/i);

    const env = makeEnv();

    const healthRes = await handleApiRequest(new Request("https://portal.example/api/health"), env);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { ok: boolean; version: string; mcVersion: string; mtrVersion: string };
    expect(healthJson).toEqual({
      ok: true,
      version: "v1.8.0",
      mcVersion: "1.19.4",
      mtrVersion: "3.2.2-hotfix-1"
    });

    const configRes = await handleApiRequest(new Request("https://portal.example/api/config"), env);
    expect(configRes.status).toBe(200);
    const configJson = (await configRes.json()) as { portalVersion?: string };
    expect(configJson.portalVersion).toBe("v1.8.0");

    const bootRes = await handleApiRequest(new Request("https://portal.example/api/bootstrap"), env);
    expect(bootRes.status).toBe(200);
    const bootJson = (await bootRes.json()) as { config: { portalVersion?: string } };
    expect(bootJson.config.portalVersion).toBe("v1.8.0");
  });
});
