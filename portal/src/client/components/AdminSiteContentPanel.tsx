import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AnnouncementTone,
  Lang,
  PortalConfig,
  SiteAnnouncementItem,
  SiteContentConfig,
  SiteFaqItem,
  SiteRuleItem
} from "../../shared/types";
import {
  DEFAULT_BUILTIN_RP_FAQ,
  DEFAULT_PRESET_FAQS,
  DEFAULT_SITE_CONTENT
} from "../../shared/visibilityDefaults";
import { api } from "../api";
import { CheckIcon, TrashIcon } from "./Icons";
import { AiTranslateButton } from "./admin/siteContent/AiTranslateButton";
import {
  FaqEditorSection,
  RulesEditorSection
} from "./admin/siteContent/FaqRulesSection";

export const SITE_CONTENT_DRAFT_STORAGE_KEY = "mtr_portal_admin_site_content_draft_v1";

export interface StoredSiteContentDraft {
  baseSnap: string;
  draft: SiteContentConfig;
  updatedAt: number;
}

export function serializeSiteContent(c: SiteContentConfig): string {
  return JSON.stringify({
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
      context: f.context || "general",
      tags: f.tags || [],
      tagsEn: f.tagsEn || [],
      questionZh: (f.questionZh || "").trim(),
      questionEn: (f.questionEn || "").trim(),
      answerZh: (f.answerZh || "").trim(),
      answerEn: (f.answerEn || "").trim()
    })),
    rulesEnabled: Boolean(c.rulesEnabled),
    ruleItems: (c.ruleItems || []).map((r) => ({
      id: r.id,
      tags: r.tags || [],
      titleZh: (r.titleZh || "").trim(),
      titleEn: (r.titleEn || "").trim(),
      bodyZh: (r.bodyZh || "").trim(),
      bodyEn: (r.bodyEn || "").trim()
    }))
  });
}

export function shouldSyncRemoteSiteContent(
  isDirty: boolean,
  currentRemoteSnap: string,
  lastSyncedRemoteSnap: string
): "sync" | "ignore" | "remote_updated" {
  if (currentRemoteSnap === lastSyncedRemoteSnap) return "ignore";
  if (isDirty) return "remote_updated";
  return "sync";
}

export function readSiteContentDraft(): StoredSiteContentDraft | null {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(SITE_CONTENT_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSiteContentDraft>;
    if (!parsed || typeof parsed.baseSnap !== "string" || !parsed.draft || typeof parsed.draft !== "object") {
      return null;
    }
    return {
      baseSnap: parsed.baseSnap,
      draft: parsed.draft as SiteContentConfig,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now()
    };
  } catch {
    return null;
  }
}

export function writeSiteContentDraft(payload: StoredSiteContentDraft): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    window.sessionStorage.setItem(SITE_CONTENT_DRAFT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota or privacy-mode errors
  }
}

