#!/bin/bash
set -euo pipefail

# === JustinTse257MTR Linux 安裝程式 ===
# 支援：原版啟動器 (~/.minecraft)、Prism Launcher（原生 ~/.local/share/PrismLauncher 與 Flatpak）
MC_DIR="$HOME/.minecraft"
INST_DIR="$MC_DIR/instances/JustinTse257MTR"
STATE_FILE="$INST_DIR/last_target.txt"
META_FILE="$INST_DIR/last_target_meta.json"
MANAGER_SCRIPT="$INST_DIR/manager.sh"
PACK_URL="https://justintse257.github.io/JustinTse257MTR/pack.toml"
MIN_FABRIC_VER="0.18.4"
DEFAULT_FABRIC_ID="fabric-loader-${MIN_FABRIC_VER}-1.19.4"
PROFILES="$MC_DIR/launcher_profiles.json"

if [ "$(uname -s 2>/dev/null || echo unknown)" != "Linux" ]; then
  echo "❌ 本腳本僅適用於 Linux。macOS 請使用 install-mac.sh，Windows 請使用 install-win.ps1。"
  exit 1
fi

# Prism Launcher 實例根目錄（冒號分隔多個）：原生 + Flatpak；測試掛鉤 JTMTR_TEST_PRISM_DIR 可覆寫
PRISM_NATIVE_ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/PrismLauncher"
PRISM_FLATPAK_ROOT="$HOME/.var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher"
PRISM_INST_DIRS="${JTMTR_TEST_PRISM_DIR:-$PRISM_NATIVE_ROOT/instances:$PRISM_FLATPAK_ROOT/instances}"

# 偵測可用嘅 python3
HAS_PYTHON3=0
if command -v python3 >/dev/null 2>&1 && python3 --version >/dev/null 2>&1; then
  HAS_PYTHON3=1
fi

