#!/bin/bash
set -euo pipefail

# === JustinTse257MTR Linux Installer (v2027.01.02-1) ===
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

if [ "$(uname -s 2>/dev/null || echo unknown)" != "Linux" ]; then
  echo "This script is for Linux only. Use install-win.ps1 on Windows or install-mac.sh on macOS."
  exit 1
fi

MC_DIR="$HOME/.minecraft"
INST_DIR="$MC_DIR/instances/JustinTse257MTR"
STATE_FILE="$INST_DIR/last_target.txt"
META_FILE="$INST_DIR/last_target_meta.json"
MANAGER_SCRIPT="$INST_DIR/manager.sh"
MIN_FABRIC_VER="0.18.4"
DEFAULT_FABRIC_ID="fabric-loader-${MIN_FABRIC_VER}-1.19.4"
LOCK_FILE="${TMPDIR:-/tmp}/jtmtr-installer-${UID:-0}.lock"
LOCK_DIR="${TMPDIR:-/tmp}/jtmtr-installer-${UID:-0}.lock.d"
LOCK_MODE=""
LOCK_FD=9

HAS_PYTHON3=0
if command -v python3 >/dev/null 2>&1 && python3 --version >/dev/null 2>&1; then
  HAS_PYTHON3=1
fi
HAS_JQ=0
if command -v jq >/dev/null 2>&1; then
  HAS_JQ=1
fi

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

# === Dedicated Dual-Verification & Metadata Helpers ===
is_unsup_ini_source_valid() {
  local ini_path="$1"
  [ -f "$ini_path" ] || return 1
  local last_src=""
  last_src="$(awk '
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
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$meta_path" "$field" "$default_val" << 'PY' 2>/dev/null || printf '%s' "$default_val"
import json, sys
p, fld, dfl = sys.argv[1:4]
try:
    with open(p, "r", encoding="utf-8-sig") as f:
        d = json.load(f)
    if not isinstance(d, dict):
        print(dfl, end="")
    else:
        v = d.get(fld)
        print(str(v) if v is not None else dfl, end="")
except Exception:
    print(dfl, end="")
PY
  elif [ "$HAS_JQ" -eq 1 ]; then
    local val=""
    val="$(jq -r --arg f "$field" 'if type == "object" and has($f) and .[$f] != null then (.[$f] | tostring) else empty end' "$meta_path" 2>/dev/null || true)"
    if [ -n "$val" ]; then
      printf '%s' "$val"
    else
      printf '%s' "$default_val"
    fi
  else
    printf '%s' "$default_val"
  fi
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
  id_low="$(printf '%s' "$lid" | tr '[:upper:]' '[:lower:]')"
  k_low="$(printf '%s' "$kind" | tr '[:upper:]' '[:lower:]')"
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
  k_low="$(printf '%s' "$kind" | tr '[:upper:]' '[:lower:]')"
  id_low="$(printf '%s' "$lid" | tr '[:upper:]' '[:lower:]')"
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
  k_low="$(printf '%s' "$kind" | tr '[:upper:]' '[:lower:]')"
  case "$k_low" in
    standalone|official|sklauncher|tlauncher)
      [ -n "$cfg" ] && [ -f "$cfg" ] || return 0
      local pkey="$key"
      [ -z "$pkey" ] && [ "$k_low" = "standalone" ] && pkey="JustinTse257MTR"
      [ -n "$pkey" ] || return 0
      if [ "$HAS_PYTHON3" -eq 1 ]; then
        python3 - "$cfg" "$pkey" << 'PY' 2>/dev/null || true
import json, sys
cfg, pkey = sys.argv[1:3]
try:
    with open(cfg, "r", encoding="utf-8-sig") as f:
        d = json.load(f)
    if isinstance(d, dict) and isinstance(d.get("profiles"), dict):
        p = d["profiles"].get(pkey)
        if isinstance(p, dict) and p.get("name"):
            nm = str(p["name"]).strip()
            if nm:
                print(nm, end="")
except Exception:
    pass
PY
      elif [ "$HAS_JQ" -eq 1 ]; then
        jq -r --arg k "$pkey" '.profiles[$k].name // empty' "$cfg" 2>/dev/null | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' || true
      fi
      ;;
    prism|multimc|polymc|freesm|elyprism|ultimmc)
      [ -n "$key" ] && [ -f "$key/instance.cfg" ] || return 0
      awk -F'=' '/^name=/{val=$0; sub(/^name=/,"",val); gsub(/\r/,"",val); sub(/^[ \t]+/,"",val); sub(/[ \t]+$/,"",val); if (val != "") { print val; exit }}' "$key/instance.cfg" 2>/dev/null || true
      ;;
  esac
}

