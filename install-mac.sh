#!/bin/bash
set -euo pipefail

# === JustinTse257MTR macOS Installer (v2027.01.02-1) ===
# Strictly Bash 3.2 compatible, 100% JXA osascript -l JavaScript
SCRIPT_VERSION="2027.01.02-1"
MANAGER_VERSION="2027.01.02-1"
MIRROR_PRIMARY="${JTMTR_MIRROR_PRIMARY:-https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw}"
MIRROR_BACKUP="${JTMTR_MIRROR_BACKUP:-https://justintse257mtr-server-web.pages.dev/mirror/raw}"
REPORT_PRIMARY="${JTMTR_REPORT_PRIMARY:-https://justintse257mtr-server-web.jt257.is-a.dev/api/installer-report}"
REPORT_BACKUP="${JTMTR_REPORT_BACKUP:-https://justintse257mtr-server-web.pages.dev/api/installer-report}"

UPDATE_MANAGER_ONLY=0
if [ "${JTMTR_UPDATE_MANAGER_ONLY:-0}" = "1" ]; then
  UPDATE_MANAGER_ONLY=1
fi
SKIP_UPDATE_PROMPT=0
if [ "${JTMTR_SKIP_UPDATE_PROMPT:-0}" = "1" ]; then
  SKIP_UPDATE_PROMPT=1
fi
for _arg in "$@"; do
  case "$_arg" in
    --update-manager-only) UPDATE_MANAGER_ONLY=1 ;;
  esac
done

if [ "$(uname -s 2>/dev/null || echo unknown)" != "Darwin" ]; then
  echo "This script is for macOS only."
  echo "  Windows: irm ${MIRROR_PRIMARY}/install-win.ps1 | iex"
  echo "  Linux:   curl -fsSL ${MIRROR_PRIMARY}/install-linux.sh | bash"
  exit 1
fi

MC_DIR="$HOME/Library/Application Support/minecraft"
INST_DIR="$MC_DIR/instances/JustinTse257MTR"
STATE_FILE="$INST_DIR/last_target.txt"
META_FILE="$INST_DIR/last_target_meta.json"
MANAGER_SCRIPT="$INST_DIR/manager.sh"
MIN_FABRIC_VER="0.18.4"
DEFAULT_FABRIC_ID="fabric-loader-${MIN_FABRIC_VER}-1.19.4"
LOCK_DIR="${TMPDIR:-/tmp}/jtmtr-installer-${UID:-0}.lock.d"
LOCK_HELD=0

# === Interactive TTY helper ===
TTY_CHOICE=""
is_interactive() {
  if [ "${JTMTR_HEADLESS:-0}" = "1" ] || [ -n "${CI:-}" ]; then
    return 1
  fi
  if [ -t 0 ]; then
    return 0
  fi
  if ( : </dev/tty && : >/dev/tty ) 2>/dev/null; then
    return 0
  fi
  return 1
}

read_tty_choice() {
  local prompt="$1"
  local ans=""
  if [ -t 0 ]; then
    printf '%s' "$prompt"
    if ! IFS= read -r ans; then
      return 1
    fi
  elif ( : </dev/tty && : >/dev/tty ) 2>/dev/null; then
    printf '%s' "$prompt" >/dev/tty
    if ! IFS= read -r ans </dev/tty; then
      return 1
    fi
  else
    return 1
  fi
  ans="${ans//$'\r'/}"
  ans="${ans#"${ans%%[![:space:]]*}"}"
  ans="${ans%"${ans##*[![:space:]]}"}"
  TTY_CHOICE="$ans"
  return 0
}

# === Dedicated Dual-Verification & Metadata Helpers (100% JXA + POSIX awk) ===
is_unsup_ini_source_valid() {
  local ini_path="$1"
  [ -f "$ini_path" ] || return 1
  local last_src=""
  last_src="$(/usr/bin/awk '
    {
      line = $0
      sub(/^\357\273\277/, "", line)
      gsub(/\r/, "", line)
      sub(/^[ \t]+/, "", line)
      sub(/[ \t]+$/, "", line)
      if (line == "" || line ~ /^[#;]/) next
      low = tolower(line)
      if (low ~ /^source[ \t]*=/) {
        val = line
        sub(/^[^=]*=/, "", val)
        sub(/^[ \t]+/, "", val)
        sub(/[ \t]+$/, "", val)
        last = tolower(val)
      }
    }
    END { print last }
  ' "$ini_path" 2>/dev/null || true)"
  [ -n "$last_src" ] || return 1
  case "$last_src" in
    *justintse257/justintse257mtr*|*justintse257mtr-server-web.jt257.is-a.dev*|*justintse257mtr-server-web.pages.dev*)
      return 0
      ;;
  esac
  return 1
}

is_jtmtr_install_dir() {
  local target_dir="$1"
  [ -n "$target_dir" ] || return 1
  [ -f "$target_dir/unsup.jar" ] || return 1
  is_unsup_ini_source_valid "$target_dir/unsup.ini"
}

read_meta_field_from_file() {
  local meta_path="$1" field="$2" default_val="${3:-}"
  if [ ! -f "$meta_path" ]; then
    printf '%s' "$default_val"
    return 0
  fi
  /usr/bin/osascript -l JavaScript - "$meta_path" "$field" "$default_val" << 'JXA' 2>/dev/null || printf '%s' "$default_val"
ObjC.import("Foundation");
function run(argv) {
  var ns = $.NSString.stringWithContentsOfFileEncodingError(String(argv[0]), $.NSUTF8StringEncoding, null);
  if (!ns) return String(argv[2]);
  try {
    var d = JSON.parse(ObjC.unwrap(ns).replace(/^\uFEFF/, ""));
    if (!d || typeof d !== "object" || Array.isArray(d)) return String(argv[2]);
    var v = d[String(argv[1])];
    return (v !== undefined && v !== null) ? String(v) : String(argv[2]);
  } catch (e) {
    return String(argv[2]);
  }
}
JXA
}

VERIFIED_EXISTING_INSTALL=0
detect_verified_existing_install() {
  VERIFIED_EXISTING_INSTALL=0
  [ -f "$META_FILE" ] || return 1
  local tdir=""
  tdir="$(read_meta_field_from_file "$META_FILE" "targetDir" "")"
  tdir="${tdir#"${tdir%%[![:space:]]*}"}"
  tdir="${tdir%"${tdir##*[![:space:]]}"}"
  [ -n "$tdir" ] || return 1
  if is_jtmtr_install_dir "$tdir"; then
    VERIFIED_EXISTING_INSTALL=1
    return 0
  fi
  return 1
}

resolve_launcher_display_name() {
  local lid="$1" kind="$2" saved="$3"
  local id_low="" k_low=""
  id_low="$(printf '%s' "$lid" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  k_low="$(printf '%s' "$kind" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  if [ -n "$saved" ]; then
    if [ "$id_low" = "official" ]; then
      case "$saved" in
        *"MS Store"*)
          t "官方 Minecraft 啟動器（標準 / MS Store）" "Official Minecraft Launcher (Standard / MS Store)"
          ;;
        *)
          t "官方 Minecraft 啟動器" "Official Minecraft Launcher"
          ;;
      esac
      return 0
    fi
    printf '%s' "$saved"
    return 0
  fi
  local lookup="$id_low"
  [ -z "$lookup" ] && lookup="$k_low"
  case "$lookup" in
    official)   t "官方 Minecraft 啟動器" "Official Minecraft Launcher" ;;
    prism)      printf '%s' "Prism Launcher" ;;
    multimc)    printf '%s' "MultiMC" ;;
    polymc)     printf '%s' "PolyMC" ;;
    freesm)     printf '%s' "Freesm Launcher" ;;
    elyprism)   printf '%s' "ElyPrismLauncher" ;;
    ultimmc)    printf '%s' "UltimMC" ;;
    sklauncher) printf '%s' "SKlauncher" ;;
    tlauncher)  printf '%s' "TLauncher" ;;
    modrinth)   printf '%s' "Modrinth App" ;;
    curseforge) printf '%s' "CurseForge App" ;;
    atlauncher) printf '%s' "ATLauncher" ;;
    gdlauncher) printf '%s' "GDLauncher" ;;
    xmcl)       printf '%s' "XMCL" ;;
    pollymc)    printf '%s' "PollyMC" ;;
    fjord)      printf '%s' "Fjord Launcher" ;;
    standalone) t "獨立資料夾" "Standalone folder" ;;
    manual)     t "自選資料夾" "Custom folder" ;;
    *)          printf '%s' "$lookup" ;;
  esac
}

format_install_location() {
  local kind="$1" name="$2" tdir="$3" lid="$4" lname="$5" cfg="$6"
  local k_low="" id_low="" trimmed_dir="" folder_name="" disp_name=""
  k_low="$(printf '%s' "$kind" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  id_low="$(printf '%s' "$lid" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  trimmed_dir="${tdir%/}"
  folder_name="${trimmed_dir##*/}"
  [ -z "$folder_name" ] && folder_name="$tdir"
  if [ -n "$name" ]; then
    disp_name="$name"
  elif [ "$k_low" = "standalone" ]; then
    disp_name="JustinTse257MTR"
  else
    disp_name="$folder_name"
  fi

  if [ "$k_low" = "manual" ]; then
    local flabel="$folder_name"
    [ -z "$flabel" ] && flabel="$disp_name"
    t "自選資料夾（未綁定啟動器）— ${flabel}" "Custom folder (no launcher bound) — ${flabel}"
    return 0
  fi
  if [ "$k_low" = "standalone" ]; then
    if [ "$id_low" = "standalone" ] || [ -z "$cfg" ]; then
      t "獨立資料夾 ${disp_name}" "Standalone folder ${disp_name}"
      return 0
    fi
    local ldisp=""
    ldisp="$(resolve_launcher_display_name "$lid" "$kind" "$lname")"
    if [ -z "$ldisp" ]; then
      t "獨立資料夾 ${disp_name}" "Standalone folder ${disp_name}"
      return 0
    fi
    if [ "$disp_name" = "JustinTse257MTR" ]; then
      t "獨立設定檔 JustinTse257MTR（${ldisp}）" "Standalone profile JustinTse257MTR (${ldisp})"
    else
      t "獨立設定檔「${disp_name}」（${ldisp}）" "Standalone profile \"${disp_name}\" (${ldisp})"
    fi
    return 0
  fi
  local ldisp2=""
  ldisp2="$(resolve_launcher_display_name "$lid" "$kind" "$lname")"
  if [ -n "$ldisp2" ]; then
    printf '%s — %s' "$ldisp2" "$disp_name"
  else
    printf '%s' "$disp_name"
  fi
}

read_live_profile_name() {
  local kind="$1" key="$2" cfg="$3"
  local k_low=""
  k_low="$(printf '%s' "$kind" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  case "$k_low" in
    standalone|official|sklauncher|tlauncher)
      [ -n "$cfg" ] && [ -f "$cfg" ] || return 0
      local pkey="$key"
      [ -z "$pkey" ] && [ "$k_low" = "standalone" ] && pkey="JustinTse257MTR"
      [ -n "$pkey" ] || return 0
      /usr/bin/osascript -l JavaScript - "$cfg" "$pkey" << 'JXA' 2>/dev/null || true
ObjC.import("Foundation");
function run(argv) {
  var ns = $.NSString.stringWithContentsOfFileEncodingError(String(argv[0]), $.NSUTF8StringEncoding, null);
  if (!ns) return "";
  try {
    var d = JSON.parse(ObjC.unwrap(ns).replace(/^\uFEFF/, ""));
    if (d && d.profiles && d.profiles[String(argv[1])] && d.profiles[String(argv[1])].name) {
      return String(d.profiles[String(argv[1])].name).trim();
    }
  } catch (e) {}
  return "";
}
JXA
      ;;
    prism|multimc|polymc|freesm|elyprism|ultimmc)
      [ -n "$key" ] && [ -f "$key/instance.cfg" ] || return 0
      /usr/bin/awk -F'=' '/^name=/{val=$0; sub(/^name=/,"",val); gsub(/\r/,"",val); sub(/^[ \t]+/,"",val); sub(/[ \t]+$/,"",val); if (val != "") { print val; exit }}' "$key/instance.cfg" 2>/dev/null || true
      ;;
  esac
}

SANITIZED_PROFILE_NAME="JustinTse257MTR"
SANITIZED_PROFILE_TRUNCATED=0
sanitize_profile_display_name() {
  local raw="$1"
  local res=""
  res="$(/usr/bin/osascript -l JavaScript - "$raw" << 'JXA' 2>/dev/null || true
function run(argv) {
  var s = String(argv[0] || "").replace(/[\u0000-\u001F\u007F-\u009F]/g, "").trim();
  if (!s) return "0\tJustinTse257MTR";
  var trunc = 0;
  if (s.length > 40) {
    s = s.slice(0, 40).replace(/\s+$/, "");
    trunc = 1;
  }
  if (!s) return "0\tJustinTse257MTR";
  return trunc + "\t" + s;
}
JXA
)"
  if [ -n "$res" ]; then
    SANITIZED_PROFILE_TRUNCATED="${res%%$'\t'*}"
    SANITIZED_PROFILE_NAME="${res#*$'\t'}"
    if [ -z "$SANITIZED_PROFILE_NAME" ]; then
      SANITIZED_PROFILE_NAME="JustinTse257MTR"
      SANITIZED_PROFILE_TRUNCATED=0
    fi
  else
    SANITIZED_PROFILE_NAME="JustinTse257MTR"
    SANITIZED_PROFILE_TRUNCATED=0
  fi
}

# === Step 0: Minimal 4-line Language Selection ===
LANG_CODE="zh"
select_language_step0() {
  if [ "$UPDATE_MANAGER_ONLY" -ne 1 ] && [ "$SKIP_UPDATE_PROMPT" -ne 1 ] && is_interactive; then
    detect_verified_existing_install || true
  fi
  if [ "${JTMTR_LANG:-}" = "en" ] || [ "${JTMTR_LANG:-}" = "zh" ]; then
    LANG_CODE="$JTMTR_LANG"
    return 0
  fi
  if [ "$VERIFIED_EXISTING_INSTALL" -eq 1 ]; then
    local saved_lang=""
    saved_lang="$(read_meta_field_from_file "$META_FILE" "lang" "zh")"
    if [ "$saved_lang" = "en" ]; then
      LANG_CODE="en"
    else
      LANG_CODE="zh"
    fi
    return 0
  fi
  if [ "$UPDATE_MANAGER_ONLY" -eq 1 ] || [ "$SKIP_UPDATE_PROMPT" -eq 1 ]; then
    if [ -f "$META_FILE" ]; then
      local saved_lang2=""
      saved_lang2="$(read_meta_field_from_file "$META_FILE" "lang" "zh")"
      if [ "$saved_lang2" = "en" ]; then
        LANG_CODE="en"
        return 0
      fi
    fi
    LANG_CODE="zh"
    return 0
  fi
  if ! is_interactive; then
    LANG_CODE="zh"
    return 0
  fi
  printf 'JustinTse257MTR Installer\n'
  printf '[1] 繁體中文\n'
  printf '[2] English\n'
  while true; do
    if ! read_tty_choice "> [1/2, Enter=1]: "; then
      LANG_CODE="zh"
      return 0
    fi
    case "$TTY_CHOICE" in
      ""|1) LANG_CODE="zh"; return 0 ;;
      2) LANG_CODE="en"; return 0 ;;
      *) ;;
    esac
  done
}

t() {
  if [ "$LANG_CODE" = "en" ]; then
    printf '%s' "$2"
  else
    printf '%s' "$1"
  fi
}

select_language_step0

# === Single-Instance Lock (mkdir lockdir + PID check + trap cleanup) ===
release_lock() {
  if [ "$LOCK_HELD" -eq 1 ]; then
    rm -rf "$LOCK_DIR" 2>/dev/null || true
    LOCK_HELD=0
  fi
}

acquire_lock() {
  if [ "${JTMTR_SKIP_LOCK:-0}" = "1" ]; then
    return 0
  fi
  if mkdir "$LOCK_DIR" 2>/dev/null; then
    printf '%s\n' "$$" > "$LOCK_DIR/pid"
    LOCK_HELD=1
    trap 'release_lock' EXIT
    return 0
  fi
  local old_pid=""
  if [ -f "$LOCK_DIR/pid" ]; then
    IFS= read -r old_pid < "$LOCK_DIR/pid" || old_pid=""
  fi
  if [ -n "$old_pid" ] && kill -0 "$old_pid" 2>/dev/null; then
    echo "$(t '⚠️  偵測到另一個 JustinTse257MTR 安裝或管理視窗正在執行，請先關閉該視窗後再試。' '⚠️  Another JustinTse257MTR installer or manager window is already running. Please close it first.')"
    exit 1
  fi
  rm -rf "$LOCK_DIR" 2>/dev/null || true
  if mkdir "$LOCK_DIR" 2>/dev/null; then
    printf '%s\n' "$$" > "$LOCK_DIR/pid"
    LOCK_HELD=1
    trap 'release_lock' EXIT
    return 0
  fi
}

acquire_lock

# === Sanitized Anonymous Diagnostic Reporter (JXA JSON serialization) ===
sanitize_text() {
  local s="$1"
  local user_name="${USER:-user}"
  s="${s//$HOME/<HOME>}"
  s="${s//\/Users\/$user_name/<HOME>}"
  s="${s//$user_name/<USER>}"
  printf '%s' "$s"
}

offer_anonymous_report() {
  local step="$1"
  local error_code="$2"
  local raw_msg="$3"
  local launcher_name="${4:-unknown}"
  local raw_log="${5:-}"

  if ! is_interactive && [ "${JTMTR_FORCE_REPORT:-0}" != "1" ]; then
    return 0
  fi

  local clean_msg clean_log
  clean_msg="$(sanitize_text "$raw_msg")"
  clean_log="$(sanitize_text "$raw_log")"

  echo ""
  if is_interactive; then
    if ! read_tty_choice "$(t '是否傳送匿名診斷回報協助改善安裝程式？只會包含：作業系統、失敗步驟、啟動器類型與精簡錯誤摘要（不含帳號、路徑或個人檔案）[Y/n]: ' 'Send an anonymous diagnostic report to help improve the installer? Includes only: OS, step, launcher type, and sanitized error summary (no account, paths, or personal files) [Y/n]: ')"; then
      return 0
    fi
    case "$TTY_CHOICE" in
      n|N|no|NO) return 0 ;;
      *) ;;
    esac
  fi

  local payload=""
  payload="$(/usr/bin/osascript -l JavaScript - "macOS" "$step" "$error_code" "$clean_msg" "$SCRIPT_VERSION" "$launcher_name" "$clean_log" << 'JXA' 2>/dev/null || true
function run(argv) {
  var obj = {
    os: String(argv[0] || "macOS").slice(0, 40),
    step: String(argv[1] || "").slice(0, 80),
    errorCode: String(argv[2] || "").slice(0, 40),
    message: String(argv[3] || "").slice(0, 500),
    scriptVersion: String(argv[4] || "").slice(0, 40),
    launcher: String(argv[5] || "").slice(0, 60),
    logSnippet: String(argv[6] || "").slice(0, 600)
  };
  return JSON.stringify(obj);
}
JXA
)"
  [ -z "$payload" ] && return 0

  local endpoint
  for endpoint in "$REPORT_PRIMARY" "$REPORT_BACKUP"; do
    if /usr/bin/curl -fsS --max-time 8 -X POST -H "Content-Type: application/json" -d "$payload" "$endpoint" >/dev/null 2>&1; then
      echo "$(t '✅ 已傳送匿名診斷回報，感謝協助改善。' '✅ Anonymous diagnostic report sent. Thank you for helping improve the installer.')"
      return 0
    fi
  done
  echo "$(t 'ℹ️  目前無法傳送診斷回報，已略過。' 'ℹ️  Could not reach the diagnostic endpoint; skipped.')"
  return 0
}

# === 28-Launcher Running Process Detection (Launcher-Neutral) ===
detect_running_launchers() {
  if [ -n "${JTMTR_TEST_RUNNING_LAUNCHERS:-}" ]; then
    printf '%s' "$JTMTR_TEST_RUNNING_LAUNCHERS"
    return 0
  fi
  local ps_dump=""
  ps_dump="$(/bin/ps -axo pid=,args= 2>/dev/null | /usr/bin/awk -v self="$$" -v parent="${PPID:-0}" '
    $1 == self || $1 == parent { next }
    {
      exe = tolower($2)
      $1 = ""
      rest = tolower($0)
      base = exe
      sub(/^.*\//, "", base)
      if (base ~ /^(bash|sh|zsh|dash|fish|python|python3|perl|ruby|node|osascript|awk|grep|sed|curl|script|ssh|vim|nvim|nano|less|cat|tee)$/) {
        next
      }
      print rest
    }
  ' || true)"
  [ -z "$ps_dump" ] && return 0

  local -a found=()
  local label pattern
  while IFS='|' read -r label pattern; do
    [ -z "$label" ] && continue
    if printf '%s\n' "$ps_dump" | /usr/bin/grep -Eq "$pattern"; then
      found+=("$label")
    fi
  done << 'EOF'
Official Minecraft Launcher|minecraft\.app|minecraft launcher|minecraft-launcher
Prism Launcher|prismlauncher
Freesm Launcher|freesmlauncher
SKlauncher|sklauncher
MultiMC|multimc
PolyMC|polymc
ElyPrismLauncher|elyprismlauncher
UltimMC|ultimmc
TLauncher|tlauncher
Modrinth App|modrinth app|theseus_gui|com\.modrinth\.theseus
HMCL|hmcl
PCL2-CE|pcl2[-_ ]?ce
PCL2|plain craft launcher|(^|[ /])pcl2([._ -]|$)
BakaXL|bakaxl
ATLauncher|atlauncher
CurseForge App|curseforge|overwolf
GDLauncher|gdlauncher
XMCL|x minecraft launcher|(^|[ /])xmcl([[:space:]]|$)
Legacy Launcher|legacy-launcher|tlegacy|llaunch
Fluent Launcher|fluentlauncher|fluent-launcher
ColorMC|colormc
PollyMC|pollymc
Fjord Launcher|fjordlauncher
FTB App|ftb app|ftbapp
Technic Launcher|techniclauncher|technic launcher
Crystal Launcher|crystal-launcher|crystallauncher
CMCL|(^|[ /])cmcl([[:space:]\.]|$)
Shiginima Launcher|shiginima
EOF

  if [ "${#found[@]}" -gt 0 ]; then
    local joined="" item
    for item in "${found[@]}"; do
      if [ -n "$joined" ]; then joined="${joined}, ${item}"; else joined="$item"; fi
    done
    printf '%s' "$joined"
  fi
}

check_running_launchers() {
  while true; do
    local running=""
    running="$(detect_running_launchers)"
    if [ -z "$running" ]; then
      return 0
    fi
    echo ""
    if [ "$LANG_CODE" = "en" ]; then
      echo "⚠️  Running launcher detected: ${running}"
    else
      echo "⚠️  偵測到以下啟動器正在執行：${running}"
    fi
    if ! is_interactive; then
      echo "$(t 'ℹ️  非互動環境，已略過運行中啟動器檢查。' 'ℹ️  Non-interactive environment detected; skipping running launcher check.')"
      return 0
    fi
    if ! read_tty_choice "$(t '請先完全關閉上述啟動器，完成後按 Enter 重新檢查，或輸入 s 略過繼續：' 'Please close the launcher completely and press Enter to re-check, or type s to skip: ')"; then
      return 0
    fi
    case "$TTY_CHOICE" in
      s|S) return 0 ;;
      q|Q)
        echo "$(t 'ℹ️  已取消安裝，未改動或寫入任何檔案。' 'ℹ️  Installation cancelled. No files were changed.')"
        exit 0
        ;;
      *) continue ;;
    esac
  done
}