# 連續公式動態計算 RAM 建議與安全上限（核顯／統一記憶體：clamp(floor(total-3),2,16)；獨顯：clamp(floor(total-2),2,16)）
detect_hardware_specs() {
  local cpu_name=""
  local gpu_raw=""
  local gpu_name=""
  local gpu_type="integrated"
  local gpu_type_label="核顯"
  local mem_bytes=""
  local mem_gb=0
  local max_safe_gb=8
  local rec_gb=4
  local low_ram_warn=0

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
      cpu_name="$(uname -m 2>/dev/null || echo '未知 CPU')"
    fi
  fi

  if [ -n "${JTMTR_TEST_GPU:-}" ]; then
    gpu_raw="$JTMTR_TEST_GPU"
  else
    if command -v lspci >/dev/null 2>&1; then
      gpu_raw="$(LC_ALL=C lspci 2>/dev/null | grep -Ei 'vga compatible|3d controller|display controller' | sed -E 's/^[^:]+:[^:]+: *//; s/ *\(rev [0-9a-f]+\)$//' || true)"
    fi
  fi

  if [ -n "$gpu_raw" ]; then
    gpu_name="$(printf '%s\n' "$gpu_raw" | paste -sd ' + ' - 2>/dev/null || printf '%s' "$gpu_raw" | tr '\n' ' ')"
  else
    gpu_name="未知顯示卡"
  fi

  local gpu_lc cpu_lc arch_name
  gpu_lc="$(printf '%s' "$gpu_name" | tr '[:upper:]' '[:lower:]')"
  cpu_lc="$(printf '%s' "$cpu_name" | tr '[:upper:]' '[:lower:]')"
  arch_name="$(uname -m 2>/dev/null || true)"

  if [[ "$gpu_lc" == *"nvidia"* ]] || [[ "$gpu_lc" == *"geforce"* ]] || [[ "$gpu_lc" == *"quadro"* ]] || [[ "$gpu_lc" == *"rtx"* ]] || [[ "$gpu_lc" == *"gtx"* ]] || [[ "$gpu_lc" == *"radeon pro"* ]] || [[ "$gpu_lc" == *"radeon rx"* ]] || [[ "$gpu_lc" == *"firepro"* ]] || [[ "$gpu_lc" == *"intel arc a"* ]] || [[ "$gpu_lc" == *"navi"* ]]; then
    gpu_type="dedicated"
    gpu_type_label="獨立顯卡"
  elif [[ "$arch_name" == aarch64* ]] || [[ "$arch_name" == arm* ]] || [[ "$cpu_lc" == *"apple"* ]]; then
    gpu_type="unified"
    gpu_type_label="ARM 統一記憶體"
  else
    gpu_type="integrated"
    gpu_type_label="核顯"
  fi

  if [ -n "${JTMTR_TEST_RAM_BYTES:-}" ]; then
    mem_bytes="$JTMTR_TEST_RAM_BYTES"
  else
    mem_bytes=""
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
    if [ "$max_safe_gb" -lt 2 ]; then max_safe_gb=2; fi
    if [ "$max_safe_gb" -gt 16 ]; then max_safe_gb=16; fi

    if [ "$mem_gb" -eq 8 ] && [ "$gpu_type" != "dedicated" ]; then
      rec_gb=3
    else
      # round(total_gb * 0.4) = (total_gb * 4 + 5) / 10
      rec_gb=$(( (mem_gb * 4 + 5) / 10 ))
      if [ "$rec_gb" -lt 3 ]; then rec_gb=3; fi
      if [ "$rec_gb" -gt 8 ]; then rec_gb=8; fi
      if [ "$rec_gb" -gt "$max_safe_gb" ]; then rec_gb="$max_safe_gb"; fi
    fi

    if [ "$mem_gb" -lt 8 ]; then
      low_ram_warn=1
    fi
  else
    max_safe_gb=8
    rec_gb=4
  fi

  SYS_CPU_NAME="$cpu_name"
  SYS_GPU_NAME="$gpu_name"
  SYS_GPU_TYPE="$gpu_type"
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

TTY_CHOICE=""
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

clean_dragged_path() {
  local p="$1"
  p="${p//$'\r'/}"
  p="${p#"${p%%[![:space:]]*}"}"
  p="${p%"${p##*[![:space:]]}"}"
  if [[ "$p" == \'*\' ]] || [[ "$p" == \"*\" ]]; then
    p="${p:1:${#p}-2}"
  fi
  p="$(printf '%s' "$p" | sed -E 's/\\(.)/\1/g')"
  if [[ "$p" == "~"* ]]; then
    p="${HOME}${p#\~}"
  fi
  printf '%s' "$p"
}

pick_folder_interactive() {
  local picked=""
  if [ "${JTMTR_HEADLESS:-0}" != "1" ] && [ -z "${CI:-}" ] && { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; }; then
    if command -v zenity >/dev/null 2>&1; then
      picked="$(zenity --file-selection --directory --title="選擇 Minecraft 遊戲資料夾" 2>/dev/null || true)"
    elif command -v kdialog >/dev/null 2>&1; then
      picked="$(kdialog --getexistingdirectory "$HOME" 2>/dev/null || true)"
    fi
    picked="${picked%/}"
  fi
  if [ -n "$picked" ]; then
    printf '%s' "$picked"
    return 0
  fi
  while true; do
    if ! read_tty_choice "請輸入或拖入目標遊戲資料夾路徑（輸入 q 不儲存並離開）: "; then
      return 1
    fi
    case "$TTY_CHOICE" in
      q|Q) return 2 ;;
      "") echo "⚠️  路徑不可為空，請重新輸入或輸入 q 離開。" >/dev/tty ;;
      *)
        printf '%s' "$(clean_dragged_path "$TTY_CHOICE")"
        return 0
        ;;
    esac
  done
}

# 計算動態 RAM 選項（[0] 建議值 + 從 [3,4,5,6,8,10,12] 篩選 <= max_safe_gb 的 2-3 個檔位 + 自訂）
compute_ram_options() {
  local rec="$1"
  local max_safe="$2"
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
  # 取最接近 rec 的 3 個檔位再由小到大排序
  local -a scored=()
  local diff
  for v in "${pool[@]}"; do
    diff=$((v - rec))
    if [ "$diff" -lt 0 ]; then diff=$((-diff)); fi
    scored+=("$(printf '%02d:%02d' "$diff" "$v")")
  done
  printf '%s\n' "${scored[@]}" | sort | head -n 3 | awk -F: '{print int($2)}' | sort -n
}

# 防呆自訂 RAM 解析：5/5G/5g -> 5G；>64 -> 當作 MB 轉 XM；驗證 2G..max_safe_gb
parse_custom_ram() {
  local raw="$1"
  local max_safe="$2"
  local upper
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
  echo "請選擇 Minecraft 記憶體分配 (-Xmx)（安全上限: ${MAX_SAFE_RAM_GB}G）："
  echo "  [0] ${RECOMMENDED_RAM}（系統依硬體建議，直接按 Enter 預設）"
  local ridx=1 i
  for ((i = 0; i < ${#ram_opts[@]}; i++)); do
    echo "  [$ridx] ${ram_opts[$i]}"
    ridx=$((ridx + 1))
  done
  local custom_idx="$ridx"
  echo "  [$custom_idx] 自訂輸入（支援如 5、5G、4096；範圍 2G–${MAX_SAFE_RAM_GB}G）"
  echo "  [q] 不儲存並離開"
  echo ""

  while true; do
    if ! read_tty_choice "請輸入記憶體選項 [0-${custom_idx}，Enter 預設 ${RECOMMENDED_RAM}，q 離開]: "; then
      echo "ℹ️  偵測到非互動終端，自動採用建議值 ${RECOMMENDED_RAM}。"
      SELECTED_RAM="$RECOMMENDED_RAM"
      return 0
    fi
    local raw="$TTY_CHOICE"
    case "$raw" in
      q|Q) return 2 ;;
      ""|0)
        SELECTED_RAM="$RECOMMENDED_RAM"
        return 0
        ;;
    esac
    if [[ "$raw" =~ ^[0-9]+$ ]]; then
      if [ "$raw" -ge 1 ] && [ "$raw" -lt "$custom_idx" ]; then
        SELECTED_RAM="${ram_opts[$((raw - 1))]}"
        return 0
      elif [ "$raw" -eq "$custom_idx" ]; then
        while true; do
          if ! read_tty_choice "請輸入記憶體大小（例如 5、5G、4096；Enter 建議 ${RECOMMENDED_RAM}，q 離開）: "; then
            SELECTED_RAM="$RECOMMENDED_RAM"
            return 0
          fi
          case "$TTY_CHOICE" in
            q|Q) return 2 ;;
            "")
              SELECTED_RAM="$RECOMMENDED_RAM"
              return 0
              ;;
          esac
          local parsed
          if parsed="$(parse_custom_ram "$TTY_CHOICE" "$MAX_SAFE_RAM_GB")"; then
            SELECTED_RAM="$parsed"
            return 0
          else
            echo "⚠️  數值「${TTY_CHOICE}」無效或超出安全範圍（須介乎 2G–${MAX_SAFE_RAM_GB}G，或 2048–$((MAX_SAFE_RAM_GB * 1024)) MB），請重新輸入。"
          fi
        done
      fi
    fi
    echo "⚠️  輸入無效「${raw}」，請輸入 0–${custom_idx} 或 q 離開。"
  done
}

