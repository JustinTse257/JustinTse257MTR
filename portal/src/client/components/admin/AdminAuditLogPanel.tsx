import { useState } from "react";
import type { AuditLogEntry, Lang } from "../../../shared/types";
import { api } from "../../api";
import { getDict } from "../../i18n";
import { ListIcon, RefreshIcon } from "../Icons";

export function useAdminAuditLog(onToast: (msg: string, tone?: "ok" | "err") => void) {
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditHasMore, setAuditHasMore] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);

  const loadAuditLogs = async (offset = 0, append = false) => {
    setAuditLoading(true);
    try {
      const res = await api.adminListAuditLogs(offset, 20);
      setAuditLogs((prev) => {
        if (!append) return res.items;
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...res.items.filter((x) => !seen.has(x.id))];
      });
      setAuditTotal(res.total);
      setAuditHasMore(res.hasMore);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to load audit logs", "err");
    } finally {
      setAuditLoading(false);
    }
  };

  return {
    auditLogs,
    auditTotal,
    auditHasMore,
    auditLoading,
    loadAuditLogs
  };
}

interface AdminAuditLogPanelProps {
  lang: Lang;
  isDevMode: boolean;
  auditLogs: AuditLogEntry[];
  auditTotal: number;
  auditHasMore: boolean;
  auditLoading: boolean;
  onLoadAuditLogs: (offset?: number, append?: boolean) => void;
}

export function AdminAuditLogPanel({
  lang,
  isDevMode,
  auditLogs,
  auditTotal,
  auditHasMore,
  auditLoading,
  onLoadAuditLogs
}: AdminAuditLogPanelProps) {
  const t = getDict(lang);

  return (
    <section className="card stack-md">
      <div className="section-toolbar">
        <h2 className="section-title icon-heading">
          <ListIcon size={17} />
          <span>
            {lang === "zh" ? "操作審計紀錄 (Audit Log)" : "Admin Audit Log"} ({auditTotal})
          </span>
        </h2>
        <button
          type="button"
          className="btn btn-sm btn-ghost btn-nowrap"
          disabled={auditLoading}
          onClick={() => onLoadAuditLogs(0, false)}
        >
          <RefreshIcon size={13} />
          <span>{t.refresh}</span>
        </button>
      </div>
      <p className="muted-sm">
        {lang === "zh"
          ? "所有管理員關鍵操作均自動寫入不可刪除紀錄，並即時推送私人 Discord 通知予主管理員。"
          : "All critical admin actions are recorded immutably and pushed to the private admin Discord webhook."}
      </p>
      {auditLoading && auditLogs.length === 0 ? (
        <p className="muted-note">{t.loading}</p>
      ) : auditLogs.length === 0 ? (
        <p className="muted-note">{lang === "zh" ? "暫無操作紀錄。" : "No audit logs recorded yet."}</p>
      ) : (
        <div className="board-list">
          {auditLogs.map((log) => (
            <article key={log.id} className="board-item">
              <div className="board-item-head">
                <div className="board-item-title-row">
                  <span className={`badge ${log.actorRole === "owner" ? "badge-danger" : "badge-both"}`}>
                    {log.actorRole === "owner" ? (lang === "zh" ? "主管理員" : "Owner") : lang === "zh" ? "管理員" : "Admin"}
                  </span>
                  <strong>{log.actorName}</strong>
                  <span className="muted-sm">{log.hkTime}</span>
                </div>
                {isDevMode && <span className="badge badge-neutral mono">{log.action}</span>}
              </div>
              <p className="board-notes">{lang === "zh" ? log.summaryZh : log.summaryEn}</p>
              {isDevMode && log.details && (
                <pre className="cmd-code mono" style={{ fontSize: "0.75rem", maxHeight: "180px", overflow: "auto" }}>
                  {JSON.stringify(log.details, null, 2)}
                </pre>
              )}
            </article>
          ))}
          {auditHasMore && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              disabled={auditLoading}
              onClick={() => onLoadAuditLogs(auditLogs.length, true)}
            >
              {auditLoading ? t.loadingMore : t.loadMoreBtn}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
