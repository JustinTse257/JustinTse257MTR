#!/bin/bash
set -euo pipefail

MC_DIR="$HOME/Library/Application Support/minecraft"
INST_DIR="$MC_DIR/instances/JustinTse257MTR"
STATE_FILE="$INST_DIR/last_target.txt"
PACK_URL="https://justintse257.github.io/JustinTse257MTR/pack.toml"
MIN_FABRIC_VER="0.18.4"
DEFAULT_FABRIC_ID="fabric-loader-${MIN_FABRIC_VER}-1.19.4"
PROFILES="$MC_DIR/launcher_profiles.json"

# 偵測系統硬體規格（CPU / GPU 類型 / 總 RAM）並依硬體分級計算建議 RAM
detect_hardware_specs() {
  local cpu_name=""
  local gpu_raw=""
  local gpu_name=""
  local gpu_type="integrated"
  local gpu_type_label="核顯"
  local mem_bytes=""
  local mem_gb=0
  local rec_ram="4G"
  local low_ram_warn=0

  if [ -n "${JTMTR_TEST_CPU:-}" ]; then
    cpu_name="$JTMTR_TEST_CPU"
  else
    cpu_name="$(sysctl -n machdep.cpu.brand_string 2>/dev/null || true)"
    if [ -z "$cpu_name" ]; then
      cpu_name="$(uname -m 2>/dev/null || echo '未知 CPU')"
    fi
  fi

  if [ -n "${JTMTR_TEST_GPU:-}" ]; then
    gpu_raw="$JTMTR_TEST_GPU"
  else
    gpu_raw="$(system_profiler SPDisplaysDataType 2>/dev/null | awk -F': ' '/Chipset Model:/{gsub(/^[ \t]+|[ \t]+$/, "", $2); if ($2 != "") print $2}' || true)"
  fi

  if [ -n "$gpu_raw" ]; then
    gpu_name="$(printf '%s\n' "$gpu_raw" | paste -sd ' + ' - 2>/dev/null || printf '%s' "$gpu_raw" | tr '\n' ' ')"
  else
    gpu_name="未知顯示卡"
  fi

  # 識別 Apple Silicon 統一記憶體 / 獨立顯卡 / 核顯
  local gpu_lc cpu_lc arch_name
  gpu_lc="$(printf '%s' "$gpu_name" | tr '[:upper:]' '[:lower:]')"
  cpu_lc="$(printf '%s' "$cpu_name" | tr '[:upper:]' '[:lower:]')"
  arch_name="$(uname -m 2>/dev/null || true)"

  if [[ "$gpu_lc" == *"nvidia"* ]] || [[ "$gpu_lc" == *"geforce"* ]] || [[ "$gpu_lc" == *"quadro"* ]] || [[ "$gpu_lc" == *"rtx"* ]] || [[ "$gpu_lc" == *"gtx"* ]] || [[ "$gpu_lc" == *"radeon pro"* ]] || [[ "$gpu_lc" == *"radeon rx"* ]] || [[ "$gpu_lc" == *"amd radeon"* ]] || [[ "$gpu_lc" == *"firepro"* ]]; then
    gpu_type="dedicated"
    gpu_type_label="獨立顯卡"
  elif [[ "$gpu_lc" == *"apple"* ]] || [[ "$cpu_lc" == *"apple"* ]] || [ "$arch_name" = "arm64" ]; then
    gpu_type="unified"
    gpu_type_label="Apple Silicon 統一記憶體"
  else
    gpu_type="integrated"
    gpu_type_label="核顯"
  fi

  if [ -n "${JTMTR_TEST_RAM_BYTES:-}" ]; then
    mem_bytes="$JTMTR_TEST_RAM_BYTES"
  else
    mem_bytes="$(sysctl -n hw.memsize 2>/dev/null || true)"
  fi

  if [[ "$mem_bytes" =~ ^[0-9]+$ ]] && [ "$mem_bytes" -gt 0 ]; then
    # 四捨五入至最接近整數 GB
    mem_gb=$(( (mem_bytes + 536870912) / 1073741824 ))
  fi

  if [ "$mem_gb" -gt 0 ]; then
    if [ "$mem_gb" -lt 8 ]; then
      rec_ram="3G"
      low_ram_warn=1
    elif [ "$mem_gb" -lt 16 ]; then
      if [ "$gpu_type" = "dedicated" ]; then
        rec_ram="4G"
      else
        rec_ram="3G"
      fi
    elif [ "$mem_gb" -lt 32 ]; then
      rec_ram="6G"
    else
      rec_ram="8G"
    fi
  else
    rec_ram="4G"
  fi

  SYS_CPU_NAME="$cpu_name"
  SYS_GPU_NAME="$gpu_name"
  SYS_GPU_TYPE="$gpu_type"
  SYS_GPU_LABEL="$gpu_type_label"
  SYS_RAM_GB="$mem_gb"
  RECOMMENDED_RAM="$rec_ram"
  LOW_RAM_WARN="$low_ram_warn"
}

detect_hardware_specs

echo "=== JustinTse257MTR 安裝程式 (macOS) ==="
echo "  CPU: ${SYS_CPU_NAME}"
echo "  GPU: ${SYS_GPU_NAME} (${SYS_GPU_LABEL})"
if [ "$SYS_RAM_GB" -gt 0 ]; then
  echo "  RAM: ${SYS_RAM_GB} GB (建議分配: ${RECOMMENDED_RAM})"