# 掃描官方啟動器 (launcher_profiles.json) + Prism Launcher（原生／Flatpak，含 instgroups.json 分類），智慧排序置頂
scan_all_profiles() {
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$PROFILES" "$PRISM_INST_DIRS" << 'PY'
import json, os, re, sys

prof_path = sys.argv[1]
prism_roots = [p for p in sys.argv[2].split(os.pathsep if os.pathsep != ":" else ":") if p]

def clean(s):
    return str(s or "").replace("\t", " ").replace("\n", " ").replace("\r", " ").strip()

def relevance(text):
    t = text.lower()
    score = 0
    if "justintse257mtr" in t: score += 100
    if "mtr" in t: score += 40
    if "1.19.4" in t: score += 30
    if "fabric" in t: score += 20
    return score

items = []

# 1. Official / TLauncher launcher_profiles.json
if os.path.isfile(prof_path):
    try:
        with open(prof_path, "r", encoding="utf-8-sig") as f:
            data = json.load(f)
        profiles = data.get("profiles") if isinstance(data, dict) else {}
        if isinstance(profiles, dict):
            for k, v in profiles.items():
                if not isinstance(v, dict):
                    continue
                name = clean(v.get("name") or k)
                ver = clean(v.get("lastVersionId") or "未設定")
                gdir = clean(v.get("gameDir") or "")
                sc = relevance(f"{k} {name} {ver} {gdir}")
                items.append((-sc, name.lower(), "official", clean(k), name, ver, gdir, ""))
    except Exception:
        pass

# 2. Prism Launcher instances + instgroups.json（原生與 Flatpak 多個根目錄）
for prism_root in prism_roots:
    if not os.path.isdir(prism_root):
        continue
    group_map = {}
    groups_file = os.path.join(prism_root, "instgroups.json")
    if os.path.isfile(groups_file):
        try:
            with open(groups_file, "r", encoding="utf-8-sig") as f:
                gdata = json.load(f)
            groups = gdata.get("groups") if isinstance(gdata, dict) else {}
            if isinstance(groups, dict):
                for gname, gval in groups.items():
                    if isinstance(gval, dict) and isinstance(gval.get("instances"), list):
                        for inst_id in gval["instances"]:
                            group_map[str(inst_id)] = clean(gname)
        except Exception:
            pass

    for entry in sorted(os.listdir(prism_root)):
        inst_root = os.path.join(prism_root, entry)
        cfg_path = os.path.join(inst_root, "instance.cfg")
        if not os.path.isfile(cfg_path):
            continue
        name = entry
        try:
            with open(cfg_path, "r", encoding="utf-8-sig", errors="replace") as f:
                for line in f:
                    if line.startswith("name="):
                        name = clean(line.split("=", 1)[1]) or entry
                        break
        except Exception:
            pass
        mc_ver = ""
        fab_ver = ""
        mmc_path = os.path.join(inst_root, "mmc-pack.json")
        if os.path.isfile(mmc_path):
            try:
                with open(mmc_path, "r", encoding="utf-8-sig") as f:
                    mdata = json.load(f)
                for comp in mdata.get("components", []):
                    uid = comp.get("uid", "")
                    if uid == "net.minecraft":
                        mc_ver = clean(comp.get("version", ""))
                    elif uid == "net.fabricmc.fabric-loader":
                        fab_ver = clean(comp.get("version", ""))
            except Exception:
                pass
        ver_label = f"MC {mc_ver}" if mc_ver else "未知版本"
        if fab_ver:
            ver_label += f" / Fabric {fab_ver}"
        group_name = group_map.get(entry, "")
        dot_mc = os.path.join(inst_root, ".minecraft")
        plain_mc = os.path.join(inst_root, "minecraft")
        game_dir = plain_mc if (os.path.isdir(plain_mc) and not os.path.isdir(dot_mc)) else dot_mc
        sc = relevance(f"{entry} {name} {group_name} {ver_label}")
        items.append((-sc, name.lower(), "prism", clean(inst_root), name, ver_label, clean(game_dir), group_name))

items.sort(key=lambda x: (x[0], x[1], x[3]))
for _, _, kind, key, name, ver, gdir, grp in items:
    print(f"{kind}\t{key}\t{name}\t{ver}\t{gdir}\t{grp}")
PY
  fi
}

# 互動選擇啟動器設定檔（超過 8 個時防洗版，提供 [a] 展開、[s] 搜尋、[m] 手動資料夾、[q] 離開）
SEL_KIND="standalone"
SEL_KEY="JustinTse257MTR"
SEL_NAME="JustinTse257MTR"
SEL_VER="$DEFAULT_FABRIC_ID"
SEL_DIR="$INST_DIR"
SEL_GROUP=""

