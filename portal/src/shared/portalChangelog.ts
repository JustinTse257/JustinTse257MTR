export interface PortalReleaseNote {
  version: string;
  date: string;
  titleZh: string;
  titleEn: string;
  itemsZh: string[];
  itemsEn: string[];
}

export const CURRENT_PORTAL_VERSION = "v1.8.5";

export const PORTAL_CHANGELOG: PortalReleaseNote[] = [
  {
    version: "v1.8.5",
    date: "2027-01-02",
    titleZh: "三平台安裝自動更新、27 款啟動器動畫、分類升級與速度體驗打磨",
    titleEn: "Tri-OS Auto-Update, 27-Launcher Accordion, Upgraded Categories & Performance Polish",
    itemsZh: [
      "三平台安裝腳本升級雙重驗證與自動檢測更新模式，並支援 [0] 自訂安裝檔顯示名稱。",
      "啟動器指南調整為 27 款動態計數並加入平滑展開動畫；同時移除按鈕按壓縮細效果，放開折疊標題文字選取。",
      "修復伺服器狀態圓點樣式與對齊，並修正即時版本徽章與 MTR 標籤顯示。",
      "升級 9 大模組與資源包分類並修正依顯示名稱排序，同步精準化後台審計通知摘要分類。",
      "前端靜態資源啟用 Service Worker Cache-First 加速載入，調整頁尾原始碼連結僅限主管理員可見，並於主管理員頁尾版本按鈕顯示短提交識別碼。"
    ],
    itemsEn: [
      "Upgraded Windows, macOS, and Linux installers with dual verification, automatic update detection, and [0] custom profile display names.",
      "Updated the Launcher Guide to a dynamic 27-launcher count with smooth accordion expansion, removed active press shrink animations, and enabled text selection on accordion headers.",
      "Fixed server status indicator pill classes and alignment, live version badge rendering, and MTR label display.",
      "Upgraded to 9 mod/resource pack categories with fixed display-name sorting, and refined admin audit summary categorization.",
      "Enabled Service Worker Cache-First loading for immutable static assets, restricted the footer source-code link to the Owner role, and showed the short build commit ID on the footer version button in the Owner view."
    ]
  },
  {
    version: "v1.8.4",
    date: "2026-12-31",
    titleZh: "頂欄幫助中心抽屜、後台獨立網站內容管理與 AI 雙語翻譯",
    titleEn: "Topbar Help Center Drawer, Dedicated Admin Site Content Tab & AI Translation",
    itemsZh: [
      "移除首頁中間佔位的常見問題區塊，改於頂欄語言鍵左側新增純圖示「?」幫助中心入口（桌面右側滑出抽屜、手機底部近全螢幕彈層），支援常見問題與伺服器規則分頁、即時搜尋、熱門標籤捷徑（前 6 個＋展開更多）、目前頁面相關問題自動置頂與底部直連意見回饋。",
      "管理後台新增獨立「網站內容」頁籤，統一管理頂部公告列、地圖連結、常見問題與伺服器規則（一次合併儲存），支援自訂排序、標籤、原生分組關聯位置與一鍵安全補齊預設 5 條實用 FAQ；27 款啟動器實測狀態保留於「伺服器連線」頁籤。",
      "為每條公告、常見問題與伺服器規則加入單鍵「AI 翻譯」功能（自動補齊空白語言，雙側已有內容時先確認方向，不自動覆蓋手寫草稿）。",
      "還原啟動器指南推薦欄前的彩色 ✨ 圖示，並統一整合包「管理類別」折疊標題內的儲存按鈕提示文案。"
    ],
    itemsEn: [
      "Replaced the inline homepage FAQ block with a clean topbar '?' Help Center drawer (slide-over on desktop, bottom sheet on mobile) featuring separate FAQ & Server Rules tabs, instant search, auto-aggregated tag chips (top 6 + expand more), context-aware pinning for the active page/section, and a direct Feedback Board link.",
      "Added a dedicated Admin 'Site Content' tab for managing top announcements, map link, FAQs, and server rules in a single save—with reordering, tags, native grouped context selectors, and one-click non-destructive loading of 5 preset FAQs—while keeping the 27-launcher status matrix under Server Info.",
      "Added one-click AI bilingual translation to each announcement, FAQ, and server rule (fills missing language automatically and asks direction before overwriting when both sides have text).",
      "Restored the colorful ✨ icon on the Launcher Guide recommendation header and aligned the category accordion save-button hint copy under Pack Items."
    ]
  },
  {
    version: "v1.8.3",
    date: "2026-12-31",
    titleZh: "頁尾分享氣泡彈層統一與三平台安裝腳本路徑選擇全面優化",
    titleEn: "Unified Footer Share Bubble & Tri-OS Installer Folder Picker Upgrade",
    itemsZh: [
      "頁尾「分享」彈層全面統一為按鈕上方指向氣泡樣式（附動態對齊尖角、進出過場動畫與寬度自適應），完整呈現主網址與備用網址，全裝置操作更直覺。",
      "三平台安裝腳本（Windows / macOS / Linux）統一強化「拖資料夾入終端機」路徑清洗與驗證：自動處理空格、中文路徑、單雙引號、PowerShell 前導「& 」、反斜線跳脫與「~」展開，拒絕檔案路徑並於資料夾不存在時詢問建立 [y/N]。",
      "三平台統一以 [f] 觸發系統原生資料夾選擇視窗（Windows 帶 TopMost 防收埋並支援無 GUI 靜默回退；macOS 免 Finder Automation 權限；Linux 依序偵測 zenity / kdialog / yad 且無 GUI 時靜默隱藏），[b] 始終專職返回上一頁。",
      "Windows 安裝腳本新增靜默偵測已開啟的檔案總管視窗：自動篩選疑似 Minecraft 實例資料夾，已知啟動器設定檔於第 2 頁去重標記「目前開啟」並置頂，全新路徑最多前 2 個置頂於第 1 頁直選。"
    ],
    itemsEn: [
      "Unified the footer Share popover into an above-button speech bubble with a dynamically aligned caret, smooth open/close transitions, and full-URL width across all viewports.",
      "Upgraded drag-and-drop folder path cleaning and validation across Windows, macOS, and Linux installers: handles spaces, CJK paths, quotes, PowerShell leading '& ', escaped characters, and '~' expansion, rejects file paths, and prompts [y/N] before creating missing folders.",
      "Standardized [f] to open the native OS folder dialog across all three platforms (Windows TopMost with silent non-STA/headless fallback; macOS without Finder Automation prompts; Linux auto-detecting zenity/kdialog/yad and hiding [f] when headless), keeping [b] dedicated to going back.",
      "Added silent open File Explorer window detection on Windows: filters for Minecraft instance folders, marks and pins matching launcher profiles as [Open] on Page 2 without duplicates, and surfaces up to 2 newly opened folders at the top of Page 1."
    ]
  },
  {
    version: "v1.8.2",
    date: "2026-12-31",
    titleZh: "頁尾雙網址分享彈層優化、窄屏輸入框防截字與全站按鈕圖示統一",
    titleEn: "Footer Dual-URL Share Polish, Narrow-Screen Input Fixes & Unified Button Icons",
    itemsZh: [
      "修復手機直屏與橫屏的頁尾雙網址分享彈層排版：改為置中底部浮層且不頂出螢幕上緣，桌面／平板顯示完整主備用網域，手機改顯示簡潔用途說明。",
      "整理頁尾結構，消除手機窄屏換行時於「分享」右側殘留孤立圓點的問題。",
      "針對窄屏手機至桌面 4 種螢幕尺寸優化首頁搜尋欄、啟動器指南搜尋、建議板與管理後台多處輸入框提示文字與排版，徹底消除截字問題。",
      "統一管理後台輔助按鈕改採內嵌向量圖示，提升跨裝置顯示一致性。"
    ],
    itemsEn: [
      "Fixed the footer dual-URL share popover on mobile portrait and landscape: centered bottom sheet that stays within the viewport, full clean domains on desktop/tablet, and concise purpose subtitles on mobile.",
      "Reorganized the footer layout so narrow mobile screens wrap cleanly without leaving an orphaned dot beside Share.",
      "Refined input placeholders and narrow-screen wrapping across the homepage search, Launcher Guides, Suggestions Board, and Admin panel to eliminate text truncation across all screen sizes.",
      "Unified remaining admin action buttons to use crisp inline vector icons for consistent cross-device rendering."
    ]
  },
  {
    version: "v1.8.1",
    date: "2026-12-30",
    titleZh: "安裝區自動置頂、操作手感與觸控優化、快取自動刷新與桌面管理器自動更新",
    titleEn: "Smart OS Install Card, Tactile & Touch Polish, Auto Cache Refresh & Manager Self-Update",
    itemsZh: [
      "桌面版安裝區改採偵測系統置頂卡片，並優化 PowerShell 與終端機引導說明。",
      "修正離線伺服器狀態顯示、英文模式字眼與更新紀錄展開排版。",
      "優化全站按鈕按壓回彈手感、消除手機觸控殘留高亮並修正多處卡片間距。",
      "加入分頁切換即時快取與新版快取自動刷新，並支援三平台桌面管理器開啟時自動更新。"
    ],
    itemsEn: [
      "Desktop install section now pins your detected OS card to the top with clearer PowerShell and Terminal instructions.",
      "Fixed offline server status display, English wording consistency, and changelog expand layout.",
      "Refined button press-and-release responsiveness, eliminated sticky touch highlights on mobile, and tightened card spacing across the site.",
      "Added instant tab-switch caching with automatic refresh on new versions, plus automatic self-updates on launch for Windows, macOS, and Linux desktop managers."
    ]
  },
  {
    version: "v1.8.0",
    date: "2026-12",
    titleZh: "28 款啟動器指南、三系統安裝與安全移除升級、公告列、意見回饋板與全站體驗打磨",
    titleEn: "28-Launcher Guide, Tri-OS Installer & Safe Uninstall, Announcement Bar, Feedback Board & UX Polish",
    itemsZh: [
      "新增單行輪播公告列、首頁可摺疊規則與常見問題、以及實時伺服器線上狀態與地圖連結整合。",
      "全面升級啟動器支援指南至 28 款 Java 版啟動器（含實測狀態標示、搜尋篩選與一鍵跳轉回報問題），並於建議板新增第 4 分頁「意見回饋／問題回報／管理員申請」。",
      "三系統（Windows / macOS / Linux）一鍵安裝腳本全面升級：支援鏡像站自動切換、離線帳號完整支援，以及依安裝清單白名單執行的安全解除安裝流程。",
      "新增主網址與備用網址之間的一鍵無縫切換（保留登入狀態），並強化跨裝置待發佈清單同步與管理員審批體驗。",
      "頂欄升級為 3 欄網格對齊並加入捲軸防抖動設定；主管理員「預覽視角」升級為自訂雙語展開式選擇器（附指定成員角色膠囊與局部滾動），全面統一繁中與英文術語。"
    ],
    itemsEn: [
      "Added single-line rotating announcement bar, collapsible homepage FAQ, live server status bar, and map link support.",
      "Expanded Launcher Guides to 28 Java Edition launchers with verified status badges, search filtering, and one-click issue reporting, plus a new Feedback / Bug / Admin Request tab on the Suggestions Board.",
      "Upgraded Windows, macOS, and Linux one-line installers with automatic mirror fallback, full offline-account support, and allowlist-based Safe Uninstall.",
      "Added one-click seamless domain switching between Primary and Backup URLs while preserving login sessions, alongside cross-device publish queue sync.",
      "Upgraded desktop topbar to a stable 3-column grid with scrollbar-gutter stability, replaced the Owner View As control with a custom bilingual inline picker (with member role pills and local scroll), and unified bilingual terminology across the portal."
    ]
  },
  {
    version: "v1.7.1",
    date: "2026-12",
    titleZh: "Linux 全棧支援、可見度後台 6 父區重整與一致性打磨",
    titleEn: "Full-Stack Linux Support, 6-Parent Visibility Admin & Polish",
    itemsZh: [
      "新增 Linux 一鍵安裝腳本（支援 ~/.minecraft 與 Prism Launcher 原生／Flatpak）與首頁 Tux 圖示下載卡。",
      "頁面可見度後台重整為 6 大父區、分系統終端機 Pill Tabs、基本／進階分工與三系統按身份組合併鎖定卡。",
      "統一全站 side／optional 邏輯：client 與 both 皆支援可選（附溫馨提醒），僅 server 禁止設為可選。",
      "多項細節打磨：View As 標籤簡化、登入／註冊分頁均分、長名稱與長版本號排版修正、純網址分享與彩蛋連點重置。"
    ],
    itemsEn: [
      "Added Linux one-line installer (~/.minecraft & Prism Launcher native/Flatpak) and homepage Tux card.",
      "Reorganized Visibility Admin into 6 parent areas, per-OS Pill Tabs, Basic/Advanced split, and per-role triple-OS merged lock card.",
      "Unified side/optional rules across the stack: client and both support optional (with warning); only server forbids optional.",
      "UX polish: simplified View As labels, 50/50 auth tab pills, better long title/version layout, clean URL share, and consecutive-click easter egg reset."
    ]
  },
  {
    version: "v1.7.0",
    date: "2026-12",
    titleZh: "僅伺服器端模組支援、Owner 專屬帳號與密碼流程、Canvas 頭像編輯器、自動分類與公開 Discord 通知",
    titleEn: "Server-Only Mod Support, Owner Account & Password Flows, Canvas Avatar Editor, Auto-Category & Public Discord",
    itemsZh: [
      "Packwiz 端點體系全面擴充為三選擇：客戶端 (client)、客戶端及伺服器端 (both)、僅伺服器端・免玩家下載 (server)。建議板 Modrinth 搜尋／上傳可自動判定或手動選取，後台新增／批量上傳／審批／更新檢查與首頁徽章均完整支援。",
      "主管理員（Owner）專屬帳號管理與密碼三合一升級：新增後台直接建立帳號（含高強度隨機密碼與一次性複製帳密）與重用個人設定彈窗直接編輯會員（mode=\"owner-edit\" 自動隱藏登出按鈕），將角色、停用、重設密碼與刪除全數收歸 Owner 專屬；普通管理員僅保留查看名單與批核待審核會員。",
      "新增會員自助修改密碼、登入頁「忘記密碼？」防枚舉限速申請（僅通知私密管理員 Discord，附一鍵複製 WhatsApp 求助範本，絕不自動改密），以及首次登入強制更改密碼（mustChangePassword）自動引導流程。",
      "個人頭像系統大升級：替換為 10 種高區分度零撞色預設色票、新增自訂調色盤與 #RRGGBB 輸入框、依 WCAG 亮度自動切換深／淺色首字母；新增零依賴純前端 HTML5 Canvas 相片裁切編輯器（支援拖拉移位、1×–3× 縮放、90° 旋轉與圓形遮罩預覽，壓縮至 ≤ 32KB）。",
      "後台整合包項目管理新增一鍵「自動推測現有項目類別」（先本地預填供微調再批次儲存）；統一全後台「未儲存」徽章並修復醒目提示條開啟後關閉誤判為未儲存的問題；修復建議板 MTRBBS 子連結（mtrbbs.top / mtrbbs.com.cn）截字問題。",
      "新增可選公開玩家 Discord 頻道通知（PUBLIC_DISCORD_WEBHOOK_URL）：網站版本升級、整合包發佈及公開建議通過時自動推送玩家向更新摘要，並與管理員審計、忘記密碼及私密草稿嚴格隔離。"
    ],
    itemsEn: [
      "Expanded Packwiz mod sides to three full choices: Client (client), Client & Server (both), and Server Only / No Player Download (server) across Suggestions auto-detection/manual selection, Admin add/batch upload/approval/update checks, and Home badges.",
      "Upgraded Owner-only account management and password flows: added direct account creation (with strong password generator & one-time credential copy) and direct member editing reusing the Profile modal (mode=\"owner-edit\" hides Sign Out), locking role/status/reset/delete strictly to Owner while keeping read + approve for regular admins.",
      "Added self-service password change, rate-limited anti-enumeration Forgot Password requests (sent only to private admin Discord with a one-click WhatsApp help message copy; never auto-resets), and mustChangePassword guided prompt on sign-in.",
      "Upgraded the avatar system with 10 distinct high-contrast swatches, custom color picker + #RRGGBB hex input, WCAG relative-luminance automatic text contrast, and a zero-dependency HTML5 Canvas photo cropper (drag, 1×–3× zoom, 90° rotate, circular preview, <= 32KB output).",
      "Added one-click Auto-Infer Categories for existing pack items (local preview before batch save), unified Unsaved dirty-state badges across all admin cards, normalized highlight dirty-check so toggling on then off clears dirty state, and fixed MTRBBS sub-link truncation.",
      "Added optional player-facing public Discord webhook notifications (PUBLIC_DISCORD_WEBHOOK_URL) for portal version releases, pack publishes, and public suggestion approvals, strictly isolated from admin audits, password resets, and private drafts."
    ]
  },
  {
    version: "v1.6.4",
    date: "2026-12",
    titleZh: "載入閃現修復、鎖定卡與手機三分頁打磨、文案淺白化、MTRBBS 與分享按鈕",
    titleEn: "Bootstrap Flash Fix, Lock Card & Mobile Tab Polish, Plain Copy, MTRBBS & Share",
    itemsZh: [
      "消除一鍵同步指令卡載入前閃現（P0）：清空初始預設指令並改由 /api/bootstrap 完成後才渲染真實 curl / irm 指令或複製按鈕，載入期間先顯示純中性骨架佔位。",
      "修復全站 3 處未定義 .badge-mtr3（改用 badge-danger / badge-both）及 4 處關閉按鈕缺字方塊 □（統一替換為 inline SVG CloseIcon）；修正白色鎖定卡於顯示登入／註冊按鈕時因 overflow: hidden 造成的底邊圓角裁切。",
      "優化模組與資源包搜尋 0 結果空狀態（雙語提示與一鍵清除搜尋）；修復手機窄屏（360px–390px）「新增模組／資源包」三分頁的灰色橫向捲動條與截字問題。",
      "動態組合待批核黃色提示橫幅（依 macOS/Windows 指令實際鎖定狀態與 pending 提交權限）；將伺服器 IP 提示移至開關正下方改為溫和淺色細字列；統一首頁 MTR Core 版本卡中性風格、啟動器提示框間距與長版本號換行。",
      "全站文案淺白化（「跨裝置自動同步」、「手動檔配對 Modrinth」＋說明與連結 SVG、「客戶端」／「客戶端及伺服器端」、「標準同步（推薦）」vs「直連」、「遊戲內手動啟用」vs「同步時可選下載」）；建議板新增合併版 MTRBBS（mtrbbs.top 與 mtrbbs.com.cn）；補齊 512×512 /icon-512.png 與頁尾系統分享按鈕。"
    ],
    itemsEn: [
      "Eliminated one-line sync command flash before /api/bootstrap completes (P0): cleared hardcoded initial commands and rendered a neutral loading skeleton until bootstrap finishes.",
      "Fixed 3 undefined .badge-mtr3 usages (mapped to badge-danger / badge-both) and 4 missing-glyph close buttons (replaced with inline SVG CloseIcon). Switched lock overlay shells to CSS Grid stacking so cards with auth buttons never clip bottom corners.",
      "Added bilingual zero-result empty states with a Clear Search button for Mods and Resource Packs. Fixed horizontal scrollbar and truncation on the mobile 3-tab Add card (360px–390px).",
      "Made the pending-approval yellow banner dynamic based on actual macOS/Windows lock states and pending submit permission. Moved the server IP exposure notice below the toggle as a gentle subtle line. Unified MTR Core card styling, launcher tip spacing, and long version wrapping.",
      "Plain-language copy pass across the portal (Syncs across devices, Match Manual Files to Modrinth with hint & link SVG, Client / Client & Server, Standard sync (Recommended) vs Direct link, Manual enable in-game vs Optional on sync). Added combined MTRBBS entry (mtrbbs.top & mtrbbs.com.cn), generated 512×512 /icon-512.png, and added a footer Share button with clipboard fallback."
    ]
  },
  {
    version: "v1.6.3",
    date: "2026-12",
    titleZh: "窄屏 IP 排版統一、遮罩登入按鈕、建議板全自訂、批次儲存與公告提示條",
    titleEn: "Narrow IP Layout Fix, Auth Buttons on Masks, Custom Suggestions, Batch Save & Notices",
    itemsZh: [
      "手機窄屏（≤ 520px）伺服器連線位址卡強制將「一鍵複製／Copy」按鈕換行排於位址下方，徹底解決英文版因 Copy 較短擠壓截斷伺服器位址的問題；全部版塊遮蓋新增 showAuthButtons 開關（server_connection 預設開啟，其餘預設關閉），且 Guest 預覽視角下全站登入／註冊按鈕統一停用唯讀。",
      "建議板全自定義（存於 PORTAL_KV）：支援設定允許提交的身份組（approved／可選開放 pending，管理員永遠允許且不開放訪客）、自訂未達提交權限提示卡雙語文字與是否顯示登入／註冊按鈕（附一鍵重設預設文字），以及獨立設定自動匿名對象（guest／pending／approved，預設匿名訪客與待批核，支援 View As 預覽）。",
      "升級「整合包項目管理」頂部與底部為「一次儲存全部設定與已修改項目」按鈕（新增 /api/admin/pack-display/batch），個別 Mod／資源包項目標題列追蹤並顯示「未儲存」徽章；保留單張儲存與預覽／離線唯讀鎖定。合併鎖定卡中英文模板新增「+ 插入數量」快捷按鈕與範例數量 3 即時預覽。",
      "新增模組／資源包獨立「置頂公告提示條」（4 種色系、雙語文字、「同步最新發佈摘要」快捷按鈕，顯示於搜尋列上方）及單一項目「醒目提示條」（快捷標籤 ✨ 新模組／🔄 已更新／⭐ 推薦、4 種色系與 3/7/14 日自動過期；項目被遮蓋鎖定時後端絕不外洩）。"
    ],
    itemsEn: [
      "Unified narrow-screen (<= 520px) server address cards so Copy buttons always wrap below the address in both Chinese and English without truncating hostnames. Added showAuthButtons to all section masks (default on for server_connection only), with all auth buttons strictly disabled in Guest preview mode.",
      "Added full Suggestions Board customization in PORTAL_KV: configurable submit roles (approved and optional pending; staff always allowed, guests never), customizable bilingual blocked prompt card with auth button toggle & reset, and configurable auto-anonymization targets (guest/pending/approved, respecting View As preview).",
      "Upgraded Pack Items Management top and bottom save buttons to Save All Settings & Modified Items (via PUT /api/admin/pack-display/batch) with per-item Unsaved badges while retaining single-item save and strict read-only preview/offline locks. Added + Insert Count buttons and live sample (3) preview to merged lock card templates.",
      "Added independent Pinned Top Notice Banners for Mods and Resource Packs (4 tones, bilingual copy, Sync Latest Release Summary button, shown above the search bar) and per-item Highlight Strips (presets, 4 tones, optional 3/7/14-day auto-expiry, strictly withheld whenever the item is locked or hidden)."
    ]
  },
  {
    version: "v1.6.2",
    date: "2026-12",
    titleZh: "深色磨砂終端機鎖定卡、預覽唯讀徹底鎖實與雙系統設定一鍵複製",
    titleEn: "Dark Frosted Terminal Lock Cards, Strict Preview Read-Only & Copy OS Settings",
    itemsZh: [
      "macOS／Windows 終端機指令框於提示鎖定時改為深色磨砂風格，保留原本深色背景與頂部系統標題列，隱藏「一鍵複製」按鈕並改以低調「已鎖定」徽章呈現；下方指令與教學區渲染為深色模糊假骨架與高對比鎖頭圖示（相容空白純鎖頭模式與自訂雙語提示文字）。雙格合併鎖定卡亦套用一致深色磨砂風格。",
      "修復 View As 預覽模式（及離線模式）下，可見度面板內開關、勾選框、輸入框仍可編輯導致「一次儲存全部已修改版塊」按鈕亮起的問題；改以 fieldset disabled 與寫入函式雙重防護，統一停用所有批次／單張／合併設定儲存、重設與表單控制項，維持完全唯讀。",
      "於 macOS 與 Windows 終端機指令框展開區新增「複製設定至 Windows／macOS」小按鈕，一鍵同步遮蓋開關、顯示模式、放行身份組、成員例外、提示文字與 hideMessage 至另一系統，並標記為未儲存供一鍵儲存。"
    ],
    itemsEn: [
      "Redesigned locked macOS/Windows terminal command boxes with a dark frosted style matching the terminal background: keeps the OS header bar, replaces the Copy button with a subtle Locked badge, and renders a dark blurred skeleton with a high-contrast lock icon (compatible with blank hideMessage mode and custom bilingual notices). Merged dual-OS lock cards share the same dark frosted theme.",
      "Fixed View As preview (and offline) read-only locking in AdminVisibilityPanel so toggles, checkboxes, inputs, resets, and all save buttons (including Save All Modified) are strictly disabled via both fieldset disabled and mutator guards.",
      "Added a Copy to Windows / Copy to macOS button inside each terminal subsection to copy mask state, display mode, allowed roles, member exceptions, notices, and hideMessage to the other OS in one click (marking it unsaved for quick batch save)."
    ]
  },
  {
    version: "v1.6.1",
    date: "2026-12",
    titleZh: "雙系統終端機指令框獨立遮蓋、空白鎖定模式與批量上傳自動同步類別",
    titleEn: "Per-OS Install Terminal Masking, Blank Hide-Message Mode & Auto Category Sync",
    itemsZh: [
      "新增兩個獨立可見度子版塊：macOS 終端機指令框（install_sync_macos）與 Windows PowerShell 指令框（install_sync_windows），完整沿用 notice／hidden、身份組放行、成員例外、分身份組提示詞＋Reset 與 View As 預覽；遮蓋其中一格時保留版本標籤、啟動器指南與另一系統指令框，並新增「兩格同時鎖定時合併為單張鎖定卡」開關與自訂雙語提示詞。",
      "全部版塊與個別項目遮蓋規則新增「隱藏提示文字（僅顯示鎖頭與模糊遮罩）」選項（hideMessage）；維持「輸入框留空＝繼承預設提示詞」原邏輯，僅在勾選隱藏提示文字時後端回傳空訊息，前台只顯示純模糊假骨架與簡潔鎖頭圖示。",
      "本地批量上傳（或一鍵改用 Modrinth 官方源）帶入的 categoryId（含自動偵測或手動微調）於 batch-sync 成功發佈後，自動同步寫入 PORTAL_KV 的 itemCategories，免去發佈後再手動分類。"
    ],
    itemsEn: [
      "Added independent visibility subsections for macOS terminal (install_sync_macos) and Windows PowerShell (install_sync_windows) install commands with full notice/hidden, role/member exceptions, per-role notices & Reset, and View As support. Masking one keeps the version badge, launcher guide, and the other OS box visible; added a Merge Both Locked Boxes toggle with customizable bilingual copy.",
      "Added a Hide Notice Text (blank lock mode, hideMessage) toggle to all section and per-item visibility rules. Leaving inputs blank still inherits default copy; only when hideMessage is enabled does the backend emit empty strings and render a pure frosted skeleton with a clean lock icon.",
      "Automatically syncs categoryId from local batch uploads (including auto-suggested or manually chosen categories and official Modrinth switches) into PORTAL_KV itemCategories after a successful batch-sync publish."
    ]
  },
  {
    version: "v1.6.0",
    date: "2026-12",
    titleZh: "統一可見度權限、z-index 分層修復、三分頁批量防撞上傳與自訂類別系統",
    titleEn: "Unified Visibility Defaults, z-index Layering, 3-Tab Batch Upload & Custom Categories",
    itemsZh: [
      "拆走舊硬性登入牆：install_sync 未開遮蓋時訪客可直接查看與複製一鍵同步指令；server_connection 系統預設改為開啟提示鎖定（僅放行 Admin 與已批核會員，並預設 guest／pending 雙語提示詞），關閉遮蓋即向訪客公開伺服器 IP（附紅字提醒），前後端統一以可見度規則為唯一依據。",
      "統一全站 z-index 層級表（預覽／離線橫幅 30 < Header 與帳號下拉選單 50/55 < Modal 100 < Toast 120），修復帳號選單被預覽橫幅攔腰遮蓋問題；Guest 預覽下停用頁內登入／註冊按鈕；鎖定與標題套用 text-wrap: balance；清理殘留後台舊提示文字與空狀態裁切風險。",
      "將「Modrinth 搜尋」、「本地批量上傳」、「外部連結／大檔拉取」合併為單張 3 分頁卡片，並支援多選 .jar/.zip（不設 accept 兼容 Android）本地 File.slice() 解析、類型隔離「一鍵全部套用」與 4 層防撞檢查（Modrinth 批次 SHA-512 反查、現有整合包／待發佈清單比對、隊列內部重複 Mod ID 標紅攔截、1.19.4 與 breaks/conflicts 衝突提示）。",
      "將「現有資源包與模組管理」與「個別項目遮蓋／排序」合併為單一「整合包項目管理」面板（消除重複列表），新增自訂類別系統（新增／改名／刪除／排序）、上傳自動預填建議類別（讀取 fabric.mod.json 與 mtr_custom_resources.json），以及「按類別分組排列」（未分類歸尾、零空分類、鎖定項目不外洩名稱）。"
    ],
    itemsEn: [
      "Removed legacy hardcoded login walls: unmasked install_sync commands are now directly readable by guests; server_connection defaults to enabled notice lock (admin & approved allowed, with default guest/pending bilingual copy), and disabling masking exposes the server IP as the single source of truth.",
      "Unified portal z-index stacking (banners 30 < header/dropdown 50/55 < modals 100 < toast 120) so the account menu never gets clipped by preview or offline banners; disabled auth buttons during Guest preview; added text-wrap: balance on headings/lock titles; cleaned stale admin labels and queue empty-state spacing.",
      "Merged Modrinth Search, Local Batch Upload, and External URL Import into one 3-tab card with multi-file File.slice() inspection (no accept attribute for Android), type-isolated Apply All defaults, and 4-layer collision detection (batch Modrinth SHA-512 lookup, pack/queue duplicate checks, internal duplicate Mod ID blocking, and 1.19.4/breaks/conflicts warnings).",
      "Consolidated existing inventory management and per-item masking/sorting into a single Pack Items Management panel with custom category CRUD/reordering, automatic category suggestion (fabric.mod.json & mtr_custom_resources.json), and Group by Category sorting (uncategorized last, no empty groups, zero locked item leakage)."
    ]
  },
  {
    version: "v1.5.1",
    date: "2026-12",
    titleZh: "修復遮蓋與原權限提示混淆、View As 全站模擬身分與拖曳排序把手",
    titleEn: "Unmasked Role Copy Fix, Full View As Role Simulation & Drag Handle Reordering",
    itemsZh: [
      "清晰區分「未開遮蓋（保留原有登入／待審批／未設定位址文案）」與「已開遮蓋（顯示磨砂玻璃鎖定卡與自訂提示字）」，修正未開遮蓋時誤顯示「連線位址維護中／暫未開放」的問題。",
      "全站 View As 預覽視角統一改讀模擬身分 effectiveUser／effectiveRole：Owner 模擬訪客、待批核或已批核會員時，自動隱藏頂部「控制台」分頁（若停留在控制台則自動跳回首頁），並按模擬身分正確顯示登入／待批核／投票／提交畫面，同時保持頂部預覽橫幅與退出按鈕固定可見。",
      "於個別項目「自訂排序」模式左側加入專屬三橫線（≡）拖曳把手（touch-action: none，僅於把手觸發拖曳，卡片其餘區域維持正常捲動），並保留上移／下移／置頂按鈕作無障礙後備。"
    ],
    itemsEn: [
      "Separated unmasked role prompts (sign-in / pending approval / unset address) from active visibility mask locks (frosted glass overlay), preventing false maintenance messages when masking is disabled.",
      "Unified the entire portal UI to read the simulated effectiveUser / effectiveRole during Owner View As previews: hides the Console tab and redirects back to Home when previewing non-staff roles, while keeping the preview banner and Exit button visible.",
      "Added a dedicated ≡ drag handle (touch-action: none scoped strictly to the handle) for custom item reordering without blocking normal page scrolling, alongside the existing Up/Down/Top buttons."
    ]
  },
  {
    version: "v1.5.0",
    date: "2026-12",
    titleZh: "批次儲存可見度、個別項目遮蓋排序、View As 預覽與公開徵集",
    titleEn: "Batch Visibility Save, Per-Item Masking/Sorting, Owner View As & Official Polls",
    itemsZh: [
      "可見度面板新增「未儲存」徽章與頂部／底部「一次儲存全部已修改版塊」按鈕（保留單張儲存）；將右側隊列標題明確改為「整合包待發佈清單（Mod／資源包）」防止誤會。",
      "新增個別模組／資源包獨立可見度規則（沿用 notice/hidden、成員例外、分身份組提示詞＋一鍵 Reset、owner 豁免與 admin 隱形隔離），並加入「預設／名稱 A–Z／自訂排序（上移／下移／置頂）」與「合併相鄰鎖定項目」開關（支援含或不含 {count} 的自訂雙語模板與一鍵重設）；前台採隱式 grid-auto-rows 零空洞排版。",
      "新增限 Owner 專屬「預覽視角（View As）」功能（支援 admin、approved、pending、guest 或指定成員），頂部固定顯示醒目預覽橫幅與退出按鈕並停用所有寫入按鈕；後端嚴格核對真實 Owner Session，非 Owner 偽造 Header 一律無視。",
      "未決定草稿擴充三段公開度（private 私密／teaser 模糊鎖定預告不洩漏名稱／feedback 建議板官方待定徵集支援贊成反對投票與留言），並支援截止時間、到期鎖定或隱藏，以及發佈／刪除草稿後自動刪除或歸檔清理。"
    ],
    itemsEn: [
      "Added Unsaved badges and top/bottom Save All Modified buttons to the Visibility panel, and renamed the right-hand sidebar to Modpack Publish Queue (Mods / Packs) to avoid confusion.",
      "Introduced per-item mod/resource-pack visibility rules (reusing notice/hidden, Member Exceptions, per-role notices & Reset, owner exemption, and admin stealth isolation), list sorting modes (Default / A–Z / Custom with Up/Down/Top), and Merge Adjacent Locked Cards (with customizable bilingual {count} templates and Reset) using implicit grid-auto-rows with zero gaps.",
      "Added Owner-only View As preview (admin, approved, pending, guest, or specific member) with a prominent top banner, Exit button, and disabled write actions. Backend strictly validates the real owner session and silently ignores spoofed headers from non-owners.",
      "Extended undecided drafts with 3-tier visibility (private / teaser blurred slot with zero name leak / feedback Official Poll on the Suggestions Board with voting & comments), optional expiry (auto-lock or auto-hide), and automatic delete/archive cleanup on draft publish or deletion."
    ]
  },
  {
    version: "v1.4.1",
    date: "2026-12",
    titleZh: "控制台摘要摺疊、精簡成員例外、分身份組提示詞與離線防護",
    titleEn: "Accordion Console Layout, Compact Member Exceptions, Per-Role Notices & Offline Guard",
    itemsZh: [
      "可見度設定頁重構為預設收合的 3 層 Accordion 摺疊列表（版塊卡 → 基本設定 → 進階分身份組提示詞），頂部附「全部展開／全部收合」按鈕，收合時永遠顯示開啟／關閉徽章與一行清晰摘要。",
      "將原本分開的成員白名單／黑名單合併為單一精簡「成員例外」區塊：一行選單配「放行／封鎖」雙按鈕，已加入成員以綠／紅膠囊標籤顯示並可一鍵 × 移除，維持 Owner vs Admin 隱形過濾保護。",
      "新增分身份組自訂鎖定提示詞（支援 admin、approved、pending、guest，留空繼承預設，後端絕不洩漏其他身份組設定，Admin 不可見或修改 admin 覆寫），並附「一鍵重設為預設提示詞（Reset）」按鈕。",
      "強化離線自動防護：斷網顯示低調「目前離線，寫入操作已暫停」橫幅並自動停用寫入按鈕（權限／遮蓋設定絕不離線排隊）；復網時自動重新拉取最新 bootstrap 與可見度狀態，連線位址／遮蓋規則／草稿只存記憶體絕不寫入 localStorage。",
      "新增網站專屬 Discord 更新通知 Workflow（僅 portal/** 異動觸發，未設定 Secret 優雅跳過不報錯）。"
    ],
    itemsEn: [
      "Refactored the Visibility panel into a default-collapsed 3-layer accordion (Section → Basic Settings → Per-Role Overrides) with an Expand/Collapse All toggle, status badges, and one-line summaries.",
      "Merged separate member allowlist/denylist forms into a single compact Member Exceptions bar with a shared picker, Allow/Deny actions, and green/red removable pill tags while preserving Owner vs Admin stealth isolation.",
      "Added per-role notice message overrides (admin, approved, pending, guest; empty inherits default, zero cross-role leakage, admin role override hidden from delegated admins) plus a one-click Reset to Default Notices button.",
      "Hardened offline protection with a subtle paused-writes banner, disabled write buttons (never queueing visibility/permission edits offline), automatic bootstrap & visibility re-fetch on reconnect, and strict in-memory handling (no server address, visibility rules, or drafts in localStorage).",
      "Added a dedicated portal/** push Discord notification workflow that skips gracefully when the webhook secret is unset."
    ]
  },
  {
    version: "v1.4.0",
    date: "2026-12",
    titleZh: "逐頁權限可見度遮蓋與三態上架管理",
    titleEn: "Per-Section Visibility Masking & 3-State Mod/Pack Publishing",
    itemsZh: [
      "新增逐頁／逐區塊獨立權限可見度系統（全站維護、連線位址、一鍵同步、模組、資源包、建議板），支援「提示鎖定（模糊假骨架＋磨砂玻璃卡）」與「直接隱藏」雙模式，前後端同步攔截並零真實資料洩漏。",
      "強化 Owner vs Admin 分權隱形隔離、個別成員黑／白名單優先判定、Owner 專屬審計日誌過濾及泛化 Discord 通知摘要。",
      "升級模組與資源包「三態上架管理」（必定／可選／未決定草稿），完整支援 Packwiz [option] 寫入與解析、前端可選說明顯示，以及獨立於待發佈隊列的 KV 草稿區與 Owner 私密草稿開關。",
      "於啟動器安裝指南補上防重複模組衝突小貼士，引導玩家直接於 unsup 彈窗勾選內建或可選優化模組。"
    ],
    itemsEn: [
      "Added per-page & per-section visibility controls (Site Maintenance, Server Connection, Sync Instructions, Mods, Resource Packs, Suggestions) with Notice Lock (blurred decorative skeleton + glassmorphism card) and Hidden modes enforced across both backend APIs and UI with zero data leakage.",
      "Hardened Owner vs Admin stealth isolation, per-user allowlist/denylist precedence, owner-only audit log filtering, and generalized Discord webhook summaries.",
      "Introduced 3-state publishing (Required / Optional / Undecided Drafts) with full Packwiz [option] TOML generation & parsing, frontend optional badges/notes, and a KV-backed Drafts area isolated from batch publishing with an Owner-only privacy toggle.",
      "Added a duplicate-mod conflict tip in the Launcher Installation Guide reminding players to select built-in or optional optimization mods directly in the unsup launch popup."
    ]
  },
  {
    version: "v1.3.0",
    date: "2026-12",
    titleZh: "上傳體驗、7 日回收桶與行動端介面精修",
    titleEn: "Upload Inspection, 7-Day Trash & Mobile UX Polish",
    itemsZh: [
      "全站 4 個模組／資源包上傳入口改用純前端 File.slice() 瞬讀解析（自動讀取 fabric.mod.json / pack.mcmeta 與縮圖預覽，支援 95 MB 串流直傳與 >95 MB 外部雲端連結指引）。",
      "新增 GitHub Actions 多雲端大檔背景拉取與嚴格 ZIP/JAR 驗檔，支援控制台直接匯入與建議審批一鍵拉取。",
      "管理後台引入「7 日反悔回收桶」軟刪除機制，拒絕建議時不立即刪檔，7 日內可一鍵還原回待審核狀態。",
      "優化手機窄屏伺服器連線位址流體字號、右上角帳號下拉選單、首頁同步步驟排列，並移除 Android 受限選檔屬性。"
    ],
    itemsEn: [
      "Upgraded all 4 mod/resource-pack upload entry points with zero-dependency File.slice() inspection (fabric.mod.json / pack.mcmeta metadata & icon preview, 95 MB streaming upload, and >95 MB external cloud link guidance).",
      "Added GitHub Actions multi-cloud background asset importer with strict ZIP/JAR validation for both direct admin imports and suggestion approvals.",
      "Introduced a 7-day soft-delete Trash Bin for declined suggestions with one-click restore to pending and delayed GitHub Release asset cleanup.",
      "Refined fluid Server IP typography on narrow mobile screens, upgraded the top-right avatar to an Account Dropdown, streamlined homepage sync instructions, and removed restrictive file input accept attributes on Android."
    ]
  },
  {
    version: "v1.2.0",
    date: "2026-12",
    titleZh: "大陸網絡友善化、連線位址權限與 12 款啟動器指南",
    titleEn: "Mainland China Friendly Delivery, Server Info RBAC & 12-Launcher Guide",
    itemsZh: [
      "全站移除境外阻塞 CDN 與外部字型依賴，支援動態 Origin Meta 與 Cloudflare Pages Functions 雙入口免翻牆部署。",
      "新增伺服器連線位址專屬區塊（依已批核會員權限保護）與可搜尋的 12 款啟動器分步驟安裝指南。",
      "升級純客戶端模組自動預設可選、獨立「指定版本」下拉選單與嚴格狀態清空，以及 Modrinth SHA-512 指紋反查與跨裝置略過記憶。"
    ],
    itemsEn: [
      "Eliminated external blocked CDN & font dependencies with dynamic Origin metadata and dual Cloudflare Workers / Pages Functions support.",
      "Added RBAC-protected Server Connection card and a searchable 12-launcher step-by-step installation guide modal.",
      "Added automatic optional selection for client-only mods, standalone Target Version selector with strict state reset, and Modrinth SHA-512 lookup with cross-device dismiss memory."
    ]
  },
  {
    version: "v1.1.0",
    date: "2026-11",
    titleZh: "會員權限分級、AI 雙語用途與審計日誌",
    titleEn: "Role-Based Access, AI Bilingual Descriptions & Audit Logs",
    itemsZh: [
      "新增主管理員（Owner）與管理員（Admin）分權管理、不可刪改審計日誌，以及白話雙語更新紀錄。",
      "整合 Modrinth 搜尋、MTR 4 風險預警、Workers AI 雙語用途生成與自訂頭像裁切。",
      "全面支援 PWA 離線快取與雙語即時切換（繁體中文／English）。"
    ],
    itemsEn: [
      "Introduced Owner/Admin role delegation, immutable Audit Logs, and plain-language bilingual pack changelogs.",
      "Integrated Modrinth search, MTR 4 risk warnings, Workers AI bilingual descriptions, and client-side avatar cropping.",
      "Added PWA offline caching and instant Traditional Chinese / English language switching."
    ]
  },
  {
    version: "v1.0.0",
    date: "2026-10",
    titleZh: "初版上線",
    titleEn: "Initial Release",
    itemsZh: [
      "推出 JustinTse257MTR 伺服器一鍵自動同步指令、模組與資源包清單瀏覽、玩家建議板與批量發佈後台。"
    ],
    itemsEn: [
      "Launched one-command Packwiz sync instructions, mod & resource pack inventory, player suggestions board, and batch publish dashboard."
    ]
  }
];
