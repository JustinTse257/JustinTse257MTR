import { expect, test, type Page } from "@playwright/test";
import { CURRENT_PORTAL_VERSION } from "../src/shared/portalChangelog";

type MockPersona = "guest" | "pending" | "member_no_mcid" | "owner";

interface MockOptions {
  persona?: MockPersona;
  announcementsEnabled?: boolean;
  modsLocked?: boolean;
  extraMemberCount?: number;
  onVisibilityBundle?: (body: unknown) => void;
  getSiteContent?: () => unknown;
}

const CJK_REGEX = /[\u4E00-\u9FFF]/;

async function setupMockPortalApi(page: Page, opts: MockOptions = {}) {
  const persona: MockPersona = opts.persona ?? "guest";
  const announcementsEnabled = opts.announcementsEnabled ?? true;
  const modsLocked = opts.modsLocked ?? false;

  const ownerUser = {
    id: "owner-1",
    displayName: "AdminOwner",
    role: "owner",
    status: "approved",
    avatarColor: "#0b3c5d",
    initials: "AO",
    minecraftId: "JustinTse257",
    devMode: true,
    createdAt: "2026-01-01T00:00:00.000Z"
  };

  const pendingUser = {
    id: "u-pending",
    displayName: "PendingPlayer",
    role: "member",
    status: "pending",
    avatarColor: "#b45309",
    initials: "PP",
    createdAt: "2026-02-01T00:00:00.000Z"
  };

  const memberNoMcId = {
    id: "u-member-1",
    displayName: "RailMember",
    role: "member",
    status: "approved",
    avatarColor: "#0f7650",
    initials: "RM",
    createdAt: "2026-02-02T00:00:00.000Z"
  };

  const activeUser =
    persona === "owner"
      ? ownerUser
      : persona === "pending"
        ? pendingUser
        : persona === "member_no_mcid"
          ? memberNoMcId
          : null;

  let savedPendingQueue: unknown[] = [];

  const mockVisibility = {
    site_maintenance: { visible: true },
    server_connection: { visible: true },
    install_sync: { visible: true },
    install_sync_windows: { visible: true },
    install_sync_macos: { visible: true },
    install_sync_linux: { visible: true },
    mods: modsLocked
      ? {
          visible: false,
          displayMode: "notice",
          messageZh: "模組清單目前僅限已批核會員查看",
          messageEn: "Mods list is currently limited to approved members."
        }
      : { visible: true },
    resourcepacks: { visible: true },
    suggestions: { visible: true }
  };

  const mockConfig = {
    siteNameZh: "JustinTse257MTR 伺服器",
    siteNameEn: "JustinTse257MTR Server",
    mcVersion: "1.19.4",
    fabricLoaderMin: "0.18.4",
    mtrVersion: "3.2.2-hotfix-1",
    macInstallCmd: "curl -sL https://example.com/install.sh | bash",
    winInstallCmd: "irm https://example.com/install.ps1 | iex",
    linuxInstallCmd: "curl -sL https://example.com/install-linux.sh | bash",
    inviteRequired: true,
    aternosModsUrl: "https://aternos.org/content/",
    repoUrl: "https://github.com/JustinTse257/JustinTse257MTR",
    commitSha: "abc1234",
    visibility: mockVisibility,
    launcherVerifiedStatus: {
      official: "verified",
      prism: "verified",
      pcl2: "issue"
    },
    suggestionBoard: {
      allowSubmitRoles: ["approved"],
      blockedMessageZh: "會員帳號經管理員批核後即可提交建議與投票。",
      blockedMessageEn: "Suggestion submissions unlock once your account is approved.",
      blockedShowAuthButtons: true,
      anonymizeRoles: []
    },
    siteContent: {
      announcementsEnabled,
      announcements: [
        {
          id: "ann-1",
          tone: "notice",
          textZh: "歡迎使用新版伺服器整合包入口網站！",
          textEn: "Welcome to the refreshed server modpack portal!"
        },
        {
          id: "ann-2",
          tone: "important",
          textZh: "請於啟動前先完全關閉遊戲啟動器再執行安裝指令。",
          textEn: "Please fully close your launcher before running the install command."
        }
      ],
      mapLink: {
        enabled: true,
        url: "https://map.example.com/",
        labelZh: "開啟伺服器即時網頁地圖 →",
        labelEn: "Open Live Server Map →"
      },
      faqEnabled: true,
      faqItems: [
        {
          id: "builtin-rp-guide",
          context: "home:rps",
          tags: ["資源包", "安裝", "材質", "自動套用"],
          questionZh: "遊戲「資源包」內見到粉紫色字、紅色底或無法移走代表什麼？",
          questionEn: "What do pink/purple text, red backgrounds, or locked items in Resource Packs mean?",
          answerZh: "1. 粉紫色字且無法移走屬自動套用資源包。\n2. 紅色底版本提示屬正常現象。\n3. 其餘項目可於遊戲內手動開關。",
          answerEn: "1. Pink/purple locked entries are auto-applied packs.\n2. Red version warnings are normal.\n3. Other entries can be toggled manually."
        },
        {
          id: "preset-faq-saves",
          context: "home:install",
          tags: ["安裝", "存檔", "更新", "效能", "RAM"],
          questionZh: "會唔會覆蓋我原本嘅世界存檔、按鍵或模組？",
          questionEn: "Will this overwrite my existing worlds, keybinds, or mods?",
          answerZh: "不會！安裝程式預設會建立獨立遊戲資料夾，絕不觸碰原有存檔。",
          answerEn: "No! The installer creates a separate profile folder and never touches existing worlds."
        }
      ],
      rulesEnabled: true,
      ruleItems: [
        {
          id: "rule-1",
          titleZh: "切勿破壞他人建築與鐵路設施",
          titleEn: "No griefing builds or railway assets",
          bodyZh: "請尊重所有玩家的心血，禁止未經許可拆改他人車站或列車。",
          bodyEn: "Respect all players' work; do not alter or destroy others' stations or trains.",
          tags: ["建築", "禮儀"]
        }
      ]
    }
  };

  const mockPack = {
    generatedAt: "2026-03-01T00:00:00.000Z",
    mcVersion: "1.19.4",
    fabricLoaderMin: "0.18.4",
    mtrVersion: "3.2.2-hotfix-1",
    categories: [
      { id: "mtr-core", nameZh: "MTR 核心與鐵路擴展", nameEn: "MTR Core & Rail Addons", order: 0 },
      { id: "performance", nameZh: "效能與畫質優化", nameEn: "Performance & Visuals", order: 1 }
    ],
    mods: [
      {
        path: "mods/mtr.pw.toml",
        name: "Minecraft Transit Railway",
        slug: "minecraft-transit-railway",
        filename: "MTR-fabric-1.19.4-3.2.2-hotfix-1.jar",
        side: "both",
        versionLabel: "3.2.2-hotfix-1",
        downloadUrl: "https://example.com/mtr.jar",
        sourceUrl: "https://modrinth.com/mod/minecraft-transit-railway",
        categoryId: "mtr-core",
        mtr3Locked: true,
        descriptionZh: "核心鐵路系統模組",
        descriptionEn: "Core transit railway mod"
      },
      {
        path: "mods/sodium.pw.toml",
        name: "Sodium",
        slug: "sodium",
        filename: "sodium-fabric-mc1.19.4-0.4.10.jar",
        side: "client",
        optional: true,
        optionalDefault: true,
        optionalDescription: "[模組 / Mod] Rendering optimization",
        versionLabel: "0.4.10",
        downloadUrl: "https://example.com/sodium.jar",
        sourceUrl: "https://modrinth.com/mod/sodium",
        categoryId: "performance",
        mtr3Locked: false,
        descriptionZh: "畫面幀率優化模組",
        descriptionEn: "Modern rendering optimization mod"
      },
      {
        path: "mods/server-helper.pw.toml",
        name: "ServerHelper",
        slug: "server-helper",
        filename: "server-helper-1.0.0.jar",
        side: "server",
        versionLabel: "1.0.0",
        downloadUrl: "https://example.com/server-helper.jar",
        sourceUrl: "https://modrinth.com/mod/server-helper",
        mtr3Locked: false,
        descriptionZh: "伺服器端工具模組",
        descriptionEn: "Server utility mod"
      }
    ],
    resourcePacks: [
      {
        path: "config/paxi/resourcepacks/mtr-pack.pw.toml",
        name: "HK Rail Signage",
        filename: "hk-rail-signage.zip",
        mode: "auto",
        versionLabel: "1.2.0",
        downloadUrl: "https://example.com/hk-rail-signage.zip",
        sourceUrl: "https://modrinth.com/resourcepack/hk-rail-signage",
        descriptionZh: "自動套用港鐵指示牌資源包",
        descriptionEn: "Auto-applied rail signage resource pack"
      },
      {
        path: "resourcepacks/night-vision.pw.toml",
        name: "Bright Night Vision",
        filename: "bright-night-vision.zip",
        mode: "optional",
        optional: true,
        optionalDefault: false,
        versionLabel: "1.0.0",
        downloadUrl: "https://example.com/bright-night-vision.zip",
        sourceUrl: "https://modrinth.com/resourcepack/bright-night-vision",
        descriptionZh: "手動啟用夜視資源包",
        descriptionEn: "Manual night vision resource pack"
      }
    ]
  };

  const mockChangelog = [
    {
      id: "cl-1",
      createdAt: "2026-03-04T10:00:00.000Z",
      summaryZh: "新增 Sodium 效能模組",
      summaryEn: "Added Sodium performance mod",
      changesZh: ["新增 Sodium 0.4.10"],
      changesEn: ["Added Sodium 0.4.10"]
    },
    {
      id: "cl-2",
      createdAt: "2026-03-03T10:00:00.000Z",
      summaryZh: "更新港鐵指示牌資源包",
      summaryEn: "Updated HK Rail Signage pack",
      changesZh: ["更新至 1.2.0"],
      changesEn: ["Updated to 1.2.0"]
    },
    {
      id: "cl-3",
      createdAt: "2026-03-02T10:00:00.000Z",
      summaryZh: "鎖定 MTR 3.2.2 穩定版",
      summaryEn: "Locked MTR 3.2.2 stable release",
      changesZh: ["鎖定 3.2.2-hotfix-1"],
      changesEn: ["Locked 3.2.2-hotfix-1"]
    },
    {
      id: "cl-4",
      createdAt: "2026-03-01T10:00:00.000Z",
      summaryZh: "初始整合包發佈",
      summaryEn: "Initial modpack release",
      changesZh: ["初始化 1.19.4 Fabric"],
      changesEn: ["Initialized 1.19.4 Fabric"]
    }
  ];

  const mockAdminUsers = [
    { ...memberNoMcId, adminNote: "From transit group" },
    { ...pendingUser, minecraftId: "PendingMC", adminNote: "Friend of RailMember" },
    {
      id: "u-admin-1",
      displayName: "LineAdmin",
      role: "admin",
      status: "approved",
      avatarColor: "#1d4ed8",
      initials: "LA",
      minecraftId: "LineAdminMC",
      createdAt: "2026-02-03T00:00:00.000Z"
    },
    {
      id: "u-member-2",
      displayName: "StationBuilder",
      role: "member",
      status: "approved",
      avatarColor: "#0f766e",
      initials: "SB",
      minecraftId: "StationBuilder",
      createdAt: "2026-02-04T00:00:00.000Z"
    },
    {
      id: "u-member-3",
      displayName: "SignalTester",
      role: "member",
      status: "approved",
      avatarColor: "#6d28d9",
      initials: "ST",
      minecraftId: "SignalTester",
      createdAt: "2026-02-05T00:00:00.000Z"
    },
    {
      id: "u-member-4",
      displayName: "DepotDriver",
      role: "member",
      status: "approved",
      avatarColor: "#be185d",
      initials: "DD",
      minecraftId: "DepotDriver",
      createdAt: "2026-02-06T00:00:00.000Z"
    }
  ];

  const extraMemberCount = opts.extraMemberCount ?? 0;
  for (let i = 1; i <= extraMemberCount; i++) {
    mockAdminUsers.push({
      id: `u-extra-${i}`,
      displayName: `RailMember${i}`,
      role: "member",
      status: i % 3 === 0 ? "pending" : "approved",
      avatarColor: "#0b3c5d",
      initials: `R${i}`,
      minecraftId: `RailMC${i}`,
      createdAt: `2026-02-${String(Math.min(28, 6 + i)).padStart(2, "0")}T00:00:00.000Z`
    });
  }

  let mockPackDisplayState = {
    sortMode: "default",
    customOrderMods: [] as string[],
    customOrderRps: [] as string[],
    mergeAdjacentLocked: true,
    mergedLockedTemplateZh: "{count} 個籌備中項目",
    mergedLockedTemplateEn: "{count} items in preparation",
    mergeInstallTerminalLocks: false,
    mergedInstallTerminalMessageZh: "暫時鎖定",
    mergedInstallTerminalMessageEn: "Temporarily locked",
    mergeInstallTerminalRoles: ["guest", "pending", "approved", "admin"],
    mergedInstallTerminalHideMessage: false,
    mergedInstallTerminalShowAuthButtons: false,
    mergedInstallTerminalRoleMessages: {} as Record<string, { messageZh?: string; messageEn?: string }>
  };

  const mockAdminSections = [
    {
      section: "site_maintenance",
      enabled: false,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: false,
      messageZh: "系統維護中",
      messageEn: "Under maintenance",
      allowedRoles: ["admin"],
      allowUserIds: [],
      denyUserIds: [],
      readOnly: false
    },
    {
      section: "server_connection",
      enabled: true,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: true,
      messageZh: "請登入會員帳號查看伺服器連線位址",
      messageEn: "Sign in as a member to view server address",
      allowedRoles: ["admin", "approved"],
      allowUserIds: [],
      denyUserIds: [],
      readOnly: false
    },
    {
      section: "install_sync",
      enabled: false,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: false,
      messageZh: "一鍵安裝暫停",
      messageEn: "Install paused",
      allowedRoles: ["admin", "approved"],
      allowUserIds: [],
      denyUserIds: [],
      readOnly: false
    },
    {
      section: "install_sync_windows",
      enabled: false,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: false,
      messageZh: "Windows 指令暫停",
      messageEn: "Windows command paused",
      allowedRoles: ["admin", "approved"],
      allowUserIds: [],
      denyUserIds: [],
      readOnly: false
    },
    {
      section: "install_sync_macos",
      enabled: false,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: false,
      messageZh: "macOS 指令暫停",
      messageEn: "macOS command paused",
      allowedRoles: ["admin", "approved"],
      allowUserIds: [],
      denyUserIds: [],
      readOnly: false
    },
    {
      section: "install_sync_linux",
      enabled: false,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: false,
      messageZh: "Linux 指令暫停",
      messageEn: "Linux command paused",
      allowedRoles: ["admin", "approved"],
      allowUserIds: [],
      denyUserIds: [],
      readOnly: false
    },
    {
      section: "mods",
      enabled: false,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: false,
      messageZh: "模組清單暫時鎖定",
      messageEn: "Mods list locked",
      allowedRoles: ["admin", "approved"],
      allowUserIds: [],
      denyUserIds: [],
      readOnly: false
    },
    {
      section: "resourcepacks",
      enabled: false,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: false,
      messageZh: "資源包清單暫時鎖定",
      messageEn: "Resource packs locked",
      allowedRoles: ["admin", "approved"],
      allowUserIds: [],
      denyUserIds: [],
      readOnly: false
    },
    {
      section: "suggestions",
      enabled: false,
      displayMode: "notice",
      hideMessage: false,
      showAuthButtons: false,
      messageZh: "建議板暫時鎖定",
      messageEn: "Suggestions board locked",
      allowedRoles: ["admin", "approved"],
      allowUserIds: [],
      denyUserIds: [],
      readOnly: false
    }
  ];

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;
    const method = route.request().method();

    const json = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify(data)
      });

    if (pathname === "/api/bootstrap") {
      const previewAs = route.request().headers()["x-portal-preview-as"] || "";
      let effectiveUser = activeUser;
      let previewLabel = "";
      if (persona === "owner" && previewAs.startsWith("user:")) {
        const uid = previewAs.slice(5);
        effectiveUser = mockAdminUsers.find((u) => u.id === uid) || memberNoMcId;
        previewLabel = effectiveUser.displayName;
      } else if (persona === "owner" && previewAs === "guest") {
        effectiveUser = null;
        previewLabel = "訪客";
      } else if (persona === "owner" && previewAs === "pending") {
        effectiveUser = pendingUser;
        previewLabel = "模擬待批核會員";
      }

      return json({
        authenticated: Boolean(activeUser),
        user: activeUser,
        effectiveUser,
        config: opts.getSiteContent ? { ...mockConfig, siteContent: opts.getSiteContent() } : mockConfig,
        visibility: mockVisibility,
        previewActive: previewAs ? { mode: previewAs, label: previewLabel || previewAs } : undefined
      });
    }

    if (pathname === "/api/config") return json(mockConfig);
    if (pathname === "/api/auth/me") return json({ authenticated: Boolean(activeUser), user: activeUser });
    if (pathname === "/api/server-info") {
      const previewAs = route.request().headers()["x-portal-preview-as"] || "";
      const eff =
        persona === "owner" && previewAs === "guest"
          ? null
          : persona === "owner" && previewAs === "pending"
            ? pendingUser
            : activeUser;
      const authorized = Boolean(eff && eff.status === "approved");
      return json({
        hasAddress: true,
        authorized,
        address: authorized ? "play.example.com" : undefined,
        backupAddress: authorized ? "backup.example.com:25565" : undefined,
        noteZh: "按需開服",
        noteEn: "Server starts on demand."
      });
    }
    if (pathname === "/api/server-status") {
      return json({
        visible: true,
        checkedAt: "2026-03-04T12:00:00.000Z",
        primary: { configured: true, online: true, playersOnline: 4, playersMax: 20, version: "1.19.4" },
        backup: { configured: true, online: false }
      });
    }
    if (pathname === "/api/pack") return json(mockPack);
    if (pathname === "/api/changelog") {
      const perPage = Number(url.searchParams.get("per_page") || 15);
      return json({
        mode: "summary",
        items: mockChangelog.slice(0, perPage),
        page: 1,
        perPage,
        hasMore: mockChangelog.length > perPage
      });
    }
    if (pathname === "/api/suggestions") {
      return json({
        items: [
          {
            id: "s-1",
            issueNumber: 12,
            issueUrl: "https://github.com/JustinTse257/JustinTse257MTR/issues/12",
            title: "Add Iris Shaders",
            type: "mod",
            status: "pending",
            submitterName: "RailMember",
            targetName: "Iris Shaders",
            targetUrl: "https://modrinth.com/mod/iris",
            notes: "Nice lighting shaders",
            upvotes: 3,
            upvoters: [],
            createdAt: "2026-03-01T00:00:00.000Z",
            updatedAt: "2026-03-01T00:00:00.000Z"
          }
        ],
        settings: mockConfig.suggestionBoard
      });
    }
    if (pathname === "/api/draft-polls") {
      return json({ items: [] });
    }
    if (pathname === "/api/admin/users") {
      return json({ users: mockAdminUsers, pendingCount: 1 });
    }
    if (pathname === "/api/admin/pending-queue") {
      if (method === "GET") return json({ ok: true, operations: savedPendingQueue, updatedAt: null });
      if (method === "PUT") {
        const body = route.request().postDataJSON() as { operations?: unknown[] };
        savedPendingQueue = body.operations || [];
        return json({ ok: true, count: savedPendingQueue.length, operations: savedPendingQueue, updatedAt: "2026-03-04T12:00:00.000Z" });
      }
      if (method === "DELETE") {
        savedPendingQueue = [];
        return json({ ok: true, count: 0, operations: [] });
      }
    }
    if (pathname === "/api/admin/visibility") {
      return json({ sections: mockAdminSections, isOwner: persona === "owner" });
    }
    if (pathname === "/api/admin/visibility-bundle" && (method === "PUT" || method === "PATCH")) {
      const body = route.request().postDataJSON() as {
        packDisplay?: { settings?: Partial<typeof mockPackDisplayState> };
        suggestionBoard?: Partial<typeof mockConfig.suggestionBoard>;
      };
      opts.onVisibilityBundle?.(body);
      if (body.packDisplay?.settings) {
        mockPackDisplayState = { ...mockPackDisplayState, ...body.packDisplay.settings };
      }
      if (body.suggestionBoard) {
        mockConfig.suggestionBoard = { ...mockConfig.suggestionBoard, ...body.suggestionBoard };
      }
      return json({
        ok: true,
        changed: true,
        skippedAudit: false,
        silent: false,
        totalChanges: 1,
        updatedSections: [],
        unlockedChangelogs: 0,
        sections: mockAdminSections,
        suggestionBoard: mockConfig.suggestionBoard,
        packDisplaySettings: {
          ...mockPackDisplayState,
          categories: mockPack.categories
        }
      });
    }
    if (pathname === "/api/admin/pack-display/settings" && method === "PATCH") {
      const body = route.request().postDataJSON() as Partial<typeof mockPackDisplayState>;
      mockPackDisplayState = { ...mockPackDisplayState, ...body };
      return json({
        ok: true,
        settings: {
          ...mockPackDisplayState,
          categories: mockPack.categories
        }
      });
    }
    if (pathname === "/api/admin/pack-display") {
      return json({
        ...mockPackDisplayState,
        categories: mockPack.categories,
        items: mockPack.mods.map((m) => ({
          path: m.path,
          name: m.name,
          kind: "mod",
          side: m.side,
          optional: Boolean(m.optional),
          categoryId: m.categoryId || "",
          enabled: false,
          displayMode: "notice",
          hideMessage: false,
          showAuthButtons: false,
          messageZh: "籌備中",
          messageEn: "In preparation",
          allowedRoles: ["admin", "approved"],
          allowUserIds: [],
          denyUserIds: [],
          readOnly: false
        })),
        isOwner: persona === "owner"
      });
    }
    if (pathname === "/api/admin/suggestion-settings") {
      return json({ settings: mockConfig.suggestionBoard });
    }
    if (pathname === "/api/admin/drafts") return json({ items: [] });
    if (pathname === "/api/admin/trash") return json({ items: [] });
    if (pathname === "/api/admin/custom-scan/dismissed") return json({ dismissed: [] });
    if (pathname === "/api/admin/audit-logs") return json({ items: [], total: 0, hasMore: false });

    return json({ ok: true });
  });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(dims.scrollWidth, `${contextLabel} horizontal overflow`).toBeLessThanOrEqual(dims.clientWidth + 1);
}