prompt_profile_selection() {
  local -a P_KINDS=() P_KEYS=() P_NAMES=() P_VERS=() P_DIRS=() P_GROUPS=()
  local raw_list
  raw_list="$(scan_all_profiles)"
  if [ -n "$raw_list" ]; then
    while IFS=$'\t' read -r pk pkey pname pver pdir pgrp; do
      [ -z "$pk" ] && continue
      P_KINDS+=("$pk")
      P_KEYS+=("$pkey")
      P_NAMES+=("$pname")
      P_VERS+=("$pver")
      P_DIRS+=("$pdir")
      P_GROUPS+=("$pgrp")
    done <<< "$raw_list"
  fi

  local total="${#P_KEYS[@]}"
  if [ "$total" -eq 0 ]; then
    SEL_KIND="standalone"
    SEL_KEY="JustinTse257MTR"
    SEL_NAME="JustinTse257MTR"
    SEL_DIR="$INST_DIR"
    return 0
  fi

  local show_all=0
  local filter_kw=""

  while true; do
    local -a visible_idx=()
    local i
    for ((i = 0; i < total; i++)); do
      if [ -n "$filter_kw" ]; then
        local hay
        hay="$(printf '%s %s %s %s' "${P_NAMES[$i]}" "${P_GROUPS[$i]}" "${P_VERS[$i]}" "${P_KINDS[$i]}" | tr '[:upper:]' '[:lower:]')"
        local kw_lc
        kw_lc="$(printf '%s' "$filter_kw" | tr '[:upper:]' '[:lower:]')"
        [[ "$hay" != *"$kw_lc"* ]] && continue
      fi
      visible_idx+=("$i")
    done

    local vis_total="${#visible_idx[@]}"
    local limit="$vis_total"
    if [ "$show_all" -eq 0 ] && [ "$vis_total" -gt 8 ]; then
      limit=8
    fi

    echo ""
    if [ -n "$filter_kw" ]; then
      echo "已篩選關鍵字「${filter_kw}」（符合 ${vis_total} / ${total} 個設定檔）："
    else
      echo "偵測到 ${total} 個啟動器設定檔（已將 1.19.4 / Fabric / MTR 相關置頂）："
    fi
    echo "  [0] 建立全新獨立安裝檔 JustinTse257MTR（推薦，直接按 Enter 預設）"
    local disp_num=1
    for ((i = 0; i < limit; i++)); do
      local orig="${visible_idx[$i]}"
      local tag="[官方]"
      if [ "${P_KINDS[$orig]}" = "prism" ]; then
        if [ -n "${P_GROUPS[$orig]}" ]; then
          tag="[Prism / ${P_GROUPS[$orig]}]"
        else
          tag="[Prism]"
        fi
      fi
      echo "  [$disp_num] $tag ${P_NAMES[$orig]} (${P_VERS[$orig]})"
      disp_num=$((disp_num + 1))
    done
    if [ "$limit" -lt "$vis_total" ]; then
      echo "  --- 其餘 $((vis_total - limit)) 個設定檔已折疊 ---"
      echo "  [a] 顯示全部 ${vis_total} 個設定檔"
    fi
    echo "  [s] 輸入關鍵字篩選設定檔"
    echo "  [m] 手動選擇其他遊戲資料夾"
    echo "  [q] 不儲存並離開"
    echo ""

    if ! read_tty_choice "請輸入編號 [0-${limit}，Enter 預設 0，a/s/m/q]: "; then
      echo "ℹ️  偵測到非互動終端（無 /dev/tty），自動採用預設選項 [0]。"
      SEL_KIND="standalone"
      SEL_KEY="JustinTse257MTR"
      SEL_NAME="JustinTse257MTR"
      SEL_DIR="$INST_DIR"
      return 0
    fi

    local choice="$TTY_CHOICE"
    case "$choice" in
      q|Q) return 2 ;;
      ""|0)
        SEL_KIND="standalone"
        SEL_KEY="JustinTse257MTR"
        SEL_NAME="JustinTse257MTR"
        SEL_DIR="$INST_DIR"
        return 0
        ;;
      a|A)
        show_all=1
        continue
        ;;
      s|S)
        if ! read_tty_choice "請輸入篩選關鍵字（留空清除篩選，q 離開）: "; then
          continue
        fi
        case "$TTY_CHOICE" in
          q|Q) return 2 ;;
          *) filter_kw="$TTY_CHOICE"; show_all=0; continue ;;
        esac
        ;;
      m|M)
        local manual_dir=""
        local prc=0
        manual_dir="$(pick_folder_interactive)" || prc=$?
        if [ "$prc" -eq 2 ]; then return 2; fi
        if [ -n "$manual_dir" ]; then
          SEL_KIND="manual"
          SEL_KEY="manual"
          SEL_NAME="$(basename "$manual_dir")"
          SEL_DIR="$manual_dir"
          return 0
        fi
        continue
        ;;
    esac

    if [[ "$choice" =~ ^[0-9]+$ ]] && [ "$choice" -ge 1 ] && [ "$choice" -le "$limit" ]; then
      local orig="${visible_idx[$((choice - 1))]}"
      SEL_KIND="${P_KINDS[$orig]}"
      SEL_KEY="${P_KEYS[$orig]}"
      SEL_NAME="${P_NAMES[$orig]}"
      SEL_VER="${P_VERS[$orig]}"
      SEL_DIR="${P_DIRS[$orig]}"
      SEL_GROUP="${P_GROUPS[$orig]}"
      if [ "$SEL_KIND" = "official" ] && [ -z "$SEL_DIR" ]; then
        SEL_DIR="$MC_DIR"
      fi
      return 0
    fi

    echo "⚠️  輸入無效「${choice}」，請輸入 0–${limit}、a、s、m 或 q 離開。"
  done
}

