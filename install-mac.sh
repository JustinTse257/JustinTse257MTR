#!/bin/bash
set -euo pipefail

MC_DIR="$HOME/Library/Application Support/minecraft"
INST_DIR="$MC_DIR/instances/JustinTse257MTR"
PACK_URL="https://justintse257.github.io/JustinTse257MTR/pack.toml"
MIN_FABRIC_VER="0.18.4"
DEFAULT_FABRIC_ID="fabric-loader-${MIN_FABRIC_VER}-1.19.4"
PROFILES="$MC_DIR/launcher_profiles.json"

echo "=== JustinTse257MTR 安裝程式 (macOS) ==="
echo "⚠️  提醒：建議先完全關閉 Minecraft 啟動器，再執行本安裝程式。"
echo "    (Tip: Please close your Minecraft Launcher completely before continuing.)"
echo ""

mkdir -p "$INST_DIR"

# 繼承原本按鍵設定與伺服器列表（僅當獨立資料夾尚未存在對應檔案時複製，絕不覆蓋玩家之後嘅修改）
for cfg_file in "options.txt" "servers.dat"; do
  if [ -f "$MC_DIR/$cfg_file" ] && [ ! -e "$INST_DIR/$cfg_file" ]; then
    cp -p "$MC_DIR/$cfg_file" "$INST_DIR/$cfg_file"
    echo "✅ 已從原 Minecraft 目錄繼承 $cfg_file（按鍵設定／伺服器列表）"
  fi
done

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
echo "✅ 已寫入 unsup.jar 與 unsup.ini 到獨立資料夾："
echo "   $INST_DIR"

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
    FABRIC_WARN="偵測到已安裝嘅 Fabric Loader 版本為 ${FOUND_FABRIC_VER}，低於本伺服器要求嘅 >= ${MIN_FABRIC_VER}（FangSu MTR Addon 必需）。"
  fi
else
  FABRIC_WARN="未偵測到 Minecraft 1.19.4 嘅 Fabric Loader（需要 >= ${MIN_FABRIC_VER}）。"
fi

# 檢查官方啟動器 launcher_profiles.json（只增改 JustinTse257MTR 項目，絕不動用玩家其他設定檔）
if [ -f "$PROFILES" ]; then
  if [ ! -f "$PROFILES.bak" ]; then
    cp -p "$PROFILES" "$PROFILES.bak"
  else
    cp -p "$PROFILES" "$PROFILES.bak.$(date +%Y%m%d%H%M%S)"
  fi

  TMP_PROF="$PROFILES.tmp.$$"
  if [ "$HAS_PYTHON3" -eq 1 ]; then
    python3 - "$INST_DIR" "$PROFILES" "$TMP_PROF" "$FABRIC_VER" << 'PY'
import datetime, json, sys
inst_dir, prof_path, tmp_path, fabric_ver = sys.argv[1:5]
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
    "javaArgs": "-javaagent:unsup.jar -Xmx4G"
}
with open(tmp_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY
  else
    osascript -l JavaScript - "$INST_DIR" "$PROFILES" "$TMP_PROF" "$FABRIC_VER" << 'JXA'
ObjC.import("Foundation");
function run(argv) {
  var instDir = argv[0], profPath = argv[1], tmpPath = argv[2], fabricVer = argv[3];
  var raw = $.NSString.stringWithContentsOfFileEncodingError(profPath, $.NSUTF8StringEncoding, null);
  var str = raw.js.replace(/^\uFEFF/, "");
  var data = JSON.parse(str);
  if (!data || typeof data !== "object") data = {};
  if (!data.profiles || typeof data.profiles !== "object") data.profiles = {};
  var now = new Date().toISOString();
  var existing = data.profiles["JustinTse257MTR"];
  var created = (existing && existing.created) ? existing.created : now;
  data.profiles["JustinTse257MTR"] = {
    name: "JustinTse257MTR",
    type: "custom",
    created: created,
    lastUsed: now,
    icon: "Rail",
    lastVersionId: fabricVer,
    gameDir: instDir,
    javaArgs: "-javaagent:unsup.jar -Xmx4G"
  };
  var out = JSON.stringify(data, null, 2) + "\n";
  $.NSString.stringWithString(out).writeToFileAtomicallyEncodingError(tmpPath, true, $.NSUTF8StringEncoding, null);
}
JXA
  fi

  mv -f "$TMP_PROF" "$PROFILES"
  echo "✅ 官方啟動器已新增獨立安裝檔 JustinTse257MTR ($FABRIC_VER)"
else
  echo "ℹ️  未偵測到官方啟動器設定檔 ($PROFILES)。"
  echo "   若你使用 Prism Launcher / HMCL / TLauncher 等第三方啟動器，此屬正常現象，請使用桌面更新器同步獨立資料夾。"
fi

if [ -n "$FABRIC_WARN" ]; then
  echo ""
  echo "⚠️  $FABRIC_WARN"
  echo "   請先安裝 Fabric Loader >= $MIN_FABRIC_VER（對應 Minecraft 1.19.4）："
  echo "   👉 https://fabricmc.net/use/installer/"
fi

# 建立桌面一鍵更新腳本（內置自動尋找 Java Runtime、空白路徑保護、防覆蓋原有 Mod 確認）
DESKTOP_DIR="$HOME/Desktop"
mkdir -p "$DESKTOP_DIR"
SHORTCUT="$DESKTOP_DIR/更新JustinTse257MTR.command"

cat << 'EOF' > "$SHORTCUT"
#!/bin/bash
set -u

MC_DIR="$HOME/Library/Application Support/minecraft"
DEFAULT_INST_DIR="$MC_DIR/instances/JustinTse257MTR"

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
  # 移除頭尾空白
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

echo "=== JustinTse257MTR 通用 Mod 與資源包更新器 (macOS) ==="
echo "預設獨立資料夾：$DEFAULT_INST_DIR"
echo "（絕不會影響或覆蓋你原本嘅 Minecraft 存檔同其他實例 Mod）"
echo ""
IFS= read -r -p "直接按 Enter 同步至預設獨立資料夾，或拖入第三方啟動器嘅獨立遊戲資料夾: " RAW_TARGET

if [ -z "$RAW_TARGET" ]; then
  TARGET="$DEFAULT_INST_DIR"
else
  TARGET="$(clean_dragged_path "$RAW_TARGET")"
fi

if [ -z "$TARGET" ]; then
  TARGET="$DEFAULT_INST_DIR"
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
  echo ""
  echo "✅ 同步完成！現在可以關閉此視窗並開啟遊戲。"
else
  echo ""
  echo "❌ 同步過程發生錯誤，請檢查上方訊息及網路連線。"
  exit 1
fi
EOF

chmod +x "$SHORTCUT"

echo ""
echo "✅ 全部設定完成！"
echo "   - 官方啟動器：重開啟動器後直接揀選「JustinTse257MTR」（使用獨立資料夾，不覆蓋原有存檔／Mod）。"
echo "   - 其他啟動器：雙擊桌面「更新JustinTse257MTR.command」即可一鍵同步。"