async function collectCjkLeaksInEnglishMode(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const cjk = /[\u4E00-\u9FFF]/;
    const leaks: string[] = [];

    const isVisible = (el: Element): boolean => {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    // Walk visible text nodes (skip explicit bilingual ZH input values & language switcher button label "繁體中文")
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const txt = (node.textContent || "").trim();
      if (!txt || !cjk.test(txt)) continue;
      const parent = node.parentElement;
      if (!parent || !isVisible(parent)) continue;
      // Allow the language toggle button itself ("中文" / "繁體中文")
      if (parent.closest(".lang-toggle")) continue;
      // Allow bilingual preview text intentionally containing the user's ZH/EN template preview or unsup bilingual prefix
      if (parent.closest(".tpl-preview-line, .item-option-note")) continue;
      // Skip user-authored ZH field values rendered inside <textarea> editors in Admin
      if (parent.tagName === "TEXTAREA") continue;
      leaks.push(`TEXT<${parent.tagName}.${parent.className}>: ${txt.slice(0, 80)}`);
    }

    // Check visible placeholders and alt attributes
    document.querySelectorAll("input, textarea, img").forEach((el) => {
      if (!isVisible(el)) return;
      const ph = el.getAttribute("placeholder") || "";
      const linkedLabel = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent || "" : "";
      const label = (el.closest("label")?.textContent || "") + " " + linkedLabel;
      const isZhField = /\bZH\b|\bChinese\b|\(ZH\)/i.test(label) || /(?:^|[-_])zh(?:$|[-_])/i.test(el.id || "");
      if (ph && cjk.test(ph) && !isZhField) {
        leaks.push(`PLACEHOLDER<${el.id || el.tagName}>: ${ph.slice(0, 80)}`);
      }
      const alt = el.getAttribute("alt") || "";
      if (alt && cjk.test(alt)) {
        leaks.push(`ALT<${el.tagName}>: ${alt.slice(0, 80)}`);
      }
    });

    return leaks;
  });
}

