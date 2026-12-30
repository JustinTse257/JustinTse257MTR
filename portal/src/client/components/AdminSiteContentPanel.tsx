import React, { useEffect, useMemo, useState } from "react";
import { LAUNCHER_GUIDES } from "../../shared/launchers";
import type {
  AnnouncementTone,
  Lang,
  LauncherVerifiedMap,
  LauncherVerifiedStatus,
  PortalConfig,
  SiteAnnouncementItem,
  SiteContentConfig,
  SiteFaqItem
} from "../../shared/types";
import { DEFAULT_BUILTIN_RP_FAQ, DEFAULT_SITE_CONTENT } from "../../shared/visibilityDefaults";
import { api } from "../api";
import { CheckIcon, RefreshIcon, TrashIcon } from "./Icons";

interface AdminSiteContentPanelProps {
  lang: Lang;
  config: PortalConfig;
  isOffline?: boolean;
  isPreviewing?: boolean;
  onSaved: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function AdminSiteContentPanel({
  lang,
  config,
  isOffline = false,
  isPreviewing = false,
  onSaved,
  onDirtyChange,
  onToast
}: AdminSiteContentPanelProps) {
  const writeLocked = isOffline || isPreviewing;

  // ─── 1. Scheme A Announcements, Reserved Map Link & Collapsible Rules/FAQ ──
  const normalizeSiteContent = (src?: SiteContentConfig | null): SiteContentConfig => ({
    announcementsEnabled: Boolean(src?.announcementsEnabled),
    announcements: (src?.announcements || [])
      .map((a) => ({
        ...a,
        textZh: (a.textZh || "").trim(),
        textEn: (a.textEn || "").trim(),
        url: (a.url || "").trim() || undefined
      }))
      .filter((a) => a.textZh || a.textEn),
    mapLink: {
      enabled: Boolean(src?.mapLink?.enabled),
      url: (src?.mapLink?.url || "").trim(),
      labelZh: (src?.mapLink?.labelZh || "").trim(),
      labelEn: (src?.mapLink?.labelEn || "").trim()
    },
    faqEnabled: src?.faqEnabled === undefined ? true : Boolean(src.faqEnabled),
    faqItems: (src?.faqItems || [])
      .map((f) => ({
        ...f,
        questionZh: (f.questionZh || "").trim(),
        questionEn: (f.questionEn || "").trim(),
        answerZh: (f.answerZh || "").trim(),
        answerEn: (f.answerEn || "").trim()
      }))
      .filter((f) => f.questionZh || f.questionEn)
  });

  const serializeSiteContent = (c: SiteContentConfig) =>
    JSON.stringify({
      announcementsEnabled: Boolean(c.announcementsEnabled),
      announcements: (c.announcements || []).map((a) => ({
        id: a.id,
        tone: a.tone,
        textZh: (a.textZh || "").trim(),
        textEn: (a.textEn || "").trim(),
        url: (a.url || "").trim()
      })),
      mapLink: {
        enabled: Boolean(c.mapLink?.enabled),
        url: (c.mapLink?.url || "").trim(),
        labelZh: (c.mapLink?.labelZh || "").trim(),
        labelEn: (c.mapLink?.labelEn || "").trim()
      },
      faqEnabled: c.faqEnabled === undefined ? true : Boolean(c.faqEnabled),
      faqItems: (c.faqItems || []).map((f) => ({
        id: f.id,
        builtin: Boolean(f.builtin),
        questionZh: (f.questionZh || "").trim(),
        questionEn: (f.questionEn || "").trim(),
        answerZh: (f.answerZh || "").trim(),
        answerEn: (f.answerEn || "").trim()
      }))
    });

  const initialContent = config.siteContent || DEFAULT_SITE_CONTENT;
  const [announcementsEnabled, setAnnouncementsEnabled] = useState(Boolean(initialContent.announcementsEnabled));
  const [announcements, setAnnouncements] = useState<SiteAnnouncementItem[]>(initialContent.announcements || []);
  const [mapEnabled, setMapEnabled] = useState(Boolean(initialContent.mapLink?.enabled));
  const [mapUrl, setMapUrl] = useState(initialContent.mapLink?.url || "");
  const [mapLabelZh, setMapLabelZh] = useState(initialContent.mapLink?.labelZh || "");
  const [mapLabelEn, setMapLabelEn] = useState(initialContent.mapLink?.labelEn || "");
  const [faqEnabled, setFaqEnabled] = useState(
    initialContent.faqEnabled === undefined ? true : Boolean(initialContent.faqEnabled)
  );
  const [faqItems, setFaqItems] = useState<SiteFaqItem[]>(
    initialContent.faqItems || [{ ...DEFAULT_BUILTIN_RP_FAQ }]
  );
  const [savedContentSnap, setSavedContentSnap] = useState<string>(() =>
    serializeSiteContent(initialContent)
  );
  const [savingContent, setSavingContent] = useState(false);

  // Sync when server config refreshes
  useEffect(() => {
    const src = config.siteContent;
    if (!src) return;
    setAnnouncementsEnabled(Boolean(src.announcementsEnabled));
    setAnnouncements(src.announcements || []);
    setMapEnabled(Boolean(src.mapLink?.enabled));
    setMapUrl(src.mapLink?.url || "");
    setMapLabelZh(src.mapLink?.labelZh || "");
    setMapLabelEn(src.mapLink?.labelEn || "");
    setFaqEnabled(src.faqEnabled === undefined ? true : Boolean(src.faqEnabled));
    setFaqItems(src.faqItems || []);
    setSavedContentSnap(serializeSiteContent(src));
  }, [config.siteContent]);

  const isSiteContentDirty = useMemo(() => {
    return (
      serializeSiteContent({
        announcementsEnabled,
        announcements,
        mapLink: { enabled: mapEnabled, url: mapUrl, labelZh: mapLabelZh, labelEn: mapLabelEn },
        faqEnabled,
        faqItems
      }) !== savedContentSnap
    );
  }, [announcements, announcementsEnabled, faqEnabled, faqItems, mapEnabled, mapLabelEn, mapLabelZh, mapUrl, savedContentSnap]);

  const handleAddAnnouncement = () => {
    setAnnouncements((prev) => [
      ...prev,
      {
        id: `ann_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
        tone: "notice",
        textZh: "",
        textEn: "",
        url: ""
      }
    ]);
  };

  const handleUpdateAnnouncement = (idx: number, patch: Partial<SiteAnnouncementItem>) => {
    setAnnouncements((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleRemoveAnnouncement = (idx: number) => {
    setAnnouncements((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddFaq = () => {
    setFaqItems((prev) => [
      ...prev,
      {
        id: `faq_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
        questionZh: "",
        questionEn: "",
        answerZh: "",
        answerEn: ""
      }
    ]);
  };

  const handleUpdateFaq = (idx: number, patch: Partial<SiteFaqItem>) => {
    setFaqItems((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleRemoveFaq = (idx: number) => {
    setFaqItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleRestoreBuiltinRpFaq = () => {
    setFaqItems((prev) => {
      const exists = prev.some((f) => f.id === DEFAULT_BUILTIN_RP_FAQ.id);
      if (exists) {
        return prev.map((f) => (f.id === DEFAULT_BUILTIN_RP_FAQ.id ? { ...DEFAULT_BUILTIN_RP_FAQ } : f));
      }
      return [{ ...DEFAULT_BUILTIN_RP_FAQ }, ...prev];
    });
  };

  const handleSaveSiteContent = async () => {
    if (writeLocked || savingContent || !isSiteContentDirty) return;
    setSavingContent(true);
    try {
      const payload = normalizeSiteContent({
        announcementsEnabled,
        announcements,
        mapLink: {
          enabled: mapEnabled,
          url: mapUrl,
          labelZh: mapLabelZh,
          labelEn: mapLabelEn
        },
        faqEnabled,
        faqItems
      });
      await api.adminSaveSiteContent(payload);
      setAnnouncementsEnabled(payload.announcementsEnabled);
      setAnnouncements(payload.announcements);
      setMapEnabled(payload.mapLink.enabled);
      setMapUrl(payload.mapLink.url);
      setMapLabelZh(payload.mapLink.labelZh || "");
      setMapLabelEn(payload.mapLink.labelEn || "");
      setFaqEnabled(payload.faqEnabled);
      setFaqItems(payload.faqItems);
      setSavedContentSnap(serializeSiteContent(payload));
      onToast(
        lang === "zh" ? "已儲存網站公告、地圖與常見問題設定！" : "Saved announcements, map link & FAQ settings!",
        "ok"
      );
      onSaved();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Save failed", "err");
    } finally {
      setSavingContent(false);
    }
  };

  // ─── 2. 28-Launcher 3-State Verification Status Manager ────────────────────
  const [launcherMap, setLauncherMap] = useState<LauncherVerifiedMap>(() => ({
    ...(config.launcherVerifiedStatus || {})
  }));
  const [launcherSearch, setLauncherSearch] = useState("");
  const [savingLaunchers, setSavingLaunchers] = useState(false);

  useEffect(() => {
    if (config.launcherVerifiedStatus) {
      setLauncherMap({ ...config.launcherVerifiedStatus });
    }
  }, [config.launcherVerifiedStatus]);

  const dirtyLauncherIds = useMemo(() => {
    const base = config.launcherVerifiedStatus || {};
    return LAUNCHER_GUIDES.filter((l) => (launcherMap[l.id] || "untested") !== (base[l.id] || "untested")).map(
      (l) => l.id
    );
  }, [config.launcherVerifiedStatus, launcherMap]);

  useEffect(() => {
    onDirtyChange?.(isSiteContentDirty || dirtyLauncherIds.length > 0);
  }, [dirtyLauncherIds.length, isSiteContentDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const visibleLaunchers = useMemo(() => {
    const q = launcherSearch.trim().toLowerCase();
    if (!q) return LAUNCHER_GUIDES;
    return LAUNCHER_GUIDES.filter(
      (l) =>
        l.id.toLowerCase().includes(q) ||
        l.name.toLowerCase().includes(q) ||
        l.nameZh.toLowerCase().includes(q)
    );
  }, [launcherSearch]);

  const handleSaveLauncherStatuses = async () => {
    if (writeLocked || savingLaunchers || dirtyLauncherIds.length === 0) return;
    setSavingLaunchers(true);
    try {
      const patch: Record<string, LauncherVerifiedStatus> = {};
      for (const id of dirtyLauncherIds) {
        patch[id] = launcherMap[id] || "untested";
      }
      const res = await api.adminUpdateLauncherStatus({ statuses: patch });
      setLauncherMap(res.launcherVerifiedStatus);
      onToast(
        lang === "zh"
          ? `已更新 ${res.changedCount} 款啟動器實測狀態！`
          : `Updated ${res.changedCount} launcher status(es)!`,
        "ok"
      );
      onSaved();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Update failed", "err");
    } finally {
      setSavingLaunchers(false);
    }
  };

  return (
    <div className="stack-lg" style={{ marginTop: "1.25rem" }}>
      {/* Scheme A Top Announcement Bar + Reserved Map Link + Collapsible Rules/FAQ */}
      <section className={`card stack-md ${isSiteContentDirty ? "vis-admin-card-dirty" : ""}`}>
        <div className="row-between wrap-row" style={{ gap: "0.75rem" }}>
          <div className="min-w-0">
            <div className="row-gap wrap-row">
              <h3 className="section-title-sm" style={{ margin: 0 }}>
                {lang === "zh" ? "頂部公告列、地圖連結與規則／常見問題" : "Top Announcement Bar, Map Link & Rules / FAQ"}
              </h3>
              {isSiteContentDirty && (
                <span className="badge badge-warn-subtle vis-dirty-badge">
                  {lang === "zh" ? "未儲存" : "Unsaved"}
                </span>
              )}
            </div>
            <p className="muted-sm" style={{ margin: "0.2rem 0 0" }}>
              {lang === "zh"
                ? "各區塊均設獨立開關；關閉或內容留空時前台不渲染任何佔位區塊。"
                : "Each block has its own toggle; when disabled or empty, nothing is rendered on Home."}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary btn-nowrap"
            disabled={writeLocked || savingContent || !isSiteContentDirty}
            onClick={() => void handleSaveSiteContent()}
          >
            <CheckIcon size={14} />
            <span>
              {savingContent
                ? lang === "zh"
                  ? "儲存中..."
                  : "Saving..."
                : lang === "zh"
                  ? "儲存網站內容設定"
                  : "Save Site Content"}
            </span>
          </button>
        </div>

        {/* 1. Scheme A Top Announcements (unlimited items, no >5 warning) */}
        <div className="site-content-block stack-sm">
          <div className="row-between wrap-row">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={announcementsEnabled}
                disabled={writeLocked}
                onChange={(e) => setAnnouncementsEnabled(e.target.checked)}
              />
              <strong>
                {lang === "zh"
                  ? `啟用頂部單行公告列（目前 ${announcements.length} 則）`
                  : `Enable Top Single-Line Announcement Bar (${announcements.length})`}
              </strong>
            </label>
            <button
              type="button"
              className="btn btn-xs btn-secondary btn-nowrap"
              disabled={writeLocked}
              onClick={handleAddAnnouncement}
            >
              <span aria-hidden="true">+</span>
              <span>{lang === "zh" ? "新增公告" : "Add Notice"}</span>
            </button>
          </div>

          {announcements.length === 0 ? (
            <p className="muted-xs" style={{ margin: 0 }}>
              {lang === "zh"
                ? "尚未新增任何頂部公告（留空時前台零顯示）。"
                : "No top announcements yet (zero render on Home when empty)."}
            </p>
          ) : (
            <div className="stack-sm">
              {announcements.map((ann, idx) => (
                <div key={ann.id} className="site-content-row">
                  <div className="row-between wrap-row">
                    <div className="row-gap">
                      <span className="muted-xs">#{idx + 1}</span>
                      <select
                        className="input input-sm"
                        value={ann.tone}
                        disabled={writeLocked}
                        onChange={(e) => handleUpdateAnnouncement(idx, { tone: e.target.value as AnnouncementTone })}
                        aria-label={lang === "zh" ? "公告類型" : "Notice tone"}
                      >
                        <option value="notice">{lang === "zh" ? "公告" : "Notice"}</option>
                        <option value="maintenance">{lang === "zh" ? "維護" : "Maintenance"}</option>
                        <option value="important">{lang === "zh" ? "重要" : "Important"}</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost btn-danger-text"
                      disabled={writeLocked}
                      onClick={() => handleRemoveAnnouncement(idx)}
                    >
                      <TrashIcon size={12} />
                      <span>{lang === "zh" ? "刪除" : "Delete"}</span>
                    </button>
                  </div>
                  <div className="field-grid-2">
                    <input
                      type="text"
                      className="input input-sm"
                      disabled={writeLocked}
                      maxLength={300}
                      value={ann.textZh}
                      onChange={(e) => handleUpdateAnnouncement(idx, { textZh: e.target.value })}
                      placeholder={lang === "zh" ? "繁體中文公告內容" : "Traditional Chinese announcement text"}
                    />
                    <input
                      type="text"
                      className="input input-sm"
                      disabled={writeLocked}
                      maxLength={300}
                      value={ann.textEn}
                      onChange={(e) => handleUpdateAnnouncement(idx, { textEn: e.target.value })}
                      placeholder={lang === "zh" ? "English 公告內容" : "English announcement text"}
                    />
                  </div>
                  <input
                    type="url"
                    className="input input-sm"
                    disabled={writeLocked}
                    value={ann.url || ""}
                    onChange={(e) => handleUpdateAnnouncement(idx, { url: e.target.value })}
                    placeholder={lang === "zh" ? "選填連結網址（https://...）" : "Optional link URL (https://...)"}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 2. Reserved Map Link (with side toggle, zero render when empty/off) */}
        <div className="site-content-block stack-sm">
          <div className="row-between wrap-row">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={mapEnabled}
                disabled={writeLocked}
                onChange={(e) => setMapEnabled(e.target.checked)}
              />
              <strong>{lang === "zh" ? "啟用首頁預留網頁地圖連結" : "Enable Reserved Live Web Map Link"}</strong>
            </label>
          </div>
          <div className="field-grid-2">
            <input
              type="url"
              className="input input-sm"
              disabled={writeLocked}
              value={mapUrl}
              onChange={(e) => setMapUrl(e.target.value)}
              placeholder="https://map.example.com/"
            />
            <div className="row-gap">
              <input
                type="text"
                className="input input-sm"
                disabled={writeLocked}
                maxLength={80}
                value={mapLabelZh}
                onChange={(e) => setMapLabelZh(e.target.value)}
                placeholder={lang === "zh" ? "中文按鈕文字（可留空）" : "Chinese button label (optional)"}
              />
              <input
                type="text"
                className="input input-sm"
                disabled={writeLocked}
                maxLength={80}
                value={mapLabelEn}
                onChange={(e) => setMapLabelEn(e.target.value)}
                placeholder={lang === "zh" ? "英文按鈕文字（可留空）" : "English button label (optional)"}
              />
            </div>
          </div>
        </div>

        {/* 3. Flat Collapsible Rules & FAQ */}
        <div className="site-content-block stack-sm">
          <div className="row-between wrap-row">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={faqEnabled}
                disabled={writeLocked}
                onChange={(e) => setFaqEnabled(e.target.checked)}
              />
              <strong>
                {lang === "zh"
                  ? `啟用首頁規則與常見問題（${faqItems.length} 則）`
                  : `Enable Homepage Rules & FAQ (${faqItems.length})`}
              </strong>
            </label>
            <div className="row-gap wrap-row">
              <button
                type="button"
                className="btn btn-xs btn-ghost btn-nowrap"
                disabled={writeLocked}
                onClick={handleRestoreBuiltinRpFaq}
              >
                <RefreshIcon size={12} />
                <span>{lang === "zh" ? "還原內建資源包說明" : "Restore Built-in Pack FAQ"}</span>
              </button>
              <button
                type="button"
                className="btn btn-xs btn-secondary btn-nowrap"
                disabled={writeLocked}
                onClick={handleAddFaq}
              >
                <span aria-hidden="true">+</span>
                <span>{lang === "zh" ? "新增問答" : "Add FAQ"}</span>
              </button>
            </div>
          </div>

          <div className="stack-sm">
            {faqItems.map((item, idx) => (
              <div key={item.id} className="site-content-row">
                <div className="row-between wrap-row">
                  <span className="muted-xs">
                    #{idx + 1} {item.builtin ? (lang === "zh" ? "（內建資源包說明）" : "(Built-in Pack Guide)") : ""}
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost btn-danger-text"
                    disabled={writeLocked}
                    onClick={() => handleRemoveFaq(idx)}
                  >
                    <TrashIcon size={12} />
                    <span>{lang === "zh" ? "移除" : "Remove"}</span>
                  </button>
                </div>
                <div className="field-grid-2">
                  <input
                    type="text"
                    className="input input-sm"
                    disabled={writeLocked}
                    value={item.questionZh}
                    onChange={(e) => handleUpdateFaq(idx, { questionZh: e.target.value })}
                    placeholder={lang === "zh" ? "繁體中文標題" : "Traditional Chinese title"}
                  />
                  <input
                    type="text"
                    className="input input-sm"
                    disabled={writeLocked}
                    value={item.questionEn}
                    onChange={(e) => handleUpdateFaq(idx, { questionEn: e.target.value })}
                    placeholder={lang === "zh" ? "English 標題" : "English title"}
                  />
                </div>
                <div className="field-grid-2">
                  <textarea
                    className="input input-sm"
                    rows={3}
                    disabled={writeLocked}
                    value={item.answerZh}
                    onChange={(e) => handleUpdateFaq(idx, { answerZh: e.target.value })}
                    placeholder={lang === "zh" ? "繁體中文解答（支援換行分段）" : "Traditional Chinese answer"}
                  />
                  <textarea
                    className="input input-sm"
                    rows={3}
                    disabled={writeLocked}
                    value={item.answerEn}
                    onChange={(e) => handleUpdateFaq(idx, { answerEn: e.target.value })}
                    placeholder={lang === "zh" ? "English 解答" : "English answer"}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3-State Launcher Verification Status Selector (all 28 launchers -> PUT /api/admin/launcher-status) */}
      <section className={`card stack-md ${dirtyLauncherIds.length > 0 ? "vis-admin-card-dirty" : ""}`}>
        <div className="row-between wrap-row" style={{ gap: "0.75rem" }}>
          <div className="min-w-0">
            <div className="row-gap wrap-row">
              <h3 className="section-title-sm" style={{ margin: 0 }}>
                {lang === "zh" ? "啟動器實測狀態管理（28 款）" : "Launcher Verification Status (28 Launchers)"}
              </h3>
              {dirtyLauncherIds.length > 0 && (
                <span className="badge badge-warn-subtle vis-dirty-badge">
                  {lang === "zh" ? `未儲存 (${dirtyLauncherIds.length})` : `Unsaved (${dirtyLauncherIds.length})`}
                </span>
              )}
            </div>
            <p className="muted-sm" style={{ margin: "0.2rem 0 0" }}>
              {lang === "zh"
                ? "即時同步至首頁指南摘要列與各啟動器徽章（已實測 / 待實測 / 異常待修）。"
                : "Syncs directly to the Home guide summary and launcher badges (Verified / Untested / Degraded)."}
            </p>
          </div>
          <div className="row-gap wrap-row">
            <input
              type="search"
              className="input input-sm"
              style={{ width: "180px" }}
              value={launcherSearch}
              onChange={(e) => setLauncherSearch(e.target.value)}
              placeholder={lang === "zh" ? "篩選啟動器..." : "Filter launchers..."}
            />
            <button
              type="button"
              className="btn btn-sm btn-primary btn-nowrap"
              disabled={writeLocked || savingLaunchers || dirtyLauncherIds.length === 0}
              onClick={() => void handleSaveLauncherStatuses()}
            >
              <CheckIcon size={14} />
              <span>
                {savingLaunchers
                  ? lang === "zh"
                    ? "儲存中..."
                    : "Saving..."
                  : lang === "zh"
                    ? `儲存狀態變更${dirtyLauncherIds.length > 0 ? ` (${dirtyLauncherIds.length})` : ""}`
                    : `Save Statuses${dirtyLauncherIds.length > 0 ? ` (${dirtyLauncherIds.length})` : ""}`}
              </span>
            </button>
          </div>
        </div>

        <div className="launcher-status-admin-grid">
          {visibleLaunchers.map((l) => {
            const curStatus = launcherMap[l.id] || "untested";
            return (
              <div key={l.id} className="launcher-status-admin-row">
                <div className="min-w-0">
                  <strong className="launcher-status-admin-name">
                    {lang === "zh" ? l.nameZh : l.name}
                  </strong>
                  <span className="muted-xs">
                    {l.category === "auto"
                      ? lang === "zh"
                        ? "全自動"
                        : "Auto"
                      : lang === "zh"
                        ? "多實例"
                        : "Multi-instance"}
                  </span>
                </div>
                <select
                  className={`input input-sm launcher-status-select status-${curStatus}`}
                  value={curStatus}
                  disabled={writeLocked}
                  aria-label={`${l.name} status`}
                  onChange={(e) =>
                    setLauncherMap((prev) => ({
                      ...prev,
                      [l.id]: e.target.value as LauncherVerifiedStatus
                    }))
                  }
                >
                  <option value="untested">{lang === "zh" ? "待實測" : "Untested"}</option>
                  <option value="verified">{lang === "zh" ? "已實測" : "Verified"}</option>
                  <option value="issue">{lang === "zh" ? "異常待修" : "Degraded"}</option>
                </select>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