# === Hardware & Primary Logical Screen Resolution Detection (JXA NSScreen) ===
SYS_CPU_NAME=""
SYS_GPU_NAME=""
SYS_GPU_LABEL=""
SYS_RAM_GB=0
MAX_SAFE_RAM_GB=8
RECOMMENDED_RAM="4G"
RECOMMENDED_RAM_GB=4
LOW_RAM_WARN=0
FLAVOR_DIALOG_GEOM="760x520"

detect_flavor_dialog_geom() {
  local raw_geom="" w=0 h=0
  if [ -n "${JTMTR_TEST_SCREEN_GEOM:-}" ]; then
    raw_geom="$JTMTR_TEST_SCREEN_GEOM"
  else
    raw_geom="$(/usr/bin/osascript -l JavaScript << 'JXA' 2>/dev/null || true
try {
  ObjC.import("AppKit");
  var s = $.NSScreen.mainScreen;
  if (s) {
    var f = s.frame;
    var w = Math.round(Number(f.size.width));
    var h = Math.round(Number(f.size.height));
    if (w > 0 && h > 0) {
      w + "x" + h;
    } else { ""; }
  } else { ""; }
} catch (e) { ""; }
JXA
)"
  fi

  if [[ "$raw_geom" =~ ^([0-9]+)x([0-9]+)$ ]]; then
    w="${BASH_REMATCH[1]}"
    h="${BASH_REMATCH[2]}"
    if [ "$w" -gt 0 ] && [ "$h" -gt 0 ]; then
      local dw=$(( (w * 55) / 100 ))
      local dh=$(( (h * 55) / 100 ))
      [ "$dw" -lt 680 ] && dw=680
      [ "$dw" -gt 880 ] && dw=880
      [ "$dh" -lt 460 ] && dh=460
      [ "$dh" -gt 620 ] && dh=620
      FLAVOR_DIALOG_GEOM="${dw}x${dh}"
      return 0
    fi
  fi
  FLAVOR_DIALOG_GEOM="760x520"
}