else
  echo "  RAM: 未能偵測 (建議分配: ${RECOMMENDED_RAM})"
fi
if [ "$LOW_RAM_WARN" -eq 1 ]; then
  echo "⚠️  提示：偵測到系統記憶體低於 8 GB，遊玩 MTR 大型地圖時可能較易疾機（已建議 3G）。"
fi
echo ""
echo "⚠️  提醒：建議先完全關閉 Minecraft 啟動器，再執行本安裝程式。"
echo "    (Tip: Please close your Minecraft Launcher completely before continuing.)"
echo ""

mkdir -p "$INST_DIR"

# 繼承原本按鍵設定與伺服器列表（僅當目標資料夾尚未存在對應檔案時複製，絕不覆蓋玩家之後嘅修改）
inherit_user_configs() {
  local target_dir="$1"
  local cfg_file
  for cfg_file in "options.txt" "servers.dat"; do
    if [ -f "$MC_DIR/$cfg_file" ] && [ ! -e "$target_dir/$cfg_file" ]; then
      cp -p "$MC_DIR/$cfg_file" "$target_dir/$cfg_file"
      echo "✅ 已從原 Minecraft 目錄繼承 $cfg_file（按鍵設定／伺服器列表）"
    fi
  done
}

# 偵測真正可用嘅 python3（避免觸發 macOS Xcode Command Line Tools 彈窗）
HAS_PYTHON3=0
if command -v python3 >/dev/null 2>&1; then
  if [ "$(command -v python3)" != "/usr/bin/python3" ] || xcode-select -p >/dev/null 2>&1; then
    if python3 --version >/dev/null 2>&1; then
      HAS_PYTHON3=1
    fi
  fi
fi

echo "正在查詢並下載最新 unsup 自動更新器..."
UNSUP_JSON="$(curl -fsSL -H "User-Agent: JustinTse257MTR-Installer/1.0" "https://api.modrinth.com/v2/project/unsup/version")"

if [ "$HAS_PYTHON3" -eq 1 ]; then
  UNSUP_URL="$(printf '%s' "$UNSUP_JSON" | python3 -c '
import json, sys
versions = json.load(sys.stdin)
for v in versions:
    files = v.get("files") or []
    primary = [f for f in files if f.get("primary") and f.get("url", "").endswith(".jar")]
    if primary:
        print(primary[0]["url"])
        sys.exit(0)
    jars = [f for f in files if f.get("url", "").endswith(".jar")]
    if jars:
        print(jars[0]["url"])
        sys.exit(0)
sys.exit(1)
')"
else
  UNSUP_URL="$(printf '%s' "$UNSUP_JSON" | osascript -l JavaScript -e '
ObjC.import("Foundation");
var stdin = $.NSFileHandle.fileHandleWithStandardInput;
var data = stdin.readDataToEndOfFile;
var str = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
var versions = JSON.parse(str);
var out = "";
for (var i = 0; i < versions.length && !out; i++) {
  var files = versions[i].files || [];
  for (var j = 0; j < files.length; j++) {
    if (files[j].primary && /\.jar$/.test(files[j].url || "")) { out = files[j].url; break; }
  }
  if (!out) {
    for (var j = 0; j < files.length; j++) {
      if (/\.jar$/.test(files[j].url || "")) { out = files[j].url; break; }
    }
  }
}
out;
')"
fi

if [ -z "$UNSUP_URL" ]; then
  echo "❌ 無法從 Modrinth 取得 unsup 下載連結，請檢查網路連線後重試。"
  exit 1
fi

TMP_JAR="$INST_DIR/.unsup.jar.tmp"
curl -fsSL -H "User-Agent: JustinTse257MTR-Installer/1.0" "$UNSUP_URL" -o "$TMP_JAR"
if [ ! -s "$TMP_JAR" ]; then
  rm -f "$TMP_JAR"
  echo "❌ 下載 unsup.jar 失敗（檔案為空）。"
  exit 1
fi
mv -f "$TMP_JAR" "$INST_DIR/unsup.jar"

# 以純 UTF-8 無 BOM（LF）寫入 unsup.ini
cat << EOF > "$INST_DIR/unsup.ini"
version=1
source_format=packwiz
source=$PACK_URL
preset=minecraft
behavior=auto
EOF
echo "✅ 已準備最新 unsup.jar 與 unsup.ini 到：$INST_DIR"