export function clearSiteContentDraft(): void {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) return;
    window.sessionStorage.removeItem(SITE_CONTENT_DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Safely appends any missing preset FAQs (by id) without overwriting or removing
 * custom FAQs already authored by admins.
 */
export function mergePresetFaqs(existing: readonly SiteFaqItem[]): {
  next: SiteFaqItem[];
  addedCount: number;
} {
  const existingIds = new Set(existing.map((f) => f.id));
  const toAdd = DEFAULT_PRESET_FAQS.filter((p) => !existingIds.has(p.id)).map((p) => ({
    ...p,
    ...(p.tags ? { tags: [...p.tags] } : {}),
    ...(p.tagsEn ? { tagsEn: [...p.tagsEn] } : {})
  }));
  return {
    next: [...existing, ...toAdd],
    addedCount: toAdd.length
  };
}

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
        answerEn: (f.answerEn || "").trim(),
        context: f.context && f.context !== "general" ? f.context : undefined,
        tags: f.tags && f.tags.length > 0 ? f.tags : undefined,
        tagsEn: f.tagsEn && f.tagsEn.length > 0 ? f.tagsEn : undefined
      }))
      .filter((f) => f.questionZh || f.questionEn),
    rulesEnabled: Boolean(src?.rulesEnabled),
    ruleItems: (src?.ruleItems || [])
      .map((r) => ({
        ...r,
        titleZh: (r.titleZh || "").trim(),
        titleEn: (r.titleEn || "").trim(),
        bodyZh: (r.bodyZh || "").trim(),
        bodyEn: (r.bodyEn || "").trim(),
        tags: r.tags && r.tags.length > 0 ? r.tags : undefined
      }))
      .filter((r) => r.titleZh || r.titleEn || r.bodyZh || r.bodyEn)
  });

  const initialRemoteContent = config.siteContent || DEFAULT_SITE_CONTENT;
  const initialRemoteSnap = serializeSiteContent(initialRemoteContent);

  const [initialState] = useState<{
    content: SiteContentConfig;
    savedSnap: string;
    restoredDraft: boolean;
    remoteChanged: boolean;
  }>(() => {
    const stored = readSiteContentDraft();
    if (stored) {
      const draftSnap = serializeSiteContent(stored.draft);
      if (draftSnap !== initialRemoteSnap) {
        return {
          content: stored.draft,
          savedSnap: stored.baseSnap,
          restoredDraft: true,
          remoteChanged: stored.baseSnap !== initialRemoteSnap
        };
      }
      clearSiteContentDraft();
    }
    return {
      content: initialRemoteContent,
      savedSnap: initialRemoteSnap,
      restoredDraft: false,
      remoteChanged: false
    };
  });

  const [announcementsEnabled, setAnnouncementsEnabled] = useState(
    Boolean(initialState.content.announcementsEnabled)
  );
  const [announcements, setAnnouncements] = useState<SiteAnnouncementItem[]>(
    initialState.content.announcements || []
  );
  const [mapEnabled, setMapEnabled] = useState(Boolean(initialState.content.mapLink?.enabled));
  const [mapUrl, setMapUrl] = useState(initialState.content.mapLink?.url || "");
  const [mapLabelZh, setMapLabelZh] = useState(initialState.content.mapLink?.labelZh || "");
  const [mapLabelEn, setMapLabelEn] = useState(initialState.content.mapLink?.labelEn || "");
  const [faqEnabled, setFaqEnabled] = useState(
    initialState.content.faqEnabled === undefined ? true : Boolean(initialState.content.faqEnabled)
  );
  const [faqItems, setFaqItems] = useState<SiteFaqItem[]>(
    initialState.content.faqItems || [{ ...DEFAULT_BUILTIN_RP_FAQ }]
  );
  const [rulesEnabled, setRulesEnabled] = useState(Boolean(initialState.content.rulesEnabled));
  const [ruleItems, setRuleItems] = useState<SiteRuleItem[]>(initialState.content.ruleItems || []);
  const [savedContentSnap, setSavedContentSnap] = useState<string>(initialState.savedSnap);
  const [hasRemoteUpdate, setHasRemoteUpdate] = useState(initialState.remoteChanged);
  const [savingContent, setSavingContent] = useState(false);
  const [translatingKey, setTranslatingKey] = useState<string | null>(null);
  const [focusFaqId, setFocusFaqId] = useState<string | null>(null);

  const lastSyncedRemoteSnapRef = useRef<string>(
    initialState.restoredDraft ? initialState.savedSnap : initialRemoteSnap
  );
  const isDirtyRef = useRef(false);

  const currentDraft = useMemo<SiteContentConfig>(
    () => ({
      announcementsEnabled,
      announcements,
      mapLink: { enabled: mapEnabled, url: mapUrl, labelZh: mapLabelZh, labelEn: mapLabelEn },
      faqEnabled,
      faqItems,
      rulesEnabled,
      ruleItems
    }),
    [announcements, announcementsEnabled, faqEnabled, faqItems, mapEnabled, mapLabelEn, mapLabelZh, mapUrl, ruleItems, rulesEnabled]
  );

  const currentDraftSnap = useMemo(() => serializeSiteContent(currentDraft), [currentDraft]);

  const isSiteContentDirty = currentDraftSnap !== savedContentSnap;
  isDirtyRef.current = isSiteContentDirty;

  const applyContentSnapshot = useCallback((src: SiteContentConfig, snap?: string) => {
    const resolvedSnap = snap ?? serializeSiteContent(src);
    setAnnouncementsEnabled(Boolean(src.announcementsEnabled));
    setAnnouncements(src.announcements || []);
    setMapEnabled(Boolean(src.mapLink?.enabled));
    setMapUrl(src.mapLink?.url || "");
    setMapLabelZh(src.mapLink?.labelZh || "");
    setMapLabelEn(src.mapLink?.labelEn || "");
    setFaqEnabled(src.faqEnabled === undefined ? true : Boolean(src.faqEnabled));
    setFaqItems(src.faqItems || []);
    setRulesEnabled(Boolean(src.rulesEnabled));
    setRuleItems(src.ruleItems || []);
    setSavedContentSnap(resolvedSnap);
    setHasRemoteUpdate(false);
    lastSyncedRemoteSnapRef.current = resolvedSnap;
  }, []);

  useEffect(() => {
    const src = config.siteContent;
    if (!src) return;
    const remoteSnap = serializeSiteContent(src);
    const action = shouldSyncRemoteSiteContent(
      isDirtyRef.current,
      remoteSnap,
      lastSyncedRemoteSnapRef.current
    );
    if (action === "ignore") return;
    if (action === "remote_updated") {
      setHasRemoteUpdate(true);
      return;
    }
    applyContentSnapshot(src, remoteSnap);
    clearSiteContentDraft();
  }, [config.siteContent, applyContentSnapshot]);

  // Persist dirty drafts to sessionStorage so switching to Home/Suggestions preserves edits
  useEffect(() => {
    if (isSiteContentDirty) {
      writeSiteContentDraft({
        baseSnap: savedContentSnap,
        draft: currentDraft,
        updatedAt: Date.now()
      });
    } else {
      clearSiteContentDraft();
    }
  }, [isSiteContentDirty, savedContentSnap, currentDraft]);

  useEffect(() => {
    onDirtyChange?.(isSiteContentDirty);
  }, [isSiteContentDirty, onDirtyChange]);

  useEffect(() => {
    return () => {
      onDirtyChange?.(false);
    };
  }, [onDirtyChange]);

  const handleDiscardAndReloadRemote = () => {
    const src = config.siteContent || DEFAULT_SITE_CONTENT;
    clearSiteContentDraft();
    applyContentSnapshot(src);
    onToast(
      lang === "zh" ? "已放棄未儲存草稿並載入最新內容" : "Discarded draft and loaded latest content",
      "ok"
    );
  };

  const handleFocusFaqHandled = useCallback(() => {
    setFocusFaqId(null);
  }, []);

  const moveItem = <T,>(list: T[], idx: number, dir: -1 | 1): T[] => {
    const target = idx + dir;
    if (target < 0 || target >= list.length) return list;
    const next = [...list];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    return next;
  };

  // Announcements handlers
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

  const handleTranslateAnnouncement = async (idx: number, direction: "zh_to_en" | "en_to_zh") => {
    const item = announcements[idx];
    if (!item || writeLocked || translatingKey) return;
    const key = `ann:${item.id}`;
    setTranslatingKey(key);
    try {
      const res = await api.adminTranslateSiteContent({
        kind: "announcement",
        direction,
        text: direction === "zh_to_en" ? item.textZh : item.textEn
      });
      if (res.text) {
        handleUpdateAnnouncement(idx, direction === "zh_to_en" ? { textEn: res.text } : { textZh: res.text });
        onToast(lang === "zh" ? "AI 翻譯已填入草稿（請按儲存生效）" : "AI translation filled into draft (click Save to apply)", "ok");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "AI translation failed", "err");
    } finally {
      setTranslatingKey(null);
    }
  };

  // FAQ handlers
  const handleAddFaq = () => {
    const newId = `faq_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
    setFaqItems((prev) => [
      ...prev,
      {
        id: newId,
        context: "general",
        questionZh: "",
        questionEn: "",
        answerZh: "",
        answerEn: ""
      }
    ]);
    setFocusFaqId(newId);
  };

  const handleUpdateFaq = (idx: number, patch: Partial<SiteFaqItem>) => {
    setFaqItems((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleRemoveFaq = (idx: number) => {
    setFaqItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleLoadPresetFaqs = () => {
    const { next, addedCount } = mergePresetFaqs(faqItems);
    const totalCount = DEFAULT_PRESET_FAQS.length;
    if (addedCount === 0) {
      onToast(
        lang === "zh"
          ? `全部 ${totalCount} 條預設 FAQ 已存在於清單中`
          : `All ${totalCount} preset FAQs are already in the list`,
        "ok"
      );
      return;
    }
    setFaqItems(next);
    onToast(
      lang === "zh"
        ? `已補上 ${addedCount} 條預設 FAQ（保留原有自訂內容，請按儲存生效）`
        : `Added ${addedCount} preset FAQ(s) without overwriting custom items (click Save to apply)`,
      "ok"
    );
  };

  const handleTranslateFaq = async (idx: number, direction: "zh_to_en" | "en_to_zh") => {
    const item = faqItems[idx];
    if (!item || writeLocked || translatingKey) return;
    const key = `faq:${item.id}`;
    setTranslatingKey(key);
    try {
      const sourceTags = direction === "zh_to_en" ? item.tags : item.tagsEn;
      const res = await api.adminTranslateSiteContent({
        kind: "faq",
        direction,
        title: direction === "zh_to_en" ? item.questionZh : item.questionEn,
        body: direction === "zh_to_en" ? item.answerZh : item.answerEn,
        ...(sourceTags && sourceTags.length > 0 ? { tags: sourceTags } : {})
      });
      if (res.title || res.body || (res.tags && res.tags.length > 0)) {
        handleUpdateFaq(
          idx,
          direction === "zh_to_en"
            ? {
                ...(res.title ? { questionEn: res.title } : {}),
                ...(res.body ? { answerEn: res.body } : {}),
                ...(res.tags && res.tags.length > 0 ? { tagsEn: res.tags } : {})
              }
            : {
                ...(res.title ? { questionZh: res.title } : {}),
                ...(res.body ? { answerZh: res.body } : {}),
                ...(res.tags && res.tags.length > 0 ? { tags: res.tags } : {})
              }
        );
        onToast(lang === "zh" ? "AI 翻譯已填入草稿（請按儲存生效）" : "AI translation filled into draft (click Save to apply)", "ok");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "AI translation failed", "err");
    } finally {
      setTranslatingKey(null);
    }
  };

  // Rules handlers
  const handleAddRule = () => {
    setRuleItems((prev) => [
      ...prev,
      {
        id: `rule_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
        titleZh: "",
        titleEn: "",
        bodyZh: "",
        bodyEn: ""
      }
    ]);
  };

  const handleUpdateRule = (idx: number, patch: Partial<SiteRuleItem>) => {
    setRuleItems((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleRemoveRule = (idx: number) => {
    setRuleItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleTranslateRule = async (idx: number, direction: "zh_to_en" | "en_to_zh") => {
    const item = ruleItems[idx];
    if (!item || writeLocked || translatingKey) return;
    const key = `rule:${item.id}`;
    setTranslatingKey(key);
    try {
      const res = await api.adminTranslateSiteContent({
        kind: "rule",
        direction,
        title: direction === "zh_to_en" ? item.titleZh : item.titleEn,
        body: direction === "zh_to_en" ? item.bodyZh : item.bodyEn
      });
      if (res.title || res.body) {
        handleUpdateRule(
          idx,
          direction === "zh_to_en"
            ? {
                ...(res.title ? { titleEn: res.title } : {}),
                ...(res.body ? { bodyEn: res.body } : {})
              }
            : {
                ...(res.title ? { titleZh: res.title } : {}),
                ...(res.body ? { bodyZh: res.body } : {})
              }
        );
        onToast(lang === "zh" ? "AI 翻譯已填入草稿（請按儲存生效）" : "AI translation filled into draft (click Save to apply)", "ok");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "AI translation failed", "err");
    } finally {
      setTranslatingKey(null);
    }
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
        faqItems,
        rulesEnabled,
        ruleItems
      });
      await api.adminSaveSiteContent(payload);
      const savedSnap = serializeSiteContent(payload);
      applyContentSnapshot(payload, savedSnap);
      setSavedContentSnap(serializeSiteContent(payload));
      clearSiteContentDraft();
      onToast(
        lang === "zh" ? "已一次儲存網站公告、地圖、FAQ 與伺服器規則！" : "Saved announcements, map link, FAQs & server rules!",
        "ok"
      );
      onSaved();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Save failed", "err");
    } finally {
      setSavingContent(false);
    }
  };

  return (
    <div className="stack-md site-content-admin-wrap">
      <section className={`card stack-md ${isSiteContentDirty ? "vis-admin-card-dirty" : ""}`}>
        <div className="row-between wrap-row" style={{ gap: "0.75rem" }}>
          <div className="min-w-0">
            <div className="row-gap wrap-row">
              <h2 className="section-title" style={{ margin: 0 }}>
                {lang === "zh" ? "網站內容管理（公告／地圖／FAQ／規則）" : "Site Content (Notices / Map / FAQ / Rules)"}
              </h2>
              {isSiteContentDirty && (
                <span className="badge badge-warn-subtle vis-dirty-badge">
                  {lang === "zh" ? "未儲存" : "Unsaved"}
                </span>
              )}
            </div>
            <p className="muted-sm" style={{ margin: "0.25rem 0 0" }}>
              {lang === "zh"
                ? "各分區皆設獨立開關；FAQ 與伺服器規則會顯示於頂欄「?」幫助中心，全部停用或留空時自動隱藏入口。按一次儲存即合併寫入單一設定檔。"
                : "Each block has an independent toggle; FAQs and Rules appear in the topbar '?' Help Center and auto-hide when empty or off. Saving writes everything in one request."}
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

        {hasRemoteUpdate && (
          <div className="alert alert-warn site-content-remote-banner" role="status">
            <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
              <span>
                {lang === "zh"
                  ? "偵測到遠端網站內容已更新；為免覆蓋你未儲存的草稿，已暫停自動同步。"
                  : "Remote site content was updated. Auto-sync is paused to protect your unsaved draft."}
              </span>
              <button
                type="button"
                className="btn btn-xs btn-secondary btn-nowrap"
                disabled={writeLocked || savingContent}
                onClick={handleDiscardAndReloadRemote}
              >
                {lang === "zh" ? "載入最新內容（放棄草稿）" : "Load Latest (Discard Draft)"}
              </button>
            </div>
          </div>
        )}

        {/* 1. Scheme A Top Announcements */}
        <div className="site-content-block stack-sm">
          <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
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
              {announcements.map((ann, idx) => {
                const tKey = `ann:${ann.id}`;
                return (
                  <div key={ann.id} className="site-content-row">
                    <div className="row-between wrap-row" style={{ gap: "0.5rem" }}>
                      <div className="row-gap wrap-row">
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
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          disabled={writeLocked || idx === 0}
                          onClick={() => setAnnouncements((prev) => moveItem(prev, idx, -1))}
                          aria-label={lang === "zh" ? `上移公告 #${idx + 1}` : `Move notice #${idx + 1} up`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          disabled={writeLocked || idx === announcements.length - 1}
                          onClick={() => setAnnouncements((prev) => moveItem(prev, idx, 1))}
                          aria-label={lang === "zh" ? `下移公告 #${idx + 1}` : `Move notice #${idx + 1} down`}
                        >
                          ↓
                        </button>
                      </div>
                      <div className="row-gap wrap-row">
                        <AiTranslateButton
                          lang={lang}
                          hasZh={Boolean((ann.textZh || "").trim())}
                          hasEn={Boolean((ann.textEn || "").trim())}
                          disabled={writeLocked || (translatingKey !== null && translatingKey !== tKey)}
                          loading={translatingKey === tKey}
                          onTranslate={(dir) => void handleTranslateAnnouncement(idx, dir)}
                        />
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
                );
              })}
            </div>
          )}
        </div>

        {/* 2. Reserved Map Link */}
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
            <div className="field-grid-2">
              <input
                type="text"
                className="input input-sm"
                disabled={writeLocked}
                maxLength={80}
                value={mapLabelZh}
                onChange={(e) => setMapLabelZh(e.target.value)}
                placeholder={lang === "zh" ? "中文按鈕（選填）" : "ZH label (optional)"}
              />
              <input
                type="text"
                className="input input-sm"
                disabled={writeLocked}
                maxLength={80}
                value={mapLabelEn}
                onChange={(e) => setMapLabelEn(e.target.value)}
                placeholder={lang === "zh" ? "英文按鈕（選填）" : "EN label (optional)"}
              />
            </div>
          </div>
        </div>

        {/* 3. Custom FAQs (with Context Pinning, Tags, Reorder, Preset Loader & AI Translate) */}
        <FaqEditorSection
          lang={lang}
          writeLocked={writeLocked}
          faqEnabled={faqEnabled}
          faqItems={faqItems}
          translatingKey={translatingKey}
          focusFaqId={focusFaqId}
          onFocusFaqHandled={handleFocusFaqHandled}
          onToggleEnabled={setFaqEnabled}
          onLoadPresets={handleLoadPresetFaqs}
          onAdd={handleAddFaq}
          onUpdate={handleUpdateFaq}
          onMove={(idx, dir) => setFaqItems((prev) => moveItem(prev, idx, dir))}
          onRemove={handleRemoveFaq}
          onTranslate={(idx, dir) => void handleTranslateFaq(idx, dir)}
        />

        {/* 4. Custom Server Rules (independent toggle, Tags, Reorder & AI Translate) */}
        <RulesEditorSection
          lang={lang}
          writeLocked={writeLocked}
          rulesEnabled={rulesEnabled}
          ruleItems={ruleItems}
          translatingKey={translatingKey}
          onToggleEnabled={setRulesEnabled}
          onAdd={handleAddRule}
          onUpdate={handleUpdateRule}
          onMove={(idx, dir) => setRuleItems((prev) => moveItem(prev, idx, dir))}
          onRemove={handleRemoveRule}
          onTranslate={(idx, dir) => void handleTranslateRule(idx, dir)}
        />
      </section>
    </div>
  );
}
