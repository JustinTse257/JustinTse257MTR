# JustinTse257MTR Portal Guardrails

## 1. Domain & Links
- Primary URL: `https://justintse257mtr-server-web.jt257.is-a.dev/`
- Backup URL: `https://justintse257mtr-server-web.pages.dev/`
- Never reference retired `.workers.dev` or legacy `justintse257.github.io/JustinTse257MTR` URLs.
- Public Discord announcements always show both Primary and Backup URLs without Mainland/Overseas labels.

## 2. Terminology & Ordering (100% Parity Across All Files)
- Environment label: `安裝環境` / `Environment` (never `端點`).
- Server-only label: `伺服器端` / `Server` (never `僅伺服器端`).
- Resource sites heading: `資源網站` / `Resource Sites` (never `安全搵資源網站`).
- Environment order everywhere: `客戶端及伺服器端` → `客戶端` → `伺服器端`.
- OS order everywhere: `Windows` → `macOS` → `Linux`.
- Visibility wording: status pill `已啟用遮蓋` / `正常公開`, toggle `啟用權限遮蓋`, prompt label `提示文字`, reset button `重設預設文字`.
- Grep the entire repo before renaming any shared key or UI term.

## 3. Neutral Tone & Zero Player-Facing Jargon
- Never expose internal technical terms (`KV`, `GitHub`, `GraphQL`, `Cloudflare`, `Webhook`) in player-facing UI copy.
- Keep all installer and portal copy launcher-neutral; never assume one launcher is the only option, and keep offline-account support (`支援離線` / `未買正版／離線帳號玩家`) intact.
- Never overwrite the user's clipboard without explicit opt-in.

## 4. Strict Bilingual i18n (`zh-HK` & `en`)
- Every user-facing string (UI, modals, placeholders, alt text, FAQ, announcements, installers) must be localized in both Hong Kong Traditional Chinese (`zh-HK`) and concise English (`en`).
- Zero hardcoded Chinese strings in `.ts`/`.tsx` components and zero CJK characters leaked in EN mode.

## 5. Layout & Responsive Discipline
- Maintain `html { scrollbar-gutter: stable; }` to prevent horizontal shift between tabs.
- Topbar above `720px` uses 3-column CSS Grid (`1fr auto 1fr`) so center controls never jump.
- Avoid vertical stretching on uneven 2-column grids (`align-items: start`).
- Verify zero horizontal overflow, zero label truncation, and zero redundant double borders at `390px` mobile width.
- Edit the corresponding domain file under `portal/src/client/styles/0X-*.css` for frontend style changes; keep `portal/src/client/styles.css` as a thin `@import` entrypoint.
- Worker API routes are modularized under `portal/src/worker/routes/` (`internal.ts`, `public.ts`, `auth.ts`, `suggestions.ts`, `adminPack.ts`, `adminSettings.ts`) with shared helpers/middleware in `portal/src/worker/routeContext.ts`; edit the corresponding domain module directly and keep `portal/src/worker/index.ts` as a clean entrypoint.
- Worker KV storage and visibility logic are modularized under `portal/src/worker/kv/` (`shared.ts`, `userValidation.ts`, `users.ts`, `audit.ts`, `packMeta.ts`, `changelog.ts`, `site.ts`, `suggestions.ts`, `drafts.ts`, `queue.ts`) and `portal/src/worker/visibility/` (`helpers.ts`, `sectionRules.ts`, `sectionAdmin.ts`, `installMerge.ts`, `packDisplay.ts`, `packEntries.ts`, `packUpdates.ts`, `suggestionBoard.ts`); edit the corresponding domain module directly and keep `portal/src/worker/kv.ts` and `portal/src/worker/visibility.ts` as pure barrel re-export entrypoints with zero circular dependencies.
- Admin dashboard features are modularized under `portal/src/client/components/admin/` (`adminTypes.ts`, `adminHelpers.ts`, domain panel/modal components & hooks); edit the corresponding domain module directly and keep `portal/src/client/components/AdminDashboard.tsx` as the clean coordinator shell. Static source tests for admin dashboard must use `portal/tests/helpers/readAdminDashboardSource.ts`.
- Admin visibility panel features are modularized under `portal/src/client/components/visibility/` (`visibilityTypes.ts`, `visibilityConstants.ts`, `RoleMessageTabs.tsx`, section/merge/suggestion/pack-item sub-components & `usePackItemDragSort.ts`); edit the corresponding domain module directly and keep `portal/src/client/components/AdminVisibilityPanel.tsx` as the clean coordinator shell. Static source tests for admin visibility panel must use `portal/tests/helpers/readAdminVisibilitySource.ts`.

## 6. Safety & Testing Rules
- Never weaken existing unit, Playwright E2E, or CI tests to make builds pass.
- New test files must be named by feature (e.g. `mirrorProxy.test.ts`) or use underscore-separated version numbers (e.g. `v1_8_0Features.test.ts`); never use unseparated version digits like `v180Features.test.ts`.
- Installer scripts must pass `shellcheck` (`install-mac.sh`, `install-linux.sh`) and `PSScriptAnalyzer` (`install-win.ps1`).
- `unsup.jar` downloads must stay locked to `https://cdn.modrinth.com/` with `sha512` verification.
- Safe Uninstall must strictly follow `.unsup-state.json` allowlist with path-traversal protection and typed `UNINSTALL` confirmation.

## 7. Version Bump Rules
- Maintain two independent version tracks:
  - Website portal (`portal/package.json` and `portal/src/shared/portalChangelog.ts`): 3-part SemVer (`vX.Y.Z`, stored as `X.Y.Z` in `portal/package.json` and `vX.Y.Z` in `CURRENT_PORTAL_VERSION` / `PORTAL_CHANGELOG[].version`).
  - Tri-OS installer scripts and desktop manager (`manager-version.txt` and `install-*.ps1/.sh`): date-based (`YYYY.MM.DD-N`).
- Portal SemVer bump policy:
  - `+0.0.1` for user- or admin-visible fixes and UX improvements.
  - `+0.1.0` for complete new major features or new tabs.
  - `+1.0.0` for major architecture rewrites or MC / MTR major generation upgrades.
  - No bump for tests-only, CI-only, or internal refactors.
- Anti-spam consolidation rule: if the version was already bumped on the same day (HKT) or during the same feature wrap-up, do not increment it again—merge and append the new changes directly into the current latest `vX.Y.Z` entry in `portalChangelog.ts`.