SANITIZED_PROFILE_NAME="JustinTse257MTR"
SANITIZED_PROFILE_TRUNCATED=0
sanitize_profile_display_name() {
  local raw="$1"
  local res=""
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    res="$(python3 - "$raw" << 'PY' 2>/dev/null || true
import re, sys
s = re.sub(r'[\x00-\x1f\x7f-\x9f]', '', sys.argv[1] if len(sys.argv) > 1 else '').strip()
if not s:
    print("0\tJustinTse257MTR", end="")
else:
    trunc = 0
    if len(s) > 40:
        s = s[:40].rstrip()
        trunc = 1
    if not s:
        print("0\tJustinTse257MTR", end="")
    else:
        print(f"{trunc}\t{s}", end="")
PY
)"
    if [ -n "$res" ]; then
      SANITIZED_PROFILE_TRUNCATED="${res%%$'\t'*}"
      SANITIZED_PROFILE_NAME="${res#*$'\t'}"
      if [ -z "$SANITIZED_PROFILE_NAME" ]; then
        SANITIZED_PROFILE_NAME="JustinTse257MTR"
        SANITIZED_PROFILE_TRUNCATED=0
      fi
      return 0
    fi
  fi
  local cleaned=""
  cleaned="$(printf '%s' "$raw" | tr -d '\000-\037\177')"
  cleaned="${cleaned#"${cleaned%%[![:space:]]*}"}"
  cleaned="${cleaned%"${cleaned##*[![:space:]]}"}"
  if [ -z "$cleaned" ]; then
    SANITIZED_PROFILE_NAME="JustinTse257MTR"
    SANITIZED_PROFILE_TRUNCATED=0
  elif [ "${#cleaned}" -gt 40 ]; then
    cleaned="${cleaned:0:40}"
    cleaned="${cleaned%"${cleaned##*[![:space:]]}"}"
    SANITIZED_PROFILE_NAME="${cleaned:-JustinTse257MTR}"
    SANITIZED_PROFILE_TRUNCATED=1
  else
    SANITIZED_PROFILE_NAME="$cleaned"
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

# Strict single-language selector
t() {
  if [ "$LANG_CODE" = "en" ]; then
    printf '%s' "$2"
  else
    printf '%s' "$1"
  fi
}

select_language_step0

# === Single-Instance Lock (flock primary, mkdir+PID fallback) ===
release_lock() {
  if [ "$LOCK_MODE" = "flock" ]; then
    eval "exec ${LOCK_FD}>&-" 2>/dev/null || true
    rm -f "$LOCK_FILE" 2>/dev/null || true
  elif [ "$LOCK_MODE" = "mkdir" ]; then
    rm -rf "$LOCK_DIR" 2>/dev/null || true
  fi
  LOCK_MODE=""
}

acquire_lock() {
  if [ "${JTMTR_SKIP_LOCK:-0}" = "1" ]; then
    return 0
  fi
  if command -v flock >/dev/null 2>&1; then
    eval "exec ${LOCK_FD}>\"$LOCK_FILE\"" 2>/dev/null || true
    if flock -n "$LOCK_FD" 2>/dev/null; then
      LOCK_MODE="flock"
      printf '%s\n' "$$" > "$LOCK_FILE" 2>/dev/null || true
      trap 'release_lock' EXIT
      return 0
    else
      echo "$(t '⚠️  偵測到另一個 JustinTse257MTR 安裝或管理視窗正在執行，請先關閉該視窗後再試。' '⚠️  Another JustinTse257MTR installer or manager instance is already running. Please close it first.')"
      exit 1
    fi
  else
    if mkdir "$LOCK_DIR" 2>/dev/null; then
      printf '%s\n' "$$" > "$LOCK_DIR/pid"
      LOCK_MODE="mkdir"
      trap 'release_lock' EXIT
      return 0
    fi
    local old_pid=""
    if [ -f "$LOCK_DIR/pid" ]; then
      IFS= read -r old_pid < "$LOCK_DIR/pid" || old_pid=""
    fi
    if [ -n "$old_pid" ] && kill -0 "$old_pid" 2>/dev/null; then
      echo "$(t '⚠️  偵測到另一個 JustinTse257MTR 安裝或管理視窗正在執行，請先關閉該視窗後再試。' '⚠️  Another JustinTse257MTR installer or manager instance is already running. Please close it first.')"
      exit 1
    fi
    rm -rf "$LOCK_DIR" 2>/dev/null || true
    if mkdir "$LOCK_DIR" 2>/dev/null; then
      printf '%s\n' "$$" > "$LOCK_DIR/pid"
      LOCK_MODE="mkdir"
      trap 'release_lock' EXIT
      return 0
    fi
  fi
}

acquire_lock

# === Sanitized Anonymous Diagnostic Reporter ===
sanitize_text() {
  local s="$1"
  local user_name="${USER:-user}"
  s="${s//$HOME/<HOME>}"
  s="${s//\/home\/$user_name/<HOME>}"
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
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    payload="$(python3 - "Linux" "$step" "$error_code" "$clean_msg" "$SCRIPT_VERSION" "$launcher_name" "$clean_log" << 'PY'
import json, sys
os_name, step, code, msg, ver, launcher, snippet = sys.argv[1:8]
obj = {
    "os": os_name,
    "step": step[:80],
    "errorCode": code[:40],
    "message": msg[:500],
    "scriptVersion": ver[:40],
    "launcher": launcher[:60],
    "logSnippet": snippet[:600],
}
print(json.dumps(obj, ensure_ascii=False))
PY
)"
  elif [ "$HAS_JQ" -eq 1 ]; then
    payload="$(jq -nc \
      --arg os "Linux" \
      --arg step "${step:0:80}" \
      --arg code "${error_code:0:40}" \
      --arg msg "${clean_msg:0:500}" \
      --arg ver "${SCRIPT_VERSION:0:40}" \
      --arg launcher "${launcher_name:0:60}" \
      --arg snippet "${clean_log:0:600}" \
      '{os:$os,step:$step,errorCode:$code,message:$msg,scriptVersion:$ver,launcher:$launcher,logSnippet:$snippet}')"
  else
    return 0
  fi

  local endpoint
  for endpoint in "$REPORT_PRIMARY" "$REPORT_BACKUP"; do
    if curl -fsS --max-time 8 -X POST -H "Content-Type: application/json" -d "$payload" "$endpoint" >/dev/null 2>&1; then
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
  ps_dump="$(ps -eo pid=,comm=,args= 2>/dev/null | awk -v self="$$" -v parent="${PPID:-0}" '
    $1 == self || $1 == parent { next }
    {
      comm = tolower($2)
      exe = tolower($3)
      $1 = ""; $2 = ""
      rest = tolower($0)
      if (comm ~ /^(java|javaw|flatpak|bwrap|electron|mono|dotnet)$/ || exe ~ /\/(java|javaw)$/) {
        print comm " " rest
      } else {
        print comm " " exe
      }
    }
  ' || true)"
  [ -z "$ps_dump" ] && return 0

  local -a found=()
  local label pattern
  while IFS='|' read -r label pattern; do
    [ -z "$label" ] && continue
    if printf '%s\n' "$ps_dump" | grep -Eq "$pattern"; then
      found+=("$label")
    fi
  done << 'EOF'
Official Minecraft Launcher|(^|[ /])minecraft-launc(her)?([[:space:]]|$)
Prism Launcher|(^|[ /])prismlauncher([[:space:]]|$)|org\.prismlauncher\.
Freesm Launcher|(^|[ /])freesmlauncher([[:space:]]|$)|org\.freesmlauncher\.
SKlauncher|sklauncher
MultiMC|(^|[ /])multimc([[:space:]]|$)
PolyMC|(^|[ /])polymc([[:space:]]|$)|org\.polymc\.
ElyPrismLauncher|elyprismlauncher
UltimMC|ultimmc
TLauncher|tlauncher
Modrinth App|modrinth-app|com\.modrinth\.modrinthapp|theseus_gui
HMCL|hmcl
PCL2-CE|pcl2[-_ ]?ce
PCL2|plain craft launcher|(^|[ /])pcl2([._ -]|$)
BakaXL|bakaxl
ATLauncher|atlauncher
CurseForge App|curseforge|overwolf
GDLauncher|gdlauncher
XMCL|x-minecraft-launcher|(^|[ /])xmcl([[:space:]]|$)
Legacy Launcher|legacy-launcher|tlegacy|llaunch
Fluent Launcher|fluentlauncher|fluent-launcher
ColorMC|colormc
PollyMC|pollymc
Fjord Launcher|fjordlauncher
FTB App|ftb-app|ftbapp
Technic Launcher|techniclauncher|technic-launcher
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

# === Hardware & Primary Logical Screen Resolution Detection ===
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
  local raw_geom="" w=0 h=0 scale=1
  if [ -n "${JTMTR_TEST_SCREEN_GEOM:-}" ]; then
    raw_geom="$JTMTR_TEST_SCREEN_GEOM"
  elif [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; then
    if command -v xrandr >/dev/null 2>&1 && [ -n "${DISPLAY:-}" ]; then
      raw_geom="$(xrandr --current 2>/dev/null | awk '/ connected primary /{for(i=1;i<=NF;i++) if($i ~ /^[0-9]+x[0-9]+\+/){split($i,a,"+"); print a[1]; exit}}')"
      if [ -z "$raw_geom" ]; then
        raw_geom="$(xrandr --current 2>/dev/null | awk '/\*/{print $1; exit}')"
      fi
    fi
    if [ -z "$raw_geom" ] && command -v wlr-randr >/dev/null 2>&1 && [ -n "${WAYLAND_DISPLAY:-}" ]; then
      raw_geom="$(wlr-randr 2>/dev/null | awk '/current/{print $1; exit}')"
    fi
    if [ -z "$raw_geom" ] && command -v xdpyinfo >/dev/null 2>&1 && [ -n "${DISPLAY:-}" ]; then
      raw_geom="$(xdpyinfo 2>/dev/null | awk '/dimensions:/{print $2; exit}')"
    fi
  fi

  if [[ "$raw_geom" =~ ^([0-9]+)x([0-9]+)$ ]]; then
    w="${BASH_REMATCH[1]}"
    h="${BASH_REMATCH[2]}"
    if [[ "${GDK_SCALE:-}" =~ ^[0-9]+$ ]] && [ "${GDK_SCALE:-1}" -gt 1 ]; then
      scale="$GDK_SCALE"
    elif [[ "${QT_SCALE_FACTOR:-}" =~ ^[0-9]+$ ]] && [ "${QT_SCALE_FACTOR:-1}" -gt 1 ]; then
      scale="$QT_SCALE_FACTOR"
    fi
    if [ "$scale" -gt 1 ]; then
      w=$((w / scale))
      h=$((h / scale))
    fi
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
    if command -v lscpu >/dev/null 2>&1; then
      cpu_name="$(LC_ALL=C lscpu 2>/dev/null | awk -F': *' '/^Model name:/{print $2; exit}' || true)"
    fi
    if [ -z "$cpu_name" ] && [ -r /proc/cpuinfo ]; then
      cpu_name="$(awk -F': *' '/^model name/{print $2; exit}' /proc/cpuinfo 2>/dev/null || true)"
    fi
    if [ -z "$cpu_name" ]; then
      cpu_name="$(uname -m 2>/dev/null || t '未知 CPU' 'Unknown CPU')"
    fi
  fi

  if [ -n "${JTMTR_TEST_GPU:-}" ]; then
    gpu_raw="$JTMTR_TEST_GPU"
  elif command -v lspci >/dev/null 2>&1; then
    gpu_raw="$(LC_ALL=C lspci 2>/dev/null | grep -Ei 'vga compatible|3d controller|display controller' | sed -E 's/^[^:]+:[^:]+: *//; s/ *\(rev [0-9a-f]+\)$//' || true)"
  fi

  if [ -n "$gpu_raw" ]; then
    gpu_name="$(printf '%s\n' "$gpu_raw" | paste -sd ' + ' - 2>/dev/null || printf '%s' "$gpu_raw" | tr '\n' ' ')"
  else
    gpu_name="$(t '未知顯示卡' 'Unknown GPU')"
  fi

  local gpu_lc cpu_lc arch_name
  gpu_lc="$(printf '%s' "$gpu_name" | tr '[:upper:]' '[:lower:]')"
  cpu_lc="$(printf '%s' "$cpu_name" | tr '[:upper:]' '[:lower:]')"
  arch_name="$(uname -m 2>/dev/null || true)"

  if [[ "$gpu_lc" == *"nvidia"* ]] || [[ "$gpu_lc" == *"geforce"* ]] || [[ "$gpu_lc" == *"quadro"* ]] || [[ "$gpu_lc" == *"rtx"* ]] || [[ "$gpu_lc" == *"gtx"* ]] || [[ "$gpu_lc" == *"radeon pro"* ]] || [[ "$gpu_lc" == *"radeon rx"* ]] || [[ "$gpu_lc" == *"firepro"* ]] || [[ "$gpu_lc" == *"intel arc a"* ]] || [[ "$gpu_lc" == *"intel arc b"* ]] || [[ "$gpu_lc" == *"navi"* ]]; then
    gpu_type="dedicated"
    gpu_type_label="$(t '獨立顯卡' 'Dedicated GPU')"
  elif [[ "$arch_name" == aarch64* ]] || [[ "$arch_name" == arm* ]] || [[ "$cpu_lc" == *"apple"* ]]; then
    gpu_type="unified"
    gpu_type_label="$(t 'ARM 統一記憶體' 'ARM Unified Memory')"
  fi

  if [ -n "${JTMTR_TEST_RAM_BYTES:-}" ]; then
    mem_bytes="$JTMTR_TEST_RAM_BYTES"
  else
    if [ -r /proc/meminfo ]; then
      local mem_kb
      mem_kb="$(awk '/^MemTotal:/{print $2; exit}' /proc/meminfo 2>/dev/null || true)"
      if [[ "$mem_kb" =~ ^[0-9]+$ ]]; then
        mem_bytes=$((mem_kb * 1024))
      fi
    fi
    if [ -z "$mem_bytes" ] && command -v free >/dev/null 2>&1; then
      mem_bytes="$(free -b 2>/dev/null | awk '/^Mem:/{print $2; exit}' || true)"
    fi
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
      ver="${entry#fabric-loader-}"
      ver="${ver%-1.19.4}"
      if [ -z "$best_ver" ] || [ "$(ver_cmp "$ver" "$best_ver")" -gt 0 ]; then
        best_ver="$ver"
        best_id="$entry"
      fi
    done < <(find "$vdir" -maxdepth 1 -mindepth 1 -type d -name "fabric-loader-*-1.19.4" -exec basename {} \;)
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
    p="$(printf '%s' "$p" | sed -E 's/\\(["\\$`])/\1/g')"
  else
    p="$(printf '%s' "$p" | sed -E 's/\\(.)/\1/g')"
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
  if ! is_interactive; then
    return 1
  fi
  if [ -z "${DISPLAY:-}" ] && [ -z "${WAYLAND_DISPLAY:-}" ]; then
    return 1
  fi
  if command -v zenity >/dev/null 2>&1 || command -v kdialog >/dev/null 2>&1 || command -v yad >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

open_native_folder_dialog() {
  if ! has_native_folder_dialog; then
    return 1
  fi
  local dlg_title picked=""
  dlg_title="$(t '選擇 Minecraft 遊戲資料夾' 'Select Minecraft Game Directory')"
  if command -v zenity >/dev/null 2>&1; then
    picked="$(zenity --file-selection --directory --title="$dlg_title" 2>/dev/null || true)"
  elif command -v kdialog >/dev/null 2>&1; then
    picked="$(kdialog --getexistingdirectory "$HOME" --title "$dlg_title" 2>/dev/null || true)"
  elif command -v yad >/dev/null 2>&1; then
    picked="$(yad --file --directory --title="$dlg_title" 2>/dev/null || true)"
  fi
  picked="${picked//$'\r'/}"
  picked="${picked%%$'\n'*}"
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
        if mkdir -p "$cleaned" 2>/dev/null; then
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
  if curl -fsSI --max-time 6 "${MIRROR_PRIMARY}/pack.toml" >/dev/null 2>&1; then
    PACK_URL="${MIRROR_PRIMARY}/pack.toml"
    return 0
  fi
  if curl -fsSI --max-time 8 "${MIRROR_BACKUP}/pack.toml" >/dev/null 2>&1; then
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
  if [ "${#pool[@]}" -le 3 ]; then
    printf '%s\n' "${pool[@]}"
    return
  fi
  local -a scored=()
  local diff
  for v in "${pool[@]}"; do
    diff=$((v - rec))
    [ "$diff" -lt 0 ] && diff=$((-diff))
    scored+=("$(printf '%02d:%02d' "$diff" "$v")")
  done
  printf '%s\n' "${scored[@]}" | sort | head -n 3 | awk -F: '{print int($2)}' | sort -n
}

parse_custom_ram() {
  local raw="$1" max_safe="$2" upper
  upper="$(printf '%s' "$raw" | tr '[:lower:]' '[:upper:]' | tr -d '[:space:]')"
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

# === 9 Auto-Configured Launchers + Universal Launcher Discovery ===
# Output per launcher: lid<TAB>display_name<TAB>mode(auto|universal)<TAB>can_create(0|1)<TAB>config_path<TAB>count
discover_launchers() {
  local xdg_data="${XDG_DATA_HOME:-$HOME/.local/share}"
  local flatpak_base="$HOME/.var/app"
  local prism_dirs="${JTMTR_TEST_PRISM_DIR:-$xdg_data/PrismLauncher/instances:$flatpak_base/org.prismlauncher.PrismLauncher/data/PrismLauncher/instances}"
  local multimc_dirs="${JTMTR_TEST_MULTIMC_DIR:-$xdg_data/multimc/instances:$xdg_data/MultiMC/instances}"
  local polymc_dirs="${JTMTR_TEST_POLYMC_DIR:-$xdg_data/PolyMC/instances:$flatpak_base/org.polymc.PolyMC/data/PolyMC/instances}"
  local freesm_dirs="${JTMTR_TEST_FREESM_DIR:-$xdg_data/FreesmLauncher/instances:$flatpak_base/org.freesmlauncher.FreesmLauncher/data/FreesmLauncher/instances}"
  local elyprism_dirs="${JTMTR_TEST_ELYPRISM_DIR:-$xdg_data/ElyPrismLauncher/instances:$flatpak_base/org.elyprismlauncher.ElyPrismLauncher/data/ElyPrismLauncher/instances}"
  local ultimmc_dirs="${JTMTR_TEST_ULTIMMC_DIR:-$xdg_data/UltimMC/instances}"
  local sk_dir="${JTMTR_TEST_SKLAUNCHER_DIR:-}"
  local tl_dir="${JTMTR_TEST_TLAUNCHER_DIR:-}"
  local modrinth_dirs="${JTMTR_TEST_MODRINTH_DIR:-$xdg_data/ModrinthApp/profiles:$flatpak_base/com.modrinth.ModrinthApp/data/ModrinthApp/profiles}"

  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$MC_DIR" "$LANG_CODE" "$prism_dirs" "$multimc_dirs" "$polymc_dirs" "$freesm_dirs" "$elyprism_dirs" "$ultimmc_dirs" "$sk_dir" "$tl_dir" "$modrinth_dirs" "$HOME" << 'PY'
import json, os, sys

mc_dir, lang = sys.argv[1], sys.argv[2]
prism_families = [
    ("prism", "Prism Launcher", sys.argv[3]),
    ("multimc", "MultiMC", sys.argv[4]),
    ("polymc", "PolyMC", sys.argv[5]),
    ("freesm", "Freesm Launcher", sys.argv[6]),
    ("elyprism", "ElyPrismLauncher", sys.argv[7]),
    ("ultimmc", "UltimMC", sys.argv[8]),
]
sk_override, tl_override, modrinth_dirs, home = sys.argv[9:13]

def count_json_profiles(path):
    if not os.path.isfile(path):
        return 0
    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            d = json.load(f)
        p = d.get("profiles") if isinstance(d, dict) else None
        if isinstance(p, dict):
            return sum(1 for v in p.values() if isinstance(v, dict))
    except Exception:
        pass
    return 0

def count_prism_instances(dirs_str):
    total = 0
    valid_dirs = []
    for root in [x for x in dirs_str.split(":") if x]:
        if not os.path.isdir(root):
            continue
        found_here = 0
        try:
            for entry in os.listdir(root):
                if os.path.isfile(os.path.join(root, entry, "instance.cfg")):
                    found_here += 1
        except Exception:
            pass
        if found_here > 0 or os.path.isfile(os.path.join(root, "instgroups.json")):
            valid_dirs.append(root)
            total += found_here
    return total, ":".join(valid_dirs)

results = []

# 1. Official Minecraft Launcher
off_prof = os.path.join(mc_dir, "launcher_profiles.json")
if os.path.isfile(off_prof) or os.path.isdir(os.path.join(mc_dir, "versions")):
    lbl = "官方 Minecraft 啟動器" if lang == "zh" else "Official Minecraft Launcher"
    results.append(("official", lbl, "auto", "1", off_prof, str(count_json_profiles(off_prof))))

# 2-7. Prism family (6 launchers)
for lid, name, dstr in prism_families:
    cnt, active_dirs = count_prism_instances(dstr)
    if active_dirs:
        results.append((lid, name, "auto", "0", active_dirs, str(cnt)))

# 8. SKlauncher
sk_prof = ""
sk_markers = []
if sk_override:
    sk_markers.append(sk_override)
else:
    sk_markers.extend([
        os.path.join(mc_dir, "sklauncher"),
        os.path.join(home, ".sklauncher"),
        os.path.join(home, ".config", "sklauncher"),
    ])
for mk in sk_markers:
    if os.path.isdir(mk) or os.path.isfile(mk):
        cand = os.path.join(mk, "launcher_profiles.json") if os.path.isdir(mk) else mk
        if os.path.isfile(cand):
            sk_prof = cand
        elif os.path.isfile(off_prof):
            sk_prof = off_prof
        else:
            sk_prof = os.path.join(mc_dir, "launcher_profiles.json")
        break
if sk_prof:
    shared_note = ""
    if os.path.abspath(sk_prof) == os.path.abspath(off_prof):
        shared_note = "（共用 .minecraft）" if lang == "zh" else " (shared .minecraft)"
    results.append(("sklauncher", f"SKlauncher{shared_note}", "auto", "1", sk_prof, str(count_json_profiles(sk_prof))))

# 9. TLauncher
tl_prof = ""
tl_cands = []
if tl_override:
    tl_cands.append(os.path.join(tl_override, "TlauncherProfiles.json") if os.path.isdir(tl_override) else tl_override)
else:
    tl_cands.append(os.path.join(mc_dir, "TlauncherProfiles.json"))
for c in tl_cands:
    if os.path.isfile(c):
        tl_prof = c
        break
if not tl_prof and os.path.isdir(os.path.join(home, ".tlauncher")) and os.path.isfile(os.path.join(mc_dir, "TlauncherProfiles.json")):
    tl_prof = os.path.join(mc_dir, "TlauncherProfiles.json")
if tl_prof:
    results.append(("tlauncher", "TLauncher", "auto", "0", tl_prof, str(count_json_profiles(tl_prof))))

# Universal launchers (detected directory -> Universal Safe Mode)
mr_cnt = 0
mr_active = []
for root in [x for x in modrinth_dirs.split(":") if x]:
    if os.path.isdir(root):
        try:
            subs = [d for d in os.listdir(root) if os.path.isdir(os.path.join(root, d))]
            if subs:
                mr_active.append(root)
                mr_cnt += len(subs)
        except Exception:
            pass
if mr_active:
    results.append(("modrinth", "Modrinth App", "universal", "0", ":".join(mr_active), str(mr_cnt)))

for ulid, uname, uroot in [
    ("atlauncher", "ATLauncher", os.path.join(home, ".local", "share", "atlauncher", "instances")),
    ("gdlauncher", "GDLauncher", os.path.join(home, ".config", "gdlauncher_next", "instances")),
    ("xmcl", "XMCL", os.path.join(home, ".local", "share", "xmcl", "instances")),
    ("pollymc", "PollyMC", os.path.join(home, ".local", "share", "PollyMC", "instances")),
    ("fjord", "Fjord Launcher", os.path.join(home, ".local", "share", "FjordLauncher", "instances")),
]:
    if os.path.isdir(uroot):
        try:
            subs = [d for d in os.listdir(uroot) if os.path.isdir(os.path.join(uroot, d))]
            if subs:
                results.append((ulid, uname, "universal", "0", uroot, str(len(subs))))
        except Exception:
            pass

for row in results:
    print("\t".join(row))
PY
  else
    # Fallback without python3: detect Official & Prism directories
    if [ -f "$MC_DIR/launcher_profiles.json" ] || [ -d "$MC_DIR/versions" ]; then
      printf 'official\t%s\tauto\t1\t%s\t0\n' "$(t '官方 Minecraft 啟動器' 'Official Minecraft Launcher')" "$MC_DIR/launcher_profiles.json"
    fi
    local p_root
    IFS=':' read -r -a p_arr <<< "$prism_dirs"
    for p_root in "${p_arr[@]}"; do
      if [ -d "$p_root" ]; then
        printf 'prism\tPrism Launcher\tauto\t0\t%s\t0\n' "$p_root"
        break
      fi
    done
    if [ -f "$MC_DIR/TlauncherProfiles.json" ]; then
      printf 'tlauncher\tTLauncher\tauto\t0\t%s\t0\n' "$MC_DIR/TlauncherProfiles.json"
    fi
  fi
}

# Scan profiles/instances for a chosen launcher
# Output: kind<TAB>key<TAB>name<TAB>ver<TAB>gdir<TAB>group
scan_launcher_profiles() {
  local lid="$1"
  local cfg_path="$2"
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$lid" "$cfg_path" "$MC_DIR" "$LANG_CODE" << 'PY'
import json, os, sys

lid, cfg_path, mc_dir, lang = sys.argv[1:5]

def clean(s):
    return str(s or "").replace("\t", " ").replace("\n", " ").replace("\r", " ").strip()

def relevance(text):
    t = text.lower()
    sc = 0
    if "justintse257mtr" in t: sc += 100
    if "mtr" in t: sc += 40
    if "1.19.4" in t: sc += 30
    if "fabric" in t: sc += 20
    return sc

items = []
unknown_ver = "未設定" if lang == "zh" else "Unset"

if lid in ("official", "sklauncher", "tlauncher"):
    if os.path.isfile(cfg_path):
        try:
            with open(cfg_path, "r", encoding="utf-8-sig") as f:
                data = json.load(f)
            profiles = data.get("profiles") if isinstance(data, dict) else {}
            if isinstance(profiles, dict):
                for k, v in profiles.items():
                    if not isinstance(v, dict):
                        continue
                    name = clean(v.get("name") or k)
                    ver = clean(v.get("lastVersionId") or unknown_ver)
                    gdir = clean(v.get("gameDir") or "")
                    if not gdir:
                        gdir = os.path.dirname(os.path.abspath(cfg_path))
                    sc = relevance(f"{k} {name} {ver} {gdir}")
                    items.append((-sc, name.lower(), lid, clean(k), name, ver, gdir, ""))
        except Exception:
            pass
elif lid in ("prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc"):
    for root in [x for x in cfg_path.split(":") if x]:
        if not os.path.isdir(root):
            continue
        group_map = {}
        gf = os.path.join(root, "instgroups.json")
        if os.path.isfile(gf):
            try:
                with open(gf, "r", encoding="utf-8-sig") as f:
                    gd = json.load(f)
                groups = gd.get("groups") if isinstance(gd, dict) else {}
                if isinstance(groups, dict):
                    for gname, gval in groups.items():
                        if isinstance(gval, dict) and isinstance(gval.get("instances"), list):
                            for iid in gval["instances"]:
                                group_map[str(iid)] = clean(gname)
            except Exception:
                pass
        for entry in sorted(os.listdir(root)):
            inst_root = os.path.join(root, entry)
            icfg = os.path.join(inst_root, "instance.cfg")
            if not os.path.isfile(icfg):
                continue
            name = entry
            try:
                with open(icfg, "r", encoding="utf-8-sig", errors="replace") as f:
                    for line in f:
                        if line.startswith("name="):
                            name = clean(line.split("=", 1)[1]) or entry
                            break
            except Exception:
                pass
            mc_ver, fab_ver = "", ""
            mmc = os.path.join(inst_root, "mmc-pack.json")
            if os.path.isfile(mmc):
                try:
                    with open(mmc, "r", encoding="utf-8-sig") as f:
                        md = json.load(f)
                    for c in md.get("components", []):
                        uid = c.get("uid", "")
                        if uid == "net.minecraft": mc_ver = clean(c.get("version", ""))
                        elif uid == "net.fabricmc.fabric-loader": fab_ver = clean(c.get("version", ""))
                except Exception:
                    pass
            ver_label = f"MC {mc_ver}" if mc_ver else ("未知版本" if lang == "zh" else "Unknown version")
            if fab_ver:
                ver_label += f" / Fabric {fab_ver}"
            grp = group_map.get(entry, "")
            dot_mc = os.path.join(inst_root, ".minecraft")
            plain_mc = os.path.join(inst_root, "minecraft")
            gdir = plain_mc if (os.path.isdir(plain_mc) and not os.path.isdir(dot_mc)) else dot_mc
            sc = relevance(f"{entry} {name} {grp} {ver_label}")
            items.append((-sc, name.lower(), lid, clean(inst_root), name, ver_label, clean(gdir), grp))
else:
    # Universal launcher instance folders
    for root in [x for x in cfg_path.split(":") if x]:
        if not os.path.isdir(root):
            continue
        for entry in sorted(os.listdir(root)):
            inst_root = os.path.join(root, entry)
            if not os.path.isdir(inst_root):
                continue
            dot_mc = os.path.join(inst_root, ".minecraft")
            plain_mc = os.path.join(inst_root, "minecraft")
            if os.path.isdir(dot_mc):
                gdir = dot_mc
            elif os.path.isdir(plain_mc):
                gdir = plain_mc
            else:
                gdir = inst_root
            sc = relevance(f"{entry} {gdir}")
            items.append((-sc, entry.lower(), "universal", clean(inst_root), clean(entry), lid, clean(gdir), ""))

items.sort(key=lambda x: (x[0], x[1], x[3]))
for _, _, kind, key, name, ver, gdir, grp in items:
    print(f"{kind}\t{key}\t{name}\t{ver}\t{gdir}\t{grp}")
PY
  elif [ "$HAS_JQ" -eq 1 ] && [ -f "$cfg_path" ] && { [ "$lid" = "official" ] || [ "$lid" = "sklauncher" ] || [ "$lid" = "tlauncher" ]; }; then
    jq -r --arg lid "$lid" --arg defdir "$(dirname "$cfg_path")" \
      '.profiles // {} | to_entries[] | select(.value | type == "object") | [$lid, .key, (.value.name // .key), (.value.lastVersionId // "Unset"), (.value.gameDir // $defdir), ""] | @tsv' \
      "$cfg_path" 2>/dev/null || true
  fi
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
    # --- Page 1: Detected Launchers ---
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
                SEL_NAME="$(basename "$fdir")"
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
            SEL_NAME="$(basename "$PICKED_FOLDER")"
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

    # --- Page 2: Profiles / Instances for selected launcher ---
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
          hay="$(printf '%s %s %s' "${P_NAMES[$pi]}" "${P_GROUPS[$pi]}" "${P_VERS[$pi]}" | tr '[:upper:]' '[:lower:]')"
          kw_lc="$(printf '%s' "$filter_kw" | tr '[:upper:]' '[:lower:]')"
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

# === Java Discovery (includes ~/.minecraft/runtime & Flatpak JREs) ===
find_java() {
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ] && "$JAVA_HOME/bin/java" -version >/dev/null 2>&1; then
    printf '%s\n' "$JAVA_HOME/bin/java"; return 0
  fi
  local cand search_dir
  for search_dir in \
    "$MC_DIR/runtime" \
    "${XDG_DATA_HOME:-$HOME/.local/share}/PrismLauncher/java" \
    "$HOME/.var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/java" \
    "$HOME/.var/app/org.freesmlauncher.FreesmLauncher/data/FreesmLauncher/java" \
    "$HOME/.var/app/org.polymc.PolyMC/data/PolyMC/java" \
    "$HOME/.var/app/org.elyprismlauncher.ElyPrismLauncher/data/ElyPrismLauncher/java" \
    "$HOME/.var/app/com.modrinth.ModrinthApp/data/ModrinthApp/meta/java_versions" \
    "${XDG_DATA_HOME:-$HOME/.local/share}/ModrinthApp/meta/java_versions" \
    "$HOME/.tlauncher/jvms"; do
    if [ -d "$search_dir" ]; then
      while IFS= read -r cand; do
        if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
          printf '%s\n' "$cand"; return 0
        fi
      done < <(find "$search_dir" -maxdepth 6 \( -type f -o -type l \) -name "java" -path "*/bin/java" 2>/dev/null)
    fi
  done
  local sys_java
  sys_java="$(command -v java 2>/dev/null || true)"
  if [ -n "$sys_java" ] && "$sys_java" -version >/dev/null 2>&1; then
    printf '%s\n' "$sys_java"; return 0
  fi
  for search_dir in "$HOME/.sdkman/candidates/java" "/usr/lib/jvm" "/usr/lib64/jvm" "/opt/java" "/opt/jdk"; do
    if [ -d "$search_dir" ]; then
      while IFS= read -r cand; do
        if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
          printf '%s\n' "$cand"; return 0
        fi
      done < <(find "$search_dir" -maxdepth 6 \( -type f -o -type l \) -name "java" -path "*/bin/java" 2>/dev/null)
    fi
  done
  return 1
}

# === Duplicate Mod ID Scanner (runs whenever mods/ already has .jar files) ===
check_duplicate_mod_ids() {
  local target_dir="$1"
  local mods_dir="$target_dir/mods"
  [ -d "$mods_dir" ] || return 0

  local has_jars=0
  local jf
  for jf in "$mods_dir"/*.jar; do
    if [ -f "$jf" ]; then has_jars=1; break; fi
  done
  [ "$has_jars" -eq 0 ] && return 0

  local dup_report=""
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    dup_report="$(python3 - "$target_dir" << 'PY'
import json, os, sys, zipfile

target_dir = sys.argv[1]
mods_dir = os.path.join(target_dir, "mods")
state_file = os.path.join(target_dir, ".unsup-state.json")

managed = set()
if os.path.isfile(state_file):
    try:
        st = json.load(open(state_file, "r", encoding="utf-8-sig"))
        pw = st.get("packwiz") if isinstance(st, dict) else {}
        if isinstance(pw, dict):
            for k in (pw.get("lastState") or {}).keys():
                managed.add(os.path.normpath(str(k)))
            for v in (pw.get("metafileFiles") or {}).values():
                managed.add(os.path.normpath(str(v)))
    except Exception:
        pass

id_map = {}
for fn in sorted(os.listdir(mods_dir)):
    if not fn.lower().endswith(".jar"):
        continue
    full = os.path.join(mods_dir, fn)
    if not os.path.isfile(full):
        continue
    try:
        with zipfile.ZipFile(full, "r") as zf:
            if "fabric.mod.json" not in zf.namelist():
                continue
            data = json.loads(zf.read("fabric.mod.json").decode("utf-8", errors="replace"))
            mid = str(data.get("id") or "").strip()
            if not mid or mid in ("minecraft", "java", "fabricloader"):
                continue
            rel = os.path.normpath(os.path.join("mods", fn))
            is_pack = "1" if rel in managed else "0"
            id_map.setdefault(mid, []).append((fn, is_pack))
    except Exception:
        continue

for mid, entries in sorted(id_map.items()):
    if len(entries) > 1:
        parts = [f"{fn}:{is_p}" for fn, is_p in entries]
        print(f"{mid}\t" + "|".join(parts))
PY
)"
  elif command -v unzip >/dev/null 2>&1 && [ "$HAS_JQ" -eq 1 ]; then
    local tmp_map
    tmp_map="$(mktemp)"
    for jf in "$mods_dir"/*.jar; do
      [ -f "$jf" ] || continue
      local mid=""
      mid="$(unzip -p "$jf" fabric.mod.json 2>/dev/null | jq -r '.id // empty' 2>/dev/null || true)"
      if [ -n "$mid" ] && [ "$mid" != "minecraft" ] && [ "$mid" != "java" ] && [ "$mid" != "fabricloader" ]; then
        printf '%s\t%s\n' "$mid" "$(basename "$jf")" >> "$tmp_map"
      fi
    done
    dup_report="$(awk -F'\t' '{c[$1]++; f[$1]=(f[$1]?f[$1]"|":"")$2":0"} END{for(k in c) if(c[k]>1) print k"\t"f[k]}' "$tmp_map" | sort)"
    rm -f "$tmp_map"
  fi

  [ -z "$dup_report" ] && return 0

  echo ""
  echo "$(t '⚠️  在 mods/ 偵測到重複的模組（同一模組 ID 有多個檔案），可能導致遊戲無法啟動：' '⚠️  Duplicate mod IDs detected in mods/, which may prevent Minecraft from starting:')"
  local -a movable_jars=()
  local mid entries_str
  while IFS=$'\t' read -r mid entries_str; do
    [ -z "$mid" ] && continue
    echo "   • ${mid}:"
    local item fn is_p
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

# === Lightweight Bootstrap .mrpack Export ===
export_bootstrap_mrpack() {
  local target_dir="$1"
  local out_path="$target_dir/JustinTse257MTR-1.19.4-Fabric.mrpack"
  local jar_path="$target_dir/unsup.jar"
  local ini_path="$target_dir/unsup.ini"
  [ -f "$jar_path" ] && [ -f "$ini_path" ] || return 0

  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$out_path" "$jar_path" "$ini_path" "$SCRIPT_VERSION" << 'PY'
import json, sys, zipfile

out_path, jar_path, ini_path, ver = sys.argv[1:5]
manifest = {
    "formatVersion": 1,
    "game": "minecraft",
    "versionId": ver,
    "name": "JustinTse257MTR",
    "summary": "Auto-sync bootstrap pack for JustinTse257MTR (MC 1.19.4 + Fabric 0.18.4)",
    "files": [],
    "dependencies": {
        "minecraft": "1.19.4",
        "fabric-loader": "0.18.4"
    }
}
tmp_path = out_path + ".tmp"
with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.writestr("modrinth.index.json", json.dumps(manifest, indent=2) + "\n")
    zf.write(jar_path, "overrides/unsup.jar")
    zf.write(ini_path, "overrides/unsup.ini")
import os
os.replace(tmp_path, out_path)
PY
  elif command -v zip >/dev/null 2>&1; then
    local stage_dir
    stage_dir="$(mktemp -d)"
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
    (cd "$stage_dir" && zip -rq "$out_path.tmp" modrinth.index.json overrides)
    mv -f "$out_path.tmp" "$out_path"
    rm -rf "$stage_dir"
  else
    return 0
  fi

  if [ -s "$out_path" ]; then
    echo "$(t "📦 已匯出輕量引導型 .mrpack：${out_path}" "📦 Exported lightweight bootstrap .mrpack: ${out_path}")"
  fi
}

# === Clipboard Opt-in Copy (Wayland -> X11 -> Print) ===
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
      if [ -n "${WAYLAND_DISPLAY:-}" ] && command -v wl-copy >/dev/null 2>&1; then
        printf '%s' "$agent_arg" | wl-copy 2>/dev/null && echo "$(t '✅ 已複製到剪貼簿（Wayland）。' '✅ Copied to clipboard (Wayland).')" && return 0
      fi
      if command -v xclip >/dev/null 2>&1 && [ -n "${DISPLAY:-}" ]; then
        printf '%s' "$agent_arg" | xclip -selection clipboard 2>/dev/null && echo "$(t '✅ 已複製到剪貼簿（xclip）。' '✅ Copied to clipboard (xclip).')" && return 0
      fi
      if command -v xsel >/dev/null 2>&1 && [ -n "${DISPLAY:-}" ]; then
        printf '%s' "$agent_arg" | xsel --clipboard --input 2>/dev/null && echo "$(t '✅ 已複製到剪貼簿（xsel）。' '✅ Copied to clipboard (xsel).')" && return 0
      fi
      echo "$(t "ℹ️  系統未安裝剪貼簿工具，請手動複製：${agent_arg}" "ℹ️  No clipboard utility available. Please copy manually: ${agent_arg}")"
      ;;
    *) ;;
  esac
}

# === Localized Desktop Directory & GNOME Trust Helper ===
resolve_desktop_dir() {
  local d=""
  if command -v xdg-user-dir >/dev/null 2>&1; then
    d="$(xdg-user-dir DESKTOP 2>/dev/null || true)"
  fi
  if [ -z "$d" ] || [ "$d" = "$HOME" ]; then
    local ud_file="${XDG_CONFIG_HOME:-$HOME/.config}/user-dirs.dirs"
    if [ -f "$ud_file" ]; then
      local line val
      line="$(grep -E '^XDG_DESKTOP_DIR=' "$ud_file" 2>/dev/null | tail -n 1 || true)"
      if [ -n "$line" ]; then
        val="${line#XDG_DESKTOP_DIR=}"
        val="${val%\"}"
        val="${val#\"}"
        val="${val//\$HOME/$HOME}"
        [ -n "$val" ] && d="$val"
      fi
    fi
  fi
  if [ -z "$d" ] || [ "$d" = "$HOME" ]; then
    d="${XDG_DESKTOP_DIR:-$HOME/Desktop}"
  fi
  printf '%s' "$d"
}

inherit_user_configs() {
  local target_dir="$1" cfg_file
  for cfg_file in "options.txt" "servers.dat"; do
    if [ -f "$MC_DIR/$cfg_file" ] && [ ! -e "$target_dir/$cfg_file" ]; then
      cp -p "$MC_DIR/$cfg_file" "$target_dir/$cfg_file"
      echo "$(t "✅ 已從原 .minecraft 目錄繼承 ${cfg_file}（按鍵設定／伺服器列表）" "✅ Carried over ${cfg_file} from existing .minecraft directory")"
    fi
  done
}

# === Auto-Write with .bak + Structure Verification + Auto-Fallback ===
write_auto_launcher_config() {
  local kind="$1" cfg_path="$2" sel_key="$3" inst_dir="$4" fabric_ver="$5" ram_val="$6" profile_name="${7:-JustinTse257MTR}"

  if [ "$kind" = "standalone" ] || [ "$kind" = "official" ] || [ "$kind" = "sklauncher" ] || [ "$kind" = "tlauncher" ]; then
    if [ ! -f "$cfg_path" ]; then
      return 1
    fi
    if [ "$HAS_PYTHON3" -ne 1 ]; then
      return 1
    fi
    local bak_path="${cfg_path}.bak"
    if [ -f "$bak_path" ]; then
      bak_path="${cfg_path}.bak.$(date +%Y%m%d%H%M%S)"
    fi
    cp -p "$cfg_path" "$bak_path"
    local tmp_prof="${cfg_path}.tmp.$$"

    if ! python3 - "$kind" "$cfg_path" "$tmp_prof" "$sel_key" "$inst_dir" "$fabric_ver" "$ram_val" "$profile_name" << 'PY'
import datetime, json, re, sys

kind, cfg_path, tmp_path, sel_key, inst_dir, fabric_ver, ram_val, prof_name = sys.argv[1:9]
prof_name = str(prof_name or "JustinTse257MTR").strip() or "JustinTse257MTR"
with open(cfg_path, "r", encoding="utf-8-sig") as f:
    data = json.load(f)
if not isinstance(data, dict):
    raise SystemExit("Root JSON is not an object")
profiles = data.get("profiles")
if not isinstance(profiles, dict):
    if kind == "standalone":
        profiles = {}
        data["profiles"] = profiles
    else:
        raise SystemExit("Missing profiles dictionary")

def patch_args(cur):
    cur = str(cur or "").strip()
    if re.search(r'(?:^|\s)-Xmx\S+', cur):
        cur = re.sub(r'(?:^|\s)-Xmx\S+', f' -Xmx{ram_val}', cur).strip()
    else:
        cur = f"{cur} -Xmx{ram_val}".strip()
    if not re.search(r'(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)', cur):
        cur = f"-javaagent:unsup.jar {cur}".strip()
    return cur

if kind == "standalone":
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    existing = profiles.get("JustinTse257MTR")
    created = existing.get("created", now) if isinstance(existing, dict) else now
    profiles["JustinTse257MTR"] = {
        "name": prof_name,
        "type": "custom",
        "created": created,
        "lastUsed": now,
        "icon": "Rail",
        "lastVersionId": fabric_ver,
        "gameDir": inst_dir,
        "javaArgs": f"-javaagent:unsup.jar -Xmx{ram_val}"
    }
    verify_key = "JustinTse257MTR"
else:
    prof = profiles.get(sel_key)
    if not isinstance(prof, dict):
        raise SystemExit("Selected profile not found")
    prof["javaArgs"] = patch_args(prof.get("javaArgs"))
    verify_key = sel_key

with open(tmp_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")

# Post-write structural verification
with open(tmp_path, "r", encoding="utf-8") as f:
    check = json.load(f)
vp = check.get("profiles", {}).get(verify_key)
if not isinstance(vp, dict) or "-javaagent:unsup.jar" not in str(vp.get("javaArgs") or ""):
    raise SystemExit("Post-write verification failed")
PY
    then
      rm -f "$tmp_prof"
      cp -p "$bak_path" "$cfg_path" 2>/dev/null || true
      return 1
    fi
    mv -f "$tmp_prof" "$cfg_path"
    return 0
  fi

  # Prism family (6 launchers: prism, multimc, polymc, freesm, elyprism, ultimmc)
  case "$kind" in
    prism|multimc|polymc|freesm|elyprism|ultimmc)
      local icfg="${sel_key}/instance.cfg"
      [ -f "$icfg" ] || return 1
      local bak_cfg="${icfg}.bak"
      [ -f "$bak_cfg" ] && bak_cfg="${icfg}.bak.$(date +%Y%m%d%H%M%S)"
      cp -p "$icfg" "$bak_cfg"
      local tmp_cfg="${icfg}.tmp.$$"

      if [ "$HAS_PYTHON3" -eq 1 ]; then
        if ! python3 - "$icfg" "$tmp_cfg" "$ram_val" << 'PY'
import re, sys

cfg_path, tmp_path, ram_val = sys.argv[1:4]
lines = open(cfg_path, "r", encoding="utf-8-sig", errors="replace").read().splitlines()
has_ov, has_jvm = False, False
out = []
for line in lines:
    if line.startswith("OverrideJavaArgs="):
        out.append("OverrideJavaArgs=true")
        has_ov = True
    elif line.startswith("JvmArgs="):
        cur = line.split("=", 1)[1].strip()
        if re.search(r'(?:^|\s)-Xmx\S+', cur):
            cur = re.sub(r'(?:^|\s)-Xmx\S+', f' -Xmx{ram_val}', cur).strip()
        else:
            cur = f"{cur} -Xmx{ram_val}".strip()
        if not re.search(r'(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)', cur):
            cur = f"-javaagent:unsup.jar {cur}".strip()
        out.append(f"JvmArgs={cur}")
        has_jvm = True
    else:
        out.append(line)
if not has_ov:
    out.append("OverrideJavaArgs=true")
if not has_jvm:
    out.append(f"JvmArgs=-javaagent:unsup.jar -Xmx{ram_val}")
content = "\n".join(out) + "\n"
with open(tmp_path, "w", encoding="utf-8") as f:
    f.write(content)

# Verify written structure
vtext = open(tmp_path, "r", encoding="utf-8").read()
if "OverrideJavaArgs=true" not in vtext or "-javaagent:unsup.jar" not in vtext:
    raise SystemExit("Post-write instance.cfg verification failed")
PY
        then
          rm -f "$tmp_cfg"
          cp -p "$bak_cfg" "$icfg" 2>/dev/null || true
          return 1
        fi
      else
        awk -v ram="$ram_val" '
          BEGIN { ov=0; jvm=0 }
          /^OverrideJavaArgs=/ { print "OverrideJavaArgs=true"; ov=1; next }
          /^JvmArgs=/ {
            val=substr($0, 9)
            if (val ~ /(^|[[:space:]])-Xmx[^[:space:]]+/) { sub(/(^|[[:space:]])-Xmx[^[:space:]]+/, " -Xmx" ram, val) }
            else { val = val " -Xmx" ram }
            if (val !~ /-javaagent:("unsup\.jar"|unsup\.jar)/) { val = "-javaagent:unsup.jar " val }
            gsub(/^[[:space:]]+|[[:space:]]+$/, "", val)
            print "JvmArgs=" val; jvm=1; next
          }
          { print }
          END {
            if (!ov) print "OverrideJavaArgs=true"
            if (!jvm) print "JvmArgs=-javaagent:unsup.jar -Xmx" ram
          }
        ' "$icfg" > "$tmp_cfg"
        if ! grep -q '^OverrideJavaArgs=true$' "$tmp_cfg" || ! grep -q -- '-javaagent:unsup\.jar' "$tmp_cfg"; then
          rm -f "$tmp_cfg"
          cp -p "$bak_cfg" "$icfg" 2>/dev/null || true
          return 1
        fi
      fi
      mv -f "$tmp_cfg" "$icfg"
      return 0
      ;;
  esac
  return 1
}

save_meta_linux() {
  local meta_path="$1" kind="$2" key="$3" name="$4" tdir="$5" ram="$6" lang="$7" lid="$8" lname="$9" cfg="${10}" shortcut="${11}" mode="${12}" ver="${13}"
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$meta_path" "$kind" "$key" "$name" "$tdir" "$ram" "$lang" "$lid" "$lname" "$cfg" "$shortcut" "$mode" "$ver" << 'PY'
import json, os, sys
meta_path, kind, key, name, target_dir, ram, lang, lid, lname, cfg_path, shortcut_path, mode, ver = sys.argv[1:14]
tmp_path = f"{meta_path}.tmp.{os.getpid()}"
with open(tmp_path, "w", encoding="utf-8") as f:
    json.dump({
        "kind": kind,
        "key": key,
        "name": name,
        "targetDir": target_dir,
        "ram": ram,
        "lang": lang,
        "launcherId": lid,
        "launcherName": lname,
        "configPath": cfg_path,
        "desktopShortcutPath": shortcut_path,
        "mode": mode,
        "scriptVersion": ver
    }, f, indent=2, ensure_ascii=False)
    f.write("\n")
os.replace(tmp_path, meta_path)
PY
  elif [ "$HAS_JQ" -eq 1 ]; then
    local tmp_meta="${meta_path}.tmp.$$"
    jq -n \
      --arg kind "$kind" --arg key "$key" --arg name "$name" \
      --arg targetDir "$tdir" --arg ram "$ram" --arg lang "$lang" \
      --arg lid "$lid" --arg lname "$lname" --arg cfg "$cfg" --arg sp "$shortcut" \
      --arg mode "$mode" --arg ver "$ver" \
      '{kind:$kind,key:$key,name:$name,targetDir:$targetDir,ram:$ram,lang:$lang,launcherId:$lid,launcherName:$lname,configPath:$cfg,desktopShortcutPath:$sp,mode:$mode,scriptVersion:$ver}' \
      > "$tmp_meta"
    mv -f "$tmp_meta" "$meta_path"
  fi
}

DST_REAL=""
install_unsup_core() {
  local target_dir="$1" launcher_id="$2"
  mkdir -p "$INST_DIR"
  resolve_pack_url

  echo ""
  echo "$(t '正在查詢並下載最新自動更新元件...' 'Fetching and verifying latest auto-updater...')"
  local unsup_json=""
  unsup_json="$(curl -fsSL --max-time 20 -H "User-Agent: JustinTse257MTR-Installer/${SCRIPT_VERSION}" "https://api.modrinth.com/v2/project/unsup/version" || true)"
  if [ -z "$unsup_json" ]; then
    echo "$(t '❌ 無法連線取得自動更新元件資訊，請檢查網路連線後重試。' '❌ Failed to fetch auto-updater metadata. Please check your internet connection.')"
    offer_anonymous_report "download_unsup_meta" "MODRINTH_API_FAILED" "Empty response from Modrinth version API" "$launcher_id"
    exit 1
  fi

  local unsup_meta=""
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    unsup_meta="$(printf '%s' "$unsup_json" | python3 -c '
import json, sys
versions = json.load(sys.stdin)
for v in versions:
    files = v.get("files") or []
    cand = [f for f in files if f.get("primary") and str(f.get("url","")).endswith(".jar")]
    if not cand:
        cand = [f for f in files if str(f.get("url","")).endswith(".jar")]
    if cand:
        u = str(cand[0].get("url") or "")
        h = str((cand[0].get("hashes") or {}).get("sha512") or "")
        print(f"{u}\t{h}")
        sys.exit(0)
sys.exit(1)
' || true)"
  elif [ "$HAS_JQ" -eq 1 ]; then
    unsup_meta="$(printf '%s' "$unsup_json" | jq -r '[.[].files[] | select(.url | endswith(".jar"))] | (map(select(.primary == true)) + .) | first | "\(.url // "")\t\(.hashes.sha512 // "")"' 2>/dev/null || true)"
  fi

  local unsup_url="${unsup_meta%%$'\t'*}"
  local unsup_sha512="${unsup_meta#*$'\t'}"
  [ "$unsup_url" = "$unsup_sha512" ] && unsup_sha512=""

  if [[ "$unsup_url" != https://cdn.modrinth.com/* ]] || [[ ! "$unsup_sha512" =~ ^[0-9a-fA-F]{128}$ ]]; then
    echo "$(t '❌ 自動更新元件來源或雜湊值驗證未通過，已中止安裝以策安全。' '❌ Auto-updater source or SHA-512 metadata check failed. Installation aborted for safety.')"
    offer_anonymous_report "verify_unsup_meta" "UNSUP_META_INVALID" "Invalid download origin or missing sha512" "$launcher_id"
    exit 1
  fi

  local tmp_jar="$INST_DIR/.unsup.jar.tmp.$$"
  if ! curl -fsSL --max-time 60 -H "User-Agent: JustinTse257MTR-Installer/${SCRIPT_VERSION}" "$unsup_url" -o "$tmp_jar" || [ ! -s "$tmp_jar" ]; then
    rm -f "$tmp_jar"
    echo "$(t '❌ 下載 unsup.jar 失敗，請稍後重試。' '❌ Failed to download unsup.jar. Please try again later.')"
    offer_anonymous_report "download_unsup_jar" "UNSUP_DOWNLOAD_FAILED" "Failed downloading unsup.jar" "$launcher_id"
    exit 1
  fi

  local actual_sha512="" expected_sha512=""
  if command -v sha512sum >/dev/null 2>&1; then
    actual_sha512="$(sha512sum "$tmp_jar" | awk '{print tolower($1)}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual_sha512="$(shasum -a 512 "$tmp_jar" | awk '{print tolower($1)}')"
  fi
  expected_sha512="$(printf '%s' "$unsup_sha512" | tr '[:upper:]' '[:lower:]')"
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

  # Copy physically (no symlinks, Flatpak-safe)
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
DESKTOP_DIR=""
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
SHORTCUT_NAME=""
SHORTCUT_FILE=""
SHORTCUT_COMMENT=""
DESKTOP_SHORTCUT_PATH=""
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

    DESKTOP_DIR="$(resolve_desktop_dir)"
    APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
    if [ "$LANG_CODE" = "en" ]; then
      SHORTCUT_NAME="JustinTse257MTR Manager"
      SHORTCUT_FILE="JustinTse257MTR Manager.desktop"
      SHORTCUT_COMMENT="Sync mods & resource packs, adjust RAM, or safely uninstall"
    else
      SHORTCUT_NAME="JustinTse257MTR 管理器"
      SHORTCUT_FILE="JustinTse257MTR 管理器.desktop"
      SHORTCUT_COMMENT="同步更新模組與資源包、重選可選模組、調整 RAM 或安全移除"
    fi
    if [ -n "$EX_SHORTCUT" ] && [ -f "$EX_SHORTCUT" ]; then
      DESKTOP_SHORTCUT_PATH="$EX_SHORTCUT"
    else
      DESKTOP_SHORTCUT_PATH="${DESKTOP_DIR}/${SHORTCUT_FILE}"
    fi

    printf '%s\n' "$DST_REAL" > "$STATE_FILE"
    save_meta_linux "$META_FILE" "$EX_KIND" "$EX_KEY" "$EX_NAME" "$DST_REAL" "$EX_RAM" "$LANG_CODE" "$EX_LAUNCHER_ID" "$RESOLVED_LNAME" "$EX_CFG_PATH" "$DESKTOP_SHORTCUT_PATH" "$EX_MODE" "$SCRIPT_VERSION"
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
echo "$(t '=== JustinTse257MTR 安裝程式 (Linux) ===' '=== JustinTse257MTR Installer (Linux) ===')"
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

# === Confirmed: Resolve Mirror, Download & Verify unsup.jar ===
install_unsup_core "$SEL_DIR" "$SEL_LAUNCHER_ID"

# Apply launcher config or fallback to Universal Safe Mode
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

# Always check duplicate mod IDs if target mods/ already contains .jar files (both Auto & Universal)
check_duplicate_mod_ids "$DST_REAL"

# Universal Safe Mode: immediate sync, duplicate check again after sync, .mrpack export, opt-in clipboard copy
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
  # Auto-write mode: fast install with optional immediate sync prompt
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

# === Desktop Manager Shortcut (localized xdg-user-dir + GNOME gio trust) ===
DESKTOP_DIR="$(resolve_desktop_dir)"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
if [ "$LANG_CODE" = "en" ]; then
  SHORTCUT_NAME="JustinTse257MTR Manager"
  SHORTCUT_FILE="JustinTse257MTR Manager.desktop"
  SHORTCUT_COMMENT="Sync mods & resource packs, adjust RAM, or safely uninstall"
else
  SHORTCUT_NAME="JustinTse257MTR 管理器"
  SHORTCUT_FILE="JustinTse257MTR 管理器.desktop"
  SHORTCUT_COMMENT="同步更新模組與資源包、重選可選模組、調整 RAM 或安全移除"
fi
DESKTOP_SHORTCUT_PATH="${DESKTOP_DIR}/${SHORTCUT_FILE}"

# Save state & metadata (including language, launcherName, launcher config path, shortcut path)
printf '%s\n' "$DST_REAL" > "$STATE_FILE"
save_meta_linux "$META_FILE" "$SEL_KIND" "$SEL_KEY" "$SEL_NAME" "$DST_REAL" "$SELECTED_RAM" "$LANG_CODE" "$SEL_LAUNCHER_ID" "$SEL_LAUNCHER_NAME" "$SEL_CFG_PATH" "$DESKTOP_SHORTCUT_PATH" "$EFFECTIVE_MODE" "$SCRIPT_VERSION"
fi
fi

# === Write Bilingual Desktop Manager (manager.sh) ===
mkdir -p "$INST_DIR"
TMP_MANAGER_SCRIPT="${MANAGER_SCRIPT}.tmp.$$"
cat << 'MANAGER_EOF' > "$TMP_MANAGER_SCRIPT"
#!/bin/bash
set -u

SCRIPT_VERSION="2027.01.02-1"
MANAGER_VERSION="2027.01.02-1"
MIRROR_PRIMARY="${JTMTR_MIRROR_PRIMARY:-https://justintse257mtr-server-web.jt257.is-a.dev/mirror/raw}"
MIRROR_BACKUP="${JTMTR_MIRROR_BACKUP:-https://justintse257mtr-server-web.pages.dev/mirror/raw}"
MC_DIR="$HOME/.minecraft"
DEFAULT_INST_DIR="$MC_DIR/instances/JustinTse257MTR"
STATE_FILE="$DEFAULT_INST_DIR/last_target.txt"
META_FILE="$DEFAULT_INST_DIR/last_target_meta.json"
MANAGER_SELF="$DEFAULT_INST_DIR/manager.sh"
APPS_SHORTCUT="${XDG_DATA_HOME:-$HOME/.local/share}/applications/JustinTse257MTR-manager.desktop"
LOCK_FILE="${TMPDIR:-/tmp}/jtmtr-installer-${UID:-0}.lock"
LOCK_DIR="${TMPDIR:-/tmp}/jtmtr-installer-${UID:-0}.lock.d"
LOCK_MODE=""
LOCK_FD=9

HAS_PYTHON3=0
if command -v python3 >/dev/null 2>&1 && python3 --version >/dev/null 2>&1; then
  HAS_PYTHON3=1
fi
HAS_JQ=0
if command -v jq >/dev/null 2>&1; then
  HAS_JQ=1
fi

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
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$META_FILE" "$field" "$default_val" << 'PY'
import json, sys
p, field, dv = sys.argv[1:4]
try:
    d = json.load(open(p, "r", encoding="utf-8-sig"))
    v = d.get(field)
    print(dv if v is None or v == "" else str(v))
except Exception:
    print(dv)
PY
  elif [ "$HAS_JQ" -eq 1 ]; then
    local val
    val="$(jq -r --arg f "$field" '.[$f] // empty' "$META_FILE" 2>/dev/null || true)"
    printf '%s' "${val:-$default_val}"
  else
    printf '%s' "$default_val"
  fi
}

write_meta_field() {
  local field="$1" value="$2"
  mkdir -p "$DEFAULT_INST_DIR"
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$META_FILE" "$field" "$value" << 'PY'
import json, os, sys
p, field, val = sys.argv[1:4]
data = {}
if os.path.isfile(p):
    try:
        data = json.load(open(p, "r", encoding="utf-8-sig"))
        if not isinstance(data, dict): data = {}
    except Exception:
        data = {}
data[field] = val
tmp = p + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")
os.replace(tmp, p)
PY
  elif [ "$HAS_JQ" -eq 1 ]; then
    local base="{}"
    [ -f "$META_FILE" ] && base="$(cat "$META_FILE")"
    printf '%s' "$base" | jq --arg f "$field" --arg v "$value" '.[$f] = $v' > "${META_FILE}.tmp" && mv -f "${META_FILE}.tmp" "$META_FILE"
  fi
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
  if [ "$LOCK_MODE" = "flock" ]; then
    eval "exec ${LOCK_FD}>&-" 2>/dev/null || true
    rm -f "$LOCK_FILE" 2>/dev/null || true
  elif [ "$LOCK_MODE" = "mkdir" ]; then
    rm -rf "$LOCK_DIR" 2>/dev/null || true
  fi
  LOCK_MODE=""
}

acquire_lock() {
  if [ "${JTMTR_SKIP_LOCK:-0}" = "1" ]; then
    return 0
  fi
  if command -v flock >/dev/null 2>&1; then
    eval "exec ${LOCK_FD}>\"$LOCK_FILE\"" 2>/dev/null || true
    if flock -n "$LOCK_FD" 2>/dev/null; then
      LOCK_MODE="flock"
      printf '%s\n' "$$" > "$LOCK_FILE" 2>/dev/null || true
      trap 'release_lock' EXIT
      return 0
    else
      echo "$(t '⚠️  偵測到另一個 JustinTse257MTR 安裝或管理視窗正在執行，請先關閉該視窗。' '⚠️  Another JustinTse257MTR installer or manager window is already running.')"
      exit 1
    fi
  else
    if mkdir "$LOCK_DIR" 2>/dev/null; then
      printf '%s\n' "$$" > "$LOCK_DIR/pid"
      LOCK_MODE="mkdir"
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
      LOCK_MODE="mkdir"
      trap 'release_lock' EXIT
      return 0
    fi
  fi
}

acquire_lock

resolve_desktop_dir() {
  local d=""
  if command -v xdg-user-dir >/dev/null 2>&1; then
    d="$(xdg-user-dir DESKTOP 2>/dev/null || true)"
  fi
  if [ -z "$d" ] || [ "$d" = "$HOME" ]; then
    local ud_file="${XDG_CONFIG_HOME:-$HOME/.config}/user-dirs.dirs"
    if [ -f "$ud_file" ]; then
      local line val
      line="$(grep -E '^XDG_DESKTOP_DIR=' "$ud_file" 2>/dev/null | tail -n 1 || true)"
      if [ -n "$line" ]; then
        val="${line#XDG_DESKTOP_DIR=}"
        val="${val%\"}"
        val="${val#\"}"
        val="${val//\$HOME/$HOME}"
        [ -n "$val" ] && d="$val"
      fi
    fi
  fi
  if [ -z "$d" ] || [ "$d" = "$HOME" ]; then
    d="${XDG_DESKTOP_DIR:-$HOME/Desktop}"
  fi
  printf '%s' "$d"
}

write_desktop_entry_file() {
  local dest="$1" lang="$2"
  local sname scomment
  if [ "$lang" = "en" ]; then
    sname="JustinTse257MTR Manager"
    scomment="Sync mods & resource packs, adjust RAM, or safely uninstall"
  else
    sname="JustinTse257MTR 管理器"
    scomment="同步更新模組與資源包、重選可選模組、調整 RAM 或安全移除"
  fi
  cat << EOF > "$dest"
[Desktop Entry]
Type=Application
Name=${sname}
Comment=${scomment}
Exec=bash "${MANAGER_SELF}"
Terminal=true
Categories=Game;
EOF
  chmod +x "$dest" 2>/dev/null || true
  if command -v gio >/dev/null 2>&1; then
    gio set "$dest" metadata::trusted true 2>/dev/null || true
  fi
}

toggle_language_and_rename_shortcut() {
  local old_lang="$LANG_CODE"
  local new_lang="en"
  [ "$old_lang" = "en" ] && new_lang="zh"
  LANG_CODE="$new_lang"
  write_meta_field "lang" "$new_lang"

  local saved_shortcut desktop_dir old_expected new_expected
  saved_shortcut="$(read_meta_field "desktopShortcutPath" "")"
  desktop_dir="$(resolve_desktop_dir)"
  if [ "$old_lang" = "en" ]; then
    old_expected="${desktop_dir}/JustinTse257MTR Manager.desktop"
    new_expected="${desktop_dir}/JustinTse257MTR 管理器.desktop"
  else
    old_expected="${desktop_dir}/JustinTse257MTR 管理器.desktop"
    new_expected="${desktop_dir}/JustinTse257MTR Manager.desktop"
  fi

  local check_path="${saved_shortcut:-$old_expected}"
  # Only rename if shortcut is still at its original expected path; silently skip if moved/renamed
  if [ -f "$check_path" ] && [ "$check_path" = "$old_expected" ]; then
    rm -f "$check_path" 2>/dev/null || true
    write_desktop_entry_file "$new_expected" "$new_lang"
    write_meta_field "desktopShortcutPath" "$new_expected"
  fi
  if [ -f "$APPS_SHORTCUT" ]; then
    write_desktop_entry_file "$APPS_SHORTCUT" "$new_lang"
  fi
  echo "$(t '✅ 已切換語言至繁體中文。' '✅ Language switched to English.')"
}

detect_running_launchers() {
  if [ -n "${JTMTR_TEST_RUNNING_LAUNCHERS:-}" ]; then
    printf '%s' "$JTMTR_TEST_RUNNING_LAUNCHERS"
    return 0
  fi
  local ps_dump=""
  ps_dump="$(ps -eo pid=,comm=,args= 2>/dev/null | awk -v self="$$" -v parent="${PPID:-0}" '
    $1 == self || $1 == parent { next }
    {
      comm = tolower($2)
      exe = tolower($3)
      $1 = ""; $2 = ""
      rest = tolower($0)
      if (comm ~ /^(java|javaw|flatpak|bwrap|electron|mono|dotnet)$/ || exe ~ /\/(java|javaw)$/) {
        print comm " " rest
      } else {
        print comm " " exe
      }
    }
  ' || true)"
  [ -z "$ps_dump" ] && return 0

  local -a found=()
  local label pattern
  while IFS='|' read -r label pattern; do
    [ -z "$label" ] && continue
    if printf '%s\n' "$ps_dump" | grep -Eq "$pattern"; then
      found+=("$label")
    fi
  done << 'EOF'
Official Minecraft Launcher|(^|[ /])minecraft-launc(her)?([[:space:]]|$)
Prism Launcher|(^|[ /])prismlauncher([[:space:]]|$)|org\.prismlauncher\.
Freesm Launcher|(^|[ /])freesmlauncher([[:space:]]|$)|org\.freesmlauncher\.
SKlauncher|sklauncher
MultiMC|(^|[ /])multimc([[:space:]]|$)
PolyMC|(^|[ /])polymc([[:space:]]|$)|org\.polymc\.
ElyPrismLauncher|elyprismlauncher
UltimMC|ultimmc
TLauncher|tlauncher
Modrinth App|modrinth-app|com\.modrinth\.modrinthapp|theseus_gui
HMCL|hmcl
PCL2-CE|pcl2[-_ ]?ce
PCL2|plain craft launcher|(^|[ /])pcl2([._ -]|$)
BakaXL|bakaxl
ATLauncher|atlauncher
CurseForge App|curseforge|overwolf
GDLauncher|gdlauncher
XMCL|x-minecraft-launcher|(^|[ /])xmcl([[:space:]]|$)
Legacy Launcher|legacy-launcher|tlegacy|llaunch
Fluent Launcher|fluentlauncher|fluent-launcher
ColorMC|colormc
PollyMC|pollymc
Fjord Launcher|fjordlauncher
FTB App|ftb-app|ftbapp
Technic Launcher|techniclauncher|technic-launcher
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
  local cand search_dir
  for search_dir in \
    "$MC_DIR/runtime" \
    "${XDG_DATA_HOME:-$HOME/.local/share}/PrismLauncher/java" \
    "$HOME/.var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/java" \
    "$HOME/.var/app/org.freesmlauncher.FreesmLauncher/data/FreesmLauncher/java" \
    "$HOME/.var/app/org.polymc.PolyMC/data/PolyMC/java" \
    "$HOME/.var/app/org.elyprismlauncher.ElyPrismLauncher/data/ElyPrismLauncher/java" \
    "$HOME/.var/app/com.modrinth.ModrinthApp/data/ModrinthApp/meta/java_versions" \
    "${XDG_DATA_HOME:-$HOME/.local/share}/ModrinthApp/meta/java_versions" \
    "$HOME/.tlauncher/jvms"; do
    if [ -d "$search_dir" ]; then
      while IFS= read -r cand; do
        if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
          printf '%s\n' "$cand"; return 0
        fi
      done < <(find "$search_dir" -maxdepth 6 \( -type f -o -type l \) -name "java" -path "*/bin/java" 2>/dev/null)
    fi
  done
  local sys_java
  sys_java="$(command -v java 2>/dev/null || true)"
  if [ -n "$sys_java" ] && "$sys_java" -version >/dev/null 2>&1; then
    printf '%s\n' "$sys_java"; return 0
  fi
  for search_dir in "$HOME/.sdkman/candidates/java" "/usr/lib/jvm" "/usr/lib64/jvm" "/opt/java" "/opt/jdk"; do
    if [ -d "$search_dir" ]; then
      while IFS= read -r cand; do
        if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
          printf '%s\n' "$cand"; return 0
        fi
      done < <(find "$search_dir" -maxdepth 6 \( -type f -o -type l \) -name "java" -path "*/bin/java" 2>/dev/null)
    fi
  done
  return 1
}

is_unsup_ini_source_valid() {
  local ini_path="$1"
  [ -f "$ini_path" ] || return 1
  local last_src=""
  last_src="$(awk '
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
  id_low="$(printf '%s' "$lid" | tr '[:upper:]' '[:lower:]')"
  k_low="$(printf '%s' "$kind" | tr '[:upper:]' '[:lower:]')"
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
  k_low="$(printf '%s' "$kind" | tr '[:upper:]' '[:lower:]')"
  case "$k_low" in
    standalone|official|sklauncher|tlauncher)
      [ -n "$cfg" ] && [ -f "$cfg" ] || return 0
      local pkey="$key"
      [ -z "$pkey" ] && [ "$k_low" = "standalone" ] && pkey="JustinTse257MTR"
      [ -n "$pkey" ] || return 0
      if [ "$HAS_PYTHON3" -eq 1 ]; then
        python3 - "$cfg" "$pkey" << 'PY' 2>/dev/null || true
import json, sys
cfg, pkey = sys.argv[1:3]
try:
    with open(cfg, "r", encoding="utf-8-sig") as f:
        d = json.load(f)
    if isinstance(d, dict) and isinstance(d.get("profiles"), dict):
        p = d["profiles"].get(pkey)
        if isinstance(p, dict) and p.get("name"):
            nm = str(p["name"]).strip()
            if nm:
                print(nm, end="")
except Exception:
    pass
PY
      elif [ "$HAS_JQ" -eq 1 ]; then
        jq -r --arg k "$pkey" '.profiles[$k].name // empty' "$cfg" 2>/dev/null | sed 's/^[[:space:]]*//;s/[[:space:]]*$//' || true
      fi
      ;;
    prism|multimc|polymc|freesm|elyprism|ultimmc)
      [ -n "$key" ] && [ -f "$key/instance.cfg" ] || return 0
      awk -F'=' '/^name=/{val=$0; sub(/^name=/,"",val); gsub(/\r/,"",val); sub(/^[ \t]+/,"",val); sub(/[ \t]+$/,"",val); if (val != "") { print val; exit }}' "$key/instance.cfg" 2>/dev/null || true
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
  k_low="$(printf '%s' "$kind" | tr '[:upper:]' '[:lower:]')"
  id_low="$(printf '%s' "$lid" | tr '[:upper:]' '[:lower:]')"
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
  local mem_bytes=0 mem_gb=0 gpu_raw="" gpu_type="integrated" max_safe=8 rec_gb=4
  if [ -r /proc/meminfo ]; then
    mem_bytes=$(( $(awk '/^MemTotal:/{print $2; exit}' /proc/meminfo 2>/dev/null || echo 0) * 1024 ))
  fi
  if [[ "$mem_bytes" =~ ^[0-9]+$ ]] && [ "$mem_bytes" -gt 0 ]; then
    mem_gb=$(( (mem_bytes + 536870912) / 1073741824 ))
  fi
  if command -v lspci >/dev/null 2>&1; then
    gpu_raw="$(LC_ALL=C lspci 2>/dev/null | grep -Ei 'vga compatible|3d controller|display controller' | tr '[:upper:]' '[:lower:]' || true)"
  fi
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
    up="$(printf '%s' "$ans" | tr '[:lower:]' '[:upper:]' | tr -d '[:space:]')"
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

  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$META_FILE" "$MC_DIR/launcher_profiles.json" "$ram_val" "$LANG_CODE" << 'PY'
import json, os, re, shutil, sys

meta_path, def_prof, ram_val, lang = sys.argv[1:5]
meta = {}
if os.path.isfile(meta_path):
    try: meta = json.load(open(meta_path, "r", encoding="utf-8-sig"))
    except Exception: meta = {}
kind = meta.get("kind", "standalone")
key = meta.get("key", "JustinTse257MTR")
cfg_path = meta.get("configPath") or def_prof

def patch_args(cur):
    cur = str(cur or "").strip()
    if re.search(r'(?:^|\s)-Xmx\S+', cur):
        cur = re.sub(r'(?:^|\s)-Xmx\S+', f' -Xmx{ram_val}', cur).strip()
    else:
        cur = f"{cur} -Xmx{ram_val}".strip()
    if not re.search(r'(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)', cur):
        cur = f"-javaagent:unsup.jar {cur}".strip()
    return cur

if kind in ("standalone", "official", "sklauncher", "tlauncher") and os.path.isfile(cfg_path):
    shutil.copy2(cfg_path, cfg_path + ".bak")
    data = json.load(open(cfg_path, "r", encoding="utf-8-sig"))
    prof = data.get("profiles", {}).get(key)
    if isinstance(prof, dict):
        prof["javaArgs"] = patch_args(prof.get("javaArgs"))
        with open(cfg_path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False); f.write("\n")
        os.replace(cfg_path + ".tmp", cfg_path)
        print(f"✅ Updated memory to -Xmx{ram_val}" if lang == "en" else f"✅ 已將設定檔記憶體更新為 -Xmx{ram_val}")
elif kind in ("prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc"):
    icfg = os.path.join(key, "instance.cfg")
    if os.path.isfile(icfg):
        shutil.copy2(icfg, icfg + ".bak")
        lines = open(icfg, "r", encoding="utf-8-sig").read().splitlines()
        out, has_ov, has_jvm = [], False, False
        for ln in lines:
            if ln.startswith("OverrideJavaArgs="): out.append("OverrideJavaArgs=true"); has_ov = True
            elif ln.startswith("JvmArgs="): out.append("JvmArgs=" + patch_args(ln.split("=", 1)[1])); has_jvm = True
            else: out.append(ln)
        if not has_ov: out.append("OverrideJavaArgs=true")
        if not has_jvm: out.append(f"JvmArgs=-javaagent:unsup.jar -Xmx{ram_val}")
        with open(icfg + ".tmp", "w", encoding="utf-8") as f: f.write("\n".join(out) + "\n")
        os.replace(icfg + ".tmp", icfg)
        print(f"✅ Updated instance memory to -Xmx{ram_val}" if lang == "en" else f"✅ 已將實例記憶體更新為 -Xmx{ram_val}")
else:
    print(f"ℹ️  Universal mode: please set -Xmx{ram_val} in your launcher." if lang == "en" else f"ℹ️  目前為通用安全模式，請於你的啟動器設定 -Xmx{ram_val}。")
meta["ram"] = ram_val
with open(meta_path + ".tmp", "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2, ensure_ascii=False); f.write("\n")
os.replace(meta_path + ".tmp", meta_path)
PY
  fi
}

# === [U] Safe Uninstall (4-Layer Guardrail + Graceful No-State Handling + Manager Retention Choice) ===
# Returns 10 if user chose to also remove the Desktop Manager (exit after cleanup)
run_safe_uninstall() {
  local target="$1"
  local dst_real="$target"
  if [ -d "$target" ]; then
    dst_real="$(cd "$target" && pwd -P)"
  fi

  # Guardrail 1: Strictly require no running launchers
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

  # Guardrail 2: Build strict allowlist from .unsup-state.json + path-traversal & symlink checks
  local state_json="$dst_real/.unsup-state.json"
  local has_state=0
  [ -f "$state_json" ] && has_state=1

  local allowlist_tmp
  allowlist_tmp="$(mktemp)"
  local blocked_count=0 mod_count=0 rp_count=0 other_count=0

  if [ "$has_state" -eq 1 ] && [ "$HAS_PYTHON3" -eq 1 ]; then
    local stats_line=""
    stats_line="$(python3 - "$dst_real" "$state_json" "$allowlist_tmp" << 'PY'
import json, os, sys

target_real = os.path.realpath(sys.argv[1])
state_path = sys.argv[2]
out_path = sys.argv[3]

PROTECTED_TOP = {
    "saves", "screenshots", "options.txt", "servers.dat", "shaderpacks",
    "logs", "crash-reports", "schematics", "journeymap", "xaero",
    "optionsof.txt", "optionsshaders.txt"
}

raw_paths = set()
try:
    data = json.load(open(state_path, "r", encoding="utf-8-sig"))
    def collect(obj):
        if not isinstance(obj, dict):
            return
        pw = obj.get("packwiz")
        if isinstance(pw, dict):
            ls = pw.get("lastState")
            if isinstance(ls, dict):
                for k in ls.keys():
                    raw_paths.add(str(k))
            mf = pw.get("metafileFiles")
            if isinstance(mf, dict):
                for v in mf.values():
                    raw_paths.add(str(v))
        ms = obj.get("mergeStates")
        if isinstance(ms, dict):
            for sub in ms.values():
                collect(sub)
    collect(data)
except Exception:
    pass

safe_rel = []
blocked = 0
for raw in sorted(raw_paths):
    rel = raw.replace("\\", "/").strip()
    if not rel or rel.startswith("/") or "\x00" in rel or "\n" in rel or "\r" in rel:
        blocked += 1
        continue
    parts = [p for p in rel.split("/") if p != ""]
    if not parts or any(p in (".", "..") for p in parts):
        blocked += 1
        continue
    top_lc = parts[0].lower()
    if top_lc in PROTECTED_TOP:
        blocked += 1
        continue
    joined = os.path.join(target_real, *parts)
    if os.path.islink(joined):
        blocked += 1
        continue
    # Check intermediate symlinks
    cur = target_real
    sym_escape = False
    for p in parts[:-1]:
        cur = os.path.join(cur, p)
        if os.path.islink(cur):
            sym_escape = True
            break
    if sym_escape:
        blocked += 1
        continue
    resolved = os.path.realpath(joined)
    if not (resolved.startswith(target_real + os.sep)):
        blocked += 1
        continue
    if os.path.isfile(resolved):
        safe_rel.append("/".join(parts))

mod_cnt = sum(1 for r in safe_rel if r.startswith("mods/"))
rp_cnt = sum(1 for r in safe_rel if r.startswith("resourcepacks/") or r.startswith("config/paxi/resourcepacks/"))
other_cnt = len(safe_rel) - mod_cnt - rp_cnt
with open(out_path, "w", encoding="utf-8") as f:
    for r in safe_rel:
        f.write(r + "\n")
print(f"{mod_cnt}\t{rp_cnt}\t{other_cnt}\t{blocked}")
PY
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

  # Guardrail 4: Typed UNINSTALL confirmation (Enter cancels)
  local confirm=""
  IFS= read -r -p "$(t '如確認執行，請完整輸入 UNINSTALL（直接按 Enter 取消）：' 'To confirm, type UNINSTALL exactly (press Enter to cancel): ')" confirm || { rm -f "$allowlist_tmp"; return 0; }
  confirm="${confirm//$'\r'/}"
  if [ "$confirm" != "UNINSTALL" ]; then
    rm -f "$allowlist_tmp"
    echo "$(t 'ℹ️  已取消安全移除，未改動任何檔案。' 'ℹ️  Safe uninstall cancelled. No files were changed.')"
    return 0
  fi

  # Execute allowlist deletion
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

  # Remove empty pack-created subdirectories safely (never rm -rf)
  rmdir "$dst_real/config/paxi/resourcepacks" "$dst_real/config/paxi" 2>/dev/null || true

  # Remove unsup core files in target (and default inst_dir if shared)
  rm -f "$dst_real/unsup.jar" "$dst_real/unsup.ini" "$dst_real/.unsup-state.json" "$dst_real/.unsup-state.json.bak" \
        "$dst_real/JustinTse257MTR-1.19.4-Fabric.mrpack" 2>/dev/null || true
  if [ "$dst_real" != "$DEFAULT_INST_DIR" ]; then
    rm -f "$DEFAULT_INST_DIR/unsup.jar" "$DEFAULT_INST_DIR/unsup.ini" 2>/dev/null || true
  fi

  # Backup & remove -javaagent:unsup.jar from launcher config
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$kind" "$key" "$cfg_path" "$LANG_CODE" << 'PY'
import json, os, re, shutil, sys

kind, key, cfg_path, lang = sys.argv[1:5]

def strip_agent(args):
    s = str(args or "")
    s = re.sub(r'(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?=\s|$)', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()

if kind in ("standalone", "official", "sklauncher", "tlauncher") and cfg_path and os.path.isfile(cfg_path):
    shutil.copy2(cfg_path, cfg_path + ".bak")
    data = json.load(open(cfg_path, "r", encoding="utf-8-sig"))
    profiles = data.get("profiles")
    if isinstance(profiles, dict) and key in profiles:
        if kind == "standalone" and key == "JustinTse257MTR":
            del profiles[key]
        elif isinstance(profiles[key], dict):
            profiles[key]["javaArgs"] = strip_agent(profiles[key].get("javaArgs"))
        with open(cfg_path + ".tmp", "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False); f.write("\n")
        os.replace(cfg_path + ".tmp", cfg_path)
        print(f"✅ Backed up & cleaned launcher config: {cfg_path}" if lang == "en" else f"✅ 已備份 (.bak) 並清理啟動器設定檔：{cfg_path}")
elif kind in ("prism", "multimc", "polymc", "freesm", "elyprism", "ultimmc"):
    icfg = os.path.join(key, "instance.cfg")
    if os.path.isfile(icfg):
        shutil.copy2(icfg, icfg + ".bak")
        lines = open(icfg, "r", encoding="utf-8-sig", errors="replace").read().splitlines()
        out = []
        for ln in lines:
            if ln.startswith("JvmArgs="):
                out.append("JvmArgs=" + strip_agent(ln.split("=", 1)[1]))
            else:
                out.append(ln)
        with open(icfg + ".tmp", "w", encoding="utf-8") as f:
            f.write("\n".join(out) + "\n")
        os.replace(icfg + ".tmp", icfg)
        print(f"✅ Backed up & cleaned instance config: {icfg}" if lang == "en" else f"✅ 已備份 (.bak) 並清理實例設定檔：{icfg}")
PY
  fi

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
    local saved_shortcut desktop_dir
    saved_shortcut="$(read_meta_field "desktopShortcutPath" "")"
    desktop_dir="$(resolve_desktop_dir)"
    [ -n "$saved_shortcut" ] && rm -f "$saved_shortcut" 2>/dev/null || true
    rm -f "${desktop_dir}/JustinTse257MTR 管理器.desktop" "${desktop_dir}/JustinTse257MTR Manager.desktop" "$APPS_SHORTCUT" 2>/dev/null || true
    rm -f "$STATE_FILE" "$META_FILE" "$MANAGER_SELF" 2>/dev/null || true
    echo "$(t '✅ 已移除桌面管理器與桌面捷徑。感謝使用！' '✅ Removed Desktop Manager and shortcuts. Thank you!')"
    return 10
  else
    echo "$(t '✅ 已保留桌面管理器，日後開啟即可一鍵重新安裝整合包。' '✅ Desktop Manager kept. Open it anytime to reinstall with one click.')"
    return 0
  fi
}

# === Handoff to Main Installer (Primary Mirror -> Backup Mirror, release lock first!) ===
invoke_main_installer() {
  local tmp_installer
  tmp_installer="$(mktemp)"
  local fetched=0 base
  for base in "$MIRROR_PRIMARY" "$MIRROR_BACKUP"; do
    if curl -fsSL --max-time 20 "${base}/install-linux.sh" -o "$tmp_installer" && [ -s "$tmp_installer" ]; then
      fetched=1
      break
    fi
  done
  if [ "$fetched" -ne 1 ]; then
    rm -f "$tmp_installer"
    echo "$(t '❌ 無法下載安裝程式（主站與備用站皆暫時無法連線），請稍後重試。' '❌ Failed to download the installer from both primary and backup URLs. Please retry later.')"
    return 1
  fi

  # Release manager lock BEFORE launching installer so child never collides with parent lock
  release_lock
  local irc=0
  JTMTR_LANG="$LANG_CODE" JTMTR_SKIP_UPDATE_PROMPT=1 bash "$tmp_installer" || irc=$?
  rm -f "$tmp_installer"

  if [ "$irc" -eq 0 ] && [ -x "$MANAGER_SELF" ]; then
    # Seamless in-window reload of the updated manager script (re-acquires lock cleanly)
    exec env JTMTR_MANAGER_RELOADED=1 JTMTR_LANG="$LANG_CODE" bash "$MANAGER_SELF"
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
    raw="$(curl -fsSL --connect-timeout 2.5 --max-time 2.5 "${base}/manager-version.txt" 2>/dev/null || true)"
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
  grep -q 'JTMTR_UPDATE_MANAGER_ONLY' "$file_path" 2>/dev/null || return 1
  grep -q 'MANAGER_VERSION=' "$file_path" 2>/dev/null || return 1
  bash -n "$file_path" >/dev/null 2>&1 || return 1
  return 0
}

MANAGER_UPDATE_FAILED=0

check_and_self_update_manager() {
  if [ "${JTMTR_MANAGER_RELOADED:-0}" = "1" ]; then
    return 0
  fi
  if ! command -v curl >/dev/null 2>&1; then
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
  tmp_installer="$(mktemp)"
  local validated=0 base tried=""
  for base in "$MIRROR_PRIMARY" "$MIRROR_BACKUP"; do
    [ -n "$base" ] || continue
    [ "$base" = "$tried" ] && continue
    tried="$base"
    if curl -fsSL --connect-timeout 5 --max-time 15 "${base}/install-linux.sh" -o "$tmp_installer" 2>/dev/null && validate_downloaded_installer "$tmp_installer"; then
      validated=1
      break
    fi
  done

  if [ "$validated" -ne 1 ]; then
    rm -f "$tmp_installer" 2>/dev/null || true
    MANAGER_UPDATE_FAILED=1
    return 0
  fi

  # Release lock BEFORE invoking updater so child never collides with parent lock
  release_lock
  local urc=0
  JTMTR_UPDATE_MANAGER_ONLY=1 JTMTR_LANG="$LANG_CODE" bash "$tmp_installer" --update-manager-only || urc=$?
  rm -f "$tmp_installer" 2>/dev/null || true

  if [ "$urc" -eq 0 ] && [ -x "$MANAGER_SELF" ]; then
    echo "$(t "✅ 桌面管理器已更新至 ${remote_ver}，正在重新載入..." "✅ Desktop Manager updated to ${remote_ver}, reloading...")"
    exec env JTMTR_MANAGER_RELOADED=1 JTMTR_LANG="$LANG_CODE" bash "$MANAGER_SELF"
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
  echo "$(t "=== JustinTse257MTR 管理器 v${SCRIPT_VERSION} (Linux) ===" "=== JustinTse257MTR Manager v${SCRIPT_VERSION} (Linux) ===")"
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
mv -f "$TMP_MANAGER_SCRIPT" "$MANAGER_SCRIPT"

if [ "$UPDATE_MANAGER_ONLY" -eq 1 ]; then
  echo "$(t "✅ 桌面管理器已更新至版本 ${MANAGER_VERSION}。" "✅ Desktop Manager updated to version ${MANAGER_VERSION}.")"
  exit 0
fi

# Write desktop & application menu shortcuts (+ GNOME gio trust)
SHORTCUT_BODY="[Desktop Entry]
Type=Application
Name=${SHORTCUT_NAME}
Comment=${SHORTCUT_COMMENT}
Exec=bash \"${MANAGER_SCRIPT}\"
Terminal=true
Categories=Game;"

mkdir -p "$DESKTOP_DIR" "$APPS_DIR"
# Clean legacy opposite-language desktop file only if creating fresh
if [ "$QUICK_UPDATE_MODE" -ne 1 ]; then
  if [ "$LANG_CODE" = "en" ] && [ -f "${DESKTOP_DIR}/JustinTse257MTR 管理器.desktop" ]; then
    rm -f "${DESKTOP_DIR}/JustinTse257MTR 管理器.desktop" 2>/dev/null || true
  elif [ "$LANG_CODE" = "zh" ] && [ -f "${DESKTOP_DIR}/JustinTse257MTR Manager.desktop" ]; then
    rm -f "${DESKTOP_DIR}/JustinTse257MTR Manager.desktop" 2>/dev/null || true
  fi
fi
printf '%s\n' "$SHORTCUT_BODY" > "$DESKTOP_SHORTCUT_PATH"
chmod +x "$DESKTOP_SHORTCUT_PATH"
if command -v gio >/dev/null 2>&1; then
  gio set "$DESKTOP_SHORTCUT_PATH" metadata::trusted true 2>/dev/null || true
fi
printf '%s\n' "$SHORTCUT_BODY" > "${APPS_DIR}/JustinTse257MTR-manager.desktop"
chmod +x "${APPS_DIR}/JustinTse257MTR-manager.desktop"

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
  echo "   - $(t "桌面管理器：${DESKTOP_SHORTCUT_PATH}（v${MANAGER_VERSION}）" "Desktop Manager: ${DESKTOP_SHORTCUT_PATH} (v${MANAGER_VERSION})")"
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
echo "   - $(t "桌面管理器：${DESKTOP_SHORTCUT_PATH}" "Desktop Manager: ${DESKTOP_SHORTCUT_PATH}")"
