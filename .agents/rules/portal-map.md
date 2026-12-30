# JustinTse257MTR Quick File Map

Jump straight to the target file instead of scanning the full repo:

| Feature / Domain | Primary Files |
| --- | --- |
| **Frontend Styles (Modular CSS)** | `portal/src/client/styles.css` (`@import` entry) → `styles/01-base-tokens.css` (vars/base), `02-topbar-shell.css` (header/modals/account), `03-home-install.css` (home/install/FAQ/server status), `04-launchers-pack.css` (launchers/pack cards), `05-suggestions.css` (board/polls), `06-admin.css` (admin panels), `07-responsive-motion.css` (mobile/animations) |
| **Public Home, Launchers & Announcements** | `portal/src/client/components/PublicHome.tsx`, `LauncherGuideModal.tsx`, `AnnouncementBar.tsx`, `VisibilityNoticeOverlay.tsx`, `portal/src/shared/launchers.ts` |
| **Suggestions Board & User Profile** | `portal/src/client/components/SuggestionsView.tsx`, `ProfileSettingsModal.tsx`, `AvatarCropModal.tsx`, `TargetVersionField.tsx` |
| **App Shell, i18n & Client API** | `portal/src/client/App.tsx`, `i18n.ts`, `api.ts`, `ramCache.ts`, `offlineAuth.ts`, `zipInspect.ts`, `sw.ts` |
| **Admin Console Panels** | `portal/src/client/components/AdminDashboard.tsx` (shell/tabs/shared queue & dirty sync) → `components/admin/` (`adminTypes.ts`, `adminHelpers.ts`, `AdminMembersPanel.tsx`, `AdminAddPanel.tsx`, `AdminModrinthAddTab.tsx`, `useAdminModrinthAdd.ts`, `AdminBatchUploadTab.tsx`, `useAdminBatchUpload.ts`, `AdminExternalAddTab.tsx`, `AdminPackToolsPanel.tsx`, `AdminItemEditorModal.tsx`, `AdminReviewPanel.tsx`, `AdminReviewModals.tsx`, `AdminTrashBinSection.tsx`, `AdminServerInfoPanel.tsx`, `AdminAuditLogPanel.tsx`, `AdminPublishQueue.tsx`), plus `AdminVisibilityPanel.tsx`, `AdminDraftsPanel.tsx`, `AdminSiteContentPanel.tsx`, `ViewAsSelect.tsx` |
| **Worker Entrypoint & Shared Middleware** | `portal/src/worker/index.ts` (dispatch + exports), `portal/src/worker/routeContext.ts` (Origin guard, session/preview, RBAC, upload stream, audit helper) |
| **Worker API Routes** | `portal/src/worker/routes/internal.ts` (`installer-report`, `packwiz-callback`), `public.ts` (`health`, `config`/`bootstrap`, `server-status`, `pack`, `server-info`, `modrinth/*`, `changelog`), `auth.ts` (`/api/auth/*`), `suggestions.ts` (`/api/suggestions*`, `draft-polls*`, admin resolve), `adminPack.ts` (descriptions, queue, updates, lookup, scan, upload, batch-sync, trash, pack-display, drafts, import-external), `adminSettings.ts` (audit, server-info, users, launcher-status, site-content, visibility, suggestion-settings) |
| **Worker Storage & Integrations** | `portal/src/worker/kv.ts`, `visibility.ts`, `github.ts`, `modrinth.ts`, `discord.ts`, `ai.ts`, `crypto.ts`, `mirror.ts`, `types.ts` |
| **Shared Types & Portal Version** | `portal/src/shared/types.ts`, `portalChangelog.ts`, `launchers.ts`, `previewLabel.ts` |
| **One-Line Installers (Single-File)** | `install-mac.sh`, `install-linux.sh`, `install-win.ps1` |
| **Tests & Guardrail Suites** | `portal/tests/guardrails.test.ts`, `workerRoutes.test.ts`, `stylesModules.test.ts`, `adminModules.test.ts`, `worker.test.ts`, `e2e.spec.ts`; helpers in `portal/tests/helpers/{readPortalCss,readWorkerSource,readAdminDashboardSource}.ts` |