detect_hardware_specs() {
  local cpu_name="" gpu_raw="" gpu_name="" gpu_type="integrated"
  local gpu_type_label mem_bytes="" mem_gb=0 max_safe_gb=8 rec_gb=4 low_ram_warn=0
  gpu_type_label="$(t '核顯' 'Integrated GPU')"

  if [ -n "${JTMTR_TEST_CPU:-}" ]; then
    cpu_name="$JTMTR_TEST_CPU"
  else
    cpu_name="$(/usr/sbin/sysctl -n machdep.cpu.brand_string 2>/dev/null || true)"
    if [ -z "$cpu_name" ]; then
      cpu_name="$(uname -m 2>/dev/null || t '未知 CPU' 'Unknown CPU')"
    fi
  fi

  if [ -n "${JTMTR_TEST_GPU:-}" ]; then
    gpu_raw="$JTMTR_TEST_GPU"
  else
    gpu_raw="$(/usr/sbin/system_profiler SPDisplaysDataType 2>/dev/null | /usr/bin/awk -F': ' '/Chipset Model:/{gsub(/^[ \t]+|[ \t]+$/, "", $2); if ($2 != "") print $2}' || true)"
  fi

  if [ -n "$gpu_raw" ]; then
    gpu_name="$(printf '%s\n' "$gpu_raw" | /usr/bin/paste -sd ' + ' - 2>/dev/null || printf '%s' "$gpu_raw" | /usr/bin/tr '\n' ' ')"
  else
    gpu_name="$(t '未知顯示卡' 'Unknown GPU')"
  fi

  local gpu_lc cpu_lc arch_name
  gpu_lc="$(printf '%s' "$gpu_name" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  cpu_lc="$(printf '%s' "$cpu_name" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  arch_name="$(uname -m 2>/dev/null || true)"

  if [[ "$gpu_lc" == *"nvidia"* ]] || [[ "$gpu_lc" == *"geforce"* ]] || [[ "$gpu_lc" == *"quadro"* ]] || [[ "$gpu_lc" == *"rtx"* ]] || [[ "$gpu_lc" == *"gtx"* ]] || [[ "$gpu_lc" == *"radeon pro"* ]] || [[ "$gpu_lc" == *"radeon rx"* ]] || [[ "$gpu_lc" == *"amd radeon"* ]] || [[ "$gpu_lc" == *"firepro"* ]]; then
    gpu_type="dedicated"
    gpu_type_label="$(t '獨立顯卡' 'Dedicated GPU')"
  elif [[ "$gpu_lc" == *"apple"* ]] || [[ "$cpu_lc" == *"apple"* ]] || [ "$arch_name" = "arm64" ]; then
    gpu_type="unified"
    gpu_type_label="$(t 'Apple Silicon 統一記憶體' 'Apple Silicon Unified Memory')"
  fi

  if [ -n "${JTMTR_TEST_RAM_BYTES:-}" ]; then
    mem_bytes="$JTMTR_TEST_RAM_BYTES"
  else
    mem_bytes="$(/usr/sbin/sysctl -n hw.memsize 2>/dev/null || true)"
  fi

  if [[ "$mem_bytes" =~ ^[0-9]+$ ]] && [ "$mem_bytes" -gt 0 ]; then
    mem_gb=$(( (mem_bytes + 536870912) / 1073741824 ))
  fi

  if [ "$mem_gb" -gt 0 ]; then
    if [ "$gpu_type" = "dedicated" ]; then
      max_safe_gb=$((mem_gb - 2))
    else
      max_safe_gb=$((mem_gb - 3))
    fi
    [ "$max_safe_gb" -lt 2 ] && max_safe_gb=2
    [ "$max_safe_gb" -gt 16 ] && max_safe_gb=16

    if [ "$mem_gb" -eq 8 ] && [ "$gpu_type" != "dedicated" ]; then
      rec_gb=3
    else
      rec_gb=$(( (mem_gb * 4 + 5) / 10 ))
      [ "$rec_gb" -lt 3 ] && rec_gb=3
      [ "$rec_gb" -gt 8 ] && rec_gb=8
      [ "$rec_gb" -gt "$max_safe_gb" ] && rec_gb="$max_safe_gb"
    fi
    [ "$mem_gb" -lt 8 ] && low_ram_warn=1
  else
    max_safe_gb=8
    rec_gb=4
  fi

  SYS_CPU_NAME="$cpu_name"
  SYS_GPU_NAME="$gpu_name"
  SYS_GPU_LABEL="$gpu_type_label"
  SYS_RAM_GB="$mem_gb"
  MAX_SAFE_RAM_GB="$max_safe_gb"
  RECOMMENDED_RAM="${rec_gb}G"
  RECOMMENDED_RAM_GB="$rec_gb"
  LOW_RAM_WARN="$low_ram_warn"
}

ver_cmp() {
  local a="${1%%[^0-9.]*}" b="${2%%[^0-9.]*}"
  local IFS=.
  local -a va=() vb=()
  read -r -a va <<< "$a"
  read -r -a vb <<< "$b"
  local i len="${#va[@]}"
  if [ "${#vb[@]}" -gt "$len" ]; then len="${#vb[@]}"; fi
  for ((i = 0; i < len; i++)); do
    local na="${va[i]:-0}" nb="${vb[i]:-0}"
    if ((10#$na > 10#$nb)); then echo 1; return; fi
    if ((10#$na < 10#$nb)); then echo -1; return; fi
  done
  echo 0
}

find_best_fabric() {
  local vdir="$1/versions"
  local best_id="" best_ver=""
  if [ -d "$vdir" ]; then
    local entry ver
    while IFS= read -r entry; do
      [ -z "$entry" ] && continue
      ver="${entry#fabric-loader-}"
      ver="${ver%-1.19.4}"
      if [ -z "$best_ver" ] || [ "$(ver_cmp "$ver" "$best_ver")" -gt 0 ]; then
        best_ver="$ver"
        best_id="$entry"
      fi
    done < <(/usr/bin/find "$vdir" -maxdepth 1 -mindepth 1 -type d -name "fabric-loader-*-1.19.4" -exec /usr/bin/basename {} \;)
  fi
  printf '%s|%s\n' "$best_id" "$best_ver"
}

clean_dragged_path() {
  local p="$1"
  p="${p//$'\r'/}"
  p="${p#"${p%%[![:space:]]*}"}"
  p="${p%"${p##*[![:space:]]}"}"
  if [ "${#p}" -ge 2 ] && [[ "$p" == \'*\' ]]; then
    p="${p:1:${#p}-2}"
  elif [ "${#p}" -ge 2 ] && [[ "$p" == \"*\" ]]; then
    p="${p:1:${#p}-2}"
    p="$(printf '%s' "$p" | /usr/bin/sed -E 's/\\(["\\$`])/\1/g')"
  else
    p="$(printf '%s' "$p" | /usr/bin/sed -E 's/\\(.)/\1/g')"
  fi
  case "$p" in
    \~) p="$HOME" ;;
    \~/*) p="${HOME}${p#\~}" ;;
  esac
  while [ "$p" != "/" ] && [[ "$p" == */ ]]; do
    p="${p%/}"
  done
  printf '%s' "$p"
}

has_native_folder_dialog() {
  is_interactive && [ -x /usr/bin/osascript ]
}

open_native_folder_dialog() {
  if ! has_native_folder_dialog; then
    return 1
  fi
  local dlg_prompt picked=""
  dlg_prompt="$(t '選擇 Minecraft 遊戲資料夾' 'Select Minecraft Game Directory')"
  picked="$(/usr/bin/osascript -e 'on run argv' -e 'try' -e 'return POSIX path of (choose folder with prompt (item 1 of argv))' -e 'on error' -e 'return ""' -e 'end try' -e 'end run' "$dlg_prompt" 2>/dev/null || true)"
  while [ "$picked" != "/" ] && [[ "$picked" == */ ]]; do
    picked="${picked%/}"
  done
  if [ -n "$picked" ]; then
    printf '%s' "$picked"
    return 0
  fi
  return 1
}

PICKED_FOLDER=""
pick_folder_interactive() {
  PICKED_FOLDER=""
  local has_dlg=0
  if has_native_folder_dialog; then
    has_dlg=1
  fi
  echo ""
  if [ "$has_dlg" -eq 1 ]; then
    echo "$(t '提示：可直接貼上路徑，或將資料夾拖入此終端機視窗後按 Enter（亦可輸入 f 開啟視窗選擇，b 返回，q 離開）。' 'Tip: Paste a path or drag a folder into this terminal window and press Enter (or type f to browse, b to go back, q to quit).')"
  else
    echo "$(t '提示：可直接貼上路徑，或將資料夾拖入此終端機視窗後按 Enter（輸入 b 返回，q 離開）。' 'Tip: Paste a path or drag a folder into this terminal window and press Enter (b to go back, q to quit).')"
  fi
  while true; do
    local p_msg=""
    if [ "$has_dlg" -eq 1 ]; then
      p_msg="$(t '請輸入或拖入遊戲資料夾路徑（f 視窗選擇，b 返回，q 離開）：' 'Enter or drag game folder path (f=browse, b=back, q=quit): ')"
    else
      p_msg="$(t '請輸入或拖入遊戲資料夾路徑（b 返回，q 離開）：' 'Enter or drag game folder path (b=back, q=quit): ')"
    fi
    if ! read_tty_choice "$p_msg"; then
      return 1
    fi
    case "$TTY_CHOICE" in
      q|Q) return 2 ;;
      b|B) return 3 ;;
      f|F)
        if [ "$has_dlg" -eq 1 ]; then
          local dlg_dir=""
          if dlg_dir="$(open_native_folder_dialog)" && [ -n "$dlg_dir" ]; then
            PICKED_FOLDER="$dlg_dir"
            return 0
          fi
          continue
        fi
        ;;
      "")
        echo "$(t '⚠️  路徑不可為空，請重新輸入。' '⚠️  Path cannot be empty. Please try again.')"
        continue
        ;;
    esac
    local cleaned=""
    cleaned="$(clean_dragged_path "$TTY_CHOICE")"
    if [ -z "$cleaned" ]; then
      echo "$(t '⚠️  路徑不可為空，請重新輸入。' '⚠️  Path cannot be empty. Please try again.')"
      continue
    fi
    if [ -e "$cleaned" ] && [ ! -d "$cleaned" ]; then
      echo "$(t "⚠️  路徑「${cleaned}」為檔案而非資料夾，請重新輸入資料夾路徑。" "⚠️  '${cleaned}' is a file, not a folder. Please enter a folder path.")"
      continue
    fi
    if [ -d "$cleaned" ]; then
      PICKED_FOLDER="$cleaned"
      return 0
    fi
    echo "$(t "⚠️  資料夾不存在：${cleaned}" "⚠️  Folder does not exist: ${cleaned}")"
    if ! read_tty_choice "$(t '是否立即建立此資料夾？[y/N]: ' 'Create this folder now? [y/N]: ')"; then
      return 1
    fi
    case "$TTY_CHOICE" in
      y|Y)
        if /bin/mkdir -p "$cleaned" 2>/dev/null; then
          echo "$(t "✅ 已建立資料夾：${cleaned}" "✅ Created folder: ${cleaned}")"
          PICKED_FOLDER="$cleaned"
          return 0
        else
          echo "$(t "⚠️  無法建立資料夾「${cleaned}」，請檢查路徑與權限後重試。" "⚠️  Failed to create folder '${cleaned}'. Check path/permissions and try again.")"
        fi
        ;;
    esac
  done
}

# === Mirror Resolution (Primary -> Backup Fallback) ===
PACK_URL=""
resolve_pack_url() {
  if [ -n "${JTMTR_PACK_URL:-}" ]; then
    PACK_URL="$JTMTR_PACK_URL"
    return 0
  fi
  if /usr/bin/curl -fsSI --max-time 6 "${MIRROR_PRIMARY}/pack.toml" >/dev/null 2>&1; then
    PACK_URL="${MIRROR_PRIMARY}/pack.toml"
    return 0
  fi
  if /usr/bin/curl -fsSI --max-time 8 "${MIRROR_BACKUP}/pack.toml" >/dev/null 2>&1; then
    PACK_URL="${MIRROR_BACKUP}/pack.toml"
    echo "$(t 'ℹ️  主網址暫時未能連線，已自動切換至備用網址。' 'ℹ️  Primary URL unreachable; automatically switched to backup URL.')"
    return 0
  fi
  PACK_URL="${MIRROR_PRIMARY}/pack.toml"
}

# === RAM Options & Custom Input ===
compute_ram_options() {
  local rec="$1" max_safe="$2"
  local -a pool=()
  local v
  for v in 3 4 5 6 8 10 12; do
    if [ "$v" -le "$max_safe" ] && [ "$v" -ne "$rec" ]; then
      pool+=("$v")
    fi
  done
  if [ "${#pool[@]}" -eq 0 ]; then
    return 0
  fi
  if [ "${#pool[@]}" -le 3 ]; then
    printf '%s\n' "${pool[@]}"
    return 0
  fi
  local -a scored=()
  local diff
  for v in "${pool[@]}"; do
    diff=$((v - rec))
    [ "$diff" -lt 0 ] && diff=$((-diff))
    scored+=("$(printf '%02d:%02d' "$diff" "$v")")
  done
  printf '%s\n' "${scored[@]}" | /usr/bin/sort | /usr/bin/head -n 3 | /usr/bin/awk -F: '{print int($2)}' | /usr/bin/sort -n
}

parse_custom_ram() {
  local raw="$1" max_safe="$2" upper
  upper="$(printf '%s' "$raw" | /usr/bin/tr '[:lower:]' '[:upper:]' | /usr/bin/tr -d '[:space:]')"
  if [[ "$upper" =~ ^([0-9]+)M$ ]]; then
    local mb="${BASH_REMATCH[1]}"
    local max_mb=$((max_safe * 1024))
    if [ "$mb" -ge 2048 ] && [ "$mb" -le "$max_mb" ]; then
      printf '%sM' "$mb"
      return 0
    fi
    return 1
  elif [[ "$upper" =~ ^([0-9]+)G?$ ]]; then
    local num="${BASH_REMATCH[1]}"
    if [ "$num" -gt 64 ]; then
      local max_mb=$((max_safe * 1024))
      if [ "$num" -ge 2048 ] && [ "$num" -le "$max_mb" ]; then
        printf '%sM' "$num"
        return 0
      fi
      return 1
    fi
    if [ "$num" -ge 2 ] && [ "$num" -le "$max_safe" ]; then
      printf '%sG' "$num"
      return 0
    fi
    return 1
  fi
  return 1
}

SELECTED_RAM=""
prompt_ram_selection() {
  local -a ram_opts=()
  local opt_gb
  while IFS= read -r opt_gb; do
    [ -z "$opt_gb" ] && continue
    ram_opts+=("${opt_gb}G")
  done < <(compute_ram_options "$RECOMMENDED_RAM_GB" "$MAX_SAFE_RAM_GB")

  echo ""
  if [ "$LANG_CODE" = "en" ]; then
    echo "Select Minecraft memory allocation (-Xmx) (safe max: ${MAX_SAFE_RAM_GB}G):"
    echo "  [0] ${RECOMMENDED_RAM} (recommended for your hardware, press Enter)"
  else
    echo "請選擇 Minecraft 記憶體分配 (-Xmx)（安全上限：${MAX_SAFE_RAM_GB}G）："
    echo "  [0] ${RECOMMENDED_RAM}（系統依硬體建議，直接按 Enter 預設）"
  fi
  local ridx=1 i
  for ((i = 0; i < ${#ram_opts[@]}; i++)); do
    echo "  [$ridx] ${ram_opts[$i]}"
    ridx=$((ridx + 1))
  done
  local custom_idx="$ridx"
  if [ "$LANG_CODE" = "en" ]; then
    echo "  [$custom_idx] Custom (e.g. 5, 5G, 4096; range 2G-${MAX_SAFE_RAM_GB}G)"
    echo "  [q] Quit without saving"
  else
    echo "  [$custom_idx] 自訂輸入（支援如 5、5G、4096；範圍 2G–${MAX_SAFE_RAM_GB}G）"
    echo "  [q] 不儲存並離開"
  fi
  echo ""

  if ! is_interactive; then
    echo "$(t "ℹ️  非互動環境，自動採用建議值 ${RECOMMENDED_RAM}。" "ℹ️  Non-interactive mode: using recommended ${RECOMMENDED_RAM}.")"
    SELECTED_RAM="$RECOMMENDED_RAM"
    return 0
  fi

  while true; do
    local p_ram
    if [ "$LANG_CODE" = "en" ]; then
      p_ram="Memory choice [0-${custom_idx}, Enter=${RECOMMENDED_RAM}, q=quit]: "
    else
      p_ram="請輸入記憶體選項 [0-${custom_idx}，Enter 預設 ${RECOMMENDED_RAM}，q 離開]: "
    fi
    if ! read_tty_choice "$p_ram"; then
      SELECTED_RAM="$RECOMMENDED_RAM"
      return 0
    fi
    local raw="$TTY_CHOICE"
    case "$raw" in
      q|Q) return 2 ;;
      ""|0) SELECTED_RAM="$RECOMMENDED_RAM"; return 0 ;;
    esac
    if [[ "$raw" =~ ^[0-9]+$ ]]; then
      if [ "$raw" -ge 1 ] && [ "$raw" -lt "$custom_idx" ]; then
        SELECTED_RAM="${ram_opts[$((raw - 1))]}"
        return 0
      elif [ "$raw" -eq "$custom_idx" ]; then
        while true; do
          local c_prompt
          if [ "$LANG_CODE" = "en" ]; then
            c_prompt="Enter memory size (e.g. 5, 5G, 4096; Enter=${RECOMMENDED_RAM}, q=quit): "
          else
            c_prompt="請輸入記憶體大小（例如 5、5G、4096；Enter 建議 ${RECOMMENDED_RAM}，q 離開）: "
          fi
          if ! read_tty_choice "$c_prompt"; then
            SELECTED_RAM="$RECOMMENDED_RAM"
            return 0
          fi
          case "$TTY_CHOICE" in
            q|Q) return 2 ;;
            "") SELECTED_RAM="$RECOMMENDED_RAM"; return 0 ;;
          esac
          local parsed=""
          if parsed="$(parse_custom_ram "$TTY_CHOICE" "$MAX_SAFE_RAM_GB")"; then
            SELECTED_RAM="$parsed"
            return 0
          else
            echo "$(t "⚠️  數值「${TTY_CHOICE}」無效或超出安全範圍（須介乎 2G–${MAX_SAFE_RAM_GB}G），請重新輸入。" "⚠️  Invalid value '${TTY_CHOICE}' (must be within 2G-${MAX_SAFE_RAM_GB}G). Please try again.")"
          fi
        done
      fi
    fi
    echo "$(t "⚠️  輸入無效「${raw}」，請輸入 0–${custom_idx} 或 q 離開。" "⚠️  Invalid choice '${raw}'. Enter 0-${custom_idx} or q.")"
  done
}

# === 9 Auto-Configured Launchers + Universal Launcher Discovery (100% JXA) ===
discover_launchers() {
  local app_sup="$HOME/Library/Application Support"
  local prism_dirs="${JTMTR_TEST_PRISM_DIR:-$app_sup/PrismLauncher/instances}"
  local multimc_dirs="${JTMTR_TEST_MULTIMC_DIR:-$app_sup/MultiMC/instances:/Applications/MultiMC.app/Data/instances}"
  local polymc_dirs="${JTMTR_TEST_POLYMC_DIR:-$app_sup/PolyMC/instances}"
  local freesm_dirs="${JTMTR_TEST_FREESM_DIR:-$app_sup/FreesmLauncher/instances}"
  local elyprism_dirs="${JTMTR_TEST_ELYPRISM_DIR:-$app_sup/ElyPrismLauncher/instances}"
  local ultimmc_dirs="${JTMTR_TEST_ULTIMMC_DIR:-$app_sup/UltimMC/instances}"
  local sk_dir="${JTMTR_TEST_SKLAUNCHER_DIR:-}"
  local tl_dir="${JTMTR_TEST_TLAUNCHER_DIR:-}"
  local modrinth_dirs="${JTMTR_TEST_MODRINTH_DIR:-$app_sup/com.modrinth.theseus/profiles:$app_sup/ModrinthApp/profiles}"

  /usr/bin/osascript -l JavaScript - "$MC_DIR" "$LANG_CODE" "$prism_dirs" "$multimc_dirs" "$polymc_dirs" "$freesm_dirs" "$elyprism_dirs" "$ultimmc_dirs" "$sk_dir" "$tl_dir" "$modrinth_dirs" "$HOME" "$app_sup" << 'JXA'
ObjC.import("Foundation");

function run(argv) {
  var fm = $.NSFileManager.defaultManager;
  var mcDir = String(argv[0]);
  var lang = String(argv[1]);
  var prismFamilies = [
    ["prism", "Prism Launcher", String(argv[2])],
    ["multimc", "MultiMC", String(argv[3])],
    ["polymc", "PolyMC", String(argv[4])],
    ["freesm", "Freesm Launcher", String(argv[5])],
    ["elyprism", "ElyPrismLauncher", String(argv[6])],
    ["ultimmc", "UltimMC", String(argv[7])]
  ];
  var skOverride = String(argv[8]);
  var tlOverride = String(argv[9]);
  var modrinthDirs = String(argv[10]);
  var home = String(argv[11]);
  var appSup = String(argv[12]);

  function isDir(p) {
    var isD = Ref();
    var ok = fm.fileExistsAtPathIsDirectory(p, isD);
    return ok && isD[0];
  }
  function isFile(p) {
    var isD = Ref();
    var ok = fm.fileExistsAtPathIsDirectory(p, isD);
    return ok && !isD[0];
  }
  function listDir(p) {
    var arr = fm.contentsOfDirectoryAtPathError(p, null);
    if (!arr) return [];
    var out = [];
    for (var i = 0; i < arr.count; i++) out.push(ObjC.unwrap(arr.objectAtIndex(i)));
    return out;
  }
  function readText(p) {
    var ns = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
    if (!ns) return "";
    var s = ObjC.unwrap(ns);
    return s.replace(/^\uFEFF/, "");
  }
  function countJsonProfiles(p) {
    if (!isFile(p)) return 0;
    try {
      var d = JSON.parse(readText(p));
      if (!d || typeof d.profiles !== "object" || !d.profiles) return 0;
      var keys = Object.keys(d.profiles), c = 0;
      for (var i = 0; i < keys.length; i++) {
        if (d.profiles[keys[i]] && typeof d.profiles[keys[i]] === "object") c++;
      }
      return c;
    } catch (e) { return 0; }
  }
  function countPrism(dirsStr) {
    var parts = dirsStr.split(":").filter(Boolean);
    var total = 0, active = [];
    for (var i = 0; i < parts.length; i++) {
      var root = parts[i];
      if (!isDir(root)) continue;
      var entries = listDir(root), here = 0;
      for (var j = 0; j < entries.length; j++) {
        if (isFile(root + "/" + entries[j] + "/instance.cfg")) here++;
      }
      if (here > 0 || isFile(root + "/instgroups.json")) {
        active.push(root);
        total += here;
      }
    }
    return [total, active.join(":")];
  }

  var rows = [];
  var offProf = mcDir + "/launcher_profiles.json";
  if (isFile(offProf) || isDir(mcDir + "/versions")) {
    var lbl = (lang === "en") ? "Official Minecraft Launcher" : "官方 Minecraft 啟動器";
    rows.push(["official", lbl, "auto", "1", offProf, String(countJsonProfiles(offProf))]);
  }

  for (var i = 0; i < prismFamilies.length; i++) {
    var pf = prismFamilies[i];
    var res = countPrism(pf[2]);
    if (res[1]) {
      rows.push([pf[0], pf[1], "auto", "0", res[1], String(res[0])]);
    }
  }

  // SKlauncher
  var skProf = "";
  var skMarkers = skOverride ? [skOverride] : [mcDir + "/sklauncher", home + "/.sklauncher", appSup + "/sklauncher"];
  for (var i = 0; i < skMarkers.length; i++) {
    var mk = skMarkers[i];
    if (isDir(mk) || isFile(mk)) {
      var cand = isDir(mk) ? (mk + "/launcher_profiles.json") : mk;
      if (isFile(cand)) skProf = cand;
      else if (isFile(offProf)) skProf = offProf;
      else skProf = offProf;
      break;
    }
  }
  if (skProf) {
    var sharedNote = (skProf === offProf) ? ((lang === "en") ? " (shared minecraft)" : "（共用 minecraft 目錄）") : "";
    rows.push(["sklauncher", "SKlauncher" + sharedNote, "auto", "1", skProf, String(countJsonProfiles(skProf))]);
  }

  // TLauncher
  var tlProf = "";
  if (tlOverride) {
    var tc = isDir(tlOverride) ? (tlOverride + "/TlauncherProfiles.json") : tlOverride;
    if (isFile(tc)) tlProf = tc;
  } else if (isFile(mcDir + "/TlauncherProfiles.json")) {
    tlProf = mcDir + "/TlauncherProfiles.json";
  }
  if (tlProf) {
    rows.push(["tlauncher", "TLauncher", "auto", "0", tlProf, String(countJsonProfiles(tlProf))]);
  }

  // Universal launchers
  var mrParts = modrinthDirs.split(":").filter(Boolean), mrCnt = 0, mrActive = [];
  for (var i = 0; i < mrParts.length; i++) {
    if (!isDir(mrParts[i])) continue;
    var subs = listDir(mrParts[i]).filter(function(x) { return isDir(mrParts[i] + "/" + x); });
    if (subs.length > 0) { mrActive.push(mrParts[i]); mrCnt += subs.length; }
  }
  if (mrActive.length > 0) {
    rows.push(["modrinth", "Modrinth App", "universal", "0", mrActive.join(":"), String(mrCnt)]);
  }

  var extras = [
    ["atlauncher", "ATLauncher", appSup + "/atlauncher/instances"],
    ["gdlauncher", "GDLauncher", appSup + "/gdlauncher_next/instances"],
    ["xmcl", "XMCL", appSup + "/xmcl/instances"],
    ["pollymc", "PollyMC", appSup + "/PollyMC/instances"],
    ["fjord", "Fjord Launcher", appSup + "/FjordLauncher/instances"]
  ];
  for (var i = 0; i < extras.length; i++) {
    var er = extras[i][2];
    if (!isDir(er)) continue;
    var subs = listDir(er).filter(function(x) { return isDir(er + "/" + x); });
    if (subs.length > 0) rows.push([extras[i][0], extras[i][1], "universal", "0", er, String(subs.length)]);
  }

  return rows.map(function(r) { return r.join("\t"); }).join("\n");
}
JXA
}

# Scan profiles/instances for chosen launcher (100% JXA)
scan_launcher_profiles() {
  local lid="$1" cfg_path="$2"
  /usr/bin/osascript -l JavaScript - "$lid" "$cfg_path" "$MC_DIR" "$LANG_CODE" << 'JXA'
ObjC.import("Foundation");

function run(argv) {
  var fm = $.NSFileManager.defaultManager;
  var lid = String(argv[0]);
  var cfgPath = String(argv[1]);
  var lang = String(argv[3]);

  function isDir(p) { var d = Ref(); return fm.fileExistsAtPathIsDirectory(p, d) && d[0]; }
  function isFile(p) { var d = Ref(); return fm.fileExistsAtPathIsDirectory(p, d) && !d[0]; }
  function listDir(p) {
    var arr = fm.contentsOfDirectoryAtPathError(p, null);
    if (!arr) return [];
    var out = [];
    for (var i = 0; i < arr.count; i++) out.push(ObjC.unwrap(arr.objectAtIndex(i)));
    out.sort();
    return out;
  }
  function readText(p) {
    var ns = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
    if (!ns) return "";
    return ObjC.unwrap(ns).replace(/^\uFEFF/, "");
  }
  function clean(s) {
    return String(s || "").replace(/[\t\r\n]/g, " ").trim();
  }
  function dirname(p) {
    return ObjC.unwrap($(p).stringByDeletingLastPathComponent);
  }
  function relevance(txt) {
    var lc = txt.toLowerCase(), sc = 0;
    if (lc.indexOf("justintse257mtr") !== -1) sc += 100;
    if (lc.indexOf("mtr") !== -1) sc += 40;
    if (lc.indexOf("1.19.4") !== -1) sc += 30;
    if (lc.indexOf("fabric") !== -1) sc += 20;
    return sc;
  }

  var items = [];
  var unsetLabel = (lang === "en") ? "Unset" : "未設定";

  if (lid === "official" || lid === "sklauncher" || lid === "tlauncher") {
    if (isFile(cfgPath)) {
      try {
        var data = JSON.parse(readText(cfgPath));
        var profs = (data && typeof data.profiles === "object") ? data.profiles : {};
        var keys = Object.keys(profs);
        for (var i = 0; i < keys.length; i++) {
          var k = keys[i], v = profs[k];
          if (!v || typeof v !== "object") continue;
          var name = clean(v.name || k);
          var ver = clean(v.lastVersionId || unsetLabel);
          var gdir = clean(v.gameDir || "") || dirname(cfgPath);
          var sc = relevance(k + " " + name + " " + ver + " " + gdir);
          items.push([-sc, name.toLowerCase(), lid, clean(k), name, ver, gdir, ""]);
        }
      } catch (e) {}
    }
  } else if (["prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc"].indexOf(lid) !== -1) {
    var roots = cfgPath.split(":").filter(Boolean);
    for (var r = 0; r < roots.length; r++) {
      var root = roots[r];
      if (!isDir(root)) continue;
      var groupMap = {};
      var gf = root + "/instgroups.json";
      if (isFile(gf)) {
        try {
          var gd = JSON.parse(readText(gf));
          var groups = (gd && typeof gd.groups === "object") ? gd.groups : {};
          var gkeys = Object.keys(groups);
          for (var g = 0; g < gkeys.length; g++) {
            var gv = groups[gkeys[g]];
            if (gv && Array.isArray(gv.instances)) {
              for (var m = 0; m < gv.instances.length; m++) {
                groupMap[String(gv.instances[m])] = clean(gkeys[g]);
              }
            }
          }
        } catch (e) {}
      }
      var entries = listDir(root);
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        var instRoot = root + "/" + entry;
        var icfg = instRoot + "/instance.cfg";
        if (!isFile(icfg)) continue;
        var name = entry;
        var lines = readText(icfg).split(/\r?\n/);
        for (var l = 0; l < lines.length; l++) {
          if (lines[l].indexOf("name=") === 0) {
            name = clean(lines[l].slice(5)) || entry;
            break;
          }
        }
        var mcVer = "", fabVer = "";
        var mmc = instRoot + "/mmc-pack.json";
        if (isFile(mmc)) {
          try {
            var md = JSON.parse(readText(mmc));
            var comps = Array.isArray(md.components) ? md.components : [];
            for (var c = 0; c < comps.length; c++) {
              if (comps[c].uid === "net.minecraft") mcVer = clean(comps[c].version);
              else if (comps[c].uid === "net.fabricmc.fabric-loader") fabVer = clean(comps[c].version);
            }
          } catch (e) {}
        }
        var verLabel = mcVer ? ("MC " + mcVer) : ((lang === "en") ? "Unknown version" : "未知版本");
        if (fabVer) verLabel += " / Fabric " + fabVer;
        var grp = groupMap[entry] || "";
        var dotMc = instRoot + "/.minecraft";
        var plainMc = instRoot + "/minecraft";
        var gdir = (isDir(plainMc) && !isDir(dotMc)) ? plainMc : dotMc;
        var sc = relevance(entry + " " + name + " " + grp + " " + verLabel);
        items.push([-sc, name.toLowerCase(), lid, clean(instRoot), name, verLabel, clean(gdir), grp]);
      }
    }
  } else {
    var uroots = cfgPath.split(":").filter(Boolean);
    for (var r = 0; r < uroots.length; r++) {
      var root = uroots[r];
      if (!isDir(root)) continue;
      var entries = listDir(root);
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i], instRoot = root + "/" + entry;
        if (!isDir(instRoot)) continue;
        var dotMc = instRoot + "/.minecraft", plainMc = instRoot + "/minecraft";
        var gdir = isDir(dotMc) ? dotMc : (isDir(plainMc) ? plainMc : instRoot);
        var sc = relevance(entry + " " + gdir);
        items.push([-sc, entry.toLowerCase(), "universal", clean(instRoot), clean(entry), lid, clean(gdir), ""]);
      }
    }
  }

  items.sort(function(a, b) {
    if (a[0] !== b[0]) return a[0] - b[0];
    if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
    return a[3] < b[3] ? -1 : (a[3] > b[3] ? 1 : 0);
  });

  return items.map(function(x) {
    return [x[2], x[3], x[4], x[5], x[6], x[7]].join("\t");
  }).join("\n");
}
JXA
}

# === Two-Page Navigation with [b] Back ===
SEL_LAUNCHER_ID="official"
SEL_LAUNCHER_NAME=""
SEL_MODE="auto"
SEL_CFG_PATH="$MC_DIR/launcher_profiles.json"
SEL_KIND="standalone"
SEL_KEY="JustinTse257MTR"
SEL_NAME="JustinTse257MTR"
SEL_DIR="$INST_DIR"

prompt_two_page_selection() {
  local -a L_IDS=() L_NAMES=() L_MODES=() L_CAN_CREATE=() L_CFGS=() L_COUNTS=()
  local raw_launchers=""
  raw_launchers="$(discover_launchers)"
  if [ -n "$raw_launchers" ]; then
    while IFS=$'\t' read -r lid lname lmode lcc lcfg lcnt; do
      [ -z "$lid" ] && continue
      L_IDS+=("$lid")
      L_NAMES+=("$lname")
      L_MODES+=("$lmode")
      L_CAN_CREATE+=("$lcc")
      L_CFGS+=("$lcfg")
      L_COUNTS+=("$lcnt")
    done <<< "$raw_launchers"
  fi

  local l_total="${#L_IDS[@]}"

  while true; do
    echo ""
    if [ "$l_total" -gt 0 ]; then
      echo "$(t '=== 第 1 頁：選擇目標啟動器 ===' '=== Page 1: Select Launcher ===')"
      local i
      for ((i = 0; i < l_total; i++)); do
        local mode_tag=""
        if [ "${L_MODES[$i]}" = "auto" ]; then
          mode_tag="$(t '[自動設定]' '[Auto]')"
        else
          mode_tag="$(t '[通用安全模式]' '[Universal Safe Mode]')"
        fi
        if [ "$LANG_CODE" = "en" ]; then
          echo "  [$((i + 1))] ${L_NAMES[$i]} ${mode_tag} (${L_COUNTS[$i]} profiles)"
        else
          echo "  [$((i + 1))] ${L_NAMES[$i]} ${mode_tag}（${L_COUNTS[$i]} 個設定檔）"
        fi
      done
    else
      echo "$(t '=== 第 1 頁：未偵測到已知啟動器 ===' '=== Page 1: No Known Launchers Detected ===')"
      echo "  [0] $(t '建立獨立整合包資料夾 (JustinTse257MTR)' 'Create standalone modpack folder (JustinTse257MTR)')"
    fi
    echo "  [m] $(t '手動輸入或拖入遊戲資料夾（支援所有其他啟動器）' 'Manually enter or drag a game folder (all other launchers)')"
    local has_dlg=0
    if has_native_folder_dialog; then
      has_dlg=1
      echo "  [f] $(t '開啟系統視窗選擇遊戲資料夾' 'Browse for a game folder (native dialog)')"
    fi
    echo "  [q] $(t '不儲存並離開' 'Quit without saving')"
    echo ""

    local chosen_idx=-1
    if ! is_interactive; then
      if [ "$l_total" -gt 0 ]; then
        chosen_idx=0
        echo "$(t "ℹ️  非互動環境，自動選擇 [${L_NAMES[0]}]。" "ℹ️  Non-interactive mode: auto-selected [${L_NAMES[0]}].")"
      else
        SEL_LAUNCHER_ID="standalone"
        SEL_LAUNCHER_NAME="Standalone"
        SEL_MODE="universal"
        SEL_CFG_PATH=""
        SEL_KIND="standalone"
        SEL_KEY="JustinTse257MTR"
        SEL_NAME="JustinTse257MTR"
        SEL_DIR="$INST_DIR"
        return 0
      fi
    else
      local p1_prompt=""
      if [ "$l_total" -gt 0 ]; then
        if [ "$has_dlg" -eq 1 ]; then
          p1_prompt="$(t "請選擇啟動器 [1-${l_total}，Enter 預設 1，m 手動，f 視窗，q 離開]: " "Select launcher [1-${l_total}, Enter=1, m=manual, f=browse, q=quit]: ")"
        else
          p1_prompt="$(t "請選擇啟動器 [1-${l_total}，Enter 預設 1，m 手動，q 離開]: " "Select launcher [1-${l_total}, Enter=1, m=manual, q=quit]: ")"
        fi
      else
        if [ "$has_dlg" -eq 1 ]; then
          p1_prompt="$(t '請輸入選項 [0 獨立資料夾，Enter 預設 0，m 手動，f 視窗，q 離開]: ' 'Choice [0=standalone, Enter=0, m=manual, f=browse, q=quit]: ')"
        else
          p1_prompt="$(t '請輸入選項 [0 獨立資料夾，Enter 預設 0，m 手動，q 離開]: ' 'Choice [0=standalone, Enter=0, m=manual, q=quit]: ')"
        fi
      fi
      if ! read_tty_choice "$p1_prompt"; then
        chosen_idx=0
      else
        case "$TTY_CHOICE" in
          q|Q) return 2 ;;
          f|F)
            if [ "$has_dlg" -eq 1 ]; then
              local fdir=""
              if fdir="$(open_native_folder_dialog)" && [ -n "$fdir" ]; then
                SEL_LAUNCHER_ID="manual"
                SEL_LAUNCHER_NAME="$(t '手動資料夾' 'Manual Folder')"
                SEL_MODE="universal"
                SEL_CFG_PATH=""
                SEL_KIND="manual"
                SEL_KEY="manual"
                SEL_NAME="$(/usr/bin/basename "$fdir")"
                SEL_DIR="$fdir"
                return 0
              fi
              continue
            fi
            echo "$(t "⚠️  輸入無效「${TTY_CHOICE}」。" "⚠️  Invalid choice '${TTY_CHOICE}'.")"
            continue
            ;;
          m|M)
            local mrc=0
            pick_folder_interactive || mrc=$?
            if [ "$mrc" -eq 2 ]; then return 2; fi
            if [ "$mrc" -ne 0 ] || [ -z "$PICKED_FOLDER" ]; then continue; fi
            SEL_LAUNCHER_ID="manual"
            SEL_LAUNCHER_NAME="$(t '手動資料夾' 'Manual Folder')"
            SEL_MODE="universal"
            SEL_CFG_PATH=""
            SEL_KIND="manual"
            SEL_KEY="manual"
            SEL_NAME="$(/usr/bin/basename "$PICKED_FOLDER")"
            SEL_DIR="$PICKED_FOLDER"
            return 0
            ;;
          ""|0)
            if [ "$l_total" -eq 0 ]; then
              SEL_LAUNCHER_ID="standalone"
              SEL_LAUNCHER_NAME="Standalone"
              SEL_MODE="universal"
              SEL_CFG_PATH=""
              SEL_KIND="standalone"
              SEL_KEY="JustinTse257MTR"
              SEL_NAME="JustinTse257MTR"
              SEL_DIR="$INST_DIR"
              return 0
            elif [ -z "$TTY_CHOICE" ]; then
              chosen_idx=0
            else
              echo "$(t "⚠️  輸入無效「${TTY_CHOICE}」。" "⚠️  Invalid choice '${TTY_CHOICE}'.")"
              continue
            fi
            ;;
          *)
            if [[ "$TTY_CHOICE" =~ ^[0-9]+$ ]] && [ "$TTY_CHOICE" -ge 1 ] && [ "$TTY_CHOICE" -le "$l_total" ]; then
              chosen_idx=$((TTY_CHOICE - 1))
            else
              echo "$(t "⚠️  輸入無效「${TTY_CHOICE}」。" "⚠️  Invalid choice '${TTY_CHOICE}'.")"
              continue
            fi
            ;;
        esac
      fi
    fi

    # --- Page 2 ---
    local lid="${L_IDS[$chosen_idx]}"
    local lname="${L_NAMES[$chosen_idx]}"
    local lmode="${L_MODES[$chosen_idx]}"
    local lcc="${L_CAN_CREATE[$chosen_idx]}"
    local lcfg="${L_CFGS[$chosen_idx]}"

    local -a P_KINDS=() P_KEYS=() P_NAMES=() P_VERS=() P_DIRS=() P_GROUPS=()
    local raw_profs=""
    raw_profs="$(scan_launcher_profiles "$lid" "$lcfg")"
    if [ -n "$raw_profs" ]; then
      while IFS=$'\t' read -r pk pkey pname pver pdir pgrp; do
        [ -z "$pk" ] && continue
        P_KINDS+=("$pk")
        P_KEYS+=("$pkey")
        P_NAMES+=("$pname")
        P_VERS+=("$pver")
        P_DIRS+=("$pdir")
        P_GROUPS+=("$pgrp")
      done <<< "$raw_profs"
    fi

    local p_total="${#P_KEYS[@]}"
    local show_all=0 filter_kw=""
    local back_to_p1=0

    while true; do
      local -a visible_idx=()
      local pi
      for ((pi = 0; pi < p_total; pi++)); do
        if [ -n "$filter_kw" ]; then
          local hay kw_lc
          hay="$(printf '%s %s %s' "${P_NAMES[$pi]}" "${P_GROUPS[$pi]}" "${P_VERS[$pi]}" | /usr/bin/tr '[:upper:]' '[:lower:]')"
          kw_lc="$(printf '%s' "$filter_kw" | /usr/bin/tr '[:upper:]' '[:lower:]')"
          [[ "$hay" != *"$kw_lc"* ]] && continue
        fi
        visible_idx+=("$pi")
      done

      local vis_total="${#visible_idx[@]}"
      local limit="$vis_total"
      if [ "$show_all" -eq 0 ] && [ "$vis_total" -gt 8 ]; then
        limit=8
      fi

      echo ""
      if [ "$LANG_CODE" = "en" ]; then
        echo "=== Page 2: ${lname} Profiles ==="
      else
        echo "=== 第 2 頁：${lname} 設定檔 ==="
      fi
      if [ -n "$filter_kw" ]; then
        echo "$(t "已篩選「${filter_kw}」（符合 ${vis_total} / ${p_total}）" "Filtered by '${filter_kw}' (${vis_total} / ${p_total})")"
      fi
      if [ "$lcc" = "1" ]; then
        echo "  [0] $(t '建立全新獨立設定檔 JustinTse257MTR（推薦，直接按 Enter 預設）' 'Create new isolated profile JustinTse257MTR (recommended, press Enter)')"
      fi
      local dnum=1
      for ((pi = 0; pi < limit; pi++)); do
        local orig="${visible_idx[$pi]}"
        local g_tag=""
        if [ -n "${P_GROUPS[$orig]}" ]; then
          g_tag="[${P_GROUPS[$orig]}] "
        fi
        echo "  [$dnum] ${g_tag}${P_NAMES[$orig]} (${P_VERS[$orig]})"
        dnum=$((dnum + 1))
      done
      if [ "$p_total" -eq 0 ] && [ "$lcc" != "1" ]; then
        echo "  $(t '（此啟動器尚未有現成實例，請先在啟動器建立 MC 1.19.4 + Fabric 實例，或按 b 返回）' '(No existing instances found. Create an MC 1.19.4 + Fabric instance first, or press b to go back.)')"
      fi
      if [ "$limit" -lt "$vis_total" ]; then
        echo "  --- $(t "其餘 $((vis_total - limit)) 個已折疊" "$((vis_total - limit)) more collapsed") ---"
        echo "  [a] $(t "顯示全部 ${vis_total} 個" "Show all ${vis_total}")"
      fi
      if [ "$p_total" -gt 1 ]; then
        echo "  [s] $(t '輸入關鍵字篩選' 'Filter by keyword')"
      fi
      echo "  [b] $(t '返回上一頁（重選啟動器）' 'Back to Page 1 (choose another launcher)')"
      echo "  [q] $(t '不儲存並離開' 'Quit without saving')"
      echo ""

      if ! is_interactive; then
        SEL_LAUNCHER_ID="$lid"
        SEL_LAUNCHER_NAME="$lname"
        SEL_MODE="$lmode"
        SEL_CFG_PATH="$lcfg"
        if [ "$lcc" = "1" ]; then
          SEL_KIND="standalone"
          SEL_KEY="JustinTse257MTR"
          SEL_NAME="JustinTse257MTR"
          SEL_DIR="$INST_DIR"
        elif [ "$vis_total" -gt 0 ]; then
          local orig0="${visible_idx[0]}"
          SEL_KIND="${P_KINDS[$orig0]}"
          SEL_KEY="${P_KEYS[$orig0]}"
          SEL_NAME="${P_NAMES[$orig0]}"
          SEL_DIR="${P_DIRS[$orig0]}"
        else
          SEL_KIND="standalone"
          SEL_KEY="JustinTse257MTR"
          SEL_NAME="JustinTse257MTR"
          SEL_DIR="$INST_DIR"
        fi
        return 0
      fi

      local p2_prompt=""
      if [ "$lcc" = "1" ]; then
        p2_prompt="$(t "請選擇設定檔 [0-${limit}，Enter 預設 0，b 返回，q 離開]: " "Select profile [0-${limit}, Enter=0, b=back, q=quit]: ")"
      elif [ "$limit" -gt 0 ]; then
        p2_prompt="$(t "請選擇設定檔 [1-${limit}，b 返回，q 離開]: " "Select profile [1-${limit}, b=back, q=quit]: ")"
      else
        p2_prompt="$(t '請輸入 [b 返回，q 離開]: ' 'Enter [b=back, q=quit]: ')"
      fi

      if ! read_tty_choice "$p2_prompt"; then
        return 2
      fi
      local c2="$TTY_CHOICE"
      case "$c2" in
        q|Q) return 2 ;;
        b|B) back_to_p1=1; break ;;
        a|A) show_all=1; continue ;;
        s|S)
          if ! read_tty_choice "$(t '請輸入篩選關鍵字（留空清除，q 離開）：' 'Filter keyword (empty to clear, q to quit): ')"; then
            continue
          fi
          case "$TTY_CHOICE" in
            q|Q) return 2 ;;
            *) filter_kw="$TTY_CHOICE"; show_all=0; continue ;;
          esac
          ;;
        ""|0)
          if [ "$lcc" = "1" ]; then
            echo "$(t '  ℹ️  僅更改啟動器顯示名稱，檔案仍存放於 instances/JustinTse257MTR（啟動器內按資料夾圖示即可直達）' '  ℹ️  Only changes the display name in your launcher; files stay in instances/JustinTse257MTR (click the folder icon in your launcher to open it).')"
            local raw_name=""
            if read_tty_choice "$(t '自訂設定檔顯示名稱（選填，直接按 Enter 預設 JustinTse257MTR，上限 40 字）: ' 'Custom profile display name (optional, press Enter for JustinTse257MTR, max 40 chars): ')"; then
              raw_name="$TTY_CHOICE"
            fi
            sanitize_profile_display_name "$raw_name"
            if [ "$SANITIZED_PROFILE_TRUNCATED" -eq 1 ]; then
              echo "$(t "ℹ️  顯示名稱超過 40 字，已自動截斷為：${SANITIZED_PROFILE_NAME}" "ℹ️  Display name exceeded 40 characters and was truncated to: ${SANITIZED_PROFILE_NAME}")"
            fi
            SEL_LAUNCHER_ID="$lid"
            SEL_LAUNCHER_NAME="$lname"
            SEL_MODE="$lmode"
            SEL_CFG_PATH="$lcfg"
            SEL_KIND="standalone"
            SEL_KEY="JustinTse257MTR"
            SEL_NAME="$SANITIZED_PROFILE_NAME"
            SEL_DIR="$INST_DIR"
            return 0
          fi
          ;;
      esac

      if [[ "$c2" =~ ^[0-9]+$ ]] && [ "$c2" -ge 1 ] && [ "$c2" -le "$limit" ]; then
        local orig="${visible_idx[$((c2 - 1))]}"
        SEL_LAUNCHER_ID="$lid"
        SEL_LAUNCHER_NAME="$lname"
        SEL_MODE="$lmode"
        SEL_CFG_PATH="$lcfg"
        SEL_KIND="${P_KINDS[$orig]}"
        SEL_KEY="${P_KEYS[$orig]}"
        SEL_NAME="${P_NAMES[$orig]}"
        SEL_DIR="${P_DIRS[$orig]}"
        return 0
      fi
      echo "$(t "⚠️  輸入無效「${c2}」，請重試。" "⚠️  Invalid choice '${c2}'. Please try again.")"
    done

    if [ "$back_to_p1" -eq 1 ]; then
      continue
    fi
  done
}

# === macOS Safe Java Discovery (Launcher bundled JREs first, then java_home; NEVER triggers /usr/bin/java popup) ===
find_java() {
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ] && "$JAVA_HOME/bin/java" -version >/dev/null 2>&1; then
    printf '%s\n' "$JAVA_HOME/bin/java"; return 0
  fi
  local app_sup="$HOME/Library/Application Support"
  local cand search_dir
  for search_dir in \
    "$MC_DIR/runtime" \
    "$app_sup/PrismLauncher/java" \
    "$app_sup/MultiMC/java" \
    "$app_sup/PolyMC/java" \
    "$app_sup/FreesmLauncher/java" \
    "$app_sup/ElyPrismLauncher/java" \
    "$app_sup/UltimMC/java" \
    "$app_sup/com.modrinth.theseus/meta/java_versions" \
    "$app_sup/ModrinthApp/meta/java_versions" \
    "$app_sup/tlauncher/jvms"; do
    if [ -d "$search_dir" ]; then
      while IFS= read -r cand; do
        if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
          printf '%s\n' "$cand"; return 0
        fi
      done < <(/usr/bin/find "$search_dir" -maxdepth 8 \( -type f -o -type l \) -name "java" -path "*/bin/java" 2>/dev/null)
    fi
  done

  local jh=""
  jh="$(/usr/libexec/java_home 2>/dev/null || true)"
  if [ -n "$jh" ] && [ -x "$jh/bin/java" ] && "$jh/bin/java" -version >/dev/null 2>&1; then
    printf '%s\n' "$jh/bin/java"; return 0
  fi

  local sys_java=""
  sys_java="$(command -v java 2>/dev/null || true)"
  if [ -n "$sys_java" ] && [ "$sys_java" != "/usr/bin/java" ] && [ -x "$sys_java" ] && "$sys_java" -version >/dev/null 2>&1; then
    printf '%s\n' "$sys_java"; return 0
  fi

  for search_dir in "/Library/Java/JavaVirtualMachines" "$HOME/Library/Java/JavaVirtualMachines" "/opt/homebrew/opt" "/usr/local/opt"; do
    if [ -d "$search_dir" ]; then
      while IFS= read -r cand; do
        if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
          printf '%s\n' "$cand"; return 0
        fi
      done < <(/usr/bin/find "$search_dir" -maxdepth 6 \( -type f -o -type l \) -name "java" -path "*/bin/java" 2>/dev/null)
    fi
  done
  return 1
}

# === Duplicate Mod ID Scanner (unzip + JXA, zero python3) ===
check_duplicate_mod_ids() {
  local target_dir="$1"
  local mods_dir="$target_dir/mods"
  [ -d "$mods_dir" ] || return 0

  local has_jars=0 jf
  for jf in "$mods_dir"/*.jar; do
    if [ -f "$jf" ]; then has_jars=1; break; fi
  done
  [ "$has_jars" -eq 0 ] && return 0

  local tmp_list
  tmp_list="$(/usr/bin/mktemp)"
  for jf in "$mods_dir"/*.jar; do
    [ -f "$jf" ] || continue
    local raw_mod_json=""
    raw_mod_json="$(/usr/bin/unzip -p "$jf" fabric.mod.json 2>/dev/null || true)"
    [ -z "$raw_mod_json" ] && continue
    local mid=""
    mid="$(/usr/bin/osascript -l JavaScript - "$raw_mod_json" << 'JXA' 2>/dev/null || true
function run(argv) {
  try {
    var d = JSON.parse(String(argv[0] || ""));
    return d && d.id ? String(d.id).trim() : "";
  } catch (e) { return ""; }
}
JXA
)"
    if [ -n "$mid" ] && [ "$mid" != "minecraft" ] && [ "$mid" != "java" ] && [ "$mid" != "fabricloader" ]; then
      printf '%s\t%s\n' "$mid" "$(/usr/bin/basename "$jf")" >> "$tmp_list"
    fi
  done

  local dup_report=""
  dup_report="$(/usr/bin/osascript -l JavaScript - "$target_dir" "$tmp_list" << 'JXA' 2>/dev/null || true
ObjC.import("Foundation");
function run(argv) {
  var fm = $.NSFileManager.defaultManager;
  var targetDir = String(argv[0]);
  var listPath = String(argv[1]);
  function readText(p) {
    var ns = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
    return ns ? ObjC.unwrap(ns).replace(/^\uFEFF/, "") : "";
  }
  var managed = {};
  var stPath = targetDir + "/.unsup-state.json";
  if (fm.fileExistsAtPath(stPath)) {
    try {
      var st = JSON.parse(readText(stPath));
      var pw = (st && typeof st.packwiz === "object") ? st.packwiz : {};
      if (pw && typeof pw.lastState === "object") {
        var ks = Object.keys(pw.lastState);
        for (var i = 0; i < ks.length; i++) managed[ks[i].replace(/\\/g, "/")] = true;
      }
      if (pw && typeof pw.metafileFiles === "object") {
        var mk = Object.keys(pw.metafileFiles);
        for (var i = 0; i < mk.length; i++) managed[String(pw.metafileFiles[mk[i]]).replace(/\\/g, "/")] = true;
      }
    } catch (e) {}
  }
  var idMap = {};
  var lines = readText(listPath).split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    if (!lines[i]) continue;
    var parts = lines[i].split("\t");
    if (parts.length < 2) continue;
    var mid = parts[0], fn = parts[1];
    if (!idMap[mid]) idMap[mid] = [];
    var isPack = managed["mods/" + fn] ? "1" : "0";
    idMap[mid].push(fn + ":" + isPack);
  }
  var out = [];
  var mids = Object.keys(idMap).sort();
  for (var i = 0; i < mids.length; i++) {
    if (idMap[mids[i]].length > 1) out.push(mids[i] + "\t" + idMap[mids[i]].join("|"));
  }
  return out.join("\n");
}
JXA
)"
  rm -f "$tmp_list"
  [ -z "$dup_report" ] && return 0

  echo ""
  echo "$(t '⚠️  在 mods/ 偵測到重複的模組（同一模組 ID 有多個檔案），可能導致遊戲無法啟動：' '⚠️  Duplicate mod IDs detected in mods/, which may prevent Minecraft from starting:')"
  local -a movable_jars=()
  local mid entries_str
  while IFS=$'\t' read -r mid entries_str; do
    [ -z "$mid" ] && continue
    echo "   • ${mid}:"
    local item fn is_p
    local -a e_arr=()
    IFS='|' read -r -a e_arr <<< "$entries_str"
    local has_pack=0
    for item in "${e_arr[@]}"; do
      is_p="${item##*:}"
      [ "$is_p" = "1" ] && has_pack=1
    done
    local idx=0
    for item in "${e_arr[@]}"; do
      fn="${item%:*}"
      is_p="${item##*:}"
      if [ "$is_p" = "1" ]; then
        echo "       - ${fn} $(t '（本整合包）' '(this modpack)')"
      else
        echo "       - ${fn}"
        if [ "$has_pack" -eq 1 ] || [ "$idx" -gt 0 ]; then
          movable_jars+=("$fn")
        fi
      fi
      idx=$((idx + 1))
    done
  done <<< "$dup_report"

  if [ "${#movable_jars[@]}" -gt 0 ] && is_interactive; then
    echo ""
    if read_tty_choice "$(t '是否將上述非整合包的重複 .jar 移至 mods-disabled/ 備份？（預設保留不動）[y/N]: ' 'Move the non-pack duplicate .jar files to mods-disabled/ as backup? (default keeps all files untouched) [y/N]: ')"; then
      case "$TTY_CHOICE" in
        y|Y|yes|YES)
          mkdir -p "$target_dir/mods-disabled"
          local mj
          for mj in "${movable_jars[@]}"; do
            if [ -f "$mods_dir/$mj" ]; then
              mv -f "$mods_dir/$mj" "$target_dir/mods-disabled/$mj"
            fi
          done
          echo "$(t "✅ 已將重複模組備份至：${target_dir}/mods-disabled/" "✅ Moved duplicate mods to backup folder: ${target_dir}/mods-disabled/")"
          ;;
        *)
          echo "$(t 'ℹ️  已保留所有 mods/ 檔案不動，請於開遊戲前手動處理重複模組。' 'ℹ️  Kept all files in mods/ untouched. Please resolve duplicates before launching.')"
          ;;
      esac
    fi
  else
    echo "$(t 'ℹ️  已保留所有 mods/ 檔案不動，請於開遊戲前手動處理上述重複模組。' 'ℹ️  Kept all files in mods/ untouched. Please resolve the duplicates above before launching.')"
  fi
}

# === Lightweight Bootstrap .mrpack Export (built-in /usr/bin/zip) ===
export_bootstrap_mrpack() {
  local target_dir="$1"
  local out_path="$target_dir/JustinTse257MTR-1.19.4-Fabric.mrpack"
  local jar_path="$target_dir/unsup.jar"
  local ini_path="$target_dir/unsup.ini"
  [ -f "$jar_path" ] && [ -f "$ini_path" ] || return 0
  [ -x /usr/bin/zip ] || return 0

  local stage_dir
  stage_dir="$(/usr/bin/mktemp -d)"
  mkdir -p "$stage_dir/overrides"
  cat << EOF > "$stage_dir/modrinth.index.json"
{
  "formatVersion": 1,
  "game": "minecraft",
  "versionId": "$SCRIPT_VERSION",
  "name": "JustinTse257MTR",
  "summary": "Auto-sync bootstrap pack for JustinTse257MTR (MC 1.19.4 + Fabric 0.18.4)",
  "files": [],
  "dependencies": {
    "minecraft": "1.19.4",
    "fabric-loader": "0.18.4"
  }
}
EOF
  cp -f "$jar_path" "$stage_dir/overrides/unsup.jar"
  cp -f "$ini_path" "$stage_dir/overrides/unsup.ini"
  (cd "$stage_dir" && /usr/bin/zip -rq "${out_path}.tmp" modrinth.index.json overrides)
  mv -f "${out_path}.tmp" "$out_path"
  rm -rf "$stage_dir"

  if [ -s "$out_path" ]; then
    echo "$(t "📦 已匯出輕量引導型 .mrpack：${out_path}" "📦 Exported lightweight bootstrap .mrpack: ${out_path}")"
  fi
}

# === Clipboard Opt-in Copy (pbcopy, never overwrites without consent) ===
copy_javaagent_opt_in() {
  local agent_arg="-javaagent:unsup.jar"
  echo ""
  echo "$(t "請在你的啟動器 JVM 參數中加入：${agent_arg}" "Add this to your launcher's JVM arguments: ${agent_arg}")"
  if ! is_interactive; then
    return 0
  fi
  if ! read_tty_choice "$(t "輸入 c 將「${agent_arg}」複製到剪貼簿，或直接按 Enter 略過：" "Type c to copy \"${agent_arg}\" to clipboard, or press Enter to skip: ")"; then
    return 0
  fi
  case "$TTY_CHOICE" in
    c|C)
      if [ -x /usr/bin/pbcopy ] && printf '%s' "$agent_arg" | /usr/bin/pbcopy 2>/dev/null; then
        echo "$(t '✅ 已複製到剪貼簿。' '✅ Copied to clipboard.')"
      else
        echo "$(t "ℹ️  請手動複製：${agent_arg}" "ℹ️  Please copy manually: ${agent_arg}")"
      fi
      ;;
    *) ;;
  esac
}

inherit_user_configs() {
  local target_dir="$1" cfg_file
  for cfg_file in "options.txt" "servers.dat"; do
    if [ -f "$MC_DIR/$cfg_file" ] && [ ! -e "$target_dir/$cfg_file" ]; then
      cp -p "$MC_DIR/$cfg_file" "$target_dir/$cfg_file"
      echo "$(t "✅ 已從原 Minecraft 目錄繼承 ${cfg_file}（按鍵設定／伺服器列表）" "✅ Carried over ${cfg_file} from existing Minecraft directory")"
    fi
  done
}

# === Auto-Write with .bak + Structure Verification + Auto-Fallback (100% JXA) ===
write_auto_launcher_config() {
  local kind="$1" cfg_path="$2" sel_key="$3" inst_dir="$4" fabric_ver="$5" ram_val="$6" profile_name="${7:-JustinTse257MTR}"

  if [ "$kind" = "standalone" ] || [ "$kind" = "official" ] || [ "$kind" = "sklauncher" ] || [ "$kind" = "tlauncher" ]; then
    [ -f "$cfg_path" ] || return 1
    local bak_path="${cfg_path}.bak"
    [ -f "$bak_path" ] && bak_path="${cfg_path}.bak.$(date +%Y%m%d%H%M%S)"
    cp -p "$cfg_path" "$bak_path"
    local tmp_prof="${cfg_path}.tmp.$$"

    local jxa_res=""
    jxa_res="$(/usr/bin/osascript -l JavaScript - "$kind" "$cfg_path" "$tmp_prof" "$sel_key" "$inst_dir" "$fabric_ver" "$ram_val" "$profile_name" << 'JXA' 2>/dev/null || true
ObjC.import("Foundation");

function run(argv) {
  var kind = String(argv[0]);
  var cfgPath = String(argv[1]);
  var tmpPath = String(argv[2]);
  var selKey = String(argv[3]);
  var instDir = String(argv[4]);
  var fabricVer = String(argv[5]);
  var ramVal = String(argv[6]);
  var profName = String(argv[7] || "JustinTse257MTR").trim() || "JustinTse257MTR";

  function readText(p) {
    var ns = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
    if (!ns) throw new Error("read failed");
    return ObjC.unwrap(ns).replace(/^\uFEFF/, "");
  }
  function writeText(p, txt) {
    var ns = $.NSString.alloc.initWithUTF8String(txt);
    var ok = ns.writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null);
    if (!ok) throw new Error("write failed");
  }
  function patchArgs(cur) {
    var s = String(cur || "").trim();
    if (/(?:^|\s)-Xmx\S+/.test(s)) {
      s = s.replace(/(?:^|\s)-Xmx\S+/g, " -Xmx" + ramVal).trim();
    } else {
      s = (s + " -Xmx" + ramVal).trim();
    }
    if (!/(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)/.test(s)) {
      s = ("-javaagent:unsup.jar " + s).trim();
    }
    return s;
  }

  try {
    var data = JSON.parse(readText(cfgPath));
    if (!data || typeof data !== "object" || Array.isArray(data)) return "ERR";
    if (!data.profiles || typeof data.profiles !== "object") {
      if (kind === "standalone") data.profiles = {};
      else return "ERR";
    }
    var verifyKey = selKey;
    if (kind === "standalone") {
      var now = new Date().toISOString();
      var existing = data.profiles["JustinTse257MTR"];
      var created = (existing && existing.created) ? existing.created : now;
      data.profiles["JustinTse257MTR"] = {
        name: profName,
        type: "custom",
        created: created,
        lastUsed: now,
        icon: "Rail",
        lastVersionId: fabricVer,
        gameDir: instDir,
        javaArgs: "-javaagent:unsup.jar -Xmx" + ramVal
      };
      verifyKey = "JustinTse257MTR";
    } else {
      var prof = data.profiles[selKey];
      if (!prof || typeof prof !== "object") return "ERR";
      prof.javaArgs = patchArgs(prof.javaArgs);
    }

    writeText(tmpPath, JSON.stringify(data, null, 2) + "\n");

    // Post-write structural verification
    var check = JSON.parse(readText(tmpPath));
    var vp = check && check.profiles ? check.profiles[verifyKey] : null;
    if (!vp || String(vp.javaArgs || "").indexOf("-javaagent:unsup.jar") === -1) return "ERR";
    return "OK";
  } catch (e) {
    return "ERR";
  }
}
JXA
)"
    if [ "$jxa_res" != "OK" ] || [ ! -s "$tmp_prof" ]; then
      rm -f "$tmp_prof"
      cp -p "$bak_path" "$cfg_path" 2>/dev/null || true
      return 1
    fi
    mv -f "$tmp_prof" "$cfg_path"
    return 0
  fi

  case "$kind" in
    prism|multimc|polymc|freesm|elyprism|ultimmc)
      local icfg="${sel_key}/instance.cfg"
      [ -f "$icfg" ] || return 1
      local bak_cfg="${icfg}.bak"
      [ -f "$bak_cfg" ] && bak_cfg="${icfg}.bak.$(date +%Y%m%d%H%M%S)"
      cp -p "$icfg" "$bak_cfg"
      local tmp_cfg="${icfg}.tmp.$$"

      local jxa_cfg=""
      jxa_cfg="$(/usr/bin/osascript -l JavaScript - "$icfg" "$tmp_cfg" "$ram_val" << 'JXA' 2>/dev/null || true
ObjC.import("Foundation");

function run(argv) {
  var icfg = String(argv[0]);
  var tmpPath = String(argv[1]);
  var ramVal = String(argv[2]);
  function readText(p) {
    var ns = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
    if (!ns) throw new Error("read failed");
    return ObjC.unwrap(ns).replace(/^\uFEFF/, "");
  }
  function writeText(p, txt) {
    var ns = $.NSString.alloc.initWithUTF8String(txt);
    var ok = ns.writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null);
    if (!ok) throw new Error("write failed");
  }
  function patchArgs(cur) {
    var s = String(cur || "").trim();
    if (/(?:^|\s)-Xmx\S+/.test(s)) s = s.replace(/(?:^|\s)-Xmx\S+/g, " -Xmx" + ramVal).trim();
    else s = (s + " -Xmx" + ramVal).trim();
    if (!/(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)/.test(s)) s = ("-javaagent:unsup.jar " + s).trim();
    return s;
  }
  try {
    var lines = readText(icfg).split(/\r?\n/);
    if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    var out = [], hasOv = false, hasJvm = false;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (ln.indexOf("OverrideJavaArgs=") === 0) { out.push("OverrideJavaArgs=true"); hasOv = true; }
      else if (ln.indexOf("JvmArgs=") === 0) { out.push("JvmArgs=" + patchArgs(ln.slice(8))); hasJvm = true; }
      else out.push(ln);
    }
    if (!hasOv) out.push("OverrideJavaArgs=true");
    if (!hasJvm) out.push("JvmArgs=-javaagent:unsup.jar -Xmx" + ramVal);
    writeText(tmpPath, out.join("\n") + "\n");
    var verify = readText(tmpPath);
    if (verify.indexOf("OverrideJavaArgs=true") === -1 || verify.indexOf("-javaagent:unsup.jar") === -1) return "ERR";
    return "OK";
  } catch (e) {
    return "ERR";
  }
}
JXA
)"
      if [ "$jxa_cfg" != "OK" ] || [ ! -s "$tmp_cfg" ]; then
        rm -f "$tmp_cfg"
        cp -p "$bak_cfg" "$icfg" 2>/dev/null || true
        return 1
      fi
      mv -f "$tmp_cfg" "$icfg"
      return 0
      ;;
  esac
  return 1
}

write_command_shortcut() {
  local dest="$1"
  cat << 'CMD_EOF' > "$dest"
#!/bin/bash
exec /bin/bash "$HOME/Library/Application Support/minecraft/instances/JustinTse257MTR/manager.sh"
CMD_EOF
  chmod +x "$dest"
  /usr/bin/xattr -d com.apple.quarantine "$dest" 2>/dev/null || true
}

save_meta_jxa() {
  local meta_path="$1" kind="$2" key="$3" name="$4" tdir="$5" ram="$6" lang="$7" lid="$8" lname="$9" cfg="${10}" shortcut="${11}" mode="${12}" ver="${13}"
  /usr/bin/osascript -l JavaScript - "$meta_path" "$kind" "$key" "$name" "$tdir" "$ram" "$lang" "$lid" "$lname" "$cfg" "$shortcut" "$mode" "$ver" << 'JXA' >/dev/null
ObjC.import("Foundation");
function run(argv) {
  var obj = {
    kind: String(argv[1]),
    key: String(argv[2]),
    name: String(argv[3]),
    targetDir: String(argv[4]),
    ram: String(argv[5]),
    lang: String(argv[6]),
    launcherId: String(argv[7]),
    launcherName: String(argv[8]),
    configPath: String(argv[9]),
    desktopShortcutPath: String(argv[10]),
    mode: String(argv[11]),
    scriptVersion: String(argv[12])
  };
  var ns = $.NSString.alloc.initWithUTF8String(JSON.stringify(obj, null, 2) + "\n");
  ns.writeToFileAtomicallyEncodingError(String(argv[0]), true, $.NSUTF8StringEncoding, null);
  return "OK";
}
JXA
}

DST_REAL=""
install_unsup_core() {
  local target_dir="$1" launcher_id="$2"
  mkdir -p "$INST_DIR"
  resolve_pack_url

  echo ""
  echo "$(t '正在查詢並下載最新自動更新元件...' 'Fetching and verifying latest auto-updater...')"
  local unsup_json=""
  unsup_json="$(/usr/bin/curl -fsSL --max-time 20 -H "User-Agent: JustinTse257MTR-Installer/${SCRIPT_VERSION}" "https://api.modrinth.com/v2/project/unsup/version" || true)"
  if [ -z "$unsup_json" ]; then
    echo "$(t '❌ 無法連線取得自動更新元件資訊，請檢查網路連線後重試。' '❌ Failed to fetch auto-updater metadata. Please check your internet connection.')"
    offer_anonymous_report "download_unsup_meta" "MODRINTH_API_FAILED" "Empty response from Modrinth version API" "$launcher_id"
    exit 1
  fi

  local tmp_unsup_json=""
  tmp_unsup_json="$(/usr/bin/mktemp)"
  printf '%s' "$unsup_json" > "$tmp_unsup_json"
  local unsup_meta=""
  unsup_meta="$(/usr/bin/osascript -l JavaScript - "$tmp_unsup_json" << 'JXA' 2>/dev/null || true
ObjC.import("Foundation");
function run(argv) {
  var ns = $.NSString.stringWithContentsOfFileEncodingError(String(argv[0]), $.NSUTF8StringEncoding, null);
  if (!ns) return "";
  var raw = ObjC.unwrap(ns).replace(/^\uFEFF/, "");
  var out = "";
  try {
    var versions = JSON.parse(raw);
    for (var i = 0; i < versions.length && !out; i++) {
      var files = versions[i].files || [];
      var chosen = null;
      for (var j = 0; j < files.length; j++) {
        if (files[j].primary && /\.jar$/.test(String(files[j].url || ""))) { chosen = files[j]; break; }
      }
      if (!chosen) {
        for (var j = 0; j < files.length; j++) {
          if (/\.jar$/.test(String(files[j].url || ""))) { chosen = files[j]; break; }
        }
      }
      if (chosen) {
        var u = String(chosen.url || "");
        var h = (chosen.hashes && chosen.hashes.sha512) ? String(chosen.hashes.sha512) : "";
        out = u + "\t" + h;
      }
    }
  } catch (e) { out = ""; }
  return out;
}
JXA
)"
  rm -f "$tmp_unsup_json"

  local unsup_url="${unsup_meta%%$'\t'*}"
  local unsup_sha512="${unsup_meta#*$'\t'}"
  [ "$unsup_url" = "$unsup_sha512" ] && unsup_sha512=""

  if [[ "$unsup_url" != https://cdn.modrinth.com/* ]] || [[ ! "$unsup_sha512" =~ ^[0-9a-fA-F]{128}$ ]]; then
    echo "$(t '❌ 自動更新元件來源或雜湊值驗證未通過，已中止安裝以策安全。' '❌ Auto-updater source or SHA-512 metadata check failed. Installation aborted for safety.')"
    offer_anonymous_report "verify_unsup_meta" "UNSUP_META_INVALID" "Invalid download origin or missing sha512" "$launcher_id"
    exit 1
  fi

  local tmp_jar="$INST_DIR/.unsup.jar.tmp.$$"
  if ! /usr/bin/curl -fsSL --max-time 60 -H "User-Agent: JustinTse257MTR-Installer/${SCRIPT_VERSION}" "$unsup_url" -o "$tmp_jar" || [ ! -s "$tmp_jar" ]; then
    rm -f "$tmp_jar"
    echo "$(t '❌ 下載 unsup.jar 失敗，請稍後重試。' '❌ Failed to download unsup.jar. Please try again later.')"
    offer_anonymous_report "download_unsup_jar" "UNSUP_DOWNLOAD_FAILED" "Failed downloading unsup.jar" "$launcher_id"
    exit 1
  fi

  local actual_sha512="" expected_sha512=""
  actual_sha512="$(/usr/bin/shasum -a 512 "$tmp_jar" | /usr/bin/awk '{print tolower($1)}')"
  expected_sha512="$(printf '%s' "$unsup_sha512" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  if [ -z "$actual_sha512" ] || [ "$actual_sha512" != "$expected_sha512" ]; then
    rm -f "$tmp_jar"
    echo "$(t '❌ unsup.jar SHA-512 雜湊值不符，檔案已刪除並中止安裝。' '❌ unsup.jar SHA-512 mismatch. Temp file deleted and installation aborted.')"
    offer_anonymous_report "verify_unsup_sha512" "SHA512_MISMATCH" "Downloaded unsup.jar failed SHA-512 verification" "$launcher_id"
    exit 1
  fi
  mv -f "$tmp_jar" "$INST_DIR/unsup.jar"

  cat << EOF > "$INST_DIR/unsup.ini"
version=1
source_format=packwiz
source=${PACK_URL}
preset=minecraft
behavior=auto
flavor_dialog_geom=${FLAVOR_DIALOG_GEOM}
EOF
  echo "$(t "✅ 已通過安全驗證並寫入自動更新元件（視窗尺寸 ${FLAVOR_DIALOG_GEOM}）" "✅ Verified and installed auto-updater (dialog size ${FLAVOR_DIALOG_GEOM})")"

  mkdir -p "$target_dir"
  local src_real=""
  src_real="$(cd "$INST_DIR" && pwd -P)"
  DST_REAL="$(cd "$target_dir" && pwd -P)"
  if [ "$src_real" != "$DST_REAL" ]; then
    cp -f "$src_real/unsup.jar" "$DST_REAL/unsup.jar"
    cp -f "$src_real/unsup.ini" "$DST_REAL/unsup.ini"
  fi
}

# === Main Flow ===
QUICK_UPDATE_MODE=0
QUICK_UPDATE_LOCATION=""
QUICK_UPDATE_RAM_LABEL=""
QUICK_UPDATE_DST=""
SHORTCUT_PATH=""
TCC_FALLBACK=0
FABRIC_WARN=""
SELECTED_RAM=""

if [ "$UPDATE_MANAGER_ONLY" -ne 1 ]; then
if [ "$VERIFIED_EXISTING_INSTALL" -eq 1 ]; then
  EX_KIND="$(read_meta_field_from_file "$META_FILE" "kind" "")"
  EX_KEY="$(read_meta_field_from_file "$META_FILE" "key" "")"
  EX_NAME="$(read_meta_field_from_file "$META_FILE" "name" "")"
  EX_TARGET_DIR="$(read_meta_field_from_file "$META_FILE" "targetDir" "")"
  EX_RAM="$(read_meta_field_from_file "$META_FILE" "ram" "")"
  EX_LAUNCHER_ID="$(read_meta_field_from_file "$META_FILE" "launcherId" "")"
  EX_LAUNCHER_NAME="$(read_meta_field_from_file "$META_FILE" "launcherName" "")"
  EX_CFG_PATH="$(read_meta_field_from_file "$META_FILE" "configPath" "")"
  EX_SHORTCUT="$(read_meta_field_from_file "$META_FILE" "desktopShortcutPath" "")"
  EX_MODE="$(read_meta_field_from_file "$META_FILE" "mode" "auto")"
  [ -z "$EX_MODE" ] && EX_MODE="auto"

  LIVE_NAME="$(read_live_profile_name "$EX_KIND" "$EX_KEY" "$EX_CFG_PATH")"
  [ -n "$LIVE_NAME" ] && EX_NAME="$LIVE_NAME"
  RESOLVED_LNAME="$(resolve_launcher_display_name "$EX_LAUNCHER_ID" "$EX_KIND" "$EX_LAUNCHER_NAME")"
  EX_LOCATION="$(format_install_location "$EX_KIND" "$EX_NAME" "$EX_TARGET_DIR" "$EX_LAUNCHER_ID" "$RESOLVED_LNAME" "$EX_CFG_PATH")"
  if [ -n "$EX_RAM" ]; then
    EX_RAM_DISP="-Xmx${EX_RAM}"
  else
    EX_RAM_DISP="$(t '依啟動器設定' 'Per launcher settings')"
  fi

  echo ""
  echo "$(t '=== 偵測到已安裝 JustinTse257MTR ===' '=== Existing JustinTse257MTR Installation Detected ===')"
  echo "$(t "目前位置：${EX_LOCATION}" "Current location: ${EX_LOCATION}")"
  echo "$(t "原本路徑：${EX_TARGET_DIR}" "Original path: ${EX_TARGET_DIR}")"
  echo "$(t "記憶體配置：${EX_RAM_DISP}" "Memory allocation: ${EX_RAM_DISP}")"
  echo ""
  echo "  [1] $(t '立即更新此安裝（更新自動更新元件、桌面管理器並同步最新模組與資源包，Enter 預設）' 'Update this installation now (refresh auto-updater, Desktop Manager & sync mods/packs, Enter default)')"
  echo "  [2] $(t '重新安裝或切換至其他啟動器／資料夾' 'Reinstall or switch to another launcher / folder')"
  echo "  [q] $(t '離開' 'Quit')"
  echo ""

  while true; do
    if ! read_tty_choice "$(t '請選擇操作 [1/2/q，Enter 預設 1]: ' 'Choose action [1/2/q, Enter=1]: ')"; then
      echo "$(t 'ℹ️  已安全離開。' 'ℹ️  Exited safely.')"
      exit 0
    fi
    case "$TTY_CHOICE" in
      q|Q)
        echo "$(t 'ℹ️  已安全離開。' 'ℹ️  Exited safely.')"
        exit 0
        ;;
      ""|1)
        QUICK_UPDATE_MODE=1
        break
        ;;
      2)
        break
        ;;
      *)
        echo "$(t "⚠️  輸入無效「${TTY_CHOICE}」，請重試。" "⚠️  Invalid choice '${TTY_CHOICE}'. Please try again.")"
        ;;
    esac
  done

  if [ "$QUICK_UPDATE_MODE" -eq 1 ]; then
    check_running_launchers
    detect_flavor_dialog_geom

    # Re-read launcher profile name read-only in case user renamed it before closing launcher
    LIVE_NAME2="$(read_live_profile_name "$EX_KIND" "$EX_KEY" "$EX_CFG_PATH")"
    [ -n "$LIVE_NAME2" ] && EX_NAME="$LIVE_NAME2"

    install_unsup_core "$EX_TARGET_DIR" "$EX_LAUNCHER_ID"
    check_duplicate_mod_ids "$DST_REAL"
    if [ "$EX_MODE" = "universal" ]; then
      export_bootstrap_mrpack "$DST_REAL"
    fi

    if [ "$LANG_CODE" = "en" ]; then
      SHORTCUT_BASENAME="JustinTse257MTR Manager.command"
    else
      SHORTCUT_BASENAME="JustinTse257MTR 管理器.command"
    fi
    DESKTOP_DIR="$HOME/Desktop"
    if [ -n "$EX_SHORTCUT" ] && [ -f "$EX_SHORTCUT" ]; then
      SHORTCUT_PATH="$EX_SHORTCUT"
      write_command_shortcut "$SHORTCUT_PATH"
    elif [ "${JTMTR_TEST_FORCE_TCC_DENY:-0}" != "1" ] && mkdir -p "$DESKTOP_DIR" 2>/dev/null && ( : > "$DESKTOP_DIR/.jtmtr_write_test.$$" ) 2>/dev/null; then
      rm -f "$DESKTOP_DIR/.jtmtr_write_test.$$" 2>/dev/null || true
      SHORTCUT_PATH="$DESKTOP_DIR/$SHORTCUT_BASENAME"
      write_command_shortcut "$SHORTCUT_PATH"
    else
      TCC_FALLBACK=1
      SHORTCUT_PATH="$HOME/$SHORTCUT_BASENAME"
      write_command_shortcut "$SHORTCUT_PATH"
    fi

    printf '%s\n' "$DST_REAL" > "$STATE_FILE"
    save_meta_jxa "$META_FILE" "$EX_KIND" "$EX_KEY" "$EX_NAME" "$DST_REAL" "$EX_RAM" "$LANG_CODE" "$EX_LAUNCHER_ID" "$RESOLVED_LNAME" "$EX_CFG_PATH" "$SHORTCUT_PATH" "$EX_MODE" "$SCRIPT_VERSION"
    QUICK_UPDATE_LOCATION="$(format_install_location "$EX_KIND" "$EX_NAME" "$DST_REAL" "$EX_LAUNCHER_ID" "$RESOLVED_LNAME" "$EX_CFG_PATH")"
    QUICK_UPDATE_RAM_LABEL="$EX_RAM_DISP"
    QUICK_UPDATE_DST="$DST_REAL"
  fi
fi

if [ "$QUICK_UPDATE_MODE" -ne 1 ]; then
check_running_launchers
detect_hardware_specs
detect_flavor_dialog_geom

echo ""
echo "$(t '=== JustinTse257MTR 安裝程式 (macOS) ===' '=== JustinTse257MTR Installer (macOS) ===')"
echo "  CPU: ${SYS_CPU_NAME}"
echo "  GPU: ${SYS_GPU_NAME} (${SYS_GPU_LABEL})"
if [ "$SYS_RAM_GB" -gt 0 ]; then
  if [ "$LANG_CODE" = "en" ]; then
    echo "  RAM: ${SYS_RAM_GB} GB (Recommended: ${RECOMMENDED_RAM}, Safe max: ${MAX_SAFE_RAM_GB}G)"
  else
    echo "  RAM: ${SYS_RAM_GB} GB（建議分配：${RECOMMENDED_RAM}，安全上限：${MAX_SAFE_RAM_GB}G）"
  fi
else
  echo "  RAM: $(t "未能偵測（建議分配：${RECOMMENDED_RAM}）" "Unable to detect (Recommended: ${RECOMMENDED_RAM})")"
fi
if [ "$LOW_RAM_WARN" -eq 1 ]; then
  echo "$(t "⚠️  提示：偵測到系統記憶體低於 8 GB，遊玩大型地圖時可能較吃力（已建議 ${RECOMMENDED_RAM}）。" "⚠️  Notice: System RAM is below 8 GB; large maps may run slowly (recommended ${RECOMMENDED_RAM}).")"
fi

FABRIC_INFO="$(find_best_fabric "$MC_DIR")"
FOUND_FABRIC_ID="${FABRIC_INFO%%|*}"
FOUND_FABRIC_VER="${FABRIC_INFO#*|}"
FABRIC_VER="$DEFAULT_FABRIC_ID"
FABRIC_WARN=""
if [ -n "$FOUND_FABRIC_ID" ]; then
  FABRIC_VER="$FOUND_FABRIC_ID"
  if [ "$(ver_cmp "$FOUND_FABRIC_VER" "$MIN_FABRIC_VER")" -lt 0 ]; then
    FABRIC_WARN="$(t "偵測到已安裝的 Fabric Loader 版本為 ${FOUND_FABRIC_VER}，低於伺服器要求的 ≥ ${MIN_FABRIC_VER}。" "Detected Fabric Loader ${FOUND_FABRIC_VER}, which is below the required >= ${MIN_FABRIC_VER}.")"
  fi
else
  FABRIC_WARN="$(t "未偵測到 Minecraft 1.19.4 的 Fabric Loader（需要 ≥ ${MIN_FABRIC_VER}）。" "Fabric Loader for Minecraft 1.19.4 (>= ${MIN_FABRIC_VER}) was not detected.")"
fi

# Step 1: Two-page launcher & profile selection
PRC=0
prompt_two_page_selection || PRC=$?
if [ "$PRC" -eq 2 ]; then
  echo "$(t 'ℹ️  已取消安裝，未改動或寫入任何檔案。' 'ℹ️  Installation cancelled. No files were changed.')"
  exit 0
fi

# Step 2: RAM selection
RRC=0
prompt_ram_selection || RRC=$?
if [ "$RRC" -eq 2 ]; then
  echo "$(t 'ℹ️  已取消安裝，未改動或寫入任何檔案。' 'ℹ️  Installation cancelled. No files were changed.')"
  exit 0
fi

# === Confirmed: Resolve Mirror, Download & Verify unsup.jar (Modrinth CDN + SHA-512) ===
install_unsup_core "$SEL_DIR" "$SEL_LAUNCHER_ID"

EFFECTIVE_MODE="$SEL_MODE"
if [ "$SEL_KIND" = "standalone" ]; then
  inherit_user_configs "$INST_DIR"
fi

if [ "$SEL_MODE" = "auto" ]; then
  if [ "$SEL_KIND" = "standalone" ] && [ ! -f "$SEL_CFG_PATH" ]; then
    echo "$(t "ℹ️  未找到既有啟動器設定檔，已配置獨立資料夾：${DST_REAL}" "ℹ️  No existing launcher profile file found; configured standalone folder: ${DST_REAL}")"
    EFFECTIVE_MODE="universal"
  elif write_auto_launcher_config "$SEL_KIND" "$SEL_CFG_PATH" "$SEL_KEY" "$INST_DIR" "$FABRIC_VER" "$SELECTED_RAM" "$SEL_NAME"; then
    if [ "$SEL_KIND" = "standalone" ]; then
      echo "$(t "✅ 已新增／更新獨立設定檔「${SEL_NAME}」（${FABRIC_VER}，-Xmx${SELECTED_RAM}）" "✅ Created/updated isolated profile \"${SEL_NAME}\" (${FABRIC_VER}, -Xmx${SELECTED_RAM})")"
    else
      echo "$(t "✅ 已自動更新 ${SEL_LAUNCHER_NAME} 設定檔「${SEL_NAME}」（-javaagent:unsup.jar -Xmx${SELECTED_RAM}）" "✅ Updated ${SEL_LAUNCHER_NAME} profile '${SEL_NAME}' (-javaagent:unsup.jar -Xmx${SELECTED_RAM})")"
    fi
  else
    EFFECTIVE_MODE="universal"
    echo "$(t '⚠️  自動寫入啟動器設定檔時發生異常，已自動還原備份並切換至通用安全模式。' '⚠️  Automatic launcher config update failed; restored backup and switched to Universal Safe Mode.')"
    offer_anonymous_report "auto_write_launcher" "AUTO_WRITE_FALLBACK" "Auto-write failed and fell back to universal safe mode" "$SEL_LAUNCHER_ID"
  fi
fi

# Always check duplicate mod IDs if target mods/ already contains .jar files
check_duplicate_mod_ids "$DST_REAL"

if [ "$EFFECTIVE_MODE" = "universal" ]; then
  echo ""
  echo "$(t '=== 通用安全模式 ===' '=== Universal Safe Mode ===')"
  JAVA_BIN="$(find_java || true)"
  if [ -n "$JAVA_BIN" ]; then
    echo "$(t '正在為此實例立即同步模組與資源包...' 'Syncing mods and resource packs for this instance now...')"
    if (cd "$DST_REAL" && "$JAVA_BIN" -Djava.awt.headless=true -jar "unsup.jar" client); then
      echo "$(t '✅ 即時同步完成！' '✅ Immediate sync completed!')"
      check_duplicate_mod_ids "$DST_REAL"
    else
      echo "$(t '⚠️  即時同步未完成，可稍後透過桌面管理器重試。' '⚠️  Immediate sync did not finish; you can retry anytime via the Desktop Manager.')"
    fi
  else
    echo "$(t 'ℹ️  目前未找到可用 Java，請安裝 Java 17 後使用桌面管理器同步：https://adoptium.net/' 'ℹ️  No Java runtime found. Install Java 17 and sync via the Desktop Manager: https://adoptium.net/')"
  fi
  export_bootstrap_mrpack "$DST_REAL"
  copy_javaagent_opt_in
else
  if is_interactive; then
    echo ""
    if read_tty_choice "$(t '設定已完成！是否現在立即預先同步模組與資源包？[y/N]: ' 'Setup complete! Pre-sync mods and resource packs right now? [y/N]: ')"; then
      case "$TTY_CHOICE" in
        y|Y|yes|YES)
          JAVA_BIN="$(find_java || true)"
          if [ -n "$JAVA_BIN" ]; then
            if (cd "$DST_REAL" && "$JAVA_BIN" -Djava.awt.headless=true -jar "unsup.jar" client); then
              echo "$(t '✅ 同步完成！' '✅ Sync completed!')"
              check_duplicate_mod_ids "$DST_REAL"
            else
              echo "$(t '⚠️  同步未完成，啟動遊戲或使用桌面管理器時會再次嘗試。' '⚠️  Sync did not complete; it will retry when launching the game or Desktop Manager.')"
            fi
          else
            echo "$(t 'ℹ️  未找到可用 Java，首次啟動遊戲時會自動同步。' 'ℹ️  No Java runtime detected now; mods will sync on next game launch.')"
          fi
          ;;
        *) ;;
      esac
    fi
  fi
fi

# === Desktop Shortcut with Graceful TCC Fallback (~/Desktop -> ~/) ===
if [ "$LANG_CODE" = "en" ]; then
  SHORTCUT_BASENAME="JustinTse257MTR Manager.command"
  OTHER_SHORTCUT_BASENAME="JustinTse257MTR 管理器.command"
else
  SHORTCUT_BASENAME="JustinTse257MTR 管理器.command"
  OTHER_SHORTCUT_BASENAME="JustinTse257MTR Manager.command"
fi

DESKTOP_DIR="$HOME/Desktop"
SHORTCUT_PATH=""
TCC_FALLBACK=0

if [ "${JTMTR_TEST_FORCE_TCC_DENY:-0}" != "1" ] && mkdir -p "$DESKTOP_DIR" 2>/dev/null && ( : > "$DESKTOP_DIR/.jtmtr_write_test.$$" ) 2>/dev/null; then
  rm -f "$DESKTOP_DIR/.jtmtr_write_test.$$" 2>/dev/null || true
  rm -f "$DESKTOP_DIR/$OTHER_SHORTCUT_BASENAME" 2>/dev/null || true
  SHORTCUT_PATH="$DESKTOP_DIR/$SHORTCUT_BASENAME"
  write_command_shortcut "$SHORTCUT_PATH"
else
  TCC_FALLBACK=1
  rm -f "$HOME/$OTHER_SHORTCUT_BASENAME" 2>/dev/null || true
  SHORTCUT_PATH="$HOME/$SHORTCUT_BASENAME"
  write_command_shortcut "$SHORTCUT_PATH"
  echo "$(t "ℹ️  macOS 桌面資料夾存取受限，已改將管理器捷徑建立於家目錄：${SHORTCUT_PATH}" "ℹ️  Desktop folder access restricted by macOS; placed the Manager shortcut in your home folder instead: ${SHORTCUT_PATH}")"
fi

# Save state & metadata (100% JXA)
printf '%s\n' "$DST_REAL" > "$STATE_FILE"
save_meta_jxa "$META_FILE" "$SEL_KIND" "$SEL_KEY" "$SEL_NAME" "$DST_REAL" "$SELECTED_RAM" "$LANG_CODE" "$SEL_LAUNCHER_ID" "$SEL_LAUNCHER_NAME" "$SEL_CFG_PATH" "$SHORTCUT_PATH" "$EFFECTIVE_MODE" "$SCRIPT_VERSION"
fi
fi

# === Write Bilingual macOS Desktop Manager (manager.sh, 100% JXA + Bash 3.2) ===
mkdir -p "$INST_DIR"
TMP_MANAGER_SCRIPT="${MANAGER_SCRIPT}.tmp.$$"
cat << 'MANAGER_EOF' > "$TMP_MANAGER_SCRIPT"
#!/bin/bash
set -u

SCRIPT_VERSION="2027.01.02-1"
MANAGER_VERSION="2027.01.02-1"
MIRROR_PRIMARY="${JTMTR_MIRROR_PRIMARY:-https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw}"
MIRROR_BACKUP="${JTMTR_MIRROR_BACKUP:-https://justintse257mtr-server-web.pages.dev/mirror/raw}"
MC_DIR="$HOME/Library/Application Support/minecraft"
DEFAULT_INST_DIR="$MC_DIR/instances/JustinTse257MTR"
STATE_FILE="$DEFAULT_INST_DIR/last_target.txt"
META_FILE="$DEFAULT_INST_DIR/last_target_meta.json"
MANAGER_SELF="$DEFAULT_INST_DIR/manager.sh"
LOCK_DIR="${TMPDIR:-/tmp}/jtmtr-installer-${UID:-0}.lock.d"
LOCK_HELD=0

LANG_CODE="zh"
t() {
  if [ "$LANG_CODE" = "en" ]; then
    printf '%s' "$2"
  else
    printf '%s' "$1"
  fi
}

read_meta_field() {
  local field="$1" default_val="${2:-}"
  if [ ! -f "$META_FILE" ]; then
    printf '%s' "$default_val"
    return 0
  fi
  /usr/bin/osascript -l JavaScript - "$META_FILE" "$field" "$default_val" << 'JXA' 2>/dev/null || printf '%s' "$default_val"
ObjC.import("Foundation");
function run(argv) {
  var ns = $.NSString.stringWithContentsOfFileEncodingError(String(argv[0]), $.NSUTF8StringEncoding, null);
  if (!ns) return String(argv[2]);
  try {
    var d = JSON.parse(ObjC.unwrap(ns).replace(/^\uFEFF/, ""));
    var v = d[String(argv[1])];
    return (v === undefined || v === null || v === "") ? String(argv[2]) : String(v);
  } catch (e) { return String(argv[2]); }
}
JXA
}

write_meta_field() {
  local field="$1" value="$2"
  mkdir -p "$DEFAULT_INST_DIR"
  /usr/bin/osascript -l JavaScript - "$META_FILE" "$field" "$value" << 'JXA' >/dev/null 2>&1 || true
ObjC.import("Foundation");
function run(argv) {
  var p = String(argv[0]), field = String(argv[1]), val = String(argv[2]);
  var data = {};
  var ns = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
  if (ns) {
    try { data = JSON.parse(ObjC.unwrap(ns).replace(/^\uFEFF/, "")); if (!data || typeof data !== "object") data = {}; } catch (e) { data = {}; }
  }
  data[field] = val;
  var out = $.NSString.alloc.initWithUTF8String(JSON.stringify(data, null, 2) + "\n");
  out.writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null);
  return "OK";
}
JXA
}

load_saved_lang() {
  if [ "${JTMTR_LANG:-}" = "en" ] || [ "${JTMTR_LANG:-}" = "zh" ]; then
    LANG_CODE="$JTMTR_LANG"
    return 0
  fi
  local saved
  saved="$(read_meta_field "lang" "zh")"
  if [ "$saved" = "en" ]; then LANG_CODE="en"; else LANG_CODE="zh"; fi
}

load_saved_lang

# === Single-instance lock (with clean handoff release before calling installer) ===
release_lock() {
  if [ "$LOCK_HELD" -eq 1 ]; then
    rm -rf "$LOCK_DIR" 2>/dev/null || true
    LOCK_HELD=0
  fi
}

acquire_lock() {
  if [ "${JTMTR_SKIP_LOCK:-0}" = "1" ]; then
    return 0
  fi
  if mkdir "$LOCK_DIR" 2>/dev/null; then
    printf '%s\n' "$$" > "$LOCK_DIR/pid"
    LOCK_HELD=1
    trap 'release_lock' EXIT
    return 0
  fi
  local old_pid=""
  [ -f "$LOCK_DIR/pid" ] && IFS= read -r old_pid < "$LOCK_DIR/pid" || true
  if [ -n "$old_pid" ] && kill -0 "$old_pid" 2>/dev/null; then
    echo "$(t '⚠️  偵測到另一個 JustinTse257MTR 安裝或管理視窗正在執行，請先關閉該視窗。' '⚠️  Another JustinTse257MTR installer or manager window is already running.')"
    exit 1
  fi
  rm -rf "$LOCK_DIR" 2>/dev/null || true
  if mkdir "$LOCK_DIR" 2>/dev/null; then
    printf '%s\n' "$$" > "$LOCK_DIR/pid"
    LOCK_HELD=1
    trap 'release_lock' EXIT
    return 0
  fi
}

acquire_lock

toggle_language_and_rename_shortcut() {
  local old_lang="$LANG_CODE"
  local new_lang="en"
  [ "$old_lang" = "en" ] && new_lang="zh"
  LANG_CODE="$new_lang"
  write_meta_field "lang" "$new_lang"

  local saved_shortcut old_base new_base
  saved_shortcut="$(read_meta_field "desktopShortcutPath" "")"
  if [ "$old_lang" = "en" ]; then
    old_base="JustinTse257MTR Manager.command"
    new_base="JustinTse257MTR 管理器.command"
  else
    old_base="JustinTse257MTR 管理器.command"
    new_base="JustinTse257MTR Manager.command"
  fi

  local parent_dir="$HOME/Desktop"
  if [ -n "$saved_shortcut" ]; then
    parent_dir="$(/usr/bin/dirname "$saved_shortcut")"
  fi
  local old_expected="${parent_dir}/${old_base}"
  local new_expected="${parent_dir}/${new_base}"

  # Only rename if shortcut is still at original expected path; silently skip if moved/renamed
  if [ -f "$old_expected" ] && { [ -z "$saved_shortcut" ] || [ "$saved_shortcut" = "$old_expected" ]; }; then
    if mv -f "$old_expected" "$new_expected" 2>/dev/null; then
      chmod +x "$new_expected" 2>/dev/null || true
      /usr/bin/xattr -d com.apple.quarantine "$new_expected" 2>/dev/null || true
      write_meta_field "desktopShortcutPath" "$new_expected"
    fi
  fi
  echo "$(t '✅ 已切換語言至繁體中文。' '✅ Language switched to English.')"
}

detect_running_launchers() {
  if [ -n "${JTMTR_TEST_RUNNING_LAUNCHERS:-}" ]; then
    printf '%s' "$JTMTR_TEST_RUNNING_LAUNCHERS"
    return 0
  fi
  local ps_dump=""
  ps_dump="$(/bin/ps -axo pid=,args= 2>/dev/null | /usr/bin/awk -v self="$$" -v parent="${PPID:-0}" '
    $1 == self || $1 == parent { next }
    {
      exe = tolower($2)
      $1 = ""
      rest = tolower($0)
      base = exe
      sub(/^.*\//, "", base)
      if (base ~ /^(bash|sh|zsh|dash|fish|python|python3|perl|ruby|node|osascript|awk|grep|sed|curl|script|ssh|vim|nvim|nano|less|cat|tee)$/) {
        next
      }
      print rest
    }
  ' || true)"
  [ -z "$ps_dump" ] && return 0

  local -a found=()
  local label pattern
  while IFS='|' read -r label pattern; do
    [ -z "$label" ] && continue
    if printf '%s\n' "$ps_dump" | /usr/bin/grep -Eq "$pattern"; then
      found+=("$label")
    fi
  done << 'EOF'
Official Minecraft Launcher|minecraft\.app|minecraft launcher|minecraft-launcher
Prism Launcher|prismlauncher
Freesm Launcher|freesmlauncher
SKlauncher|sklauncher
MultiMC|multimc
PolyMC|polymc
ElyPrismLauncher|elyprismlauncher
UltimMC|ultimmc
TLauncher|tlauncher
Modrinth App|modrinth app|theseus_gui|com\.modrinth\.theseus
HMCL|hmcl
PCL2-CE|pcl2[-_ ]?ce
PCL2|plain craft launcher|(^|[ /])pcl2([._ -]|$)
BakaXL|bakaxl
ATLauncher|atlauncher
CurseForge App|curseforge|overwolf
GDLauncher|gdlauncher
XMCL|x minecraft launcher|(^|[ /])xmcl([[:space:]]|$)
Legacy Launcher|legacy-launcher|tlegacy|llaunch
Fluent Launcher|fluentlauncher|fluent-launcher
ColorMC|colormc
PollyMC|pollymc
Fjord Launcher|fjordlauncher
FTB App|ftb app|ftbapp
Technic Launcher|techniclauncher|technic launcher
Crystal Launcher|crystal-launcher|crystallauncher
CMCL|(^|[ /])cmcl([[:space:]\.]|$)
Shiginima Launcher|shiginima
EOF

  if [ "${#found[@]}" -gt 0 ]; then
    local joined="" item
    for item in "${found[@]}"; do
      if [ -n "$joined" ]; then joined="${joined}, ${item}"; else joined="$item"; fi
    done
    printf '%s' "$joined"
  fi
}

find_java() {
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ] && "$JAVA_HOME/bin/java" -version >/dev/null 2>&1; then
    printf '%s\n' "$JAVA_HOME/bin/java"; return 0
  fi
  local app_sup="$HOME/Library/Application Support"
  local cand search_dir
  for search_dir in \
    "$MC_DIR/runtime" \
    "$app_sup/PrismLauncher/java" \
    "$app_sup/MultiMC/java" \
    "$app_sup/PolyMC/java" \
    "$app_sup/FreesmLauncher/java" \
    "$app_sup/ElyPrismLauncher/java" \
    "$app_sup/UltimMC/java" \
    "$app_sup/com.modrinth.theseus/meta/java_versions" \
    "$app_sup/ModrinthApp/meta/java_versions" \
    "$app_sup/tlauncher/jvms"; do
    if [ -d "$search_dir" ]; then
      while IFS= read -r cand; do
        if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
          printf '%s\n' "$cand"; return 0
        fi
      done < <(/usr/bin/find "$search_dir" -maxdepth 8 \( -type f -o -type l \) -name "java" -path "*/bin/java" 2>/dev/null)
    fi
  done

  local jh=""
  jh="$(/usr/libexec/java_home 2>/dev/null || true)"
  if [ -n "$jh" ] && [ -x "$jh/bin/java" ] && "$jh/bin/java" -version >/dev/null 2>&1; then
    printf '%s\n' "$jh/bin/java"; return 0
  fi

  local sys_java=""
  sys_java="$(command -v java 2>/dev/null || true)"
  if [ -n "$sys_java" ] && [ "$sys_java" != "/usr/bin/java" ] && [ -x "$sys_java" ] && "$sys_java" -version >/dev/null 2>&1; then
    printf '%s\n' "$sys_java"; return 0
  fi

  for search_dir in "/Library/Java/JavaVirtualMachines" "$HOME/Library/Java/JavaVirtualMachines" "/opt/homebrew/opt" "/usr/local/opt"; do
    if [ -d "$search_dir" ]; then
      while IFS= read -r cand; do
        if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
          printf '%s\n' "$cand"; return 0
        fi
      done < <(/usr/bin/find "$search_dir" -maxdepth 6 \( -type f -o -type l \) -name "java" -path "*/bin/java" 2>/dev/null)
    fi
  done
  return 1
}

is_unsup_ini_source_valid() {
  local ini_path="$1"
  [ -f "$ini_path" ] || return 1
  local last_src=""
  last_src="$(/usr/bin/awk '
    {
      line = $0
      sub(/^\357\273\277/, "", line)
      gsub(/\r/, "", line)
      sub(/^[ \t]+/, "", line)
      sub(/[ \t]+$/, "", line)
      if (line == "" || line ~ /^[#;]/) next
      low = tolower(line)
      if (low ~ /^source[ \t]*=/) {
        val = line
        sub(/^[^=]*=/, "", val)
        sub(/^[ \t]+/, "", val)
        sub(/[ \t]+$/, "", val)
        last = tolower(val)
      }
    }
    END { print last }
  ' "$ini_path" 2>/dev/null || true)"
  [ -n "$last_src" ] || return 1
  case "$last_src" in
    *justintse257/justintse257mtr*|*justintse257mtr-server-web.jt257.is-a.dev*|*justintse257mtr-server-web.pages.dev*)
      return 0
      ;;
  esac
  return 1
}

resolve_launcher_display_name() {
  local lid="$1" kind="$2" saved="$3"
  local id_low="" k_low=""
  id_low="$(printf '%s' "$lid" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  k_low="$(printf '%s' "$kind" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  if [ -n "$saved" ]; then
    if [ "$id_low" = "official" ]; then
      case "$saved" in
        *"MS Store"*)
          t "官方 Minecraft 啟動器（標準 / MS Store）" "Official Minecraft Launcher (Standard / MS Store)"
          ;;
        *)
          t "官方 Minecraft 啟動器" "Official Minecraft Launcher"
          ;;
      esac
      return 0
    fi
    printf '%s' "$saved"
    return 0
  fi
  local lookup="$id_low"
  [ -z "$lookup" ] && lookup="$k_low"
  case "$lookup" in
    official)   t "官方 Minecraft 啟動器" "Official Minecraft Launcher" ;;
    prism)      printf '%s' "Prism Launcher" ;;
    multimc)    printf '%s' "MultiMC" ;;
    polymc)     printf '%s' "PolyMC" ;;
    freesm)     printf '%s' "Freesm Launcher" ;;
    elyprism)   printf '%s' "ElyPrismLauncher" ;;
    ultimmc)    printf '%s' "UltimMC" ;;
    sklauncher) printf '%s' "SKlauncher" ;;
    tlauncher)  printf '%s' "TLauncher" ;;
    modrinth)   printf '%s' "Modrinth App" ;;
    curseforge) printf '%s' "CurseForge App" ;;
    atlauncher) printf '%s' "ATLauncher" ;;
    gdlauncher) printf '%s' "GDLauncher" ;;
    xmcl)       printf '%s' "XMCL" ;;
    pollymc)    printf '%s' "PollyMC" ;;
    fjord)      printf '%s' "Fjord Launcher" ;;
    standalone) t "獨立資料夾" "Standalone folder" ;;
    manual)     t "自選資料夾" "Custom folder" ;;
    *)          printf '%s' "$lookup" ;;
  esac
}

read_live_profile_name() {
  local kind="$1" key="$2" cfg="$3"
  local k_low=""
  k_low="$(printf '%s' "$kind" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  case "$k_low" in
    standalone|official|sklauncher|tlauncher)
      [ -n "$cfg" ] && [ -f "$cfg" ] || return 0
      local pkey="$key"
      [ -z "$pkey" ] && [ "$k_low" = "standalone" ] && pkey="JustinTse257MTR"
      [ -n "$pkey" ] || return 0
      /usr/bin/osascript -l JavaScript - "$cfg" "$pkey" << 'JXA' 2>/dev/null || true
ObjC.import("Foundation");
function run(argv) {
  var ns = $.NSString.stringWithContentsOfFileEncodingError(String(argv[0]), $.NSUTF8StringEncoding, null);
  if (!ns) return "";
  try {
    var d = JSON.parse(ObjC.unwrap(ns).replace(/^\uFEFF/, ""));
    if (d && d.profiles && d.profiles[String(argv[1])] && d.profiles[String(argv[1])].name) {
      return String(d.profiles[String(argv[1])].name).trim();
    }
  } catch (e) {}
  return "";
}
JXA
      ;;
    prism|multimc|polymc|freesm|elyprism|ultimmc)
      [ -n "$key" ] && [ -f "$key/instance.cfg" ] || return 0
      /usr/bin/awk -F'=' '/^name=/{val=$0; sub(/^name=/,"",val); gsub(/\r/,"",val); sub(/^[ \t]+/,"",val); sub(/[ \t]+$/,"",val); if (val != "") { print val; exit }}' "$key/instance.cfg" 2>/dev/null || true
      ;;
  esac
}

format_current_location() {
  local tdir="$1"
  local trimmed_dir="${tdir%/}"
  local folder_name="${trimmed_dir##*/}"
  [ -z "$folder_name" ] && folder_name="$tdir"
  if [ ! -f "$META_FILE" ]; then
    t "自選資料夾（未綁定啟動器）— ${folder_name}" "Custom folder (no launcher bound) — ${folder_name}"
    return 0
  fi
  local kind="" key="" name="" lid="" lname="" cfg="" live_name=""
  kind="$(read_meta_field "kind" "")"
  key="$(read_meta_field "key" "")"
  name="$(read_meta_field "name" "")"
  lid="$(read_meta_field "launcherId" "")"
  lname="$(read_meta_field "launcherName" "")"
  cfg="$(read_meta_field "configPath" "")"
  live_name="$(read_live_profile_name "$kind" "$key" "$cfg")"
  [ -n "$live_name" ] && name="$live_name"

  local k_low="" id_low="" disp_name=""
  k_low="$(printf '%s' "$kind" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  id_low="$(printf '%s' "$lid" | /usr/bin/tr '[:upper:]' '[:lower:]')"
  if [ -n "$name" ]; then
    disp_name="$name"
  elif [ "$k_low" = "standalone" ]; then
    disp_name="JustinTse257MTR"
  else
    disp_name="$folder_name"
  fi

  if [ "$k_low" = "manual" ]; then
    local flabel="$folder_name"
    [ -z "$flabel" ] && flabel="$disp_name"
    t "自選資料夾（未綁定啟動器）— ${flabel}" "Custom folder (no launcher bound) — ${flabel}"
    return 0
  fi
  if [ "$k_low" = "standalone" ]; then
    if [ "$id_low" = "standalone" ] || [ -z "$cfg" ]; then
      t "獨立資料夾 ${disp_name}" "Standalone folder ${disp_name}"
      return 0
    fi
    local ldisp=""
    ldisp="$(resolve_launcher_display_name "$lid" "$kind" "$lname")"
    if [ -z "$ldisp" ]; then
      t "獨立資料夾 ${disp_name}" "Standalone folder ${disp_name}"
      return 0
    fi
    if [ "$disp_name" = "JustinTse257MTR" ]; then
      t "獨立設定檔 JustinTse257MTR（${ldisp}）" "Standalone profile JustinTse257MTR (${ldisp})"
    else
      t "獨立設定檔「${disp_name}」（${ldisp}）" "Standalone profile \"${disp_name}\" (${ldisp})"
    fi
    return 0
  fi
  local ldisp2=""
  ldisp2="$(resolve_launcher_display_name "$lid" "$kind" "$lname")"
  if [ -n "$ldisp2" ]; then
    printf '%s — %s' "$ldisp2" "$disp_name"
  else
    printf '%s' "$disp_name"
  fi
}

get_current_target() {
  local tdir=""
  if [ -f "$META_FILE" ]; then
    tdir="$(read_meta_field "targetDir" "")"
    tdir="${tdir//$'\r'/}"
    tdir="${tdir#"${tdir%%[![:space:]]*}"}"
    tdir="${tdir%"${tdir##*[![:space:]]}"}"
  fi
  if [ -z "$tdir" ] && [ -f "$STATE_FILE" ]; then
    IFS= read -r tdir < "$STATE_FILE" || tdir=""
    tdir="${tdir//$'\r'/}"
  fi
  [ -z "$tdir" ] && tdir="$DEFAULT_INST_DIR"
  printf '%s' "$tdir"
}

is_modpack_installed() {
  local target="$1"
  [ -n "$target" ] || return 1
  [ -f "$target/unsup.jar" ] || return 1
  is_unsup_ini_source_valid "$target/unsup.ini"
}

run_sync() {
  local target="$1"
  local change_flavors="${2:-0}"
  mkdir -p "$target"
  local src_real dst_real
  src_real="$(cd "$DEFAULT_INST_DIR" && pwd -P)"
  dst_real="$(cd "$target" && pwd -P)"
  if [ "$src_real" != "$dst_real" ]; then
    [ -f "$src_real/unsup.jar" ] && cp -f "$src_real/unsup.jar" "$dst_real/unsup.jar"
    [ -f "$src_real/unsup.ini" ] && cp -f "$src_real/unsup.ini" "$dst_real/unsup.ini"
  fi
  local java_bin
  java_bin="$(find_java || true)"
  if [ -z "$java_bin" ]; then
    echo "$(t '❌ 找不到可用的 Java（建議 Java 17）：https://adoptium.net/' '❌ No Java runtime found (Java 17 recommended): https://adoptium.net/')"
    return 1
  fi
  echo "$(t "使用 Java：${java_bin}" "Java: ${java_bin}")"
  echo "$(t "目標目錄：${dst_real}" "Target folder: ${dst_real}")"
  echo ""

  local rc=0
  if [ "$change_flavors" -eq 1 ]; then
    # Keep .unsup-state.json intact so deselected optional mods are cleanly removed
    echo "$(t '正在開啟可選模組設定視窗（保留狀態紀錄以確保取消勾選的模組會乾淨移除）...' 'Opening optional mods dialog (preserving state so unchecked mods are cleanly removed)...')"
    (cd "$dst_real" && "$java_bin" -Dunsup.guiInStandalone=true -Dunsup.packwiz.changeFlavors=true -jar "unsup.jar" client) || rc=$?
  else
    (cd "$dst_real" && "$java_bin" -jar "unsup.jar" client) || rc=$?
  fi
  if [ "$rc" -eq 0 ]; then
    printf '%s\n' "$dst_real" > "$STATE_FILE"
    echo ""
    echo "$(t '✅ 同步完成！' '✅ Sync completed!')"
  else
    echo ""
    echo "$(t '❌ 同步過程發生錯誤，請檢查上方訊息。' '❌ Sync failed. Please review the output above.')"
    return 1
  fi
}

adjust_ram() {
  local mem_bytes mem_gb=0 gpu_raw gpu_type="integrated" max_safe=8 rec_gb=4
  mem_bytes="$(/usr/sbin/sysctl -n hw.memsize 2>/dev/null || echo 0)"
  if [[ "$mem_bytes" =~ ^[0-9]+$ ]] && [ "$mem_bytes" -gt 0 ]; then
    mem_gb=$(( (mem_bytes + 536870912) / 1073741824 ))
  fi
  gpu_raw="$(/usr/sbin/system_profiler SPDisplaysDataType 2>/dev/null | /usr/bin/awk -F': ' '/Chipset Model:/{print $2}' | /usr/bin/tr '[:upper:]' '[:lower:]' || true)"
  if [[ "$gpu_raw" == *"nvidia"* ]] || [[ "$gpu_raw" == *"geforce"* ]] || [[ "$gpu_raw" == *"radeon pro"* ]] || [[ "$gpu_raw" == *"radeon rx"* ]]; then
    gpu_type="dedicated"
    max_safe=$((mem_gb - 2))
  else
    max_safe=$((mem_gb - 3))
  fi
  if [ "$mem_gb" -le 0 ]; then
    max_safe=8; rec_gb=4
  else
    [ "$max_safe" -lt 2 ] && max_safe=2
    [ "$max_safe" -gt 16 ] && max_safe=16
    if [ "$mem_gb" -eq 8 ] && [ "$gpu_type" != "dedicated" ]; then
      rec_gb=3
    else
      rec_gb=$(( (mem_gb * 4 + 5) / 10 ))
      [ "$rec_gb" -lt 3 ] && rec_gb=3
      [ "$rec_gb" -gt 8 ] && rec_gb=8
      [ "$rec_gb" -gt "$max_safe" ] && rec_gb="$max_safe"
    fi
  fi

  echo ""
  echo "$(t "請輸入新的遊戲記憶體大小（Enter 採用建議 ${rec_gb}G；支援如 5、5G、4096；範圍 2G–${max_safe}G；q 取消）：" "Enter new game memory size (Enter=${rec_gb}G; e.g. 5, 5G, 4096; range 2G-${max_safe}G; q=cancel):")"
  local ram_val="" ans=""
  while true; do
    IFS= read -r -p "> " ans || return 0
    ans="${ans//$'\r'/}"
    case "$ans" in
      q|Q) echo "$(t 'ℹ️  已取消，未修改任何設定。' 'ℹ️  Cancelled. No changes made.')"; return 0 ;;
      "") ram_val="${rec_gb}G"; break ;;
    esac
    local up
    up="$(printf '%s' "$ans" | /usr/bin/tr '[:lower:]' '[:upper:]' | /usr/bin/tr -d '[:space:]')"
    if [[ "$up" =~ ^([0-9]+)M$ ]]; then
      local mb="${BASH_REMATCH[1]}"
      if [ "$mb" -ge 2048 ] && [ "$mb" -le $((max_safe * 1024)) ]; then ram_val="${mb}M"; break; fi
    elif [[ "$up" =~ ^([0-9]+)G?$ ]]; then
      local n="${BASH_REMATCH[1]}"
      if [ "$n" -gt 64 ] && [ "$n" -ge 2048 ] && [ "$n" -le $((max_safe * 1024)) ]; then ram_val="${n}M"; break; fi
      if [ "$n" -ge 2 ] && [ "$n" -le "$max_safe" ]; then ram_val="${n}G"; break; fi
    fi
    echo "$(t "⚠️  數值無效或超出安全範圍（2G–${max_safe}G），請重試或輸入 q 取消。" "⚠️  Invalid value (must be 2G-${max_safe}G). Try again or enter q.")"
  done

  local msg=""
  msg="$(/usr/bin/osascript -l JavaScript - "$META_FILE" "$MC_DIR/launcher_profiles.json" "$ram_val" "$LANG_CODE" << 'JXA' 2>/dev/null || true
ObjC.import("Foundation");
function run(argv) {
  var fm = $.NSFileManager.defaultManager;
  var metaPath = String(argv[0]), defProf = String(argv[1]), ramVal = String(argv[2]), lang = String(argv[3]);
  function readText(p) {
    var ns = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
    return ns ? ObjC.unwrap(ns).replace(/^\uFEFF/, "") : "";
  }
  function writeText(p, txt) {
    var ns = $.NSString.alloc.initWithUTF8String(txt);
    ns.writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null);
  }
  function patchArgs(cur) {
    var s = String(cur || "").trim();
    if (/(?:^|\s)-Xmx\S+/.test(s)) s = s.replace(/(?:^|\s)-Xmx\S+/g, " -Xmx" + ramVal).trim();
    else s = (s + " -Xmx" + ramVal).trim();
    if (!/(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)/.test(s)) s = ("-javaagent:unsup.jar " + s).trim();
    return s;
  }
  var meta = {};
  if (fm.fileExistsAtPath(metaPath)) { try { meta = JSON.parse(readText(metaPath)); } catch (e) {} }
  var kind = meta.kind || "standalone";
  var key = meta.key || "JustinTse257MTR";
  var cfgPath = meta.configPath || defProf;
  var outMsg = "";

  if (["standalone", "official", "sklauncher", "tlauncher"].indexOf(kind) !== -1 && fm.fileExistsAtPath(cfgPath)) {
    writeText(cfgPath + ".bak", readText(cfgPath));
    var data = JSON.parse(readText(cfgPath));
    var prof = data && data.profiles ? data.profiles[key] : null;
    if (prof && typeof prof === "object") {
      prof.javaArgs = patchArgs(prof.javaArgs);
      writeText(cfgPath, JSON.stringify(data, null, 2) + "\n");
      outMsg = (lang === "en") ? ("✅ Updated memory to -Xmx" + ramVal) : ("✅ 已將設定檔記憶體更新為 -Xmx" + ramVal);
    }
  } else if (["prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc"].indexOf(kind) !== -1) {
    var icfg = key + "/instance.cfg";
    if (fm.fileExistsAtPath(icfg)) {
      var raw = readText(icfg);
      writeText(icfg + ".bak", raw);
      var lines = raw.split(/\r?\n/);
      if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
      var out = [], hasOv = false, hasJvm = false;
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].indexOf("OverrideJavaArgs=") === 0) { out.push("OverrideJavaArgs=true"); hasOv = true; }
        else if (lines[i].indexOf("JvmArgs=") === 0) { out.push("JvmArgs=" + patchArgs(lines[i].slice(8))); hasJvm = true; }
        else out.push(lines[i]);
      }
      if (!hasOv) out.push("OverrideJavaArgs=true");
      if (!hasJvm) out.push("JvmArgs=-javaagent:unsup.jar -Xmx" + ramVal);
      writeText(icfg, out.join("\n") + "\n");
      outMsg = (lang === "en") ? ("✅ Updated instance memory to -Xmx" + ramVal) : ("✅ 已將實例記憶體更新為 -Xmx" + ramVal);
    }
  } else {
    outMsg = (lang === "en") ? ("ℹ️  Universal mode: please set -Xmx" + ramVal + " in your launcher.") : ("ℹ️  目前為通用安全模式，請於你的啟動器設定 -Xmx" + ramVal + "。");
  }
  meta.ram = ramVal;
  writeText(metaPath, JSON.stringify(meta, null, 2) + "\n");
  return outMsg;
}
JXA
)"
  [ -n "$msg" ] && echo "$msg"
}

# === [U] Safe Uninstall (4-Layer Guardrail + 100% JXA + Graceful No-State Handling + Manager Retention Choice) ===
run_safe_uninstall() {
  local target="$1"
  local dst_real="$target"
  if [ -d "$target" ]; then
    dst_real="$(cd "$target" && pwd -P)"
  fi

  # Guardrail 1: Running launcher check (mandatory)
  while true; do
    local running=""
    running="$(detect_running_launchers)"
    if [ -z "$running" ]; then
      break
    fi
    echo ""
    if [ "$LANG_CODE" = "en" ]; then
      echo "⚠️  Running launcher detected: ${running}"
      echo "   Please close it completely before uninstalling."
    else
      echo "⚠️  偵測到以下啟動器正在執行：${running}"
      echo "   安全移除前必須先完全關閉啟動器。"
    fi
    local wait_ans=""
    IFS= read -r -p "$(t '關閉後按 Enter 重新檢查，或輸入 q 取消移除：' 'Press Enter to re-check after closing, or type q to cancel: ')" wait_ans || return 0
    wait_ans="${wait_ans//$'\r'/}"
    case "$wait_ans" in
      q|Q) echo "$(t 'ℹ️  已取消安全移除。' 'ℹ️  Safe uninstall cancelled.')"; return 0 ;;
    esac
  done

  local kind key cfg_path
  kind="$(read_meta_field "kind" "standalone")"
  key="$(read_meta_field "key" "JustinTse257MTR")"
  cfg_path="$(read_meta_field "configPath" "$MC_DIR/launcher_profiles.json")"

  # Guardrail 2: Parse .unsup-state.json allowlist via JXA with strict path traversal & symlink protection
  local state_json="$dst_real/.unsup-state.json"
  local has_state=0
  [ -f "$state_json" ] && has_state=1

  local allowlist_tmp
  allowlist_tmp="$(/usr/bin/mktemp)"
  local mod_count=0 rp_count=0 other_count=0 blocked_count=0

  if [ "$has_state" -eq 1 ]; then
    local stats_line=""
    stats_line="$(/usr/bin/osascript -l JavaScript - "$dst_real" "$state_json" "$allowlist_tmp" << 'JXA' 2>/dev/null || echo "0	0	0	0"
ObjC.import("Foundation");
function run(argv) {
  var fm = $.NSFileManager.defaultManager;
  var targetReal = ObjC.unwrap($(String(argv[0])).stringByResolvingSymlinksInPath);
  if (targetReal.endsWith("/")) targetReal = targetReal.slice(0, -1);
  var statePath = String(argv[1]);
  var outPath = String(argv[2]);

  var PROTECTED = {
    "saves": true, "screenshots": true, "options.txt": true, "servers.dat": true,
    "shaderpacks": true, "logs": true, "crash-reports": true, "schematics": true,
    "journeymap": true, "xaero": true, "optionsof.txt": true, "optionsshaders.txt": true
  };

  function readText(p) {
    var ns = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
    return ns ? ObjC.unwrap(ns).replace(/^\uFEFF/, "") : "";
  }
  function isSymlink(p) {
    var attrs = fm.attributesOfItemAtPathError(p, null);
    if (!attrs) return false;
    var ftype = ObjC.unwrap(attrs.objectForKey($.NSFileType));
    return ftype === ObjC.unwrap($.NSFileTypeSymbolicLink);
  }
  function isRegularFile(p) {
    if (isSymlink(p)) return false;
    var isD = Ref();
    var ok = fm.fileExistsAtPathIsDirectory(p, isD);
    return ok && !isD[0];
  }

  var rawMap = {};
  function collect(obj) {
    if (!obj || typeof obj !== "object") return;
    if (obj.packwiz && typeof obj.packwiz === "object") {
      if (obj.packwiz.lastState && typeof obj.packwiz.lastState === "object") {
        var ks = Object.keys(obj.packwiz.lastState);
        for (var i = 0; i < ks.length; i++) rawMap[String(ks[i])] = true;
      }
      if (obj.packwiz.metafileFiles && typeof obj.packwiz.metafileFiles === "object") {
        var mk = Object.keys(obj.packwiz.metafileFiles);
        for (var i = 0; i < mk.length; i++) rawMap[String(obj.packwiz.metafileFiles[mk[i]])] = true;
      }
    }
    if (obj.mergeStates && typeof obj.mergeStates === "object") {
      var msk = Object.keys(obj.mergeStates);
      for (var i = 0; i < msk.length; i++) collect(obj.mergeStates[msk[i]]);
    }
  }
  try { collect(JSON.parse(readText(statePath))); } catch (e) {}

  var safeRel = [], blocked = 0;
  var raws = Object.keys(rawMap).sort();
  for (var i = 0; i < raws.length; i++) {
    var rel = raws[i].replace(/\\/g, "/").trim();
    if (!rel || rel.indexOf("/") === 0 || /[\x00\r\n]/.test(rel)) { blocked++; continue; }
    var parts = rel.split("/").filter(Boolean);
    if (parts.length === 0) { blocked++; continue; }
    var bad = false;
    for (var j = 0; j < parts.length; j++) {
      if (parts[j] === "." || parts[j] === "..") { bad = true; break; }
    }
    if (bad || PROTECTED[parts[0].toLowerCase()]) { blocked++; continue; }

    var cur = targetReal, symEsc = false;
    for (var j = 0; j < parts.length; j++) {
      cur = cur + "/" + parts[j];
      if (isSymlink(cur)) { symEsc = true; break; }
    }
    if (symEsc) { blocked++; continue; }
    var resolved = ObjC.unwrap($(cur).stringByResolvingSymlinksInPath);
    if (resolved.indexOf(targetReal + "/") !== 0) { blocked++; continue; }
    if (isRegularFile(resolved)) safeRel.push(parts.join("/"));
  }

  var modCnt = 0, rpCnt = 0;
  for (var i = 0; i < safeRel.length; i++) {
    if (safeRel[i].indexOf("mods/") === 0) modCnt++;
    else if (safeRel[i].indexOf("resourcepacks/") === 0 || safeRel[i].indexOf("config/paxi/resourcepacks/") === 0) rpCnt++;
  }
  var otherCnt = safeRel.length - modCnt - rpCnt;
  var outStr = safeRel.length > 0 ? (safeRel.join("\n") + "\n") : "";
  var nsOut = $.NSString.alloc.initWithUTF8String(outStr);
  nsOut.writeToFileAtomicallyEncodingError(outPath, true, $.NSUTF8StringEncoding, null);
  return modCnt + "\t" + rpCnt + "\t" + otherCnt + "\t" + blocked;
}
JXA
)"
    IFS=$'\t' read -r mod_count rp_count other_count blocked_count <<< "$stats_line"
  fi

  # Guardrail 3: Dry-run preview summary
  echo ""
  echo "$(t '=== 安全移除預覽（乾跑摘要） ===' '=== Safe Uninstall Preview (Dry-Run) ===')"
  echo "$(t "目標實例目錄：${dst_real}" "Target instance folder: ${dst_real}")"
  if [ "$has_state" -eq 0 ]; then
    echo "$(t '• 尚無已同步的整合包檔案（未找到 .unsup-state.json），不會觸碰 mods/ 內任何檔案。' '• No synced modpack files yet (.unsup-state.json not found); nothing inside mods/ will be touched.')"
  else
    if [ "$LANG_CODE" = "en" ]; then
      echo "• Whitelisted synced files to remove: ${mod_count} mods, ${rp_count} resource packs, ${other_count} other pack files"
    else
      echo "• 白名單內將會刪除的整合包檔案：${mod_count} 個模組、${rp_count} 個資源包、${other_count} 個其他整合包檔案"
    fi
    if [ "${blocked_count:-0}" -gt 0 ]; then
      echo "$(t "• 安全護欄已攔截 ${blocked_count} 筆不安全或受保護路徑。" "• Safety guard blocked ${blocked_count} unsafe or protected path entries.")"
    fi
  fi
  echo "$(t '• 將移除整合包核心檔：unsup.jar、unsup.ini、.unsup-state.json' '• Will remove pack core files: unsup.jar, unsup.ini, .unsup-state.json')"
  echo "$(t '• 將先備份 .bak 再從啟動器設定檔移除 -javaagent:unsup.jar（若是獨立建立的 JustinTse257MTR 設定檔將一併移除該項目）' '• Will create a .bak backup before removing -javaagent:unsup.jar from launcher config (and remove the standalone JustinTse257MTR profile entry if applicable)')"
  echo "$(t '🛡️  絕對不會觸碰：世界存檔 (saves/)、截圖 (screenshots/)、按鍵與伺服器清單 (options.txt、servers.dat)、光影 (shaderpacks/) 及你的個人模組。' '🛡️  NEVER touched: worlds (saves/), screenshots, options.txt, servers.dat, shaderpacks, or your personal mods.')"
  echo ""

  # Guardrail 4: Typed UNINSTALL confirmation
  local confirm=""
  IFS= read -r -p "$(t '如確認執行，請完整輸入 UNINSTALL（直接按 Enter 取消）：' 'To confirm, type UNINSTALL exactly (press Enter to cancel): ')" confirm || { rm -f "$allowlist_tmp"; return 0; }
  confirm="${confirm//$'\r'/}"
  if [ "$confirm" != "UNINSTALL" ]; then
    rm -f "$allowlist_tmp"
    echo "$(t 'ℹ️  已取消安全移除，未改動任何檔案。' 'ℹ️  Safe uninstall cancelled. No files were changed.')"
    return 0
  fi

  local removed_cnt=0 rel_item full_item
  while IFS= read -r rel_item; do
    [ -z "$rel_item" ] && continue
    full_item="${dst_real}/${rel_item}"
    if [ -f "$full_item" ] && [ ! -L "$full_item" ]; then
      rm -f "$full_item"
      removed_cnt=$((removed_cnt + 1))
    fi
  done < "$allowlist_tmp"
  rm -f "$allowlist_tmp"

  rmdir "$dst_real/config/paxi/resourcepacks" "$dst_real/config/paxi" 2>/dev/null || true
  rm -f "$dst_real/unsup.jar" "$dst_real/unsup.ini" "$dst_real/.unsup-state.json" "$dst_real/.unsup-state.json.bak" \
        "$dst_real/JustinTse257MTR-1.19.4-Fabric.mrpack" 2>/dev/null || true
  if [ "$dst_real" != "$DEFAULT_INST_DIR" ]; then
    rm -f "$DEFAULT_INST_DIR/unsup.jar" "$DEFAULT_INST_DIR/unsup.ini" 2>/dev/null || true
  fi

  # Backup .bak & remove -javaagent:unsup.jar (100% JXA)
  local clean_msg=""
  clean_msg="$(/usr/bin/osascript -l JavaScript - "$kind" "$key" "$cfg_path" "$LANG_CODE" << 'JXA' 2>/dev/null || true
ObjC.import("Foundation");
function run(argv) {
  var fm = $.NSFileManager.defaultManager;
  var kind = String(argv[0]), key = String(argv[1]), cfgPath = String(argv[2]), lang = String(argv[3]);
  function readText(p) {
    var ns = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
    return ns ? ObjC.unwrap(ns).replace(/^\uFEFF/, "") : "";
  }
  function writeText(p, txt) {
    var ns = $.NSString.alloc.initWithUTF8String(txt);
    ns.writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null);
  }
  function stripAgent(args) {
    return String(args || "")
      .replace(/(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?=\s|$)/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  if (["standalone", "official", "sklauncher", "tlauncher"].indexOf(kind) !== -1 && cfgPath && fm.fileExistsAtPath(cfgPath)) {
    var raw = readText(cfgPath);
    writeText(cfgPath + ".bak", raw);
    try {
      var data = JSON.parse(raw);
      if (data && data.profiles && data.profiles[key]) {
        if (kind === "standalone" && key === "JustinTse257MTR") delete data.profiles[key];
        else if (typeof data.profiles[key] === "object") data.profiles[key].javaArgs = stripAgent(data.profiles[key].javaArgs);
        writeText(cfgPath, JSON.stringify(data, null, 2) + "\n");
        return (lang === "en") ? ("✅ Backed up & cleaned launcher config: " + cfgPath) : ("✅ 已備份 (.bak) 並清理啟動器設定檔：" + cfgPath);
      }
    } catch (e) {}
  } else if (["prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc"].indexOf(kind) !== -1) {
    var icfg = key + "/instance.cfg";
    if (fm.fileExistsAtPath(icfg)) {
      var raw = readText(icfg);
      writeText(icfg + ".bak", raw);
      var lines = raw.split(/\r?\n/);
      if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
      var out = [];
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].indexOf("JvmArgs=") === 0) out.push("JvmArgs=" + stripAgent(lines[i].slice(8)));
        else out.push(lines[i]);
      }
      writeText(icfg, out.join("\n") + "\n");
      return (lang === "en") ? ("✅ Backed up & cleaned instance config: " + icfg) : ("✅ 已備份 (.bak) 並清理實例設定檔：" + icfg);
    }
  }
  return "";
}
JXA
)"
  [ -n "$clean_msg" ] && echo "$clean_msg"

  echo "$(t "✅ 已安全移除整合包檔案（共清除 ${removed_cnt} 個白名單檔案）。" "✅ Modpack files safely removed (${removed_cnt} whitelisted files deleted).")"
  echo ""
  echo "$(t '請問要如何處理桌面管理器？' 'What would you like to do with the Desktop Manager?')"
  echo "  [1] $(t '保留桌面管理器（日後可一鍵重新安裝，直接按 Enter 預設）' 'Keep Desktop Manager (allows one-click reinstall later, press Enter)')"
  echo "  [2] $(t '連同桌面管理器與桌面捷徑一併移除' 'Also remove Desktop Manager and desktop shortcuts')"
  echo ""
  local keep_ch=""
  IFS= read -r -p "$(t '請選擇 [1/2，Enter 預設 1]: ' 'Choice [1/2, Enter=1]: ')" keep_ch || keep_ch="1"
  keep_ch="${keep_ch//$'\r'/}"
  if [ "$keep_ch" = "2" ]; then
    local saved_shortcut
    saved_shortcut="$(read_meta_field "desktopShortcutPath" "")"
    [ -n "$saved_shortcut" ] && rm -f "$saved_shortcut" 2>/dev/null || true
    rm -f "$HOME/Desktop/JustinTse257MTR 管理器.command" "$HOME/Desktop/JustinTse257MTR Manager.command" \
          "$HOME/JustinTse257MTR 管理器.command" "$HOME/JustinTse257MTR Manager.command" 2>/dev/null || true
    rm -f "$STATE_FILE" "$META_FILE" "$MANAGER_SELF" 2>/dev/null || true
    echo "$(t '✅ 已移除桌面管理器與捷徑。感謝使用！' '✅ Removed Desktop Manager and shortcuts. Thank you!')"
    return 10
  else
    echo "$(t '✅ 已保留桌面管理器，日後開啟即可一鍵重新安裝整合包。' '✅ Desktop Manager kept. Open it anytime to reinstall with one click.')"
    return 0
  fi
}

# === Handoff to Main Installer (Primary Mirror -> Backup Mirror, release lock first!) ===
invoke_main_installer() {
  local tmp_installer
  tmp_installer="$(/usr/bin/mktemp)"
  local fetched=0 base
  for base in "$MIRROR_PRIMARY" "$MIRROR_BACKUP"; do
    if /usr/bin/curl -fsSL --max-time 20 "${base}/install-mac.sh" -o "$tmp_installer" && [ -s "$tmp_installer" ]; then
      fetched=1
      break
    fi
  done
  if [ "$fetched" -ne 1 ]; then
    rm -f "$tmp_installer"
    echo "$(t '❌ 無法下載安裝程式（主站與備用站皆暫時無法連線），請稍後重試。' '❌ Failed to download the installer from both primary and backup URLs. Please retry later.')"
    return 1
  fi

  # Release lock BEFORE invoking installer so child never hits parent lock
  release_lock
  local irc=0
  JTMTR_LANG="$LANG_CODE" JTMTR_SKIP_UPDATE_PROMPT=1 /bin/bash "$tmp_installer" || irc=$?
  rm -f "$tmp_installer"

  if [ "$irc" -eq 0 ] && [ -x "$MANAGER_SELF" ]; then
    exec env JTMTR_MANAGER_RELOADED=1 JTMTR_LANG="$LANG_CODE" /bin/bash "$MANAGER_SELF"
  fi
  acquire_lock
  return "$irc"
}

# === Silent Manager Self-Update Check (2.5s timeout, syntax+marker verified, reload at most once) ===
normalize_manager_version() {
  local raw="$1"
  raw="${raw//$'\r'/}"
  while [ "${raw%$'\n'}" != "$raw" ]; do
    raw="${raw%$'\n'}"
  done
  if [ -z "$raw" ] || [ "${#raw}" -gt 32 ]; then
    return 1
  fi
  case "$raw" in
    *$'\n'*) return 1 ;;
  esac
  local ver_re='^[0-9]+(\.[0-9]+){1,3}(-[0-9A-Za-z.-]+)?$'
  if [[ "$raw" =~ $ver_re ]]; then
    printf '%s' "$raw"
    return 0
  fi
  return 1
}

fetch_remote_manager_version() {
  local base raw parsed tried=""
  for base in "$MIRROR_PRIMARY" "$MIRROR_BACKUP"; do
    [ -n "$base" ] || continue
    [ "$base" = "$tried" ] && continue
    tried="$base"
    raw="$(/usr/bin/curl -fsSL --connect-timeout 2.5 --max-time 2.5 "${base}/manager-version.txt" 2>/dev/null || true)"
    if parsed="$(normalize_manager_version "$raw")"; then
      printf '%s' "$parsed"
      return 0
    fi
  done
  return 1
}

validate_downloaded_installer() {
  local file_path="$1"
  [ -s "$file_path" ] || return 1
  local first_line=""
  IFS= read -r first_line < "$file_path" || return 1
  first_line="${first_line//$'\r'/}"
  case "$first_line" in
    "#!/bin/bash"*) ;;
    *) return 1 ;;
  esac
  /usr/bin/grep -q 'JTMTR_UPDATE_MANAGER_ONLY' "$file_path" 2>/dev/null || return 1
  /usr/bin/grep -q 'MANAGER_VERSION=' "$file_path" 2>/dev/null || return 1
  /bin/bash -n "$file_path" >/dev/null 2>&1 || return 1
  return 0
}

MANAGER_UPDATE_FAILED=0

check_and_self_update_manager() {
  if [ "${JTMTR_MANAGER_RELOADED:-0}" = "1" ]; then
    return 0
  fi
  if [ ! -x /usr/bin/curl ]; then
    return 0
  fi
  local remote_ver=""
  if ! remote_ver="$(fetch_remote_manager_version)"; then
    return 0
  fi
  if [ "$remote_ver" = "$MANAGER_VERSION" ]; then
    return 0
  fi

  echo "$(t "🔄 發現桌面管理器新版（${MANAGER_VERSION} → ${remote_ver}），正在自動更新..." "🔄 New Desktop Manager version found (${MANAGER_VERSION} -> ${remote_ver}), updating automatically...")"

  local tmp_installer
  tmp_installer="$(/usr/bin/mktemp)"
  local validated=0 base tried=""
  for base in "$MIRROR_PRIMARY" "$MIRROR_BACKUP"; do
    [ -n "$base" ] || continue
    [ "$base" = "$tried" ] && continue
    tried="$base"
    if /usr/bin/curl -fsSL --connect-timeout 5 --max-time 15 "${base}/install-mac.sh" -o "$tmp_installer" 2>/dev/null && validate_downloaded_installer "$tmp_installer"; then
      validated=1
      break
    fi
  done

  if [ "$validated" -ne 1 ]; then
    rm -f "$tmp_installer" 2>/dev/null || true
    MANAGER_UPDATE_FAILED=1
    return 0
  fi

  # Release lock BEFORE invoking updater so child never hits parent lock
  release_lock
  local urc=0
  JTMTR_UPDATE_MANAGER_ONLY=1 JTMTR_LANG="$LANG_CODE" /bin/bash "$tmp_installer" --update-manager-only || urc=$?
  rm -f "$tmp_installer" 2>/dev/null || true

  if [ "$urc" -eq 0 ] && [ -x "$MANAGER_SELF" ]; then
    echo "$(t "✅ 桌面管理器已更新至 ${remote_ver}，正在重新載入..." "✅ Desktop Manager updated to ${remote_ver}, reloading...")"
    exec env JTMTR_MANAGER_RELOADED=1 JTMTR_LANG="$LANG_CODE" /bin/bash "$MANAGER_SELF"
  fi

  acquire_lock
  MANAGER_UPDATE_FAILED=1
  return 0
}

check_and_self_update_manager || true

# === Manager Main Loop ===
while true; do
  CUR_TARGET="$(get_current_target)"
  IS_INSTALLED=0
  if is_modpack_installed "$CUR_TARGET"; then
    IS_INSTALLED=1
  fi
  echo ""
  echo "$(t "=== JustinTse257MTR 管理器 v${SCRIPT_VERSION} (macOS) ===" "=== JustinTse257MTR Manager v${SCRIPT_VERSION} (macOS) ===")"
  if [ "$MANAGER_UPDATE_FAILED" -eq 1 ]; then
    printf '\033[33m%s\033[0m\n' "$(t '⚠ 無法自動更新桌面管理器（已繼續使用目前版本），可稍後重試或於官網複製最新安裝指令更新' '⚠ Could not auto-update Desktop Manager (continuing with current version). Retry later or run the latest install command from the website.')"
  fi
  if [ "$IS_INSTALLED" -eq 1 ]; then
    CUR_LOCATION="$(format_current_location "$CUR_TARGET")"
    echo "$(t "目前位置：${CUR_LOCATION}" "Current location: ${CUR_LOCATION}")"
  fi
  echo "$(t "目前路徑：${CUR_TARGET}" "Current path: ${CUR_TARGET}")"
  echo ""

  if [ "$IS_INSTALLED" -eq 1 ]; then
    echo "  [1] $(t '立即同步更新模組與資源包（預設，直接按 Enter）' 'Sync mods & resource packs now (Enter default)')"
    echo "  [2] $(t '重新選擇可選模組（保留狀態，取消勾選將自動移除舊檔）' 'Change optional mods (cleanly removes deselected mods)')"
    echo "  [3] $(t '調整遊戲記憶體 (RAM)' 'Adjust game memory (RAM)')"
    echo "  [4] $(t '切換或新增啟動器設定檔' 'Switch or add launcher profile')"
    echo "  [U] $(t '安全移除本整合包' 'Safely uninstall this modpack')"
    echo "  [L] $(t 'Switch to English' '切換至繁體中文')"
    echo "  [q] $(t '離開' 'Quit')"
    echo ""

    IFS= read -r -p "$(t '請選擇操作 [1-4/U/L/q，Enter 預設 1]: ' 'Choose action [1-4/U/L/q, Enter=1]: ')" CHOICE || exit 0
    CHOICE="${CHOICE//$'\r'/}"
    case "$CHOICE" in
      q|Q) echo "$(t 'ℹ️  已安全離開。' 'ℹ️  Exited safely.')"; exit 0 ;;
      ""|1) run_sync "$CUR_TARGET" 0 || true ;;
      2) run_sync "$CUR_TARGET" 1 || true ;;
      3) adjust_ram || true ;;
      4) invoke_main_installer || true ;;
      u|U)
        urc=0
        run_safe_uninstall "$CUR_TARGET" || urc=$?
        if [ "$urc" -eq 10 ]; then exit 0; fi
        ;;
      l|L) toggle_language_and_rename_shortcut ;;
      *) echo "$(t "⚠️  無效選項「${CHOICE}」。" "⚠️  Invalid choice '${CHOICE}'.")" ;;
    esac
  else
    echo "$(t 'ℹ️  目前目標資料夾尚未安裝本整合包。' 'ℹ️  This modpack is not currently installed in the target folder.')"
    echo ""
    echo "  [1] $(t '一鍵重新下載並安裝本整合包（預設，直接按 Enter）' 'One-click download & reinstall this modpack (Enter default)')"
    echo "  [L] $(t 'Switch to English' '切換至繁體中文')"
    echo "  [q] $(t '離開' 'Quit')"
    echo ""

    IFS= read -r -p "$(t '請選擇操作 [1/L/q，Enter 預設 1]: ' 'Choose action [1/L/q, Enter=1]: ')" CHOICE || exit 0
    CHOICE="${CHOICE//$'\r'/}"
    case "$CHOICE" in
      q|Q) echo "$(t 'ℹ️  已安全離開。' 'ℹ️  Exited safely.')"; exit 0 ;;
      ""|1) invoke_main_installer || true ;;
      l|L) toggle_language_and_rename_shortcut ;;
      *) echo "$(t "⚠️  無效選項「${CHOICE}」。" "⚠️  Invalid choice '${CHOICE}'.")" ;;
    esac
  fi
done
MANAGER_EOF
chmod +x "$TMP_MANAGER_SCRIPT"
/usr/bin/xattr -d com.apple.quarantine "$TMP_MANAGER_SCRIPT" 2>/dev/null || true
mv -f "$TMP_MANAGER_SCRIPT" "$MANAGER_SCRIPT"

if [ "$UPDATE_MANAGER_ONLY" -eq 1 ]; then
  echo "$(t "✅ 桌面管理器已更新至版本 ${MANAGER_VERSION}。" "✅ Desktop Manager updated to version ${MANAGER_VERSION}.")"
  exit 0
fi

if [ "$QUICK_UPDATE_MODE" -eq 1 ]; then
  JAVA_BIN="$(find_java || true)"
  if [ -n "$JAVA_BIN" ]; then
    echo ""
    echo "$(t '正在立即同步最新模組與資源包...' 'Syncing latest mods and resource packs now...')"
    if (cd "$QUICK_UPDATE_DST" && "$JAVA_BIN" -Djava.awt.headless=true -jar "unsup.jar" client); then
      echo "$(t '✅ 模組與資源包同步完成！' '✅ Mods and resource packs synced!')"
      check_duplicate_mod_ids "$QUICK_UPDATE_DST"
    else
      echo "$(t '⚠️  同步未完成，可透過桌面管理器或啟動遊戲時自動重試。' '⚠️  Sync did not finish; retry via Desktop Manager or next game launch.')"
    fi
  else
    echo "$(t 'ℹ️  未找到可用 Java，已完成自動更新元件與桌面管理器更新；請安裝 Java 17+（https://adoptium.net/）或透過啟動器啟動遊戲自動同步。' 'ℹ️  No Java runtime found. Auto-updater and Desktop Manager are updated; install Java 17+ (https://adoptium.net/) or launch via your launcher to sync.')"
  fi

  echo ""
  echo "$(t '✅ 更新完成！' '✅ Update complete!')"
  echo "   - $(t "目前位置：${QUICK_UPDATE_LOCATION}" "Current location: ${QUICK_UPDATE_LOCATION}")"
  echo "   - $(t "目前路徑：${QUICK_UPDATE_DST}" "Current path: ${QUICK_UPDATE_DST}")"
  echo "   - $(t "記憶體配置：${QUICK_UPDATE_RAM_LABEL}" "Memory allocation: ${QUICK_UPDATE_RAM_LABEL}")"
  echo "   - $(t "桌面管理器：${SHORTCUT_PATH}（v${MANAGER_VERSION}）" "Desktop Manager: ${SHORTCUT_PATH} (v${MANAGER_VERSION})")"
  exit 0
fi

if [ -n "$FABRIC_WARN" ]; then
  echo ""
  echo "⚠️  ${FABRIC_WARN}"
  echo "   👉 https://fabricmc.net/use/installer/"
fi

echo ""
echo "$(t '✅ 全部設定完成！' '✅ Setup complete!')"
echo "   - $(t "目標遊戲目錄：${DST_REAL}" "Target directory: ${DST_REAL}")"
echo "   - $(t "記憶體配置：-Xmx${SELECTED_RAM}" "Memory allocation: -Xmx${SELECTED_RAM}")"
if [ "$TCC_FALLBACK" -eq 1 ]; then
  echo "   - $(t "管理器捷徑（家目錄降級路徑）：${SHORTCUT_PATH}" "Manager shortcut (Home fallback): ${SHORTCUT_PATH}")"
else
  echo "   - $(t "桌面管理器：${SHORTCUT_PATH}" "Desktop Manager: ${SHORTCUT_PATH}")"
fi