inherit_user_configs() {
  local target_dir="$1"
  local cfg_file
  for cfg_file in "options.txt" "servers.dat"; do
    if [ -f "$MC_DIR/$cfg_file" ] && [ ! -e "$target_dir/$cfg_file" ]; then
      cp -p "$MC_DIR/$cfg_file" "$target_dir/$cfg_file"
      echo "✅ 已從原 Minecraft 目錄繼承 ${cfg_file}（按鍵設定／伺服器列表）"
    fi
  done
}

# === 主流程開始（先偵測與互動確認，確認完才寫入任何檔案！） ===
detect_hardware_specs

echo "=== JustinTse257MTR 安裝程式 (Linux) ==="
echo "  CPU: ${SYS_CPU_NAME}"
echo "  GPU: ${SYS_GPU_NAME} (${SYS_GPU_LABEL})"
if [ "$SYS_RAM_GB" -gt 0 ]; then
  echo "  RAM: ${SYS_RAM_GB} GB (建議分配: ${RECOMMENDED_RAM}，安全上限: ${MAX_SAFE_RAM_GB}G)"
else
  echo "  RAM: 未能偵測 (建議分配: ${RECOMMENDED_RAM})"
fi
if [ "$LOW_RAM_WARN" -eq 1 ]; then
  echo "⚠️  提示：偵測到系統記憶體低於 8 GB，遊玩 MTR 大型地圖時可能較易疾機（已建議 ${RECOMMENDED_RAM}）。"
fi
echo ""
echo "⚠️  提醒：建議先完全關閉 Minecraft 啟動器，再執行本安裝程式。"
echo "    (Tip: Please close your Minecraft Launcher completely before continuing.)"
echo ""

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

# 步驟 1：選擇目標啟動器設定檔
PRC=0
prompt_profile_selection || PRC=$?
if [ "$PRC" -eq 2 ]; then
  echo "ℹ️  已取消安裝，未改動或寫入任何檔案。"
  exit 0
fi

# 步驟 2：選擇記憶體分配 (RAM)
RRC=0
prompt_ram_selection || RRC=$?
if [ "$RRC" -eq 2 ]; then
  echo "ℹ️  已取消安裝，未改動或寫入任何檔案。"
  exit 0
fi

# === 所有選項已確認，開始實際下載與寫入 ===
mkdir -p "$INST_DIR"

echo ""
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
        print(primary[0]["url"]); sys.exit(0)
    jars = [f for f in files if f.get("url", "").endswith(".jar")]
    if jars:
        print(jars[0]["url"]); sys.exit(0)
sys.exit(1)
')"
else
  UNSUP_URL="$(printf '%s' "$UNSUP_JSON" | grep -oE 'https://[^"]+\.jar' | head -n 1 || true)"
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

cat << EOF > "$INST_DIR/unsup.ini"
version=1
source_format=packwiz
source=$PACK_URL
preset=minecraft
behavior=auto
EOF
echo "✅ 已準備最新 unsup.jar 與 unsup.ini 到：$INST_DIR"

# 寫入目標設定檔與目標遊戲目錄
mkdir -p "$SEL_DIR"
SRC_REAL="$(cd "$INST_DIR" && pwd -P)"
DST_REAL="$(cd "$SEL_DIR" && pwd -P)"
if [ "$SRC_REAL" != "$DST_REAL" ]; then
  cp -f "$SRC_REAL/unsup.jar" "$DST_REAL/unsup.jar"
  cp -f "$SRC_REAL/unsup.ini" "$DST_REAL/unsup.ini"
fi

if [ "$SEL_KIND" = "standalone" ]; then
  inherit_user_configs "$INST_DIR"
  if [ -f "$PROFILES" ]; then
    if [ ! -f "$PROFILES.bak" ]; then
      cp -p "$PROFILES" "$PROFILES.bak"
    else
      cp -p "$PROFILES" "$PROFILES.bak.$(date +%Y%m%d%H%M%S)"
    fi
    TMP_PROF="$PROFILES.tmp.$$"
    python3 - "$INST_DIR" "$PROFILES" "$TMP_PROF" "$FABRIC_VER" "$SELECTED_RAM" << 'PY'
import datetime, json, sys
inst_dir, prof_path, tmp_path, fabric_ver, ram_val = sys.argv[1:6]
with open(prof_path, "r", encoding="utf-8-sig") as f:
    data = json.load(f)
if not isinstance(data, dict):
    data = {}
