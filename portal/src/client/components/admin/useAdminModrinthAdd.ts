import React, { useEffect, useRef, useState } from "react";
import type {
  BatchOperation,
  Lang,
  ModrinthSearchHit,
  ModrinthVersionOption
} from "../../../shared/types";
import { formatUnsupOptionDescription } from "../../../shared/mtr3";
import { api } from "../../api";
import { detectModrinthSide } from "./adminHelpers";
import type { ModSide, RpMode } from "./adminTypes";

export interface UseAdminModrinthAddArgs {
  lang: Lang;
  isOwner: boolean;
  pushQueue: (ops: BatchOperation[]) => void;
  onSetSavingDraft: (saving: boolean) => void;
  onReloadDrafts: () => Promise<void>;
  onToast: (msg: string, tone?: "ok" | "err") => void;
}

export function useAdminModrinthAdd({
  lang,
  isOwner,
  pushQueue,
  onSetSavingDraft,
  onReloadDrafts,
  onToast
}: UseAdminModrinthAddArgs) {
  const [mrType, setMrType] = useState<"mod" | "resourcepack">("mod");
  const [mrQuery, setMrQuery] = useState("");
  const [mrOnly1194, setMrOnly1194] = useState(true);
  const [mrHits, setMrHits] = useState<ModrinthSearchHit[]>([]);
  const [mrTotalHits, setMrTotalHits] = useState(0);
  const [mrHasMore, setMrHasMore] = useState(false);
  const [mrSearched, setMrSearched] = useState(false);
  const [mrActiveQuery, setMrActiveQuery] = useState("");
  const [mrError, setMrError] = useState("");
  const [mrLoading, setMrLoading] = useState(false);
  const [mrLoadingMore, setMrLoadingMore] = useState(false);
  const [mrSideMap, setMrSideMap] = useState<Record<string, ModSide>>({});
  const [mrOptMap, setMrOptMap] = useState<Record<string, boolean>>({});
  const [mrRpModeMap, setMrRpModeMap] = useState<Record<string, RpMode>>({});
  const [mrSelected, setMrSelected] = useState<Record<string, boolean>>({});

  // Standalone Modrinth Add Form with Target Version dropdown (strict state clearing)
  const [mrFormName, setMrFormName] = useState("");
  const [mrFormUrl, setMrFormUrl] = useState("");
  const [mrFormSide, setMrFormSide] = useState<ModSide>("both");
  const [mrFormOptional, setMrFormOptional] = useState(false);
  const [mrFormRpMode, setMrFormRpMode] = useState<RpMode>("auto");
  const [mrFormRpOptional, setMrFormRpOptional] = useState(false);
  const [mrFormOptDefault, setMrFormOptDefault] = useState(true);
  const [mrFormOptDesc, setMrFormOptDesc] = useState("");
  const [mrFormDraftOwnerOnly, setMrFormDraftOwnerOnly] = useState(false);
  const [mrFormHasProject, setMrFormHasProject] = useState(false);
  const [mrFormVersions, setMrFormVersions] = useState<ModrinthVersionOption[]>([]);
  const [mrFormVersionId, setMrFormVersionId] = useState("");
  const [mrFormVerLoading, setMrFormVerLoading] = useState(false);
  const [mrFormVerError, setMrFormVerError] = useState("");
  const mrVerAbortRef = useRef<AbortController | null>(null);
  const mrVerSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      mrVerAbortRef.current?.abort();
    };
  }, []);

  const abortAndClearMrFormVersions = (resetSide = true) => {
    mrVerAbortRef.current?.abort();
    mrVerAbortRef.current = null;
    mrVerSeqRef.current += 1;
    setMrFormHasProject(false);
    setMrFormVersions([]);
    setMrFormVersionId("");
    setMrFormVerLoading(false);
    setMrFormVerError("");
    if (resetSide) {
      setMrFormSide("both");
      setMrFormOptional(false);
    }
  };

  const resetMrAddForm = () => {
    abortAndClearMrFormVersions(true);
    setMrFormName("");
    setMrFormUrl("");
    setMrFormRpMode("auto");
  };

  const clearMrResults = () => {
    setMrHits([]);
    setMrTotalHits(0);
    setMrHasMore(false);
    setMrSearched(false);
    setMrActiveQuery("");
    setMrError("");
    setMrSelected({});
  };

  const seedHitSideAndOptional = (hits: ModrinthSearchHit[]) => {
    setMrSideMap((prev) => {
      const next = { ...prev };
      for (const h of hits) {
        if (h.projectType === "mod" && !next[h.projectId]) {
          next[h.projectId] = detectModrinthSide(h);
        }
      }
      return next;
    });
    setMrOptMap((prev) => {
      const next = { ...prev };
      for (const h of hits) {
        if (h.projectType === "mod" && next[h.projectId] === undefined) {
          next[h.projectId] = detectModrinthSide(h) === "client";
        }
      }
      return next;
    });
  };

  const handleMrQueryChange = (val: string) => {
    setMrQuery(val);
    if (!val.trim()) {
      clearMrResults();
    }
  };

  const handleMrSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = mrQuery.trim();
    if (!q) {
      clearMrResults();
      return;
    }
    setMrLoading(true);
    setMrError("");
    setMrSelected({});
    try {
      const res = await api.searchModrinth({
        q,
        type: mrType,
        only1194: mrType === "resourcepack" ? mrOnly1194 : true,
        limit: 15,
        offset: 0
      });
      setMrHits(res.hits);
      seedHitSideAndOptional(res.hits);
      setMrTotalHits(res.total_hits);
      setMrHasMore(res.hasMore);
      setMrSearched(true);
      setMrActiveQuery(q);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Modrinth search failed";
      setMrError(msg);
      onToast(msg, "err");
    } finally {
      setMrLoading(false);
    }
  };

  const handleMrLoadMore = async () => {
    if (!mrActiveQuery || mrLoadingMore || !mrHasMore) return;
    setMrLoadingMore(true);
    setMrError("");
    try {
      const res = await api.searchModrinth({
        q: mrActiveQuery,
        type: mrType,
        only1194: mrType === "resourcepack" ? mrOnly1194 : true,
        limit: 15,
        offset: mrHits.length
      });
      setMrHits((prev) => {
        const seen = new Set(prev.map((x) => x.projectId));
        return [...prev, ...res.hits.filter((x) => !seen.has(x.projectId))];
      });
      seedHitSideAndOptional(res.hits);
      setMrTotalHits(res.total_hits);
      setMrHasMore(res.hasMore);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Load more failed";
      setMrError(msg);
      onToast(msg, "err");
    } finally {
      setMrLoadingMore(false);
    }
  };

  const selectMrHitForForm = async (hit: ModrinthSearchHit) => {
    // Strictly clear previous selection & abort in-flight request before loading new project
    abortAndClearMrFormVersions(true);
    setMrFormName(hit.title);
    setMrFormUrl(hit.latestVersionUrl || hit.pageUrl);
    if (hit.projectType === "mod") {
      const detected = detectModrinthSide(hit);
      setMrFormSide(detected);
      setMrFormOptional(detected === "client");
    } else {
      setMrFormRpMode(mrRpModeMap[hit.projectId] || "auto");
    }

    const controller = new AbortController();
    mrVerAbortRef.current = controller;
    const seq = ++mrVerSeqRef.current;

    setMrFormHasProject(true);
    setMrFormVerLoading(true);
    setMrFormVerError("");

    try {
      const res = await api.getModrinthVersions(
        hit.projectId,
        hit.projectType,
        hit.projectType === "mod" ? true : mrOnly1194,
        hit.slug,
        controller.signal
      );
      if (seq !== mrVerSeqRef.current || controller.signal.aborted) return;

      const list = Array.isArray(res.versions) ? res.versions : [];
      setMrFormVersions(list);
      const preferred = list.find((v) => !v.isMtr4Risk) || list[0];
      if (preferred) {
        setMrFormVersionId(preferred.id);
        setMrFormUrl(preferred.url || preferred.pageUrl);
      }
    } catch (err) {
      if (seq !== mrVerSeqRef.current || controller.signal.aborted) return;
      setMrFormVerError(err instanceof Error ? err.message : "Failed to load versions");
      setMrFormVersions([]);
      setMrFormVersionId("");
    } finally {
      if (seq === mrVerSeqRef.current) {
        setMrFormVerLoading(false);
      }
    }
  };

  const handleQueueMrForm = (e: React.FormEvent) => {
    e.preventDefault();
    const url = mrFormUrl.trim();
    if (!url) return;
    const name = mrFormName.trim() || undefined;
    const selectedVer = mrFormVersions.find((v) => v.id === mrFormVersionId);
    const optDescRaw = mrFormOptDesc.trim();

    if (mrType === "mod") {
      const isOpt = mrFormSide !== "server" && mrFormOptional;
      const optDescFormatted = isOpt
        ? formatUnsupOptionDescription({
            kind: "mod",
            baseDescription: optDescRaw || name || ""
          })
        : undefined;
      pushQueue([
        {
          op: "modrinth_add",
          url,
          name,
          side: mrFormSide,
          meta_folder: "mods",
          mtr4Risk: selectedVer?.isMtr4Risk,
          ...(isOpt
            ? {
                optional: true,
                optional_default: mrFormOptDefault,
                optional_description: optDescFormatted || undefined
              }
            : {})
        }
      ]);
    } else {
      const optDescFormatted = mrFormRpOptional
        ? formatUnsupOptionDescription({
            kind: "resourcepack",
            rpMode: mrFormRpMode,
            baseDescription: optDescRaw || name || ""
          })
        : undefined;
      pushQueue([
        {
          op: "modrinth_add",
          url,
          name,
          meta_folder: mrFormRpMode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
          mtr4Risk: selectedVer?.isMtr4Risk,
          ...(mrFormRpOptional
            ? {
                optional: true,
                optional_default: mrFormOptDefault,
                optional_description: optDescFormatted || undefined
              }
            : {})
        }
      ]);
    }
    resetMrAddForm();
    setMrFormRpOptional(false);
    setMrFormOptDefault(true);
    setMrFormOptDesc("");
    setMrFormDraftOwnerOnly(false);
  };

  const handleSaveMrAsDraft = async () => {
    const url = mrFormUrl.trim();
    const name = mrFormName.trim();
    if (!name && !url) {
      onToast(lang === "zh" ? "請先填寫項目名稱或連結再暫存草稿" : "Enter a name or URL before saving as draft", "err");
      return;
    }
    onSetSavingDraft(true);
    try {
      await api.adminCreateDraft({
        kind: mrType,
        name: name || url,
        sourceType: "modrinth",
        url,
        side: mrType === "mod" ? mrFormSide : undefined,
        rpMode: mrType === "resourcepack" ? mrFormRpMode : undefined,
        optionDefault: mrFormOptDefault,
        optionDescription: mrFormOptDesc.trim() || undefined,
        ownerOnly: isOwner ? mrFormDraftOwnerOnly : false
      });
      onToast(
        lang === "zh"
          ? `已暫存為未決定草稿（不會進入待發佈隊列，亦不寫入倉庫）`
          : "Saved as undecided draft (isolated from publish queue & repository)",
        "ok"
      );
      resetMrAddForm();
      setMrFormRpOptional(false);
      setMrFormOptDefault(true);
      setMrFormOptDesc("");
      setMrFormDraftOwnerOnly(false);
      void onReloadDrafts();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to save draft", "err");
    } finally {
      onSetSavingDraft(false);
    }
  };

  const buildMrOp = (hit: ModrinthSearchHit): BatchOperation | null => {
    const url = hit.latestVersionUrl || hit.pageUrl;
    if (!url) return null;
    if (hit.projectType === "mod") {
      const side = mrSideMap[hit.projectId] || detectModrinthSide(hit);
      const optVal =
        mrOptMap[hit.projectId] !== undefined
          ? mrOptMap[hit.projectId]
          : side === "client";
      const isOpt = side !== "server" && optVal;
      return {
        op: "modrinth_add",
        url,
        name: hit.title,
        side,
        meta_folder: "mods",
        mtr4Risk: hit.mtr4Risk,
        ...(isOpt
          ? {
              optional: true,
              optional_default: true,
              optional_description: formatUnsupOptionDescription({
                kind: "mod",
                baseDescription: hit.description || hit.title
              })
            }
          : {})
      };
    }
    const mode = mrRpModeMap[hit.projectId] || "auto";
    return {
      op: "modrinth_add",
      url,
      name: hit.title,
      meta_folder: mode === "auto" ? "config/paxi/resourcepacks" : "resourcepacks",
      mtr4Risk: hit.mtr4Risk
    };
  };

  const queueSelectedMr = () => {
    const picked = mrHits.filter((h) => mrSelected[h.projectId]);
    if (picked.length === 0) return;
    const ops = picked.map(buildMrOp).filter((x): x is BatchOperation => x !== null);
    if (ops.length > 0) {
      pushQueue(ops);
      setMrSelected({});
    }
  };

  return {
    mrType,
    setMrType,
    mrQuery,
    setMrQuery,
    mrOnly1194,
    setMrOnly1194,
    mrHits,
    mrTotalHits,
    mrHasMore,
    mrSearched,
    mrError,
    mrLoading,
    mrLoadingMore,
    mrSideMap,
    setMrSideMap,
    mrOptMap,
    setMrOptMap,
    mrRpModeMap,
    setMrRpModeMap,
    mrSelected,
    setMrSelected,
    mrFormName,
    setMrFormName,
    mrFormUrl,
    setMrFormUrl,
    mrFormSide,
    setMrFormSide,
    mrFormOptional,
    setMrFormOptional,
    mrFormRpMode,
    setMrFormRpMode,
    mrFormRpOptional,
    setMrFormRpOptional,
    mrFormOptDefault,
    setMrFormOptDefault,
    mrFormOptDesc,
    setMrFormOptDesc,
    mrFormDraftOwnerOnly,
    setMrFormDraftOwnerOnly,
    mrFormHasProject,
    mrFormVersions,
    mrFormVersionId,
    setMrFormVersionId,
    mrFormVerLoading,
    mrFormVerError,
    abortAndClearMrFormVersions,
    resetMrAddForm,
    clearMrResults,
    handleMrQueryChange,
    handleMrSearch,
    handleMrLoadMore,
    selectMrHitForForm,
    handleQueueMrForm,
    handleSaveMrAsDraft,
    buildMrOp,
    queueSelectedMr
  };
}

export type AdminModrinthAddState = ReturnType<typeof useAdminModrinthAdd>;