test.describe("v1.8.0 Batch 2 Playwright E2E Regression Suite", () => {
  test("Desktop 1280x800: topbar order, Scheme A bar, OS detect frame, 3-step banner, 27 launchers -> Tab 4 prefill, filters, FAQ, compact changelog & dual-URL share", async ({
    browser
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: "block",
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    await setupMockPortalApi(page, { persona: "member_no_mcid", announcementsEnabled: true });
    await page.goto("/");
    await page.waitForSelector(".hero-card");

    // 1) Topbar visual order: brand (left) < main-nav (center) < topbar-right (right)
    const topbarBoxes = await page.evaluate(() => {
      const brand = document.querySelector(".brand")?.getBoundingClientRect();
      const nav = document.querySelector(".main-nav")?.getBoundingClientRect();
      const right = document.querySelector(".topbar-right")?.getBoundingClientRect();
      return { brandX: brand?.x ?? -1, navX: nav?.x ?? -1, rightX: right?.x ?? -1 };
    });
    expect(topbarBoxes.brandX).toBeGreaterThanOrEqual(0);
    expect(topbarBoxes.navX).toBeGreaterThan(topbarBoxes.brandX);
    expect(topbarBoxes.rightX).toBeGreaterThan(topbarBoxes.navX);

    await assertNoHorizontalOverflow(page, "Desktop Home");

    // 2) Scheme A announcement bar + desktop controls
    await expect(page.locator(".scheme-a-bar")).toBeVisible();
    await expect(page.locator(".scheme-a-controls-desktop")).toBeVisible();
    await expect(page.locator(".scheme-a-counter")).toContainText("1/2");

    // 3) Live Server Status + 3-Step Banner + Desktop Windows auto-detected Scheme C hero card
    await expect(page.locator(".server-status-bar")).toBeVisible();
    await expect(page.locator(".install-three-step-banner")).toContainText("安裝前 3 步必看");
    await expect(page.locator(".install-three-step-banner")).toContainText("複製下方指令並執行");
    const heroCard = page.locator(".install-scheme-c .cmd-card-hero");
    await expect(heroCard).toBeVisible();
    await expect(heroCard.locator(".cmd-detected-strip")).toContainText("已偵測到你的裝置：Windows");
    await expect(heroCard.locator(".cmd-title")).toHaveText("Windows");
    await expect(page.locator(".install-others-heading")).toContainText("其他作業系統");
    await expect(page.locator(".install-grid-others .cmd-card")).toHaveCount(2);

    // 4) Independent Launcher Guide Entry with live counts -> Modal -> Search PollyMC -> Jump to Tab 4
    const launcherEntry = page.locator(".launcher-entry-card");
    await expect(launcherEntry).toContainText("支援 27 款（9 款全自動 · 已實測 2 款）");
    await launcherEntry.getByRole("button").click();

    const guideModal = page.locator("dialog.portal-dialog[open]");
    await expect(guideModal).toBeVisible();
    await expect(guideModal).not.toContainText("(Launcher Guides)");
    // Collapsible recommendations box starts closed
    await expect(guideModal.locator(".launcher-recommend-details")).not.toHaveAttribute("open", "");
    await guideModal.locator(".launcher-recommend-summary").click();
    await expect(guideModal).toContainText("SKlauncher");
    await expect(guideModal).toContainText("Freesm");

    // Search spans all 27 launchers including PollyMC
    await guideModal.locator('input[type="search"], input[type="text"]').first().fill("PollyMC");
    await expect(guideModal).toContainText("PollyMC");

    // Click report button -> jumps directly to Suggestions Tab 4 with prefill
    await guideModal.locator(".launcher-acc-item .launcher-acc-summary").first().click();
    await guideModal.getByRole("button", { name: /回報問題|實測結果/ }).first().click();
    await expect(page.locator(".suggest-layout")).toBeVisible();
    await expect(page.locator(".suggest-layout select").first()).toHaveValue("installer_bug");
    await expect(page.locator('.suggest-layout input[type="text"]').first()).toHaveValue(/PollyMC/);

    // Go back Home & verify collapsible multi-select filter, FAQ title, compact changelog (3 rows) & Footer dual-URL share
    await page.locator(".main-nav button").first().click();
    await page.waitForSelector(".hero-card");

    // Inline homepage FAQ removed; Help Center now opens from topbar '?' button
    await expect(page.locator(".flat-faq-section")).toHaveCount(0);
    await expect(page.locator(".help-trigger-btn")).toBeVisible();
    await page.locator(".help-trigger-btn").click();
    const helpDialog = page.locator("dialog.help-drawer-dialog[open]");
    await expect(helpDialog).toBeVisible();
    await expect(helpDialog).toContainText("遊戲「資源包」內見到粉紫色字、紅色底或無法移走代表什麼？");
    await expect(helpDialog).not.toContainText("3 合 1 指南");
    // Popular tag chips default to 6 + "+N 更多" expand button
    const moreChip = helpDialog.locator(".help-chip-more");
    await expect(moreChip).toBeVisible();
    await moreChip.click();
    await expect(moreChip).toContainText("收合");
    // Switch to Server Rules tab
    await helpDialog.getByRole("tab", { name: /伺服器規則/ }).click();
    await expect(helpDialog).toContainText("切勿破壞他人建築與鐵路設施");
    await helpDialog.locator(".help-drawer-close").click();
    await expect(helpDialog).toHaveCount(0);

    // Compact changelog displays only latest 3 rows & opens full modal
    await expect(page.locator(".compact-changelog-row")).toHaveCount(3);
    await page.getByRole("button", { name: /查看全部更新紀錄/ }).click();
    await expect(page.locator("dialog.portal-dialog[open] .changelog-modal-details")).toHaveCount(4);
    await page.locator("dialog.portal-dialog[open] .dialog-header .btn-icon").click();

    // Footer Dual-URL Share Popover
    await page.locator(".footer-share-btn").click();
    const sharePop = page.locator(".footer-share-popover");
    await expect(sharePop).toBeVisible();
    await expect(sharePop).toContainText("jt257.is-a.dev");
    await expect(sharePop).toContainText("pages.dev");

    expect(errors, "Desktop console/page errors").toEqual([]);
    await context.close();
  });

  test("Mobile 390x844: zero overflow, mobile Scheme A controls, MC ID banner, Pending compact card & Tab 4 admin_request private default", async ({
    browser
  }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    // Approved member without minecraftId
    await setupMockPortalApi(page, { persona: "member_no_mcid", announcementsEnabled: true });
    await page.goto("/");
    await page.waitForSelector(".hero-card");

    await assertNoHorizontalOverflow(page, "Mobile Home");
    await expect(page.locator(".scheme-a-controls-mobile")).toBeVisible();
    await expect(page.locator(".mcid-prompt-banner")).toBeVisible();

    // Dismiss MC ID banner
    await page.locator(".mcid-dismiss-btn").click();
    await expect(page.locator(".mcid-prompt-banner")).toHaveCount(0);

    // Go to Suggestions Tab 4 -> admin_request defaults to privateToAdmins checked
    await page.locator(".main-nav button").nth(1).click();
    await page.waitForSelector(".suggest-layout");
    await assertNoHorizontalOverflow(page, "Mobile Suggestions");
    await page.locator(".seg-4 button").nth(3).click();
    await page.locator("select").first().selectOption("admin_request");
    const privateCheckbox = page.locator('input[type="checkbox"]').last();
    await expect(privateCheckbox).toBeChecked();

    // Pending member compact card check (no "登入並" text)
    const pendingPage = await context.newPage();
    await setupMockPortalApi(pendingPage, { persona: "pending", announcementsEnabled: false });
    await pendingPage.goto("/");
    await pendingPage.waitForSelector(".hero-card");
    // Scheme A bar zero-render when disabled
    await expect(pendingPage.locator(".scheme-a-bar")).toHaveCount(0);
    await pendingPage.locator(".main-nav button").nth(1).click();
    await expect(pendingPage.locator(".pending-compact-card")).toBeVisible();
    await expect(pendingPage.locator(".pending-compact-card")).not.toContainText("登入並");
    await assertNoHorizontalOverflow(pendingPage, "Mobile Pending Suggestions");

    expect(errors, "Mobile console/page errors").toEqual([]);
    await context.close();
  });

  test("Owner Admin: queue persists across tab switch, mobile queue bar, Visibility panel & View As dual badges + member option stability", async ({
    browser
  }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    await setupMockPortalApi(page, { persona: "owner", modsLocked: true });
    await page.goto("/");
    await page.waitForSelector(".hero-card");

    // Check @container lock shell grid shows 6 skeleton blocks on desktop
    await expect(page.locator(".vis-lock-shell-grid .vis-skel-block:visible")).toHaveCount(6);

    // Navigate to Admin Console -> Pack Items -> direct Remove into queue
    await page.locator(".main-nav button").nth(2).click();
    await page.waitForSelector(".admin-layout");
    await page.getByRole("tab", { name: /整合包項目管理/ }).click();
    await page.locator(".vis-accordion-card summary").first().click();
    await page.getByRole("button", { name: "移除" }).first().click();
    await expect(page.locator(".queue-sidebar .queue-item")).toHaveCount(1);

    // Switch to Members tab (queue sidebar hides) -> switch back to Pack Items -> queue item persists!
    await page.getByRole("tab", { name: /會員管理/ }).click();
    await expect(page.locator(".queue-sidebar")).toHaveCount(0);
    await expect(page.locator(".member-admin-note").first()).toBeVisible();
    await page.getByRole("tab", { name: /整合包項目管理/ }).click();
    await expect(page.locator(".queue-sidebar .queue-item")).toHaveCount(1);

    // Check Visibility tab: top compact controls + conditional compact sticky bottom bar
    await page.getByRole("tab", { name: /頁面可見度/ }).click();
    const visTopControls = page.locator(".vis-top-controls");
    await expect(visTopControls).toBeVisible();
    await expect(visTopControls).toContainText("靜默儲存");
    await expect(visTopControls.getByRole("button", { name: /預覽草稿/ })).toBeVisible();
    await expect(visTopControls.getByRole("button", { name: /還原變更/ })).toHaveCount(0);
    await expect(page.locator(".vis-sticky-action-bar")).toHaveCount(0);

    // Enable silent save and dirty a visibility option -> bottom compact bar appears with Silent badge
    const silentCheckbox = visTopControls.locator('input[type="checkbox"]');
    await silentCheckbox.check();
    const mergeCheckbox = page.locator('.vis-terminal-merge-card input[type="checkbox"]').first();
    await mergeCheckbox.check();
    await expect(visTopControls.getByRole("button", { name: /還原變更/ })).toBeVisible();
    const visStickyBar = page.locator(".vis-sticky-action-bar");
    await expect(visStickyBar).toBeVisible();
    await expect(visStickyBar).toContainText("尚有 1 項未儲存變更");
    await expect(visStickyBar).toContainText("靜默儲存中");
    await expect(visStickyBar.getByRole("button", { name: /儲存全部變更 \(1\)/ })).toBeVisible();
    await expect(visStickyBar).not.toContainText("預覽草稿");
    await expect(visStickyBar.locator('input[type="checkbox"]')).toHaveCount(0);

    // Revert draft from top controls -> bottom bar hides again
    await visTopControls.getByRole("button", { name: /還原變更/ }).click();
    await expect(visStickyBar).toHaveCount(0);
    await silentCheckbox.uncheck();

    // Check custom View As picker: no native <select>, bilingual preset labels, member pills & 5+ local scroll
    const escapedPortalVersion = CURRENT_PORTAL_VERSION.replace(/\./g, "\\.");
    await expect(page.locator(".footer-version-btn")).toHaveText(new RegExp(`^${escapedPortalVersion}(?: · [0-9a-f]{7})?$`));
    await page.getByRole("button", { name: /開啟帳號選單|Open account menu|Open Account Menu/ }).click();
    await expect(page.locator(".account-dropdown select")).toHaveCount(0);
    const viewAsTrigger = page.locator("#view-as-select");
    await expect(viewAsTrigger).toContainText("關閉預覽視角");
    await viewAsTrigger.click();
    const viewAsPanel = page.locator(".view-as-panel");
    await expect(viewAsPanel).toBeVisible();
    await expect(viewAsPanel).toContainText("關閉預覽視角");
    await expect(viewAsPanel).toContainText("管理員");
    await expect(viewAsPanel).toContainText("已批核會員");
    await expect(viewAsPanel).toContainText("待批核會員");
    await expect(viewAsPanel).toContainText("訪客");
    await expect(viewAsPanel).toContainText("指定成員");

    // Verify 6 specific members trigger local scroll container
    const scrollInfo = await page.locator(".view-as-member-scroll").evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight
    }));
    expect(scrollInfo.scrollHeight).toBeGreaterThan(scrollInfo.clientHeight);

    // Select specific member RailMember via custom option button
    await viewAsPanel.getByRole("option", { name: /RailMember/ }).click();
    await page.waitForTimeout(300);
    await expect(page.locator(".preview-banner")).toContainText("RailMember");
    await expect(page.locator(".footer-version-btn")).toHaveText(CURRENT_PORTAL_VERSION);
    await page.getByRole("button", { name: /開啟帳號選單|Open account menu|Open Account Menu/ }).click();
    await expect(page.locator(".account-dropdown")).toContainText("主管理員");
    await expect(page.locator(".badge-preview-target")).toBeVisible();
    await expect(page.locator("#view-as-select")).toContainText("RailMember");

    // Mobile 390px: open custom View As inside mobile account menu, check zero overflow, then exit back to Preview Off
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#view-as-select").click();
    await assertNoHorizontalOverflow(page, "Mobile Custom View As Picker");
    await page.locator(".view-as-panel").getByRole("option", { name: "關閉預覽視角" }).click();
    await page.waitForTimeout(250);
    await expect(page.locator(".preview-banner")).toHaveCount(0);
    await page.locator(".main-nav button").first().click();
    await expect(page.locator(".vis-lock-shell-grid .vis-skel-block:visible")).toHaveCount(2);

    await page.locator(".main-nav button").nth(2).click();
    await page.getByRole("tab", { name: /整合包項目管理/ }).click();
    await expect(page.locator(".mobile-queue-bar")).toBeVisible();
    await assertNoHorizontalOverflow(page, "Mobile Admin Pack Items");

    expect(errors, "Admin console/page errors").toEqual([]);
    await context.close();
  });

  test("EN Mode Zero CJK Leakage Audit across Home, View As Picker, Launcher Guide, Suggestions & Admin", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    await setupMockPortalApi(page, { persona: "owner", announcementsEnabled: true });
    await page.goto("/");
    await page.waitForSelector(".hero-card");

    // Switch to English
    await page.locator(".lang-toggle").click();
    await expect(page.locator(".hero-title")).toContainText("One-Line");

    // 1) Home + Filter Panel + FAQ + Custom View As Picker (EN pure labels & zero CJK)
    expect(await collectCjkLeaksInEnglishMode(page), "EN Home CJK leaks").toEqual([]);
    await page.getByRole("button", { name: /Open Account Menu/i }).click();
    await page.locator("#view-as-select").click();
    const enViewAsPanel = page.locator(".view-as-panel");
    await expect(enViewAsPanel).toContainText("Preview Off");
    await expect(enViewAsPanel).toContainText("Approved Member");
    await expect(enViewAsPanel).toContainText("Pending Member");
    await expect(enViewAsPanel).toContainText("Guest");
    await expect(enViewAsPanel).toContainText("Specific Members");
    expect(await collectCjkLeaksInEnglishMode(page), "EN View As Picker CJK leaks").toEqual([]);
    // Close View As via Escape (keeps account menu open), then close account menu via Escape
    await page.keyboard.press("Escape");
    await expect(enViewAsPanel).toHaveCount(0);
    await expect(page.locator(".account-dropdown")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".account-dropdown")).toHaveCount(0);

    // 2) Launcher Guide Modal (with recommendations expanded)
    await page.locator(".launcher-entry-card").getByRole("button").click();
    await page.locator(".launcher-recommend-summary").click();
    expect(await collectCjkLeaksInEnglishMode(page), "EN Launcher Guide CJK leaks").toEqual([]);
    await page.locator("dialog.portal-dialog[open] .dialog-header .btn-icon").click();

    // 3) Suggestions Board (all 4 tabs)
    await page.locator(".main-nav button").nth(1).click();
    await page.waitForSelector(".suggest-layout");
    for (let i = 0; i < 4; i++) {
      await page.locator(".seg-4 button").nth(i).click();
      expect(await collectCjkLeaksInEnglishMode(page), `EN Suggestions Tab ${i + 1} CJK leaks`).toEqual([]);
    }

    // 4) Admin Dashboard (Members, Add Mods 3 subtabs, Server Info + Site Content, Visibility)
    await page.locator(".main-nav button").nth(2).click();
    await page.waitForSelector(".admin-layout");
    expect(await collectCjkLeaksInEnglishMode(page), "EN Admin Members CJK leaks").toEqual([]);

    await page.getByRole("tab", { name: "Add Mods / Packs" }).click();
    for (const tabId of ["#add-tab-modrinth", "#add-tab-upload", "#add-tab-external"]) {
      await page.locator(tabId).click();
      expect(await collectCjkLeaksInEnglishMode(page), `EN Admin ${tabId} CJK leaks`).toEqual([]);
    }

    await page.getByRole("tab", { name: "Server Info" }).click();
    expect(await collectCjkLeaksInEnglishMode(page), "EN Admin Server Info CJK leaks").toEqual([]);

    await page.getByRole("tab", { name: "Visibility" }).click();
    expect(await collectCjkLeaksInEnglishMode(page), "EN Admin Visibility CJK leaks").toEqual([]);

    expect(errors, "EN audit console/page errors").toEqual([]);
    await context.close();
  });

  test("v1.8.1: 10-member scrollable account menu (iPad & Mobile), Group B +11 -> 27 launchers, merge lock standalone/batch save, MC ID alignment & mobile zero overflow", async ({
    browser
  }) => {
    const errors: string[] = [];
    const bundlePayloads: Array<{ packDisplay?: { settings?: { mergeInstallTerminalLocks?: boolean } } }> = [];

    // 1) Desktop 1280x800: MC ID prompt inner aligns with .hero-card (<= 2px) & Group B (+11) expands to 27 launchers
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    const dPage = await desktopCtx.newPage();
    dPage.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    dPage.on("pageerror", (err) => errors.push(err.message));

    await setupMockPortalApi(dPage, { persona: "member_no_mcid", announcementsEnabled: true });
    await dPage.goto("/");
    await dPage.waitForSelector(".hero-card");
    await dPage.waitForSelector(".mcid-prompt-inner");

    const align = await dPage.evaluate(() => {
      const mcid = document.querySelector(".mcid-prompt-inner")!.getBoundingClientRect();
      const hero = document.querySelector(".hero-card")!.getBoundingClientRect();
      return { leftDiff: Math.abs(mcid.left - hero.left), rightDiff: Math.abs(mcid.right - hero.right) };
    });
    expect(align.leftDiff, "MC ID inner left alignment vs hero-card").toBeLessThanOrEqual(2);
    expect(align.rightDiff, "MC ID inner right alignment vs hero-card").toBeLessThanOrEqual(2);

    // Open Launcher Guide Modal -> expand Group B (+11) -> verify all 27 launchers render without Shiginima
    await dPage.locator(".launcher-entry-card").getByRole("button").click();
    const guideModal = dPage.locator("dialog.portal-dialog[open]");
    await expect(guideModal.locator(".launcher-acc-item")).toHaveCount(16); // 9 Auto + 7 Popular B
    await guideModal.getByRole("button", { name: /顯示其餘 11 款啟動器/ }).click();
    await expect(guideModal.locator(".launcher-acc-item")).toHaveCount(27);
    await expect(guideModal).not.toContainText("Shiginima");
    await guideModal.locator(".dialog-header .btn-icon").click();

    await desktopCtx.close();

    // 2) iPad Landscape (1024x768) & Mobile (390x844) with 10 members: scrollable account dropdown & logout reachable
    for (const vp of [
      { label: "iPad Landscape 1024x768", width: 1024, height: 768 },
      { label: "Mobile 390x844", width: 390, height: 844 }
    ]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, serviceWorkers: "block" });
      const page = await ctx.newPage();
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(`${vp.label}: ${msg.text()}`);
      });
      page.on("pageerror", (err) => errors.push(`${vp.label}: ${err.message}`));

      await setupMockPortalApi(page, {
        persona: "owner",
        announcementsEnabled: true,
        extraMemberCount: 4, // 6 base + 4 extra = 10 members
        onVisibilityBundle: (b) => {
          bundlePayloads.push(b as { packDisplay?: { settings?: { mergeInstallTerminalLocks?: boolean } } });
        }
      });
      await page.goto("/");
      await page.waitForSelector(".hero-card");

      if (vp.width === 390) {
        await assertNoHorizontalOverflow(page, "Mobile Home (3-step banner & recent updates)");
      }

      // Open account menu + expand custom View As picker with 10 members
      await page.getByRole("button", { name: /開啟帳號選單|Open account menu|Open Account Menu/ }).click();
      await page.locator("#view-as-select").click();
      const dropdown = page.locator(".account-dropdown");
      await expect(dropdown).toBeVisible();
      await expect(page.locator(".view-as-member-option")).toHaveCount(10);

      const ddMetrics = await dropdown.evaluate((el) => {
        const cs = window.getComputedStyle(el);
        return {
          overflowY: cs.overflowY,
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight
        };
      });
      expect(["auto", "scroll"]).toContain(ddMetrics.overflowY);
      await assertNoHorizontalOverflow(page, `${vp.label} 10-member account dropdown`);

      const logoutBtn = dropdown.getByRole("menuitem", { name: /登出|Sign Out/ });
      await logoutBtn.scrollIntoViewIfNeeded();
      await expect(logoutBtn).toBeVisible();
      const logoutBox = await logoutBtn.boundingBox();
      expect(logoutBox).not.toBeNull();
      expect(logoutBox!.y + logoutBox!.height).toBeLessThanOrEqual(vp.height + 1);

      // Navigate to Admin Visibility panel & verify merge card standalone + batch save
      if (vp.width === 390) {
        await page.keyboard.press("Escape"); // close View As
        await page.keyboard.press("Escape"); // close account dropdown
        await page.locator(".main-nav button").nth(2).click();
        await page.waitForSelector(".admin-layout");
        await page.getByRole("tab", { name: /頁面可見度|Visibility/ }).click();
        const mergeCard = page.locator(".vis-terminal-merge-card");
        await expect(mergeCard).toBeVisible();
        // Zero false-positive Unsaved badges on initial load
        await expect(page.locator(".vis-dirty-badge")).toHaveCount(0);

        const standaloneMergeSave = mergeCard.getByRole("button", { name: /儲存合併設定|Save Merge Settings/ });
        await expect(standaloneMergeSave).toBeVisible();
        await expect(standaloneMergeSave).toBeDisabled();

        // Toggle merge lock -> Unsaved badge appears, both standalone & batch buttons enable
        await mergeCard.locator('input[type="checkbox"]').first().check();
        await expect(mergeCard.locator(".vis-dirty-badge")).toHaveText(/未儲存|Unsaved/);
        await expect(standaloneMergeSave).toBeEnabled();
        await assertNoHorizontalOverflow(page, "Mobile 390px Admin Visibility Panel");
        const assertButtonGaps = async (label: string) => {
          const violations = await page.evaluate(() => {
            const out: string[] = [];
            const bars = document.querySelectorAll(".section-toolbar, .vis-top-controls, .vis-sticky-action-bar");
            for (const bar of Array.from(bars)) {
              const controls = Array.from(bar.querySelectorAll("button, select")).filter((el) => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
              });
              for (let i = 0; i < controls.length; i++) {
                for (let j = i + 1; j < controls.length; j++) {
                  const a = controls[i].getBoundingClientRect();
                  const b = controls[j].getBoundingClientRect();
                  const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                  if (overlapY > 2) {
                    const gapX = b.left >= a.left ? b.left - a.right : a.left - b.right;
                    if (gapX < 5.5) {
                      out.push(`${bar.className}: gapX=${gapX.toFixed(1)}px`);
                    }
                  } else {
                    const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                    if (overlapX > 2) {
                      const gapY = b.top >= a.top ? b.top - a.bottom : a.top - b.bottom;
                      if (gapY < 5.5) {
                        out.push(`${bar.className}: gapY=${gapY.toFixed(1)}px`);
                      }
                    }
                  }
                }
              }
            }
            return out;
          });
          expect(violations, `${label} button/select spacing >= 6px`).toEqual([]);
        };
        await assertButtonGaps("Mobile 390px");
        await page.setViewportSize({ width: 360, height: 740 });
        await assertNoHorizontalOverflow(page, "Mobile 360px Admin Visibility Panel");
        await assertButtonGaps("Mobile 360px");
        await page.setViewportSize({ width: 390, height: 844 });

        // Click top batch save button -> sends PUT /api/admin/visibility-bundle with mergeInstallTerminalLocks: true
        const prevCount = bundlePayloads.length;
        await page.locator(".section-toolbar").getByRole("button", { name: /儲存全部變更 \(1\)/ }).click();
        await expect.poll(() => bundlePayloads.length).toBeGreaterThan(prevCount);
        expect(bundlePayloads[bundlePayloads.length - 1]?.packDisplay?.settings?.mergeInstallTerminalLocks).toBe(true);
        await expect(mergeCard.locator(".vis-dirty-badge")).toHaveCount(0);
        await expect(standaloneMergeSave).toBeDisabled();
      }

      await ctx.close();
    }

    expect(errors, "v1.8.1 regression console/page errors").toEqual([]);
  });

  test("v1.8.2 polish: locked hides detected badge, single-server omits 主, bilingual note split, custom avatar hides palette, long changelog dedup & RAM tab cache", async ({
    browser
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: "block",
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    await setupMockPortalApi(page, { persona: "owner", announcementsEnabled: false });

    // Override specific endpoints to exercise v1.8.2 scenarios
    const verboseChangesZh = Array.from({ length: 6 }, (_, i) => `更新鐵路模組 ${i + 1}`);
    const verboseChangesEn = Array.from({ length: 6 }, (_, i) => `Updated rail mod ${i + 1}`);
    await page.route("**/api/server-status", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          visible: true,
          checkedAt: "2026-03-04T10:00:00.000Z",
          cached: false,
          primary: { configured: true, online: false, playersOnline: 0, playersMax: 0 },
          backup: { configured: false, online: false, playersOnline: 0, playersMax: 0 }
        })
      });
    });
    await page.route("**/api/server-info", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          hasAddress: true,
          authorized: true,
          address: "play.example.com"
        })
      });
    });
    await page.route("**/api/pack*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          generatedAt: "2026-03-01T00:00:00.000Z",
          mcVersion: "1.19.4",
          fabricLoaderMin: "0.18.4",
          mtrVersion: "3.2.2-hotfix-1",
          categories: [{ id: "performance", nameZh: "效能與畫質優化", nameEn: "Performance & Visuals", order: 0 }],
          mods: [
            {
              path: "mods/sodium.pw.toml",
              name: "Sodium",
              slug: "sodium",
              filename: "sodium-fabric-mc1.19.4-0.4.10.jar",
              side: "client",
              optional: true,
              optionalDefault: true,
              optionalDescription: "unsup: 需配合 Sodium; Required with Sodium",
              versionLabel: "0.4.10",
              downloadUrl: "https://example.com/sodium.jar",
              sourceUrl: "https://modrinth.com/mod/sodium",
              categoryId: "performance",
              mtr3Locked: false,
              descriptionZh: "畫面幀率優化模組",
              descriptionEn: "Modern rendering optimization mod"
            }
          ],
          resourcePacks: []
        })
      });
    });
    await page.route("**/api/changelog*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          mode: "summary",
          page: 1,
          hasMore: false,
          items: [
            {
              id: "cl-long",
              createdAt: "2026-03-04T10:00:00.000Z",
              summaryZh: verboseChangesZh.join("、"),
              summaryEn: verboseChangesEn.join(", "),
              changesZh: verboseChangesZh,
              changesEn: verboseChangesEn
            }
          ]
        })
      });
    });
    await page.route("**/api/bootstrap", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          authenticated: true,
          user: {
            id: "owner-1",
            displayName: "AdminOwner",
            role: "owner",
            status: "approved",
            avatarColor: "#0b3c5d",
            avatarDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=",
            initials: "AO",
            minecraftId: "JustinTse257",
            devMode: true,
            createdAt: "2026-01-01T00:00:00.000Z"
          },
          config: {
            siteNameZh: "JustinTse257MTR 伺服器",
            siteNameEn: "JustinTse257MTR Server",
            mcVersion: "1.19.4",
            fabricLoaderMin: "0.18.4",
            mtrVersion: "3.2.2-hotfix-1",
            macInstallCmd: "curl -sL https://example.com/install.sh | bash",
            winInstallCmd: "",
            linuxInstallCmd: "curl -sL https://example.com/install-linux.sh | bash",
            inviteRequired: true,
            aternosModsUrl: "https://aternos.org/content/",
            repoUrl: "https://github.com/JustinTse257/JustinTse257MTR",
            commitSha: "abc1234",
            visibility: {
              site_maintenance: { visible: true },
              server_connection: { visible: true },
              install_sync: { visible: true },
              install_sync_windows: {
                visible: false,
                displayMode: "notice",
                messageZh: "已鎖定",
                messageEn: "Locked"
              },
              install_sync_macos: { visible: true },
              install_sync_linux: { visible: true },
              mods: { visible: true },
              resourcepacks: { visible: true },
              suggestions: { visible: true }
            }
          }
        })
      });
    });

    await page.goto("/");
    await page.waitForSelector(".hero-card");

    // 1) Locked detected OS (Windows) shows uniform grid and NEVER shows detected strip/badge
    await expect(page.locator(".cmd-card-hero")).toHaveCount(0);
    await expect(page.locator(".cmd-detected-strip")).toHaveCount(0);
    await expect(page.locator(".cmd-detected-badge")).toHaveCount(0);
    await expect(page.locator(".cmd-card-locked")).toHaveCount(1);
    await expect(page.locator(".cmd-card-locked .cmd-title")).toHaveText("Windows");

    // 2) Single-server omits redundant "主"
    await expect(page.locator(".server-status-pills")).toContainText("伺服器狀態：離線");
    await expect(page.locator(".server-status-pills")).not.toContainText("主伺服器");
    await expect(page.locator(".server-addr-label").first()).toHaveText("連線位址");

    // 3) Mod card removes unsup: prefix & splits bilingual note in ZH
    const optNote = page.locator(".item-option-note").first();
    await expect(optNote).toContainText("ⓘ 提示： 需配合 Sodium");
    await expect(optNote).not.toContainText("unsup:");
    await expect(optNote).not.toContainText("Required with Sodium");

    // 4) Full changelog modal compacts verbose >2-item title when expanded
    await page.getByRole("button", { name: /查看全部更新紀錄/ }).click();
    const clDetails = page.locator("dialog.portal-dialog[open] .changelog-modal-details").first();
    await clDetails.locator("summary").click();
    const titleText = await clDetails.locator(".changelog-modal-title").innerText();
    expect(titleText).toContain("6 項變動");
    expect(titleText).not.toContain("更新鐵路模組 6");
    await page.locator("dialog.portal-dialog[open] .dialog-header .btn-icon").click();

    // 5) Profile settings hides default avatar color swatches when custom avatar image is set
    await page.getByRole("button", { name: /開啟帳號選單|Open account menu|Open Account Menu/ }).click();
    await page.getByRole("menuitem", { name: /個人設定|Profile Settings/ }).click();
    const profileDialog = page.locator("dialog.portal-dialog[open]");
    await expect(profileDialog).toBeVisible();
    await expect(profileDialog.locator(".color-swatches")).toHaveCount(0);
    await profileDialog.locator(".dialog-header .btn-icon").click();

    // 6) RAM-only tab switch: Home -> Board -> Home keeps cached changelog & server status without Loading flash
    await page.locator(".main-nav button").nth(1).click();
    await expect(page.locator(".suggest-layout")).toBeVisible();
    await page.locator(".main-nav button").first().click();
    await expect(page.locator(".server-status-pills")).toContainText("伺服器狀態：離線");
    await expect(page.locator(".compact-changelog-list")).toBeVisible();
    await expect(page.locator(".compact-changelog-card")).not.toContainText("載入中...");

    // 7) EN mode: bilingual note contains English only with zero CJK
    await page.locator(".lang-toggle").click();
    await expect(optNote).toContainText("ⓘ Note: Required with Sodium");
    await expect(optNote).not.toContainText("unsup:");
    expect(CJK_REGEX.test(await optNote.innerText())).toBe(false);

    expect(errors, "v1.8.2 polish console/page errors").toEqual([]);
    await context.close();
  });

  test("v1.8.2: 4-viewport + landscape geometry audit (overflow, card spacing, placeholder truncation, sticky/fixed bars, footer share popover & icon consistency)", async ({
    browser
  }) => {
    const errors: string[] = [];

    const CARD_BLOCK_SELECTOR = [
      ".card",
      ".cmd-card",
      ".cmd-card-locked-merged",
      ".launcher-entry-card",
      ".server-addr-card",
      ".install-three-step-banner",
      ".install-grid",
      ".install-scheme-c",
      ".install-pending-bar",
      ".install-gate",
      ".faq-item",
      ".flat-faq-item",
      ".compact-changelog-row",
      ".item-card",
      ".pack-filter-panel",
      ".board-item",
      ".poll-card",
      ".pending-compact-card",
      ".safe-site-item",
      ".safe-site-group",
      ".vis-admin-card",
      ".vis-terminal-merge-card",
      ".vis-suggestion-settings-card",
      ".vis-pinned-notices-card",
      ".site-content-block",
      ".site-content-item-card",
      ".site-content-row",
      ".member-row",
      ".update-row",
      ".aternos-row",
      ".batch-queue-row",
      ".trash-card",
      ".launcher-acc-item",
      ".notice-card",
      ".panel"
    ].join(", ");

    const allOverflowViolations: string[] = [];
    const allSpacingViolations: string[] = [];
    const allPlaceholderViolations: string[] = [];
    const allOverlayViolations: string[] = [];
    const allEmojiButtonViolations: string[] = [];

    const scanPageGeometry = async (page: Page, contextLabel: string) => {
      const report = await page.evaluate(
        ({ selector, label }) => {
          const MIN_GAP_PX = 8;
          const overflow: string[] = [];
          const spacing: string[] = [];
          const placeholders: string[] = [];
          const overlays: string[] = [];
          const emojiButtons: string[] = [];

          // 1) Horizontal overflow check (scrollWidth <= innerWidth)
          const sw = document.documentElement.scrollWidth;
          const iw = window.innerWidth;
          if (sw > iw + 1) {
            overflow.push(`[${label}] horizontal overflow: scrollWidth=${sw} > innerWidth=${iw}`);
          }

          // 2) Adjacent vertical card spacing >= 8px
          const isWhitelistedPair = (a: Element, b: Element): boolean => {
            if (a.closest('[role="tablist"]') || b.closest('[role="tablist"]')) return true;
            const aDialog = a.closest("dialog[open]");
            const bDialog = b.closest("dialog[open]");
            if (aDialog !== bDialog) return true;
            return false;
          };

          const isVisibleElement = (el: Element): boolean => {
            const closedDialog = el.closest("dialog:not([open])");
            if (closedDialog) return false;
            const style = window.getComputedStyle(el);
            if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
              return false;
            }
            const rect = el.getBoundingClientRect();
            return rect.width >= 8 && rect.height >= 8;
          };

          const isVisibleInFlow = (el: Element): boolean => {
            if (!isVisibleElement(el)) return false;
            const style = window.getComputedStyle(el);
            return style.position !== "fixed";
          };

          const describeEl = (el: Element): string => {
            const tag = el.tagName.toLowerCase();
            const idPart = el.id ? `#${el.id}` : "";
            const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 3).join(".") : "";
            return cls ? `${tag}${idPart}.${cls}` : `${tag}${idPart}`;
          };

          const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisibleInFlow);
          const items = nodes.map((el, idx) => {
            const rect = el.getBoundingClientRect();
            return { el, idx, rect, desc: describeEl(el) };
          });

          const horizOverlap = (a: DOMRect, b: DOMRect) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4;

          const seen = new Set<string>();
          for (let i = 0; i < items.length; i++) {
            const prev = items[i];
            let minGap = Infinity;
            const directBelow: typeof items = [];

            for (let j = 0; j < items.length; j++) {
              if (i === j) continue;
              const next = items[j];
              if (prev.el.contains(next.el) || next.el.contains(prev.el)) continue;
              if (!horizOverlap(prev.rect, next.rect)) continue;
              if (isWhitelistedPair(prev.el, next.el)) continue;

              const gap = next.rect.top - prev.rect.bottom;
              if (gap < -1) continue;
              if (gap < minGap - 0.5) {
                minGap = gap;
                directBelow.length = 0;
                directBelow.push(next);
              } else if (Math.abs(gap - minGap) <= 0.5) {
                directBelow.push(next);
              }
            }

            if (minGap < MIN_GAP_PX) {
              for (const next of directBelow) {
                const key = `${prev.desc}|${next.desc}|${Math.round(prev.rect.bottom)}|${Math.round(next.rect.top)}`;
                if (seen.has(key)) continue;
                seen.add(key);
                spacing.push(
                  `[${label}] gap=${minGap.toFixed(2)}px (< ${MIN_GAP_PX}px) between ${prev.desc} (bottom=${prev.rect.bottom.toFixed(1)}) and ${next.desc} (top=${next.rect.top.toFixed(1)})`
                );
              }
            }
          }

          // 3) Visible <input placeholder> Canvas measureText truncation check
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          if (ctx) {
            const activeDialog = document.querySelector("dialog[open]");
            const inputRoot = activeDialog || document;
            const inputs = Array.from(inputRoot.querySelectorAll("input[placeholder]"));
            for (const rawEl of inputs) {
              const input = rawEl as HTMLInputElement;
              const inputType = (input.type || "text").toLowerCase();
              if (["checkbox", "radio", "hidden", "color", "file", "range", "button", "submit"].includes(inputType)) {
                continue;
              }
              if (!isVisibleElement(input)) continue;
              const ph = (input.getAttribute("placeholder") || "").trim();
              if (!ph) continue;

              const cs = window.getComputedStyle(input);
              const padL = parseFloat(cs.paddingLeft) || 0;
              const padR = parseFloat(cs.paddingRight) || 0;
              const inputRect = input.getBoundingClientRect();

              // Account for absolutely positioned sibling icons/buttons overlapping inside the input box
              let overlayRightPx = 0;
              const parent = input.parentElement;
              if (parent) {
                for (const sib of Array.from(parent.children)) {
                  if (sib === input || !isVisibleElement(sib)) continue;
                  const sibCs = window.getComputedStyle(sib);
                  if (sibCs.position !== "absolute") continue;
                  const sibRect = sib.getBoundingClientRect();
                  const overlapX = Math.min(inputRect.right, sibRect.right) - Math.max(inputRect.left, sibRect.left);
                  const overlapY = Math.min(inputRect.bottom, sibRect.bottom) - Math.max(inputRect.top, sibRect.top);
                  if (overlapX > 0 && overlapY > 0 && sibRect.left > inputRect.left + inputRect.width / 2) {
                    overlayRightPx = Math.max(overlayRightPx, inputRect.right - sibRect.left);
                  }
                }
              }

              const availableWidth = input.clientWidth - padL - Math.max(padR, overlayRightPx);
              const fontStr = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
              ctx.font = fontStr;
              const measuredWidth = ctx.measureText(ph).width;

              if (measuredWidth > availableWidth + 2) {
                placeholders.push(
                  `[${label}] input placeholder truncated on ${describeEl(input)}: measured=${measuredWidth.toFixed(1)}px > available=${availableWidth.toFixed(1)}px ("${ph}")`
                );
              }
            }
          }

          // 4) Fixed/Sticky bar clearance & z-index checks (when no modal dialog is covering the viewport)
          if (!document.querySelector("dialog[open]")) {
            const topbar = document.querySelector(".topbar");
            if (topbar && isVisibleElement(topbar)) {
              const topRect = topbar.getBoundingClientRect();
              const topZ = parseInt(window.getComputedStyle(topbar).zIndex || "0", 10);
              if (topZ < 40) {
                overlays.push(`[${label}] .topbar z-index too low (${topZ})`);
              }
              const mainEl = document.querySelector("main.container");
              if (mainEl && window.scrollY === 0) {
                const firstVisibleChild = Array.from(mainEl.children).find(isVisibleInFlow);
                if (firstVisibleChild) {
                  const childRect = firstVisibleChild.getBoundingClientRect();
                  if (childRect.top < topRect.bottom + 8) {
                    overlays.push(
                      `[${label}] topbar overlaps or crowds first main element ${describeEl(firstVisibleChild)} (gap=${(childRect.top - topRect.bottom).toFixed(1)}px)`
                    );
                  }
                }
              }
            }

            const visSticky = document.querySelector(".vis-sticky-action-bar");
            if (visSticky && isVisibleElement(visSticky)) {
              const stickyRect = visSticky.getBoundingClientRect();
              const stickyZ = parseInt(window.getComputedStyle(visSticky).zIndex || "0", 10);
              if (stickyZ < 20) {
                overlays.push(`[${label}] .vis-sticky-action-bar z-index too low (${stickyZ})`);
              }
              const stickyPrev = visSticky.previousElementSibling;
              if (stickyPrev && isVisibleInFlow(stickyPrev)) {
                const prevRect = stickyPrev.getBoundingClientRect();
                const gap = stickyRect.top - prevRect.bottom;
                if (gap < 8 && gap > -1) {
                  overlays.push(
                    `[${label}] .vis-sticky-action-bar too close to previous element ${describeEl(stickyPrev)} (gap=${gap.toFixed(1)}px)`
                  );
                }
              }
            }
          }

          // 5) Primary action button emoji check (nav, footer share, install copy, pack/suggestion tabs)
          const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
          const primaryBtns = document.querySelectorAll(
            ".main-nav .nav-btn, .footer-share-btn, .cmd-card button, .pack-tablist button, .seg-4 button"
          );
          for (const btn of Array.from(primaryBtns)) {
            if (!isVisibleElement(btn)) continue;
            const txt = (btn.textContent || "").trim();
            if (emojiRegex.test(txt)) {
              emojiButtons.push(`[${label}] primary button contains system emoji: ${describeEl(btn)} -> "${txt}"`);
            }
          }

          return { overflow, spacing, placeholders, overlays, emojiButtons };
        },
        { selector: CARD_BLOCK_SELECTOR, label: contextLabel }
      );

      allOverflowViolations.push(...report.overflow);
      allSpacingViolations.push(...report.spacing);
      allPlaceholderViolations.push(...report.placeholders);
      allOverlayViolations.push(...report.overlays);
      allEmojiButtonViolations.push(...report.emojiButtons);
    };

    const verifyFooterSharePopover = async (
      page: Page,
      vp: { label: string; width: number; height: number }
    ) => {
      const isCompact = vp.width < 640 || vp.height <= 500;
      const shareBtn = page.locator(".footer-share-btn");
      await shareBtn.scrollIntoViewIfNeeded();
      await shareBtn.click();

      const popover = page.locator(".footer-share-popover");
      await expect(popover, `${vp.label} share popover visible`).toBeVisible();
      // Wait for 160ms entry animation to settle before reading bounding rects
      await page.waitForTimeout(200);

      const metrics = await page.evaluate(() => {
        const pop = document.querySelector(".footer-share-popover") as HTMLElement;
        const btn = document.querySelector(".footer-share-btn") as HTMLElement;
        const popRect = pop.getBoundingClientRect();
        const btnRect = btn.getBoundingClientRect();
        const popStyle = window.getComputedStyle(pop);
        const arrowXRaw = pop.style.getPropertyValue("--share-arrow-x") || popStyle.getPropertyValue("--share-arrow-x");
        const arrowX = parseFloat(arrowXRaw);
        const rows = Array.from(pop.querySelectorAll(".footer-share-row")).map((row) => {
          const rStyle = window.getComputedStyle(row);
          const metaRect = row.querySelector(".footer-share-meta")!.getBoundingClientRect();
          const actRect = row.querySelector(".footer-share-actions")!.getBoundingClientRect();
          const domainEl = row.querySelector(".footer-share-domain") as HTMLElement;
          const descEl = row.querySelector(".footer-share-desc") as HTMLElement;
          return {
            display: rStyle.display,
            bg: rStyle.backgroundColor,
            metaRight: metaRect.right,
            actionsLeft: actRect.left,
            domainVisible: window.getComputedStyle(domainEl).display !== "none",
            domainText: (domainEl.textContent || "").trim(),
            domainScrollWidth: domainEl.scrollWidth,
            domainClientWidth: domainEl.clientWidth,
            descVisible: window.getComputedStyle(descEl).display !== "none",
            descText: (descEl.textContent || "").trim()
          };
        });
        const sepMeta = document.querySelector(".footer-sep-meta");
        const footerRow = document.querySelector(".footer-row") as HTMLElement | null;
        const mainGroup = document.querySelector(".footer-group-main") as HTMLElement | null;
        const metaGroup = document.querySelector(".footer-group-meta") as HTMLElement | null;
        const mainRect = mainGroup?.getBoundingClientRect();
        const metaRect = metaGroup?.getBoundingClientRect();
        const rowRect = footerRow?.getBoundingClientRect();
        const footerWrapped =
          mainRect && metaRect
            ? Math.abs(mainRect.top + mainRect.height / 2 - (metaRect.top + metaRect.height / 2)) > 6
            : false;
        const lastMainChildClass = mainGroup?.lastElementChild?.className || "";
        return {
          left: popRect.left,
          right: popRect.right,
          top: popRect.top,
          bottom: popRect.bottom,
          btnTop: btnRect.top,
          btnCenterX: btnRect.left + btnRect.width / 2,
          arrowX,
          position: popStyle.position,
          innerWidth: window.innerWidth,
          contentWidth: document.documentElement.clientWidth || document.body.getBoundingClientRect().width,
          innerHeight: window.innerHeight,
          rows,
          sepMetaDisplay: sepMeta ? window.getComputedStyle(sepMeta).display : "none",
          footerWrapped,
          footerRowRight: rowRect ? rowRect.right : 0,
          footerRowFlexDirection: footerRow ? window.getComputedStyle(footerRow).flexDirection : "",
          lastMainChildClass
        };
      });

      // Unified speech-bubble positioning above the share button (never fixed to viewport bottom)
      expect(metrics.position, `${vp.label} share bubble uses absolute positioning`).toBe("absolute");
      expect(
        metrics.bottom,
        `${vp.label} share bubble sits above share button without overlapping it (bottom=${metrics.bottom}, btnTop=${metrics.btnTop})`
      ).toBeLessThanOrEqual(metrics.btnTop - 6);

      // Completely inside viewport
      expect(metrics.left, `${vp.label} share popover left >= 0`).toBeGreaterThanOrEqual(0);
      expect(metrics.top, `${vp.label} share popover top >= 0`).toBeGreaterThanOrEqual(0);
      expect(metrics.right, `${vp.label} share popover right <= contentWidth`).toBeLessThanOrEqual(
        metrics.contentWidth + 1
      );
      expect(metrics.bottom, `${vp.label} share popover bottom <= innerHeight`).toBeLessThanOrEqual(
        metrics.innerHeight + 1
      );

      // Caret horizontally aligns with share button center
      expect(Number.isFinite(metrics.arrowX), `${vp.label} share bubble sets --share-arrow-x`).toBe(true);
      expect(
        Math.abs(metrics.left + metrics.arrowX - metrics.btnCenterX),
        `${vp.label} share bubble caret aligns with share button center`
      ).toBeLessThanOrEqual(2);

      // Two card rows with horizontal meta + actions alignment
      expect(metrics.rows).toHaveLength(2);
      for (const r of metrics.rows) {
        expect(r.display).toBe("flex");
        expect(r.bg).not.toBe("rgba(0, 0, 0, 0)");
        expect(r.actionsLeft, `${vp.label} share row actions right of meta`).toBeGreaterThanOrEqual(r.metaRight - 1);
      }

      if (isCompact) {
        const rightMargin = metrics.contentWidth - metrics.right;
        expect(
          Math.abs(metrics.left - rightMargin),
          `${vp.label} mobile/landscape bubble centered horizontally (left=${metrics.left}, right=${metrics.right}, contentWidth=${metrics.contentWidth}, innerWidth=${metrics.innerWidth})`
        ).toBeLessThanOrEqual(2);
        expect(metrics.rows[0].domainVisible).toBe(false);
        expect(metrics.rows[0].descVisible).toBe(true);
        expect(metrics.rows[0].descText).toBe("日常首選 · 支援內地直連");
        expect(metrics.rows[1].domainVisible).toBe(false);
        expect(metrics.rows[1].descVisible).toBe(true);
        expect(metrics.rows[1].descText).toBe("主網址無法連線時使用");
      } else {
        expect(metrics.rows[0].domainVisible).toBe(true);
        expect(metrics.rows[0].domainText).toBe("justintse257mtr-server-web.jt257.is-a.dev");
        expect(
          metrics.rows[0].domainScrollWidth,
          `${vp.label} primary domain displays completely without ellipsis truncation (scrollWidth=${metrics.rows[0].domainScrollWidth}, clientWidth=${metrics.rows[0].domainClientWidth})`
        ).toBeLessThanOrEqual(metrics.rows[0].domainClientWidth + 1);
        expect(metrics.rows[0].descVisible).toBe(false);
        expect(metrics.rows[1].domainVisible).toBe(true);
        expect(metrics.rows[1].domainText).toBe("justintse257mtr-server-web.pages.dev");
        expect(
          metrics.rows[1].domainScrollWidth,
          `${vp.label} backup domain displays completely without ellipsis truncation`
        ).toBeLessThanOrEqual(metrics.rows[1].domainClientWidth + 1);
        expect(metrics.rows[1].descVisible).toBe(false);
      }

      expect(metrics.footerRowFlexDirection, `${vp.label} footer-row uses horizontal row wrap`).toBe("row");
      expect(metrics.footerRowRight, `${vp.label} footer-row has no horizontal overflow`).toBeLessThanOrEqual(
        metrics.contentWidth + 1
      );
      if (metrics.footerWrapped) {
        expect(metrics.sepMetaDisplay, `${vp.label} hides meta separator dot when wrapped`).toBe("none");
      } else {
        expect(metrics.sepMetaDisplay, `${vp.label} shows meta separator dot when on single line`).not.toBe("none");
      }
      if (vp.width <= 640) {
        expect(metrics.lastMainChildClass).toContain("footer-share-wrap");
      }

      await page.keyboard.press("Escape");
      await expect(popover).toHaveCount(0);
    };

    const viewports = [
      {
        label: "Android 360x780",
        width: 360,
        height: 780,
        hasTouch: true,
        userAgent:
          "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
      },
      {
        label: "Mobile 390x844",
        width: 390,
        height: 844,
        hasTouch: true,
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
      },
      {
        label: "Tablet 768x1024",
        width: 768,
        height: 1024,
        hasTouch: true,
        userAgent:
          "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
      },
      {
        label: "Desktop 1280x800",
        width: 1280,
        height: 800,
        hasTouch: false,
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
      }
    ];

    for (const vp of viewports) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.hasTouch,
        serviceWorkers: "block",
        userAgent: vp.userAgent
      });
      const page = await ctx.newPage();
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(`${vp.label}: ${msg.text()}`);
      });
      page.on("pageerror", (err) => errors.push(`${vp.label}: ${err.message}`));

      await setupMockPortalApi(page, { persona: "owner", announcementsEnabled: true });
      await page.goto("/");
      await page.waitForSelector(".hero-card");
      await page.waitForSelector(".launcher-entry-card");

      // Explicit check: .launcher-entry-card has clear vertical gap below the last OS install card
      const launcherGap = await page.evaluate(() => {
        const cmdCards = Array.from(document.querySelectorAll(".cmd-card"));
        const lastBottom = Math.max(...cmdCards.map((el) => el.getBoundingClientRect().bottom));
        const entryTop = document.querySelector(".launcher-entry-card")!.getBoundingClientRect().top;
        return entryTop - lastBottom;
      });
      expect(launcherGap, `${vp.label} .launcher-entry-card gap below OS cards`).toBeGreaterThanOrEqual(12);

      // Footer share popover check on all 4 primary viewports
      await verifyFooterSharePopover(page, vp);
      await page.evaluate(() => window.scrollTo(0, 0));

      // 1) Home (Mods tab + expanded filter panel + Resource Packs tab + Launcher Guide Modal)
      await scanPageGeometry(page, `${vp.label} Home (Mods)`);

      // Verify topbar primary row stays single-line with '?' help button (no overflow / no wrap)
      const topbarCheck = await page.evaluate(() => {
        const row = document.querySelector(".topbar-row-primary") as HTMLElement | null;
        const helpBtn = document.querySelector(".help-trigger-btn") as HTMLElement | null;
        const langBtn = document.querySelector(".lang-toggle") as HTMLElement | null;
        const rightWrap = document.querySelector(".topbar-right") as HTMLElement | null;
        if (!row || !helpBtn || !langBtn || !rightWrap) return { ok: false, reason: "missing elements" };
        const rowR = row.getBoundingClientRect();
        const helpR = helpBtn.getBoundingClientRect();
        const langR = langBtn.getBoundingClientRect();
        const rightR = rightWrap.getBoundingClientRect();
        const sameLine = Math.abs(helpR.top + helpR.height / 2 - (langR.top + langR.height / 2)) <= 6;
        const noOverlap = helpR.right <= langR.left + 0.5;
        const inBounds = rightR.right <= window.innerWidth + 1 && rowR.height <= 68;
        return {
          ok: sameLine && noOverlap && inBounds,
          reason: `sameLine=${sameLine} noOverlap=${noOverlap} inBounds=${inBounds} rowH=${rowR.height.toFixed(1)}`
        };
      });
      expect(topbarCheck.ok, `${vp.label} topbar single-line with ? button (${topbarCheck.reason})`).toBe(true);

      // Verify Help Center Drawer geometry across all 4 viewports (gap >= 6px, zero overlap/overflow)
      await page.locator(".help-trigger-btn").click();
      await page.waitForSelector("dialog.help-drawer-dialog[open]");
      await page.waitForTimeout(240);
      const helpDrawerReport = await page.locator("dialog.help-drawer-dialog[open]").evaluate((dlg, label) => {
        const MIN_GAP = 6;
        const issues: string[] = [];
        const dlgEl = dlg as HTMLElement;
        const dlgRect = dlgEl.getBoundingClientRect();
        if (dlgRect.left < -1 || dlgRect.right > window.innerWidth + 1 || dlgRect.bottom > window.innerHeight + 1) {
          issues.push(
            `[${label}] help drawer out of viewport: L=${dlgRect.left.toFixed(1)} R=${dlgRect.right.toFixed(1)} B=${dlgRect.bottom.toFixed(1)}`
          );
        }
        if (dlgEl.scrollWidth > dlgEl.clientWidth + 1) {
          issues.push(`[${label}] help drawer horizontal overflow: scrollW=${dlgEl.scrollWidth} > clientW=${dlgEl.clientWidth}`);
        }
        const checkStackGap = (els: Element[], groupName: string) => {
          const vis = els.filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          for (let i = 0; i < vis.length; i++) {
            const r = vis[i].getBoundingClientRect();
            if (r.right > dlgRect.right + 1 || r.left < dlgRect.left - 1) {
              issues.push(`[${label}] ${groupName}[${i}] overflows drawer bounds`);
            }
            if (i + 1 < vis.length) {
              const nr = vis[i + 1].getBoundingClientRect();
              const gap = nr.top - r.bottom;
              if (gap < MIN_GAP - 0.5) {
                issues.push(`[${label}] ${groupName}[${i}->${i + 1}] vertical gap=${gap.toFixed(2)}px (< ${MIN_GAP}px)`);
              }
            }
          }
        };
        const controls = Array.from(
          dlgEl.querySelectorAll(".help-drawer-tabs, .help-search-wrap, .help-chips-row")
        );
        checkStackGap(controls, "controls");
        const faqItems = Array.from(dlgEl.querySelectorAll(".help-accordion-item"));
        checkStackGap(faqItems, "faqItems");
        const bodyEl = dlgEl.querySelector(".help-drawer-body");
        const footerBtn = dlgEl.querySelector(".help-feedback-cta");
        if (bodyEl && footerBtn) {
          const br = bodyEl.getBoundingClientRect();
          const fr = footerBtn.getBoundingClientRect();
          if (fr.top < br.bottom - 1) {
            issues.push(`[${label}] footer CTA overlaps drawer body`);
          }
          if (fr.right > dlgRect.right + 1 || fr.left < dlgRect.left - 1) {
            issues.push(`[${label}] footer CTA overflows drawer bounds`);
          }
        }
        return issues;
      }, vp.label);
      expect(helpDrawerReport, `${vp.label} Help Center Drawer geometry issues`).toEqual([]);
      await page.locator("dialog.help-drawer-dialog[open] .help-drawer-close").click();

      const filterToggle = page.locator(".pack-toolbar-actions button").first();
      if (await filterToggle.isVisible()) {
        await filterToggle.click();
        await scanPageGeometry(page, `${vp.label} Home (Filters Open)`);
        await filterToggle.click();
      }
      await page.locator(".pack-tablist button").nth(1).click();
      await scanPageGeometry(page, `${vp.label} Home (Resource Packs)`);

      await page.locator(".launcher-entry-card").getByRole("button").click();
      await page.waitForSelector("dialog.portal-dialog[open]");
      const guideDialog = page.locator("dialog.portal-dialog[open]");

      // Verify colorful ✨ emoji is restored on the recommendation header
      const recCheck = await guideDialog.evaluate((dlg) => {
        const titleEl = dlg.querySelector(".launcher-recommend-title");
        return {
          hasSvg: Boolean(titleEl?.querySelector("svg")),
          text: (titleEl?.textContent || "").trim()
        };
      });
      expect(recCheck.hasSvg, `${vp.label} recommendation header uses emoji instead of SVG`).toBe(false);
      expect(recCheck.text, `${vp.label} recommendation header renders ✨ emoji`).toContain("✨");

      // Expand recommendations box briefly so its layout is also covered
      const recSummary = guideDialog.locator(".launcher-recommend-summary");
      await recSummary.click();
      await expect(guideDialog.locator(".launcher-recommend-details")).toHaveAttribute("open", "");

      // Expand all 27 launchers (Group B +11)
      const expandMoreBtn = guideDialog.locator(".launcher-more-wrap button");
      await expect(expandMoreBtn).toBeVisible();
      await expandMoreBtn.click();
      await expect(guideDialog.locator(".launcher-acc-item")).toHaveCount(27);
      await expect(guideDialog).not.toContainText("Shiginima");

      // Verify 16x16 chevron SVG, selectable launcher name, 0.22s grid-template-rows animation & 180deg chevron rotation
      const firstCard = guideDialog.locator(".launcher-acc-item").first();
      const firstToggle = firstCard.locator(".launcher-acc-toggle");
      const firstChevron = firstCard.locator(".launcher-acc-chevron");
      const firstPanel = firstCard.locator(".launcher-acc-panel");
      const animBefore = await firstCard.evaluate((card) => {
        const nameEl = card.querySelector(".launcher-acc-name") as HTMLElement;
        const panelEl = card.querySelector(".launcher-acc-panel") as HTMLElement;
        const svgEl = card.querySelector(".launcher-acc-chevron") as SVGElement;
        const pathD = svgEl.querySelector("path")?.getAttribute("d") || "";
        const pcs = window.getComputedStyle(panelEl);
        const scs = window.getComputedStyle(svgEl);
        return {
          userSelect: window.getComputedStyle(nameEl).userSelect,
          svgW: svgEl.getAttribute("width"),
          svgH: svgEl.getAttribute("height"),
          pathD,
          panelRows: pcs.gridTemplateRows,
          panelTransitionDuration: pcs.transitionDuration,
          panelTransitionProperty: pcs.transitionProperty,
          chevronTransitionDuration: scs.transitionDuration,
          chevronTransform: scs.transform
        };
      });
      expect(animBefore.userSelect, `${vp.label} launcher name remains selectable`).not.toBe("none");
      expect(animBefore.svgW, `${vp.label} chevron width`).toBe("16");
      expect(animBefore.svgH, `${vp.label} chevron height`).toBe("16");
      expect(animBefore.pathD.replace(/[\s,]+/g, " ").trim().toLowerCase()).toMatch(/^m\s*6 9\s*(?:l\s*)?6 6 6\s*-6$/);
      expect(animBefore.panelRows, `${vp.label} collapsed panel row height`).toBe("0px");
      expect(animBefore.panelTransitionProperty, `${vp.label} panel transitions grid-template-rows`).toContain("grid-template-rows");
      expect(animBefore.panelTransitionDuration, `${vp.label} panel transition duration`).toContain("0.22s");
      expect(animBefore.chevronTransitionDuration, `${vp.label} chevron transition duration`).toContain("0.22s");
      await expect(firstToggle).toHaveAttribute("aria-expanded", "false");

      await firstCard.locator(".launcher-acc-summary").click();
      await expect(firstToggle).toHaveAttribute("aria-expanded", "true");
      await expect(firstCard).toHaveClass(/is-open/);
      await expect
        .poll(
          () =>
            firstCard.evaluate((card) => {
              const panelEl = card.querySelector(".launcher-acc-panel") as HTMLElement;
              const svgEl = card.querySelector(".launcher-acc-chevron") as SVGElement;
              return {
                panelRows: parseFloat(window.getComputedStyle(panelEl).gridTemplateRows),
                chevronTransform: window.getComputedStyle(svgEl).transform
              };
            }),
          { timeout: 3000, message: `${vp.label} expanded panel & 180deg chevron settle` }
        )
        .toEqual({
          panelRows: expect.any(Number),
          chevronTransform: expect.stringMatching(/^matrix\(-1,/)
        });
      const expandedRows = await firstPanel.evaluate((el) => parseFloat(window.getComputedStyle(el).gridTemplateRows));
      expect(expandedRows, `${vp.label} expanded panel row height > 20`).toBeGreaterThan(20);

      // Verify prefers-reduced-motion disables accordion transitions while keeping final state
      await page.emulateMedia({ reducedMotion: "reduce" });
      const reducedCheck = await firstCard.evaluate((card) => {
        const panelEl = card.querySelector(".launcher-acc-panel") as HTMLElement;
        const svgEl = card.querySelector(".launcher-acc-chevron") as SVGElement;
        return {
          panelDuration: window.getComputedStyle(panelEl).transitionDuration,
          chevronDuration: window.getComputedStyle(svgEl).transitionDuration
        };
      });
      expect(reducedCheck.panelDuration, `${vp.label} reduced-motion panel duration`).toBe("0s");
      expect(reducedCheck.chevronDuration, `${vp.label} reduced-motion chevron duration`).toBe("0s");
      await page.emulateMedia({ reducedMotion: "no-preference" });

      // Collapse back so geometry scan covers clean collapsed state across all 27 cards
      await firstCard.locator(".launcher-acc-summary").click();
      await expect(firstToggle).toHaveAttribute("aria-expanded", "false");
      await expect(firstChevron).toBeVisible();
      await expect(firstPanel).toHaveAttribute("aria-hidden", "true");
      await expect
        .poll(() => firstPanel.evaluate((el) => window.getComputedStyle(el).gridTemplateRows), {
          timeout: 3000,
          message: `${vp.label} collapsed panel settles to 0px`
        })
        .toBe("0px");

      await scanPageGeometry(page, `${vp.label} Launcher Guide Modal (27 Expanded)`);

      const launcherModalReport = await guideDialog.evaluate(
        (dlg, { label, isNarrow }) => {
          const MIN_MODAL_GAP_PX = 6;
          const issues: string[] = [];
          const dialogEl = dlg as HTMLElement;
          const dialogBody = dialogEl.querySelector(".dialog-body") as HTMLElement;
          const dialogBodyRect = dialogBody.getBoundingClientRect();

          const rectsOverlap = (a: DOMRect, b: DOMRect) => {
            const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            return ox > 0.5 && oy > 0.5;
          };

          const horizOverlap = (a: DOMRect, b: DOMRect) =>
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4;

          const describeEl = (el: Element): string => {
            const tag = el.tagName.toLowerCase();
            const cls =
              typeof el.className === "string"
                ? el.className.trim().split(/\s+/).slice(0, 3).join(".")
                : "";
            const txt = (el.textContent || "").trim().slice(0, 24);
            return cls ? `${tag}.${cls}("${txt}")` : `${tag}("${txt}")`;
          };

          const isVisible = (el: Element): boolean => {
            const cs = window.getComputedStyle(el);
            if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          };

          // (a) + (b) Every single launcher card (27 total): child bounds inside card & zero overlap
          const cards = Array.from(dialogEl.querySelectorAll(".launcher-acc-item"));
          for (const card of cards) {
            const cardRect = card.getBoundingClientRect();
            const nameEl = card.querySelector(".launcher-acc-name") as HTMLElement | null;
            const badgeEls = Array.from(card.querySelectorAll(".launcher-acc-badges .badge")) as HTMLElement[];
            const linkEl = card.querySelector(".launcher-acc-official") as HTMLElement | null;
            const toggleEl = card.querySelector(".launcher-acc-toggle") as HTMLElement | null;
            const cardName = (nameEl?.textContent || "unknown").trim();

            const checkElements: HTMLElement[] = [];
            if (nameEl) checkElements.push(nameEl);
            checkElements.push(...badgeEls);
            if (linkEl) {
              checkElements.push(linkEl);
              const innerEls = Array.from(linkEl.querySelectorAll("span, svg")) as HTMLElement[];
              checkElements.push(...innerEls);
            }
            if (toggleEl) checkElements.push(toggleEl);

            // (a) No child overflows card right/left boundary
            for (const el of checkElements) {
              if (!isVisible(el)) continue;
              const r = el.getBoundingClientRect();
              if (r.right > cardRect.right + 1) {
                issues.push(
                  `[${label}] card "${cardName}" child overflows right: ${describeEl(el)} right=${r.right.toFixed(1)} > card.right=${cardRect.right.toFixed(1)}`
                );
              }
              if (r.left < cardRect.left - 1) {
                issues.push(
                  `[${label}] card "${cardName}" child overflows left: ${describeEl(el)} left=${r.left.toFixed(1)} < card.left=${cardRect.left.toFixed(1)}`
                );
              }
            }

            if (linkEl && isVisible(linkEl) && linkEl.scrollWidth > linkEl.clientWidth + 1) {
              issues.push(
                `[${label}] card "${cardName}" link horizontal scroll overflow: scrollWidth=${linkEl.scrollWidth} > clientWidth=${linkEl.clientWidth}`
              );
            }

            // (b) BoundingBox zero overlap between link, badges, title, and chevron toggle
            if (nameEl && linkEl && isVisible(nameEl) && isVisible(linkEl)) {
              const nr = nameEl.getBoundingClientRect();
              const lr = linkEl.getBoundingClientRect();
              if (rectsOverlap(nr, lr)) {
                issues.push(`[${label}] card "${cardName}" title overlaps official link`);
              }
            }
            if (toggleEl && isVisible(toggleEl)) {
              const tr = toggleEl.getBoundingClientRect();
              if (nameEl && isVisible(nameEl) && rectsOverlap(nameEl.getBoundingClientRect(), tr)) {
                issues.push(`[${label}] card "${cardName}" title overlaps chevron toggle`);
              }
              if (linkEl && isVisible(linkEl) && rectsOverlap(linkEl.getBoundingClientRect(), tr)) {
                issues.push(`[${label}] card "${cardName}" official link overlaps chevron toggle`);
              }
              for (const badge of badgeEls) {
                if (isVisible(badge) && rectsOverlap(badge.getBoundingClientRect(), tr)) {
                  issues.push(`[${label}] card "${cardName}" badge overlaps chevron toggle`);
                }
              }
            }
            for (const badge of badgeEls) {
              if (!isVisible(badge)) continue;
              const br = badge.getBoundingClientRect();
              if (nameEl && isVisible(nameEl) && rectsOverlap(nameEl.getBoundingClientRect(), br)) {
                issues.push(`[${label}] card "${cardName}" title overlaps badge "${badge.textContent?.trim()}"`);
              }
              if (linkEl && isVisible(linkEl) && rectsOverlap(linkEl.getBoundingClientRect(), br)) {
                issues.push(`[${label}] card "${cardName}" link overlaps badge "${badge.textContent?.trim()}"`);
              }
            }

            // On narrow mobile (< 640px), assert clean 3-row vertical stack: title -> badges -> link
            if (isNarrow && nameEl && badgeEls.length > 0 && linkEl) {
              const nr = nameEl.getBoundingClientRect();
              const minBadgeTop = Math.min(...badgeEls.map((b) => b.getBoundingClientRect().top));
              const maxBadgeBottom = Math.max(...badgeEls.map((b) => b.getBoundingClientRect().bottom));
              const lr = linkEl.getBoundingClientRect();
              if (nr.bottom > minBadgeTop + 1) {
                issues.push(
                  `[${label}] narrow card "${cardName}" title is not cleanly above badges (title.bottom=${nr.bottom.toFixed(1)}, badge.top=${minBadgeTop.toFixed(1)})`
                );
              }
              if (maxBadgeBottom > lr.top + 1) {
                issues.push(
                  `[${label}] narrow card "${cardName}" badges are not cleanly above official link (badge.bottom=${maxBadgeBottom.toFixed(1)}, link.top=${lr.top.toFixed(1)})`
                );
              }
            }
          }

          // Check no buttons/inputs inside modal body overflow dialog right boundary
          const allControls = Array.from(
            dialogBody.querySelectorAll("button, input, a.chip-link, .launcher-universal-card, .launcher-unsupported-box")
          ).filter(isVisible);
          for (const el of allControls) {
            const r = el.getBoundingClientRect();
            if (r.right > dialogBodyRect.right + 1) {
              issues.push(
                `[${label}] modal element overflows dialog right: ${describeEl(el)} right=${r.right.toFixed(1)} > body.right=${dialogBodyRect.right.toFixed(1)}`
              );
            }
          }

          // (c) Explicit checks on known hotspots (a)-(d)
          const searchInput = dialogEl.querySelector(".launcher-search-input");
          const pillsWrap = dialogEl.querySelector(".launcher-account-pills");
          if (searchInput && pillsWrap && isVisible(searchInput) && isVisible(pillsWrap)) {
            const gap = pillsWrap.getBoundingClientRect().top - searchInput.getBoundingClientRect().bottom;
            if (gap < MIN_MODAL_GAP_PX) {
              issues.push(`[${label}] search input -> account pills gap=${gap.toFixed(2)}px (< ${MIN_MODAL_GAP_PX}px)`);
            }
          }

          const groupSections = Array.from(dialogEl.querySelectorAll(".launcher-group-section"));
          const groupBSection = groupSections[1];
          if (groupBSection) {
            const copyBtn = groupBSection.querySelector(".launcher-group-header-action button");
            const firstBCard = groupBSection.querySelector(".launcher-acc-item");
            if (copyBtn && firstBCard && isVisible(copyBtn) && isVisible(firstBCard)) {
              const gap = firstBCard.getBoundingClientRect().top - copyBtn.getBoundingClientRect().bottom;
              if (gap < MIN_MODAL_GAP_PX) {
                issues.push(`[${label}] Group B copy btn -> first card gap=${gap.toFixed(2)}px (< ${MIN_MODAL_GAP_PX}px)`);
              }
            }
            const bCards = Array.from(groupBSection.querySelectorAll(".launcher-acc-item"));
            const lastBCard = bCards[bCards.length - 1];
            const moreBtn = groupBSection.querySelector(".launcher-more-wrap button");
            if (lastBCard && moreBtn && isVisible(lastBCard) && isVisible(moreBtn)) {
              const gap = moreBtn.getBoundingClientRect().top - lastBCard.getBoundingClientRect().bottom;
              if (gap < MIN_MODAL_GAP_PX) {
                issues.push(`[${label}] Group B last card -> expand/collapse btn gap=${gap.toFixed(2)}px (< ${MIN_MODAL_GAP_PX}px)`);
              }
            }
          }

          const universalBtns = Array.from(
            dialogEl.querySelectorAll(".launcher-universal-actions button")
          ).filter(isVisible);
          if (universalBtns.length >= 2) {
            const a = universalBtns[0].getBoundingClientRect();
            const b = universalBtns[1].getBoundingClientRect();
            if (horizOverlap(a, b)) {
              const vGap = b.top - a.bottom;
              if (vGap < MIN_MODAL_GAP_PX) {
                issues.push(`[${label}] Group C buttons vertical gap=${vGap.toFixed(2)}px (< ${MIN_MODAL_GAP_PX}px)`);
              }
            } else {
              const hGap = Math.max(b.left - a.right, a.left - b.right);
              if (hGap < MIN_MODAL_GAP_PX) {
                issues.push(`[${label}] Group C buttons horizontal gap=${hGap.toFixed(2)}px (< ${MIN_MODAL_GAP_PX}px)`);
              }
            }
          }

          // General scan across ALL adjacent buttons, inputs, filter bar & cards inside the modal
          const modalItems = Array.from(
            dialogEl.querySelectorAll(
              ".launcher-recommend-details, .launcher-search-input, .launcher-account-pills button, .launcher-group-header-action button, .launcher-acc-item, .launcher-more-wrap button, .launcher-universal-card, .launcher-universal-actions button, .launcher-unsupported-box"
            )
          ).filter(isVisible);

          const seenPairs = new Set<string>();
          for (let i = 0; i < modalItems.length; i++) {
            const prevEl = modalItems[i];
            const prevRect = prevEl.getBoundingClientRect();
            let minGap = Infinity;
            const directBelow: Array<{ el: Element; rect: DOMRect }> = [];

            for (let j = 0; j < modalItems.length; j++) {
              if (i === j) continue;
              const nextEl = modalItems[j];
              if (prevEl.contains(nextEl) || nextEl.contains(prevEl)) continue;
              const nextRect = nextEl.getBoundingClientRect();
              if (!horizOverlap(prevRect, nextRect)) continue;
              const gap = nextRect.top - prevRect.bottom;
              if (gap < -1) continue;
              if (gap < minGap - 0.5) {
                minGap = gap;
                directBelow.length = 0;
                directBelow.push({ el: nextEl, rect: nextRect });
              } else if (Math.abs(gap - minGap) <= 0.5) {
                directBelow.push({ el: nextEl, rect: nextRect });
              }
            }

            if (minGap < MIN_MODAL_GAP_PX) {
              for (const next of directBelow) {
                const key = `${i}-${Math.round(prevRect.bottom)}-${Math.round(next.rect.top)}`;
                if (seenPairs.has(key)) continue;
                seenPairs.add(key);
                issues.push(
                  `[${label}] modal gap=${minGap.toFixed(2)}px (< ${MIN_MODAL_GAP_PX}px) between ${describeEl(prevEl)} and ${describeEl(next.el)}`
                );
              }
            }
          }

          return issues;
        },
        { label: vp.label, isNarrow: vp.width < 640 }
      );
      expect(launcherModalReport, `${vp.label} Launcher Guide Modal geometry issues`).toEqual([]);

      await page.locator("dialog.portal-dialog[open] .dialog-header .btn-icon").click();

      // 2) Suggestions Board (all 4 tabs)
      await page.locator(".main-nav button").nth(1).click();
      await page.waitForSelector(".suggest-layout");
      for (let i = 0; i < 4; i++) {
        await page.locator(".seg-4 button").nth(i).click();
        await scanPageGeometry(page, `${vp.label} Suggestions Tab ${i + 1}`);
      }

      // 3) Admin Dashboard (all main tabs + Add sub-tabs + mobile sticky queue bar check)
      await page.locator(".main-nav button").nth(2).click();
      await page.waitForSelector(".admin-layout");
      await scanPageGeometry(page, `${vp.label} Admin Members`);

      await page.getByRole("tab", { name: /新增模組／資源包/ }).click();
      for (const tabId of ["#add-tab-modrinth", "#add-tab-upload", "#add-tab-external"]) {
        await page.locator(tabId).click();
        await scanPageGeometry(page, `${vp.label} Admin ${tabId}`);
      }

      for (const tabPattern of [/整合包項目管理/, /草稿區/, /建議審核|審核建議/, /伺服器連線/, /網站內容/, /頁面可見度/, /操作紀錄/]) {
        const tabBtn = page.getByRole("tab", { name: tabPattern }).first();
        if (await tabBtn.isVisible()) {
          await tabBtn.click();
          await page.waitForTimeout(100);
          await scanPageGeometry(page, `${vp.label} Admin ${tabPattern.source}`);

          // On mobile (< 768px, matching @media (max-width: 767px)) where .mobile-queue-bar is active, trigger 1 queued item and verify sticky clearance
          if (tabPattern.source === "整合包項目管理" && vp.width < 768) {
            const firstSummary = page.locator(".vis-accordion-card summary").first();
            if (await firstSummary.isVisible()) {
              await firstSummary.click();
              const removeBtn = page.getByRole("button", { name: "移除" }).first();
              if (await removeBtn.isVisible()) {
                await removeBtn.click();
                const queueBar = page.locator(".mobile-queue-bar");
                await expect(queueBar).toBeVisible();
                const barCheck = await page.evaluate(() => {
                  const bar = document.querySelector(".mobile-queue-bar")!;
                  const barRect = bar.getBoundingClientRect();
                  const barZ = parseInt(window.getComputedStyle(bar).zIndex || "0", 10);
                  const footer = document.querySelector(".site-footer");
                  const footerPadBottom = footer ? parseFloat(window.getComputedStyle(footer).paddingBottom) || 0 : 0;
                  return {
                    inViewport: barRect.left >= 0 && barRect.right <= window.innerWidth + 1 && barRect.bottom <= window.innerHeight + 1,
                    zIndex: barZ,
                    height: barRect.height,
                    footerPadBottom
                  };
                });
                expect(barCheck.inViewport, `${vp.label} .mobile-queue-bar inside viewport`).toBe(true);
                expect(barCheck.zIndex, `${vp.label} .mobile-queue-bar z-index`).toBeGreaterThanOrEqual(40);
                // Clear queued item so subsequent checks stay clean
                const clearBtn = queueBar.getByRole("button", { name: /清空/ });
                if (await clearBtn.isVisible()) {
                  await clearBtn.click();
                }
              }
            }
          }
        }
      }

      // Touch & motion checks on Mobile 390x844
      if (vp.label === "Mobile 390x844") {
        const transitions = await page.evaluate(() => {
          const navStyle = window.getComputedStyle(document.querySelector(".nav-btn")!);
          const btnStyle = window.getComputedStyle(document.querySelector(".btn")!);
          return {
            navProp: navStyle.transitionProperty,
            btnProp: btnStyle.transitionProperty
          };
        });
        expect(transitions.navProp).not.toContain("transform");
        expect(transitions.navProp).toContain("background-color");
        expect(transitions.btnProp).not.toContain("transform");
        expect(transitions.btnProp).toContain("background-color");

        const navBtns = page.locator(".main-nav .nav-btn");
        await navBtns.nth(0).tap();
        await page.waitForSelector(".hero-card");
        await navBtns.nth(1).tap();
        await page.waitForSelector(".suggest-layout");
        await page.waitForTimeout(220);

        const navBgAfterTap = await page.evaluate(() =>
          Array.from(document.querySelectorAll(".main-nav .nav-btn")).map((el) => ({
            active: el.classList.contains("active"),
            bg: window.getComputedStyle(el).backgroundColor
          }))
        );
        const activeTabs = navBgAfterTap.filter((t) => t.active);
        const inactiveTabs = navBgAfterTap.filter((t) => !t.active);
        expect(activeTabs).toHaveLength(1);
        expect(activeTabs[0].bg).toBe("rgb(255, 255, 255)");
        for (const tab of inactiveTabs) {
          expect(tab.bg, "Inactive nav-btn must not retain sticky hover/focus background on touch").toBe(
            "rgba(0, 0, 0, 0)"
          );
        }
      }

      await ctx.close();
    }

    // Mobile Landscape 844x390: Footer Share Popover stays centered & never clips top of viewport
    {
      const landVp = { label: "Mobile Landscape 844x390", width: 844, height: 390 };
      const lCtx = await browser.newContext({
        viewport: { width: landVp.width, height: landVp.height },
        hasTouch: true,
        serviceWorkers: "block",
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
      });
      const lPage = await lCtx.newPage();
      lPage.on("console", (msg) => {
        if (msg.type() === "error") errors.push(`${landVp.label}: ${msg.text()}`);
      });
      lPage.on("pageerror", (err) => errors.push(`${landVp.label}: ${err.message}`));

      await setupMockPortalApi(lPage, { persona: "member_no_mcid", announcementsEnabled: true });
      await lPage.goto("/");
      await lPage.waitForSelector(".hero-card");
      await assertNoHorizontalOverflow(lPage, landVp.label);
      await verifyFooterSharePopover(lPage, landVp);
      await lCtx.close();
    }

    expect(allOverflowViolations, "4-viewport horizontal overflow violations").toEqual([]);
    expect(allSpacingViolations, "4-viewport vertical card spacing violations").toEqual([]);
    expect(allPlaceholderViolations, "4-viewport input placeholder truncation violations").toEqual([]);
    expect(allOverlayViolations, "4-viewport sticky/fixed overlay clearance violations").toEqual([]);
    expect(allEmojiButtonViolations, "Primary button emoji consistency violations").toEqual([]);

    // Verify prefers-reduced-motion: reduce removes transform transition on buttons while keeping color transitions
    const reducedCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      reducedMotion: "reduce",
      serviceWorkers: "block"
    });
    const rPage = await reducedCtx.newPage();
    await setupMockPortalApi(rPage, { persona: "member_no_mcid", announcementsEnabled: true });
    await rPage.goto("/");
    await rPage.waitForSelector(".hero-card");
    const reducedNavTransition = await rPage.evaluate(() =>
      window.getComputedStyle(document.querySelector(".nav-btn")!).transitionProperty
    );
    expect(reducedNavTransition).not.toContain("transform");
    expect(reducedNavTransition).toContain("background-color");

    await rPage.locator(".footer-share-btn").scrollIntoViewIfNeeded();
    await rPage.locator(".footer-share-btn").click();
    await expect(rPage.locator(".footer-share-popover")).toBeVisible();
    const reducedShareTransition = await rPage.evaluate(() =>
      window.getComputedStyle(document.querySelector(".footer-share-popover")!).transitionProperty
    );
    expect(reducedShareTransition).not.toContain("transform");
    expect(reducedShareTransition).toContain("opacity");
    await reducedCtx.close();

    expect(errors, "v1.8.2 4-viewport geometry & touch audit console/page errors").toEqual([]);
  });

  test("Admin Pack Tools read-only scan confirmation & relocated Auto-Fill Missing Descriptions toolbar", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    await setupMockPortalApi(page, { persona: "owner", announcementsEnabled: true });

    const hits: { checkUpdates: number; scanCustom: number; batchSync: number; backfill: number } = {
      checkUpdates: 0,
      scanCustom: 0,
      batchSync: 0,
      backfill: 0
    };

    await page.route("**/api/admin/check-updates", async (route) => {
      expect(route.request().method()).toBe("GET");
      hits.checkUpdates++;
      return route.fulfill({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({
          checkedAt: "2026-12-31T00:00:00.000Z",
          updates: [
            {
              path: "mods/sodium.pw.toml",
              name: "Sodium",
              side: "client",
              currentVersionLabel: "0.4.10",
              latestVersionNumber: "0.4.11",
              hasSafeUpdate: true,
              safeUpdateVersionNumber: "0.4.11",
              safeUpdateVersionUrl: "https://modrinth.com/mod/sodium/version/0.4.11",
              hasAnyNewer: true,
              latestIsMtr4Risk: false
            }
          ]
        })
      });
    });

    await page.route("**/api/admin/scan-custom-files", async (route) => {
      expect(route.request().method()).toBe("GET");
      hits.scanCustom++;
      return route.fulfill({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({
          scannedAt: "2026-12-31T00:00:00.000Z",
          totalCustomFiles: 1,
          findings: [
            {
              path: "mods/custom-demo.pw.toml",
              name: "Custom Demo",
              filename: "custom-demo-1.0.0.jar",
              kind: "mod",
              side: "both",
              lookup: {
                status: "same_version_by_name",
                matchedBy: "name",
                canSwitchToModrinth: true,
                messageZh: "找到相同版本，可改用 Modrinth 來源。",
                messageEn: "Same version found on Modrinth.",
                project: {
                  projectId: "proj-1",
                  slug: "custom-demo",
                  title: "Custom Demo",
                  projectType: "mod",
                  pageUrl: "https://modrinth.com/mod/custom-demo",
                  serverSide: "required",
                  clientSide: "required"
                },
                recommendedVersion: {
                  id: "ver-1",
                  version_number: "1.0.0",
                  date_published: "2026-01-01T00:00:00.000Z",
                  url: "https://modrinth.com/mod/custom-demo/version/ver-1",
                  isMtr4Risk: false
                }
              }
            }
          ],
          dismissed: []
        })
      });
    });

    await page.route("**/api/admin/batch-sync", async (route) => {
      hits.batchSync++;
      return route.fulfill({ status: 500, body: JSON.stringify({ error: "should not auto-sync" }) });
    });

    await page.route("**/api/admin/descriptions/backfill-missing", async (route) => {
      hits.backfill++;
      await new Promise((r) => setTimeout(r, 150));
      return route.fulfill({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({
          ok: true,
          processed: hits.backfill === 1 ? 10 : 5,
          skipped: 0,
          failed: 0,
          remaining: hits.backfill === 1 ? 5 : 0
        })
      });
    });

    await page.goto("/");
    await page.waitForSelector(".hero-card");
    await page.locator(".main-nav button").nth(2).click();
    await page.waitForSelector(".admin-layout");
    await page.getByRole("tab", { name: /整合包項目管理/ }).click();

    const toolsCard = page.locator("section.card", { has: page.getByRole("heading", { name: "檢查模組更新" }) });
    const itemsCard = page.locator("section.card", { has: page.getByRole("heading", { name: /整合包項目管理（排序／類別／遮蓋）/ }) });

    await expect(toolsCard.locator(".section-toolbar button")).toHaveCount(2);
    await expect(toolsCard.getByRole("button", { name: "檢查模組更新" })).toBeVisible();
    await expect(toolsCard.getByRole("button", { name: "手動檔配對 Modrinth" })).toBeVisible();
    await expect(toolsCard.getByRole("button", { name: /一鍵補齊缺少簡介/ })).toHaveCount(0);

    await expect(itemsCard.getByRole("button", { name: "自動推測現有項目類別" })).toBeVisible();
    const backfillBtn = itemsCard.getByRole("button", { name: "一鍵補齊缺少簡介" });
    await expect(backfillBtn).toBeVisible();

    // Check read-only scan buttons do not write or queue anything automatically
    await toolsCard.getByRole("button", { name: "檢查模組更新" }).click();
    await expect(toolsCard).toContainText("0.4.10 → 0.4.11");
    await toolsCard.getByRole("button", { name: "手動檔配對 Modrinth" }).click();
    await expect(toolsCard).toContainText("Custom Demo");
    expect(hits.checkUpdates).toBe(1);
    expect(hits.scanCustom).toBe(1);
    expect(hits.batchSync).toBe(0);
    await expect(page.locator(".queue-sidebar .queue-item")).toHaveCount(0);

    // Check desktop and mobile layout have zero horizontal overflow
    await assertNoHorizontalOverflow(page, "Desktop Admin Pack Tools & Items");
    await page.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(page, "Mobile Admin Pack Tools & Items");

    // Check Auto-Fill Missing Descriptions shows progress and Stop button, and can stop cleanly
    await backfillBtn.click();
    await expect(itemsCard.getByRole("button", { name: "停止" })).toBeVisible();
    await expect(itemsCard).toContainText(/補齊中：已補 10，尚餘 5…|AI 補齊中…/);
    await itemsCard.getByRole("button", { name: "停止" }).click();
    await expect(itemsCard.getByRole("button", { name: "一鍵補齊缺少簡介" })).toBeVisible({ timeout: 5000 });
    expect(hits.backfill).toBeGreaterThanOrEqual(1);
    expect(hits.batchSync).toBe(0);

    expect(errors, "Admin pack tools relocation console/page errors").toEqual([]);
    await context.close();
  });

  test("Help Center 1-row elastic tags, bilingual tagsEn & LauncherGuideModal Devices FAQ jump (360px / 390px / 1280px)", async ({
    browser
  }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });

    const richSiteContent = {
      announcementsEnabled: false,
      announcements: [],
      mapLink: { enabled: false, url: "", labelZh: "", labelEn: "" },
      faqEnabled: true,
      faqItems: [
        {
          id: "builtin-rp-guide",
          builtin: true,
          context: "home:rps",
          tags: ["資源包", "安裝", "材質", "自動套用"],
          tagsEn: ["Resource Packs", "Install", "Textures", "Auto-Apply"],
          questionZh: "資源包粉紫色字代表什麼？",
          questionEn: "What do pink/purple resource pack entries mean?",
          answerZh: "自動套用核心資源包屬正常現象。",
          answerEn: "Auto-applied core packs are expected."
        },
        {
          id: "preset-faq-saves",
          context: "home:install",
          tags: ["安裝", "存檔", "更新", "效能", "RAM", "建議板", "帳號"],
          tagsEn: ["Install", "Saves", "Updates", "Performance", "RAM", "Feedback", "Account"],
          questionZh: "會唔會覆蓋原本存檔？",
          questionEn: "Will this overwrite existing saves?",
          answerZh: "不會。",
          answerEn: "No."
        },
        {
          id: "preset-faq-devices",
          context: "home:install",
          tags: ["安裝", "裝置"],
          tagsEn: ["Install", "Devices"],
          questionZh: "支援哪些系統與裝置？手機、平板或 Switch 入唔入到？",
          questionEn: "Which operating systems and devices are supported?",
          answerZh: "請按安裝方式選擇一鍵安裝或 .mrpack 手動匯入。",
          answerEn: "Use the one-line installer or manual .mrpack import."
        }
      ],
      rulesEnabled: true,
      ruleItems: [
        {
          id: "rule-1",
          titleZh: "切勿破壞建築",
          titleEn: "No griefing",
          bodyZh: "尊重其他玩家作品。",
          bodyEn: "Respect others' builds.",
          tags: ["建築", "禮儀"]
        }
      ]
    };

    await setupMockPortalApi(page, {
      persona: "guest",
      getSiteContent: () => richSiteContent
    });

    await page.goto("/");
    await page.waitForSelector(".hero-card");

    // 1. Open Help Center Drawer at 360px and verify strict single-row chip wrapping
    const helpBtn = page.getByRole("button", { name: /幫助中心|Help Center/ }).first();
    await helpBtn.click();
    await page.waitForSelector(".help-drawer-dialog[open]");
    await page.waitForTimeout(150);

    const assertChipsSingleRow = async (label: string) => {
      const stats = await page.evaluate(() => {
        const row = document.querySelector(".help-chips-row.is-collapsed") as HTMLElement | null;
        if (!row) return { found: false, tops: [] as number[], overflowX: false, moreVisible: false };
        const buttons = Array.from(row.querySelectorAll<HTMLButtonElement>("button"));
        const tops = buttons.map((b) => Math.round(b.getBoundingClientRect().top));
        const moreVisible = Boolean(row.querySelector(".help-chip-more"));
        return {
          found: true,
          tops,
          overflowX: row.scrollWidth > row.clientWidth + 1,
          moreVisible
        };
      });
      expect(stats.found, `${label}: collapsed chip row exists`).toBe(true);
      const uniqueTops = new Set(stats.tops);
      expect(uniqueTops.size, `${label}: all visible chips share 1 row (${stats.tops.join(",")})`).toBeLessThanOrEqual(1);
      expect(stats.overflowX, `${label}: no horizontal overflow in chip row`).toBe(false);
      return stats;
    };

    const s360 = await assertChipsSingleRow("360px ZH");
    expect(s360.moreVisible, "360px ZH should show +N more button").toBe(true);
    await assertNoHorizontalOverflow(page, "HelpCenterDrawer 360px");

    // Expand & collapse chips
    await page.locator(".help-chip-more").click();
    await expect(page.locator(".help-chips-row.is-expanded")).toBeVisible();
    await expect(page.locator(".help-chip-more")).toContainText("收合");
    await page.locator(".help-chip-more").click();
    await expect(page.locator(".help-chips-row.is-collapsed")).toBeVisible();

    // 390px phone viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    await assertChipsSingleRow("390px ZH");
    await assertNoHorizontalOverflow(page, "HelpCenterDrawer 390px");

    // Desktop viewport
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await assertChipsSingleRow("1280px ZH");

    // Close drawer, switch to EN, verify localized tagsEn & Devices FAQ jump from LauncherGuideModal
    await page.getByRole("button", { name: /關閉幫助中心|Close Help Center/ }).click();
    await page.locator(".lang-toggle, button:has-text('EN')").first().click();
    await page.waitForTimeout(100);

    // Open Help Center in EN and verify English chips
    await page.getByRole("button", { name: /Help Center/ }).first().click();
    await page.waitForSelector(".help-drawer-dialog[open]");
    await page.waitForTimeout(150);
    const chipTextsEn = await page.locator(".help-chips-row button.help-chip").allTextContents();
    expect(chipTextsEn.some((t) => t.includes("#Install"))).toBe(true);
    await assertChipsSingleRow("1280px EN");
    await page.getByRole("button", { name: /Close Help Center/ }).click();

    // Switch back to ZH and test LauncherGuideModal -> Devices FAQ jump
    await page.locator(".lang-toggle, button:has-text('繁中')").first().click();
    await page.waitForTimeout(100);
    await page.getByRole("button", { name: /查看指南/ }).click();
    await page.waitForSelector(".launcher-unsupported-box");
    const devicesLink = page.getByRole("button", { name: /查看支援裝置 FAQ/ });
    await expect(devicesLink).toBeVisible();
    await devicesLink.click();

    await page.waitForSelector(".help-drawer-dialog[open]");
    const targetDetails = page.locator('details[data-faq-id="preset-faq-devices"]');
    await expect(targetDetails).toHaveAttribute("open", "");
    await expect(targetDetails).toContainText(".mrpack");

    // Without preset-faq-devices loaded, the link button is hidden while hint text remains
    await page.getByRole("button", { name: /關閉幫助中心|Close Help Center/ }).click();
    const context2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page2 = await context2.newPage();
    await setupMockPortalApi(page2, { persona: "guest" });
    await page2.goto("/");
    await page2.waitForSelector(".hero-card");
    await page2.getByRole("button", { name: /查看指南/ }).click();
    await page2.waitForSelector(".launcher-unsupported-box");
    await expect(page2.locator(".launcher-unsupported-hint")).toContainText(".mrpack");
    await expect(page2.getByRole("button", { name: /查看支援裝置 FAQ/ })).toHaveCount(0);
    await context2.close();

    expect(errors, "HelpCenterDrawer & LauncherGuideModal console/page errors").toEqual([]);
    await context.close();
  });

  test("Admin Site Content explicit labels, dynamic preset count, auto-focus new FAQ & dirty draft protection", async ({
    browser
  }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });

    let remoteSiteContent = {
      announcementsEnabled: false,
      announcements: [],
      mapLink: { enabled: false, url: "", labelZh: "", labelEn: "" },
      faqEnabled: true,
      faqItems: [
        {
          id: "builtin-rp-guide",
          builtin: true,
          context: "home:rps",
          tags: ["資源包", "安裝"],
          tagsEn: ["Resource Packs", "Install"],
          questionZh: "資源包說明？",
          questionEn: "Resource pack guide?",
          answerZh: "自動套用。",
          answerEn: "Auto applied."
        },
        {
          id: "preset-faq-saves",
          context: "home:install",
          tags: ["安裝", "存檔"],
          tagsEn: ["Install", "Saves"],
          questionZh: "會唔會覆蓋存檔？",
          questionEn: "Overwrite saves?",
          answerZh: "不會。",
          answerEn: "No."
        }
      ],
      rulesEnabled: true,
      ruleItems: [
        {
          id: "rule-1",
          titleZh: "規則一",
          titleEn: "Rule 1",
          bodyZh: "保持友善。",
          bodyEn: "Be kind.",
          tags: ["禮儀"]
        }
      ]
    };

    await setupMockPortalApi(page, {
      persona: "owner",
      getSiteContent: () => remoteSiteContent
    });

    await page.goto("/");
    await page.waitForSelector(".hero-card");
    await page.locator(".main-nav button").nth(2).click();
    await page.waitForSelector(".admin-layout");
    await page.getByRole("tab", { name: /網站內容/ }).click();
    await page.waitForSelector(".site-content-admin-wrap");

    // 1. Explicit visible labels on all 4 FAQ fields + 4 Rule fields + tagsEn
    const firstFaqCard = page.locator("[data-faq-card-id='builtin-rp-guide']");
    await expect(firstFaqCard.getByLabel("繁體中文問題標題")).toBeVisible();
    await expect(firstFaqCard.getByLabel("English 問題標題")).toBeVisible();
    await expect(firstFaqCard.getByLabel("繁體中文解答（支援換行分段）")).toBeVisible();
    await expect(firstFaqCard.getByLabel("English 解答（支援換行分段）")).toBeVisible();
    await expect(firstFaqCard.getByLabel("英文標籤（選填，以逗號分隔）")).toBeVisible();

    await expect(page.getByLabel("繁體中文規則標題").first()).toBeVisible();
    await expect(page.getByLabel("English 規則標題").first()).toBeVisible();
    await expect(page.getByLabel("繁體中文規則詳情（支援換行分段）").first()).toBeVisible();
    await expect(page.getByLabel("English 規則詳情（支援換行分段）").first()).toBeVisible();

    await assertNoHorizontalOverflow(page, "Admin Site Content 390px");
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(100);
    await assertNoHorizontalOverflow(page, "Admin Site Content 360px");

    // 2. Dynamic missing preset count button (2 loaded out of 6 -> 4 left)
    const presetBtn = page.getByRole("button", { name: "補入預設 FAQ（尚欠 4 條）" });
    await expect(presetBtn).toBeEnabled();
    await presetBtn.click();
    const allLoadedBtn = page.getByRole("button", { name: "已載入全部預設 FAQ（6 條）" });
    await expect(allLoadedBtn).toBeDisabled();

    // 3. Add new FAQ auto-focuses the new card's Traditional Chinese title input
    await page.getByRole("button", { name: /新增常見問題/ }).click();
    const draftTitle = "未儲存測試草稿標題";
    await page.keyboard.type(draftTitle);
    const activeInputVal = await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value || "");
    expect(activeInputVal).toBe(draftTitle);

    // 4. Switch to Home and back to Admin Site Content -> sessionStorage restores dirty draft
    await page.locator(".main-nav button").nth(0).click();
    await page.waitForSelector(".hero-card");
    await page.locator(".main-nav button").nth(2).click();
    await page.waitForSelector(".admin-layout");
    await page.getByRole("tab", { name: /網站內容/ }).click();
    await page.waitForSelector(".site-content-admin-wrap");
    await expect(page.locator(`input[value="${draftTitle}"]`)).toBeVisible();

    // 5. Remote update + visibilitychange while dirty must NOT overwrite draft and shows banner
    remoteSiteContent = {
      ...remoteSiteContent,
      faqItems: [
        {
          id: "builtin-rp-guide",
          builtin: true,
          context: "home:rps",
          tags: ["資源包"],
          tagsEn: ["Resource Packs"],
          questionZh: "遠端已更新的問題標題",
          questionEn: "Remotely updated question",
          answerZh: "遠端更新內容。",
          answerEn: "Updated remotely."
        }
      ]
    };

    // Advance clock past the 15s visibilitychange throttle via Date.now monkeypatch and dispatch event
    await page.evaluate(() => {
      const realNow = Date.now;
      Date.now = () => realNow() + 60000;
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
      Date.now = realNow;
    });

    await expect(page.locator(".site-content-remote-banner")).toBeVisible({ timeout: 5000 });
    await expect(page.locator(`input[value="${draftTitle}"]`)).toBeVisible();
    await expect(page.locator('input[value="遠端已更新的問題標題"]')).toHaveCount(0);

    // Manual discard reloads latest remote content and clears draft banner
    await page.getByRole("button", { name: /載入最新內容（放棄草稿）/ }).click();
    await expect(page.locator('input[value="遠端已更新的問題標題"]')).toBeVisible();
    await expect(page.locator(".site-content-remote-banner")).toHaveCount(0);

    expect(errors, "Admin Site Content console/page errors").toEqual([]);
    await context.close();
  });
});