profiles = data.get("profiles")
if not isinstance(profiles, dict):
    profiles = {}
    data["profiles"] = profiles
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
existing = profiles.get("JustinTse257MTR")
created = existing.get("created", now) if isinstance(existing, dict) else now
profiles["JustinTse257MTR"] = {
    "name": "JustinTse257MTR",
    "type": "custom",
    "created": created,
    "lastUsed": now,
    "icon": "Rail",
    "lastVersionId": fabric_ver,
    "gameDir": inst_dir,
    "javaArgs": f"-javaagent:unsup.jar -Xmx{ram_val}"
}
with open(tmp_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY
    mv -f "$TMP_PROF" "$PROFILES"
    echo "✅ 官方啟動器已新增／更新獨立安裝檔 JustinTse257MTR (${FABRIC_VER}，-Xmx${SELECTED_RAM})"
  else
    echo "ℹ️  未偵測到官方啟動器設定檔 ($PROFILES)，已配置獨立資料夾：$DST_REAL"
  fi
elif [ "$SEL_KIND" = "official" ]; then
  if [ ! -f "$PROFILES.bak" ]; then
    cp -p "$PROFILES" "$PROFILES.bak"
  else
    cp -p "$PROFILES" "$PROFILES.bak.$(date +%Y%m%d%H%M%S)"
  fi
  TMP_PROF="$PROFILES.tmp.$$"
  python3 - "$PROFILES" "$TMP_PROF" "$SEL_KEY" "$SELECTED_RAM" << 'PY'
import json, re, sys
prof_path, tmp_path, sel_key, ram_val = sys.argv[1:5]
with open(prof_path, "r", encoding="utf-8-sig") as f:
    data = json.load(f)
profile = data.get("profiles", {}).get(sel_key)
if not isinstance(profile, dict):
    sys.exit("Selected profile not found")
cur_args = str(profile.get("javaArgs") or "").strip()
# 更新或補上 -Xmx
if re.search(r'(?:^|\s)-Xmx\S+', cur_args):
    cur_args = re.sub(r'(?:^|\s)-Xmx\S+', f' -Xmx{ram_val}', cur_args).strip()
else:
    cur_args = f"{cur_args} -Xmx{ram_val}".strip()
# 安全補上 -javaagent:unsup.jar
if not re.search(r'(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)', cur_args):
    cur_args = f"-javaagent:unsup.jar {cur_args}".strip()
profile["javaArgs"] = cur_args
with open(tmp_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY
  mv -f "$TMP_PROF" "$PROFILES"
  echo "✅ 已更新官方啟動器安裝檔「${SEL_NAME}」（-javaagent:unsup.jar -Xmx${SELECTED_RAM}）"
elif [ "$SEL_KIND" = "prism" ]; then
  PRISM_CFG="$SEL_KEY/instance.cfg"
  if [ ! -f "$PRISM_CFG.bak" ]; then
    cp -p "$PRISM_CFG" "$PRISM_CFG.bak"
  fi
  python3 - "$PRISM_CFG" "$SELECTED_RAM" << 'PY'
import re, sys
cfg_path, ram_val = sys.argv[1:3]
lines = open(cfg_path, "r", encoding="utf-8-sig", errors="replace").read().splitlines()
has_override = False
has_jvmargs = False
out = []
for line in lines:
    if line.startswith("OverrideJavaArgs="):
        out.append("OverrideJavaArgs=true")
        has_override = True
    elif line.startswith("JvmArgs="):
        cur = line.split("=", 1)[1].strip()
        if re.search(r'(?:^|\s)-Xmx\S+', cur):
            cur = re.sub(r'(?:^|\s)-Xmx\S+', f' -Xmx{ram_val}', cur).strip()
        else:
            cur = f"{cur} -Xmx{ram_val}".strip()
        if not re.search(r'(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)', cur):
            cur = f"-javaagent:unsup.jar {cur}".strip()
        out.append(f"JvmArgs={cur}")
        has_jvmargs = True
    else:
        out.append(line)
if not has_override:
    out.append("OverrideJavaArgs=true")
if not has_jvmargs:
    out.append(f"JvmArgs=-javaagent:unsup.jar -Xmx{ram_val}")
with open(cfg_path, "w", encoding="utf-8") as f:
    f.write("\n".join(out) + "\n")
PY
  echo "✅ 已更新 Prism Launcher 實例「${SEL_NAME}」（OverrideJavaArgs=true，JvmArgs 含 -javaagent:unsup.jar -Xmx${SELECTED_RAM}）"
else
  echo "✅ 已配置手動資料夾：$DST_REAL"
fi

# 記錄上次選擇路徑與目標中繼資料（供管理器使用）
printf '%s\n' "$DST_REAL" > "$STATE_FILE"
if [ "$HAS_PYTHON3" -eq 1 ]; then
  python3 - "$META_FILE" "$SEL_KIND" "$SEL_KEY" "$SEL_NAME" "$DST_REAL" "$SELECTED_RAM" << 'PY'
import json, sys
meta_path, kind, key, name, target_dir, ram = sys.argv[1:7]
with open(meta_path, "w", encoding="utf-8") as f:
    json.dump({"kind": kind, "key": key, "name": name, "targetDir": target_dir, "ram": ram}, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY
fi

if [ -n "$FABRIC_WARN" ]; then
  echo ""
  echo "⚠️  $FABRIC_WARN"
  echo "   請先安裝 Fabric Loader ≥ ${MIN_FABRIC_VER}（對應 Minecraft 1.19.4）："
  echo "   👉 https://fabricmc.net/use/installer/"
fi

# 安裝管理器核心腳本至 $INST_DIR/manager.sh
cat << 'MANAGER_EOF' > "$MANAGER_SCRIPT"
#!/bin/bash
set -u

MC_DIR="$HOME/.minecraft"
DEFAULT_INST_DIR="$MC_DIR/instances/JustinTse257MTR"
STATE_FILE="$DEFAULT_INST_DIR/last_target.txt"
META_FILE="$DEFAULT_INST_DIR/last_target_meta.json"
PROFILES="$MC_DIR/launcher_profiles.json"
PRISM_INST_DIRS="${JTMTR_TEST_PRISM_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/PrismLauncher/instances:$HOME/.var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/instances}"

find_java() {
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ] && "$JAVA_HOME/bin/java" -version >/dev/null 2>&1; then
    printf '%s\n' "$JAVA_HOME/bin/java"; return 0
  fi
  local sys_java
  sys_java="$(command -v java 2>/dev/null || true)"
  if [ -n "$sys_java" ] && "$sys_java" -version >/dev/null 2>&1; then
    printf '%s\n' "$sys_java"; return 0
  fi
  local cand search_dir
  for search_dir in \
    "$MC_DIR/runtime" \
    "$HOME/.local/share/PrismLauncher/java" \
    "$HOME/.var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/java" \
    "$HOME/.sdkman/candidates/java" \
    "/usr/lib/jvm" "/usr/lib64/jvm" "/opt/java" "/opt/jdk"; do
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

get_current_target() {
  local t=""
  if [ -f "$STATE_FILE" ]; then
    IFS= read -r t < "$STATE_FILE" || t=""
    t="${t//$'\r'/}"
  fi
  if [ -z "$t" ]; then t="$DEFAULT_INST_DIR"; fi
  printf '%s' "$t"
}

run_sync() {
  local target="$1"
  local reset_optional="${2:-0}"
  mkdir -p "$target"
  local src_real dst_real
  src_real="$(cd "$DEFAULT_INST_DIR" && pwd -P)"
  dst_real="$(cd "$target" && pwd -P)"
  if [ "$src_real" != "$dst_real" ]; then
    cp -f "$src_real/unsup.jar" "$dst_real/unsup.jar"
    cp -f "$src_real/unsup.ini" "$dst_real/unsup.ini"
  fi
  if [ "$reset_optional" -eq 1 ]; then
    local state_json="$dst_real/.unsup-state.json"
    if [ -f "$state_json" ]; then
      cp -f "$state_json" "${state_json}.bak"
      rm -f "$state_json"
      echo "✅ 已安全重設可選模組勾選紀錄（.unsup-state.json），完整保留存檔與按鍵設定。"
    else
      echo "ℹ️  尚未有可選模組紀錄，將直接啟動 unsup 選擇視窗。"
    fi
  fi
  local java_bin
  java_bin="$(find_java || true)"
  if [ -z "$java_bin" ]; then
    echo "❌ 找不到可用的 Java Runtime（建議 Java 17）：https://adoptium.net/"
    return 1
  fi
  echo "使用 Java：$java_bin"
  echo "目標目錄：$dst_real"
  echo ""
  if (cd "$dst_real" && "$java_bin" -jar "unsup.jar" client); then
    printf '%s\n' "$dst_real" > "$STATE_FILE"
    echo ""
    echo "✅ 同步完成！"
  else
    echo ""
    echo "❌ 同步過程發生錯誤，請檢查上方訊息。"
    return 1
  fi
}

adjust_ram() {
  local mem_bytes mem_gb=0 gpu_raw gpu_type="integrated" max_safe=8 rec_gb=4
  mem_bytes=0
  if [ -r /proc/meminfo ]; then
    mem_bytes=$(( $(awk '/^MemTotal:/{print $2; exit}' /proc/meminfo 2>/dev/null || echo 0) * 1024 ))
  fi
  if [[ "$mem_bytes" =~ ^[0-9]+$ ]] && [ "$mem_bytes" -gt 0 ]; then
    mem_gb=$(( (mem_bytes + 536870912) / 1073741824 ))
  fi
  gpu_raw=""
  if command -v lspci >/dev/null 2>&1; then
    gpu_raw="$(LC_ALL=C lspci 2>/dev/null | grep -Ei 'vga compatible|3d controller|display controller' | tr '[:upper:]' '[:lower:]' || true)"
  fi
  if [[ "$gpu_raw" == *"nvidia"* ]] || [[ "$gpu_raw" == *"geforce"* ]] || [[ "$gpu_raw" == *"radeon pro"* ]] || [[ "$gpu_raw" == *"radeon rx"* ]]; then
    gpu_type="dedicated"
    max_safe=$((mem_gb - 2))
  else
    max_safe=$((mem_gb - 3))
  fi
  if [ "$mem_gb" -le 0 ]; then max_safe=8; rec_gb=4; else
    [ "$max_safe" -lt 2 ] && max_safe=2
    [ "$max_safe" -gt 16 ] && max_safe=16
    if [ "$mem_gb" -eq 8 ] && [ "$gpu_type" != "dedicated" ]; then rec_gb=3; else
      rec_gb=$(( (mem_gb * 4 + 5) / 10 ))
      [ "$rec_gb" -lt 3 ] && rec_gb=3
      [ "$rec_gb" -gt 8 ] && rec_gb=8
      [ "$rec_gb" -gt "$max_safe" ] && rec_gb="$max_safe"
    fi
  fi

  echo ""
  echo "請輸入新的遊戲記憶體大小（Enter 採用建議 ${rec_gb}G；支援如 5、5G、4096；範圍 2G–${max_safe}G；輸入 q 不儲存離開）："
  local ram_val=""
  while true; do
    IFS= read -r -p "> " ans || return 0
    ans="${ans//$'\r'/}"
    case "$ans" in
      q|Q) echo "ℹ️  已取消，未修改任何設定。"; return 0 ;;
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
    echo "⚠️  輸入無效或超出安全範圍（2G–${max_safe}G），請重試或輸入 q 離開。"
  done

  python3 - "$META_FILE" "$PROFILES" "$ram_val" << 'PY'
import json, os, re, sys
meta_path, prof_path, ram_val = sys.argv[1:4]
meta = {}
if os.path.isfile(meta_path):
    meta = json.load(open(meta_path, "r", encoding="utf-8"))
kind = meta.get("kind", "standalone")
key = meta.get("key", "JustinTse257MTR")

def patch_args(cur):
    cur = str(cur or "").strip()
    if re.search(r'(?:^|\s)-Xmx\S+', cur):
        cur = re.sub(r'(?:^|\s)-Xmx\S+', f' -Xmx{ram_val}', cur).strip()
    else:
        cur = f"{cur} -Xmx{ram_val}".strip()
    if not re.search(r'(?:^|\s)-javaagent:(?:"unsup\.jar"|unsup\.jar)(?:\s|$)', cur):
        cur = f"-javaagent:unsup.jar {cur}".strip()
    return cur

if kind in ("standalone", "official") and os.path.isfile(prof_path):
    data = json.load(open(prof_path, "r", encoding="utf-8-sig"))
    prof = data.get("profiles", {}).get(key)
    if isinstance(prof, dict):
        prof["javaArgs"] = patch_args(prof.get("javaArgs"))
        with open(prof_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False); f.write("\n")
        print(f"✅ 已將官方啟動器「{prof.get('name', key)}」記憶體更新為 -Xmx{ram_val}")
elif kind == "prism":
    cfg_path = os.path.join(key, "instance.cfg")
    if os.path.isfile(cfg_path):
        lines = open(cfg_path, "r", encoding="utf-8-sig").read().splitlines()
        out, has_ov, has_jvm = [], False, False
        for ln in lines:
            if ln.startswith("OverrideJavaArgs="): out.append("OverrideJavaArgs=true"); has_ov = True
            elif ln.startswith("JvmArgs="): out.append("JvmArgs=" + patch_args(ln.split("=", 1)[1])); has_jvm = True
            else: out.append(ln)
        if not has_ov: out.append("OverrideJavaArgs=true")
        if not has_jvm: out.append(f"JvmArgs=-javaagent:unsup.jar -Xmx{ram_val}")
        with open(cfg_path, "w", encoding="utf-8") as f: f.write("\n".join(out) + "\n")
        print(f"✅ 已將 Prism 實例記憶體更新為 -Xmx{ram_val}")
else:
    print(f"ℹ️  目前為手動資料夾模式，請於你的啟動器設定 -Xmx{ram_val}。")
meta["ram"] = ram_val
with open(meta_path, "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2, ensure_ascii=False); f.write("\n")
PY
}

CUR_TARGET="$(get_current_target)"
echo "=== JustinTse257MTR 管理器 (Linux) ==="
echo "目前目標資料夾：$CUR_TARGET"
echo ""
echo "  [1] 立即同步更新模組與資源包（預設，直接按 Enter）"
echo "  [2] 重新選擇可選模組（安全重設勾選紀錄，保留存檔與按鍵）"
echo "  [3] 調整遊戲記憶體 (RAM)"
echo "  [4] 切換或新增啟動器設定檔"
echo "  [q] 不儲存並離開"
echo ""

while true; do
  IFS= read -r -p "請選擇操作 [1-4，Enter 預設 1，q 離開]: " CHOICE || exit 0
  CHOICE="${CHOICE//$'\r'/}"
  case "$CHOICE" in
    q|Q)
      echo "ℹ️  已安全離開。"
      exit 0
      ;;
    ""|1)
      run_sync "$CUR_TARGET" 0
      exit $?
      ;;
    2)
      run_sync "$CUR_TARGET" 1
      exit $?
      ;;
    3)
      adjust_ram
      exit $?
      ;;
    4)
      curl -fsSL https://justintse257.github.io/JustinTse257MTR/install-linux.sh | bash
      exit $?
      ;;
    *)
      echo "⚠️  無效選項「${CHOICE}」，請輸入 1、2、3、4 或 q 離開。"
      ;;
  esac
done
MANAGER_EOF
chmod +x "$MANAGER_SCRIPT"

# 建立桌面捷徑：JustinTse257MTR 管理器.desktop（亦於應用程式選單建立一份）
SHORTCUT_BODY="[Desktop Entry]
Type=Application
Name=JustinTse257MTR 管理器
Comment=同步更新模組與資源包、調整 RAM
Exec=bash \"$MANAGER_SCRIPT\"
Terminal=true
Categories=Game;"
DESKTOP_DIR="${XDG_DESKTOP_DIR:-$HOME/Desktop}"
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
for d in "$DESKTOP_DIR" "$APPS_DIR"; do
  mkdir -p "$d"
  printf '%s\n' "$SHORTCUT_BODY" > "$d/JustinTse257MTR-manager.desktop"
  chmod +x "$d/JustinTse257MTR-manager.desktop"
done

echo ""
echo "✅ 全部設定完成！"
echo "   - 目標遊戲目錄：$DST_REAL"
echo "   - 記憶體配置：-Xmx${SELECTED_RAM}"
echo "   - 桌面管理器：雙擊桌面「JustinTse257MTR 管理器」（或由應用程式選單開啟）即可同步更新、重選可選模組、調整 RAM 或切換設定檔。"