# 純 Bash 語意版本比較（不依賴 sort -V，兼容所有 macOS 版本）
ver_cmp() {
  local a="${1%%[^0-9.]*}" b="${2%%[^0-9.]*}"
  local IFS=.
  local -a va=($a) vb=($b)
  local i len="${#va[@]}"
  if [ "${#vb[@]}" -gt "$len" ]; then len="${#vb[@]}"; fi
  for ((i = 0; i < len; i++)); do
    local na="${va[i]:-0}" nb="${vb[i]:-0}"
    if ((10#$na > 10#$nb)); then echo 1; return; fi
    if ((10#$na < 10#$nb)); then echo -1; return; fi
  done
  echo 0
}

# 尋找已安裝且最高版本嘅 Fabric Loader (Minecraft 1.19.4)
find_best_fabric() {
  local vdir="$MC_DIR/versions"
  local best_id=""
  local best_ver=""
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

FABRIC_INFO="$(find_best_fabric)"
FOUND_FABRIC_ID="${FABRIC_INFO%%|*}"
FOUND_FABRIC_VER="${FABRIC_INFO#*|}"
FABRIC_VER="$DEFAULT_FABRIC_ID"
FABRIC_WARN=""

if [ -n "$FOUND_FABRIC_ID" ]; then
  FABRIC_VER="$FOUND_FABRIC_ID"
  if [ "$(ver_cmp "$FOUND_FABRIC_VER" "$MIN_FABRIC_VER")" -lt 0 ]; then
    FABRIC_WARN="偵測到已安裝嘅 Fabric Loader 版本為 ${FOUND_FABRIC_VER}，低於本伺服器要求嘅 ≥ ${MIN_FABRIC_VER}（FangSu MTR Addon 必需）。"
  fi
else
  FABRIC_WARN="未偵測到 Minecraft 1.19.4 嘅 Fabric Loader（需要 ≥ ${MIN_FABRIC_VER}）。"
fi

# 從 /dev/tty 安全讀取互動輸入（支援 curl ... | bash；無 /dev/tty 時回傳失敗自動用預設 0；相容 macOS Bash 3.2）
TTY_CHOICE=""
read_tty_choice() {
  local prompt="$1"
  local ans=""
  if ! ( : </dev/tty && : >/dev/tty ) 2>/dev/null; then
    return 1
  fi
  printf '%s' "$prompt" >/dev/tty
  if ! IFS= read -r ans </dev/tty; then
    ans=""
  fi
  # 去除頭尾空白與 CR
  ans="${ans//$'\r'/}"
  ans="${ans#"${ans%%[![:space:]]*}"}"
  ans="${ans%"${ans##*[![:space:]]}"}"
  TTY_CHOICE="$ans"
  return 0
}

# 互動選擇 RAM 分配檔位（預設 [0] 系統建議值，並支援自訂輸入 >= 2G 且 <= 系統總 RAM）
SELECTED_RAM="$RECOMMENDED_RAM"
prompt_ram_selection() {
  local max_ram_gb=64
  if [ "$SYS_RAM_GB" -gt 0 ]; then
    max_ram_gb="$SYS_RAM_GB"
  fi

  local -a ram_opts=()
  local cand cand_num
  for cand in "3G" "4G" "6G" "8G"; do
    cand_num="${cand%G}"
    if [ "$cand" != "$RECOMMENDED_RAM" ] && [ "$cand_num" -le "$max_ram_gb" ]; then
      ram_opts+=("$cand")
    fi
  done

  echo ""
  echo "請選擇 Minecraft 記憶體分配 (-Xmx)："
  echo "  [0] ${RECOMMENDED_RAM}（系統依你嘅硬體建議，直接按 Enter 預設）"
  local ridx=1
  local i
  for ((i = 0; i < ${#ram_opts[@]}; i++)); do
    echo "  [$ridx] ${ram_opts[$i]}"
    ridx=$((ridx + 1))
  done
  local custom_idx="$ridx"
  echo "  [$custom_idx] 自訂輸入（例如 5G、10G；須 >= 2G 且 <= ${max_ram_gb}G）"
  echo ""

  local attempt=0
  while [ "$attempt" -lt 3 ]; do
    if read_tty_choice "請輸入記憶體選項 [0-${custom_idx}，直接按 Enter 預設 ${RECOMMENDED_RAM}]: "; then
      local raw="$TTY_CHOICE"
      if [ -z "$raw" ] || [ "$raw" = "0" ]; then
        SELECTED_RAM="$RECOMMENDED_RAM"
        return 0
      elif [[ "$raw" =~ ^[0-9]+$ ]] && [ "$raw" -ge 1 ] && [ "$raw" -lt "$custom_idx" ]; then
        SELECTED_RAM="${ram_opts[$((raw - 1))]}"
        return 0
      elif [ "$raw" = "$custom_idx" ]; then
        local c_attempt=0
        while [ "$c_attempt" -lt 3 ]; do
          if read_tty_choice "請輸入自訂記憶體大小（例如 5G 或 5，範圍 2G-${max_ram_gb}G）: "; then
            local cram
            cram="$(printf '%s' "$TTY_CHOICE" | tr '[:lower:]' '[:upper:]')"
            if [[ "$cram" =~ ^([0-9]+)G?$ ]]; then
              local cnum="${BASH_REMATCH[1]}"
              if [ "$cnum" -ge 2 ] && [ "$cnum" -le "$max_ram_gb" ]; then
                SELECTED_RAM="${cnum}G"
                return 0
              else
                echo "⚠️  記憶體數值「${cnum}G」超出安全範圍（須 >= 2G 且 <= ${max_ram_gb}G）。"
              fi
            else
              echo "⚠️  格式無效「$TTY_CHOICE」，請輸入如 5G 或 6G。"
            fi
            c_attempt=$((c_attempt + 1))
          else
            SELECTED_RAM="$RECOMMENDED_RAM"
            return 0
          fi
        done
        echo "ℹ️  自訂輸入次數已達上限，自動採用系統建議 ${RECOMMENDED_RAM}。"
        SELECTED_RAM="$RECOMMENDED_RAM"
        return 0
      else
        echo "⚠️  輸入無效「$raw」，請輸入 0 至 ${custom_idx} 之間嘅數字。"
        attempt=$((attempt + 1))
      fi
    else
      echo "ℹ️  非互動終端，自動套用系統建議記憶體 ${RECOMMENDED_RAM}。"
      SELECTED_RAM="$RECOMMENDED_RAM"
      return 0
    fi
  done

  echo "ℹ️  多次輸入無效，自動採用系統建議 ${RECOMMENDED_RAM}。"
  SELECTED_RAM="$RECOMMENDED_RAM"
}

# 檢查官方啟動器 launcher_profiles.json（提供互動選單，預設 0 建立全新獨立安裝檔）
SELECTED_MODE="standalone"
SELECTED_PROFILE_NAME="JustinTse257MTR"
SELECTED_TARGET_DIR="$INST_DIR"

if [ -f "$PROFILES" ]; then
  # 列出所有現有 profiles：格式為 key\tname\tlastVersionId\tgameDir
  PROF_LIST=""
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    PROF_LIST="$(python3 - "$PROFILES" << 'PY'
import json, sys
with open(sys.argv[1], "r", encoding="utf-8-sig") as f:
    data = json.load(f)
profiles = data.get("profiles") if isinstance(data, dict) else {}
if not isinstance(profiles, dict):
    profiles = {}
def clean(s):
    return str(s or "").replace("\t", " ").replace("\n", " ").replace("\r", " ")
items = []
for k, v in profiles.items():
    if not isinstance(v, dict):
        continue
    name = clean(v.get("name") or k)
    ver = clean(v.get("lastVersionId") or "未設定")
    gdir = clean(v.get("gameDir") or "")
    items.append((name.lower(), clean(k), name, ver, gdir))
items.sort(key=lambda x: (x[0], x[1]))
for _, k, name, ver, gdir in items:
    print(f"{k}\t{name}\t{ver}\t{gdir}")
PY
)"
  else
    PROF_LIST="$(osascript -l JavaScript - "$PROFILES" << 'JXA'
ObjC.import("Foundation");
function clean(s) { return String(s || "").replace(/[\t\r\n]+/g, " "); }
function run(argv) {
  var raw = $.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null);
  var data = JSON.parse(raw.js.replace(/^\uFEFF/, ""));
  var profiles = (data && typeof data.profiles === "object" && data.profiles) ? data.profiles : {};
  var keys = Object.keys(profiles).filter(function(k) { return profiles[k] && typeof profiles[k] === "object"; });
  keys.sort(function(a, b) {
    var na = clean(profiles[a].name || a).toLowerCase();
    var nb = clean(profiles[b].name || b).toLowerCase();
    return na < nb ? -1 : (na > nb ? 1 : (a < b ? -1 : 1));
  });
  return keys.map(function(k) {
    var v = profiles[k];
    return [clean(k), clean(v.name || k), clean(v.lastVersionId || "未設定"), clean(v.gameDir || "")].join("\t");
  }).join("\n");
}
JXA
)"
  fi

  declare -a PROF_KEYS=()
  declare -a PROF_NAMES=()
  declare -a PROF_VERS=()
  declare -a PROF_DIRS=()

  if [ -n "$PROF_LIST" ]; then
    while IFS=$'\t' read -r pk pn pv pd; do
      [ -z "$pk" ] && continue
      PROF_KEYS+=("$pk")
      PROF_NAMES+=("$pn")
      PROF_VERS+=("$pv")
      PROF_DIRS+=("$pd")
    done <<< "$PROF_LIST"
  fi

  echo ""
  echo "偵測到官方 Minecraft 啟動器安裝檔（profiles），請揀選要配置嘅目標："
  echo "  [0] 建立全新獨立安裝檔 JustinTse257MTR（推薦，直接按 Enter 預設）"
  idx=1
  for ((i = 0; i < ${#PROF_KEYS[@]}; i++)); do
    dir_label="${PROF_DIRS[$i]}"
    if [ -z "$dir_label" ]; then
      dir_label="預設根目錄 (.minecraft)"
    fi
    echo "  [$idx] ${PROF_NAMES[$i]} (版本: ${PROF_VERS[$i]} | 目錄: $dir_label)"
    idx=$((idx + 1))
  done
  echo ""

  CHOSEN_IDX=0
  if [ "${#PROF_KEYS[@]}" -gt 0 ]; then
    MAX_IDX="${#PROF_KEYS[@]}"
    ATTEMPT=0
    while [ "$ATTEMPT" -lt 3 ]; do
      if read_tty_choice "請輸入編號 [0-$MAX_IDX，直接按 Enter 預設 0]: "; then
        RAW_CHOICE="$TTY_CHOICE"
        if [ -z "$RAW_CHOICE" ] || [ "$RAW_CHOICE" = "0" ]; then
          CHOSEN_IDX=0
          break
        elif [[ "$RAW_CHOICE" =~ ^[0-9]+$ ]] && [ "$RAW_CHOICE" -ge 1 ] && [ "$RAW_CHOICE" -le "$MAX_IDX" ]; then
          CHOSEN_IDX="$RAW_CHOICE"
          break
        else
          echo "⚠️  輸入無效「$RAW_CHOICE」，請輸入 0 至 $MAX_IDX 之間嘅數字。"
          ATTEMPT=$((ATTEMPT + 1))
        fi
      else
        echo "ℹ️  偵測到非互動終端（無 /dev/tty），自動採用預設選項 [0]。"
        CHOSEN_IDX=0
        break
      fi
    done
    if [ "$ATTEMPT" -ge 3 ]; then
      echo "ℹ️  多次輸入無效，自動採用安全預設選項 [0]。"
      CHOSEN_IDX=0
    fi
  fi

  # 選擇 RAM 分配大小（預設系統建議值，支援自訂）
  prompt_ram_selection

  # 保留 launcher_profiles.json.bak 備份（首次保留原始 .bak，之後加時間戳避免覆蓋原備份）
  if [ ! -f "$PROFILES.bak" ]; then
    cp -p "$PROFILES" "$PROFILES.bak"
  else
    cp -p "$PROFILES" "$PROFILES.bak.$(date +%Y%m%d%H%M%S)"
  fi

  TMP_PROF="$PROFILES.tmp.$$"

  if [ "$CHOSEN_IDX" -eq 0 ]; then
    SELECTED_MODE="standalone"
    SELECTED_PROFILE_NAME="JustinTse257MTR"
    SELECTED_TARGET_DIR="$INST_DIR"
    inherit_user_configs "$INST_DIR"

    if [ "$HAS_PYTHON3" -eq 1 ]; then
      python3 - "$INST_DIR" "$PROFILES" "$TMP_PROF" "$FABRIC_VER" "$SELECTED_RAM" << 'PY'
import datetime, json, re, sys

inst_dir, prof_path, tmp_path, fabric_ver, sel_ram = sys.argv[1:6]
with open(prof_path, "r", encoding="utf-8-sig") as f:
    data = json.load(f)
if not isinstance(data, dict):
    data = {}
profiles = data.get("profiles")
if not isinstance(profiles, dict):
    profiles = {}
    data["profiles"] = profiles

def merge_java_args(cur_args: str, ram: str) -> str:
    tokens = cur_args.strip().split()
    out = []
    has_agent = False
    xmx_done = False
    for tok in tokens:
        if re.match(r'^-javaagent:(?:"unsup\.jar"|unsup\.jar)$', tok):
            if not has_agent:
                out.append(tok)
                has_agent = True
        elif re.match(r'^-Xmx[0-9]+[mMgG]$', tok):
            if not xmx_done:
                out.append(f"-Xmx{ram}")
                xmx_done = True
        else:
            out.append(tok)
    if not has_agent:
        out.insert(0, "-javaagent:unsup.jar")
    if not xmx_done:
        out.append(f"-Xmx{ram}")
    return " ".join(out)

now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
existing = profiles.get("JustinTse257MTR")
created = existing.get("created", now) if isinstance(existing, dict) else now
prev_args = str(existing.get("javaArgs") or "") if isinstance(existing, dict) else ""
profiles["JustinTse257MTR"] = {
    "name": "JustinTse257MTR",
    "type": "custom",
    "created": created,
    "lastUsed": now,
    "icon": "Rail",
    "lastVersionId": fabric_ver,
    "gameDir": inst_dir,
    "javaArgs": merge_java_args(prev_args, sel_ram)
}
with open(tmp_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY
    else
      osascript -l JavaScript - "$INST_DIR" "$PROFILES" "$TMP_PROF" "$FABRIC_VER" "$SELECTED_RAM" << 'JXA'
ObjC.import("Foundation");
function mergeJavaArgs(curArgs, ram) {
  var tokens = String(curArgs || "").trim().split(/\s+/).filter(Boolean);
  var out = [];
  var hasAgent = false;
  var xmxDone = false;
  for (var i = 0; i < tokens.length; i++) {
    var tok = tokens[i];
    if (/^-javaagent:(?:"unsup\.jar"|unsup\.jar)$/.test(tok)) {
      if (!hasAgent) { out.push(tok); hasAgent = true; }
    } else if (/^-Xmx[0-9]+[mMgG]$/.test(tok)) {
      if (!xmxDone) { out.push("-Xmx" + ram); xmxDone = true; }
    } else {
      out.push(tok);
    }
  }
  if (!hasAgent) out.unshift("-javaagent:unsup.jar");
  if (!xmxDone) out.push("-Xmx" + ram);
  return out.join(" ");
}
function run(argv) {
  var instDir = argv[0], profPath = argv[1], tmpPath = argv[2], fabricVer = argv[3], selRam = argv[4];
  var raw = $.NSString.stringWithContentsOfFileEncodingError(profPath, $.NSUTF8StringEncoding, null);
  var data = JSON.parse(raw.js.replace(/^\uFEFF/, ""));
  if (!data || typeof data !== "object") data = {};
  if (!data.profiles || typeof data.profiles !== "object") data.profiles = {};
  var now = new Date().toISOString();
  var existing = data.profiles["JustinTse257MTR"];
  var created = (existing && existing.created) ? existing.created : now;
  var prevArgs = (existing && existing.javaArgs) ? existing.javaArgs : "";
  data.profiles["JustinTse257MTR"] = {
    name: "JustinTse257MTR",
    type: "custom",
    created: created,
    lastUsed: now,
    icon: "Rail",
    lastVersionId: fabricVer,
    gameDir: instDir,
    javaArgs: mergeJavaArgs(prevArgs, selRam)
  };
  var out = JSON.stringify(data, null, 2) + "\n";
  $.NSString.stringWithString(out).writeToFileAtomicallyEncodingError(tmpPath, true, $.NSUTF8StringEncoding, null);
}
JXA
    fi
    mv -f "$TMP_PROF" "$PROFILES"
    echo "✅ 官方啟動器已新增／更新獨立安裝檔 JustinTse257MTR ($FABRIC_VER，記憶體 -Xmx${SELECTED_RAM})"
  else
    ARR_IDX=$((CHOSEN_IDX - 1))
    SEL_KEY="${PROF_KEYS[$ARR_IDX]}"
    SEL_NAME="${PROF_NAMES[$ARR_IDX]}"
    SEL_VER="${PROF_VERS[$ARR_IDX]}"
    SEL_GDIR="${PROF_DIRS[$ARR_IDX]}"
    SELECTED_MODE="existing"
    SELECTED_PROFILE_NAME="$SEL_NAME"

    IS_ROOT_MC=0
    if [ -z "$SEL_GDIR" ]; then
      SELECTED_TARGET_DIR="$MC_DIR"
      IS_ROOT_MC=1
    else
      SELECTED_TARGET_DIR="$SEL_GDIR"
    fi

    mkdir -p "$SELECTED_TARGET_DIR"
    SRC_REAL="$(cd "$INST_DIR" && pwd -P)"
    DST_REAL="$(cd "$SELECTED_TARGET_DIR" && pwd -P)"
    if [ "$SRC_REAL" != "$DST_REAL" ]; then
      cp -f "$SRC_REAL/unsup.jar" "$DST_REAL/unsup.jar"
      cp -f "$SRC_REAL/unsup.ini" "$DST_REAL/unsup.ini"
    fi

    # 僅更新所選 profile 的 -Xmx 與冪等保留 -javaagent:unsup.jar 及所有其他既有參數
    if [ "$HAS_PYTHON3" -eq 1 ]; then
      python3 - "$PROFILES" "$TMP_PROF" "$SEL_KEY" "$SELECTED_RAM" << 'PY'
import json, re, sys

prof_path, tmp_path, sel_key, sel_ram = sys.argv[1:5]
with open(prof_path, "r", encoding="utf-8-sig") as f:
    data = json.load(f)
profile = data.get("profiles", {}).get(sel_key)
if not isinstance(profile, dict):
    sys.exit("Selected profile not found")

tokens = str(profile.get("javaArgs") or "").strip().split()
out = []
has_agent = False
xmx_done = False
for tok in tokens:
    if re.match(r'^-javaagent:(?:"unsup\.jar"|unsup\.jar)$', tok):
        if not has_agent:
            out.append(tok)
            has_agent = True
    elif re.match(r'^-Xmx[0-9]+[mMgG]$', tok):
        if not xmx_done:
            out.append(f"-Xmx{sel_ram}")
            xmx_done = True
    else:
        out.append(tok)
if not has_agent:
    out.insert(0, "-javaagent:unsup.jar")
if not xmx_done:
    out.append(f"-Xmx{sel_ram}")

profile["javaArgs"] = " ".join(out)
with open(tmp_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY
    else
      osascript -l JavaScript - "$PROFILES" "$TMP_PROF" "$SEL_KEY" "$SELECTED_RAM" << 'JXA'
ObjC.import("Foundation");
function run(argv) {
  var profPath = argv[0], tmpPath = argv[1], selKey = argv[2], selRam = argv[3];
  var raw = $.NSString.stringWithContentsOfFileEncodingError(profPath, $.NSUTF8StringEncoding, null);
  var data = JSON.parse(raw.js.replace(/^\uFEFF/, ""));
  var profile = data.profiles[selKey];
  var tokens = String(profile.javaArgs || "").trim().split(/\s+/).filter(Boolean);
  var out = [];
  var hasAgent = false;
  var xmxDone = false;
  for (var i = 0; i < tokens.length; i++) {
    var tok = tokens[i];
    if (/^-javaagent:(?:"unsup\.jar"|unsup\.jar)$/.test(tok)) {
      if (!hasAgent) { out.push(tok); hasAgent = true; }
    } else if (/^-Xmx[0-9]+[mMgG]$/.test(tok)) {
      if (!xmxDone) { out.push("-Xmx" + selRam); xmxDone = true; }
    } else {
      out.push(tok);
    }
  }
  if (!hasAgent) out.unshift("-javaagent:unsup.jar");
  if (!xmxDone) out.push("-Xmx" + selRam);
  profile.javaArgs = out.join(" ");
  var outStr = JSON.stringify(data, null, 2) + "\n";
  $.NSString.stringWithString(outStr).writeToFileAtomicallyEncodingError(tmpPath, true, $.NSUTF8StringEncoding, null);
}
JXA
    fi
    mv -f "$TMP_PROF" "$PROFILES"

    echo "✅ 已為現有安裝檔「$SEL_NAME」設定自動更新（保留原有參數，設定 -Xmx${SELECTED_RAM} 與 -javaagent:unsup.jar）"
    echo "   目標目錄：$DST_REAL"
    if [ "$IS_ROOT_MC" -eq 1 ]; then
      echo ""
      echo "⚠️  注意：此安裝檔未設定獨立 gameDir，已使用預設根目錄 ($DST_REAL)。"
      echo "   👉 若你嘅 mods/ 內之前裝過舊版 NTE（MTR-NTE-*.jar），請先手動清走舊版 NTE，"
      echo "      以免與本伺服器使用嘅 ANTE 撞 Mod ID（mtrsteamloco）導致啟動失敗！"
    elif [ -d "$DST_REAL/mods" ] && ls "$DST_REAL/mods"/*NTE* >/dev/null 2>&1; then
      echo ""
      echo "⚠️  提醒：偵測到目標目錄 mods/ 內可能有舊版 NTE，請先清走舊版 NTE 免與 ANTE 撞 Mod ID（mtrsteamloco）！"
    fi
    if [[ "$SEL_VER" != fabric-loader-*-1.19.4 ]]; then
      echo "⚠️  提醒：此安裝檔目前綁定版本為「$SEL_VER」，請確認已切換為 Minecraft 1.19.4 + Fabric Loader ≥ $MIN_FABRIC_VER。"
    fi
  fi

  # 記錄本次所選目錄作為桌面更新器預設記憶路徑
  printf '%s\n' "$(cd "$SELECTED_TARGET_DIR" && pwd -P)" > "$STATE_FILE"
else
  inherit_user_configs "$INST_DIR"
  echo "ℹ️  未偵測到官方啟動器設定檔 ($PROFILES)。"
  echo "   若你使用 Prism Launcher / HMCL / TLauncher 等第三方啟動器，此屬正常現象，請使用桌面更新器同步獨立資料夾。"
  echo "   👉 建議於第三方啟動器將記憶體上限 (-Xmx) 設為 ${RECOMMENDED_RAM}。"
fi

if [ -n "$FABRIC_WARN" ]; then
  echo ""
  echo "⚠️  $FABRIC_WARN"
  echo "   請先安裝 Fabric Loader ≥ $MIN_FABRIC_VER（對應 Minecraft 1.19.4）："
  echo "   👉 https://fabricmc.net/use/installer/"
fi

# 建立桌面一鍵更新腳本（記憶上次同步路徑、自動尋找 Java Runtime、空白路徑保護、防覆蓋原有 Mod 確認）
DESKTOP_DIR="$HOME/Desktop"
mkdir -p "$DESKTOP_DIR"
SHORTCUT="$DESKTOP_DIR/更新JustinTse257MTR.command"

cat << 'EOF' > "$SHORTCUT"
#!/bin/bash
set -u

MC_DIR="$HOME/Library/Application Support/minecraft"
DEFAULT_INST_DIR="$MC_DIR/instances/JustinTse257MTR"
STATE_FILE="$DEFAULT_INST_DIR/last_target.txt"

find_java() {
  # 1. 檢查 JAVA_HOME
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ]; then
    if "$JAVA_HOME/bin/java" -version >/dev/null 2>&1; then
      printf '%s\n' "$JAVA_HOME/bin/java"
      return 0
    fi
  fi

  # 2. 檢查系統 PATH（排除 macOS 未安裝 JDK 時只彈窗嘅 /usr/bin/java stub）
  local sys_java
  sys_java="$(command -v java 2>/dev/null || true)"
  if [ -n "$sys_java" ]; then
    if [ "$sys_java" != "/usr/bin/java" ] || /usr/libexec/java_home >/dev/null 2>&1; then
      if "$sys_java" -version >/dev/null 2>&1; then
        printf '%s\n' "$sys_java"
        return 0
      fi
    fi
  fi

  # 3. 優先尋找 Minecraft 官方啟動器內置 Java Runtime（優先 Java 17 gamma）
  local cand
  for cand in \
    "$MC_DIR/runtime/java-runtime-gamma/mac-os-arm64/java-runtime-gamma/jre.bundle/Contents/Home/bin/java" \
    "$MC_DIR/runtime/java-runtime-gamma/mac-os/java-runtime-gamma/jre.bundle/Contents/Home/bin/java" \
    "$MC_DIR/runtime/java-runtime-delta/mac-os-arm64/java-runtime-delta/jre.bundle/Contents/Home/bin/java" \
    "$MC_DIR/runtime/java-runtime-delta/mac-os/java-runtime-delta/jre.bundle/Contents/Home/bin/java"; do
    if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
      printf '%s\n' "$cand"
      return 0
    fi
  done

  if [ -d "$MC_DIR/runtime" ]; then
    while IFS= read -r cand; do
      if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
        printf '%s\n' "$cand"
        return 0
      fi
    done < <(find "$MC_DIR/runtime" -type f -name "java" -path "*/bin/java" 2>/dev/null)
  fi

  # 4. 搜尋常見第三方啟動器與系統 JVM
  local search_dir
  for search_dir in \
    "/Library/Java/JavaVirtualMachines" \
    "$HOME/Library/Java/JavaVirtualMachines" \
    "$HOME/Library/Application Support/PrismLauncher/java" \
    "$HOME/Library/Application Support/tlauncher/jvms" \
    "/opt/homebrew/opt" \
    "/usr/local/opt"; do
    if [ -d "$search_dir" ]; then
      while IFS= read -r cand; do
        if [ -x "$cand" ] && "$cand" -version >/dev/null 2>&1; then
          printf '%s\n' "$cand"
          return 0
        fi
      done < <(find "$search_dir" -maxdepth 5 -type f -name "java" -path "*/bin/java" 2>/dev/null)
    fi
  done

  return 1
}

clean_dragged_path() {
  local p="$1"
  # 移除頭尾空白與 CR
  p="${p//$'\r'/}"
  p="${p#"${p%%[![:space:]]*}"}"
  p="${p%"${p##*[![:space:]]}"}"
  # 移除成對單引號或雙引號
  if [[ "$p" == \'*\' ]] || [[ "$p" == \"*\" ]]; then
    p="${p:1:${#p}-2}"
  fi
  # 還原 macOS Terminal 拖放路徑產生嘅反斜線轉義（例如 "\ "、"\("、"\)"）
  p="$(printf '%s' "$p" | sed -E 's/\\(.)/\1/g')"
  # 展開開頭嘅 ~
  if [[ "$p" == "~"* ]]; then
    p="${HOME}${p#\~}"
  fi
  printf '%s' "$p"
}

# 讀取上次同步記錄嘅路徑
LAST_TARGET=""
if [ -f "$STATE_FILE" ]; then
  IFS= read -r LAST_TARGET < "$STATE_FILE" || LAST_TARGET=""
  LAST_TARGET="${LAST_TARGET//$'\r'/}"
fi

FALLBACK_DIR="$DEFAULT_INST_DIR"
echo "=== JustinTse257MTR 通用 Mod 與資源包更新器 (macOS) ==="
if [ -n "$LAST_TARGET" ]; then
  FALLBACK_DIR="$LAST_TARGET"
  echo "上次同步資料夾：$LAST_TARGET"
  echo "（直接按 Enter 沿用上次資料夾，或拖入新嘅遊戲資料夾覆蓋）"
else
  echo "預設獨立資料夾：$DEFAULT_INST_DIR"
  echo "（絕不會影響或覆蓋你原本嘅 Minecraft 存檔同其他實例 Mod）"
fi
echo ""
IFS= read -r -p "請按 Enter 繼續，或拖入目標遊戲資料夾: " RAW_TARGET

if [ -z "$RAW_TARGET" ]; then
  TARGET="$FALLBACK_DIR"
else
  TARGET="$(clean_dragged_path "$RAW_TARGET")"
fi

if [ -z "$TARGET" ]; then
  TARGET="$FALLBACK_DIR"
fi

mkdir -p "$TARGET"
SRC_REAL="$(cd "$DEFAULT_INST_DIR" && pwd -P)"
DST_REAL="$(cd "$TARGET" && pwd -P)"

# 安全防護：如果用戶揀咗非預設資料夾、未有 unsup.ini、且入面已有 mods，先警告確認
if [ "$SRC_REAL" != "$DST_REAL" ] && [ ! -f "$DST_REAL/unsup.ini" ] && [ -d "$DST_REAL/mods" ]; then
  if [ -n "$(ls -A "$DST_REAL/mods" 2>/dev/null)" ]; then
    echo ""
    echo "⚠️  警告：目標資料夾已有其他 Mod 檔案，而且尚未由 JustinTse257MTR 管理："
    echo "   $DST_REAL/mods"
    echo "   繼續同步可能會移除該目錄內不屬於本伺服器整合包嘅 Mod！"
    IFS= read -r -p "確定要繼續嗎？建議按 N 取消並改用獨立資料夾 [y/N]: " CONFIRM
    case "$CONFIRM" in
      y|Y|yes|YES) ;;
      *)
        echo "已取消操作，未改動任何檔案。"
        exit 0
        ;;
    esac
  fi
fi

if [ "$SRC_REAL" != "$DST_REAL" ]; then
  cp -f "$SRC_REAL/unsup.jar" "$DST_REAL/unsup.jar"
  cp -f "$SRC_REAL/unsup.ini" "$DST_REAL/unsup.ini"
fi

JAVA_BIN="$(find_java || true)"
if [ -z "$JAVA_BIN" ]; then
  echo ""
  echo "❌ 找不到可用的 Java Runtime（建議 Java 17）。"
  echo "   請先開啟一次 Minecraft 啟動器讓它下載內置 Java，或前往安裝 Eclipse Temurin Java 17："
  echo "   👉 https://adoptium.net/"
  exit 1
fi

echo ""
echo "使用 Java：$JAVA_BIN"
echo "正在同步 Mod 與資源包到：$DST_REAL"
echo ""

if (cd "$DST_REAL" && "$JAVA_BIN" -jar "unsup.jar"); then
  mkdir -p "$DEFAULT_INST_DIR"
  printf '%s\n' "$DST_REAL" > "$STATE_FILE"
  echo ""
  echo "✅ 同步完成！已記憶此次資料夾路徑，下次直接按 Enter 即可快速更新。"
else
  echo ""
  echo "❌ 同步過程發生錯誤，請檢查上方訊息及網路連線。"
  exit 1
fi
EOF

chmod +x "$SHORTCUT"

echo ""
echo "✅ 全部設定完成！"
if [ "$SELECTED_MODE" = "existing" ]; then
  echo "   - 官方啟動器：重開啟動器後直接啟動「$SELECTED_PROFILE_NAME」即可自動同步（記憶體 -Xmx${SELECTED_RAM}）。"
else
  echo "   - 官方啟動器：重開啟動器後直接揀選「JustinTse257MTR」（獨立資料夾，記憶體 -Xmx${SELECTED_RAM}，不覆蓋原有存檔／Mod）。"
fi
echo "   - 其他啟動器：雙擊桌面「更新JustinTse257MTR.command」即可一鍵同步（自動記憶上次路徑）。"
